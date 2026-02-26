import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { logSecurityEvent } from "@/lib/server/admin";
import {
  consumeSharedRateLimit,
  type SharedRateLimitDecision,
} from "@/lib/server/rate-limit";

export const runtime = "nodejs";

type EventType =
  | "login_success"
  | "login_failed"
  | "password_reset"
  | "token_refresh"
  | "suspicious_activity"
  | "admin_forced_logout";

type Body = {
  event_type?: unknown;
  metadata?: unknown;
};

const ALLOWED_EVENT_TYPES = new Set<EventType>([
  "login_success",
  "login_failed",
  "password_reset",
  "token_refresh",
  "suspicious_activity",
  "admin_forced_logout",
]);

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_IP_REQUESTS = 90;
const RATE_LIMIT_USER_REQUESTS = 60;

const asEventType = (value: unknown): EventType | null => {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim() as EventType;
  return ALLOWED_EVENT_TYPES.has(normalized) ? normalized : null;
};

const sanitizeMetadata = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
};

const readClientIpForRateLimit = (request: Request) => {
  const candidateHeaders = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("fly-client-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for"),
  ];

  for (const candidate of candidateHeaders) {
    if (!candidate || candidate.trim().length === 0) {
      continue;
    }

    const normalized = candidate
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.length > 0);
    if (normalized) {
      return normalized;
    }
  }

  return "unknown";
};

const computeRetryAfterSeconds = (
  decision: SharedRateLimitDecision,
  fallbackSeconds: number
) => {
  if (!decision.resetAt) {
    return fallbackSeconds;
  }

  const resetAtMs = Date.parse(decision.resetAt);
  if (Number.isNaN(resetAtMs)) {
    return fallbackSeconds;
  }

  return Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000));
};

const createRateLimitResponse = (scope: "ip" | "user", retryAfterSeconds: number) => {
  const response = NextResponse.json(
    {
      error: "Too many security event requests. Try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
      scope,
      retry_after_seconds: retryAfterSeconds,
    },
    { status: 429 }
  );
  response.headers.set("Retry-After", retryAfterSeconds.toString());
  return response;
};

export async function POST(request: Request) {
  try {
    const clientIp = readClientIpForRateLimit(request);
    let ipRateLimitDecision: SharedRateLimitDecision;
    try {
      ipRateLimitDecision = await consumeSharedRateLimit({
        scope: "security.events.post.ip",
        key: clientIp,
        limit: RATE_LIMIT_IP_REQUESTS,
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
      });
    } catch {
      return NextResponse.json(
        { error: "Rate limiter unavailable. Try again shortly." },
        { status: 503 }
      );
    }

    if (!ipRateLimitDecision.allowed) {
      return createRateLimitResponse(
        "ip",
        computeRetryAfterSeconds(ipRateLimitDecision, RATE_LIMIT_WINDOW_SECONDS)
      );
    }

    let body: Body;
    try {
      body = (await request.json()) as Body;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const eventType = asEventType(body.event_type);
    if (!eventType) {
      return NextResponse.json({ error: "Invalid event_type." }, { status: 400 });
    }

    const { user } = await getAuthenticatedUserFromRequest(request);
    if (user) {
      let userRateLimitDecision: SharedRateLimitDecision;
      try {
        userRateLimitDecision = await consumeSharedRateLimit({
          scope: "security.events.post.user",
          key: user.id,
          limit: RATE_LIMIT_USER_REQUESTS,
          windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        });
      } catch {
        return NextResponse.json(
          { error: "Rate limiter unavailable. Try again shortly." },
          { status: 503 }
        );
      }

      if (!userRateLimitDecision.allowed) {
        return createRateLimitResponse(
          "user",
          computeRetryAfterSeconds(userRateLimitDecision, RATE_LIMIT_WINDOW_SECONDS)
        );
      }
    }

    if (eventType === "login_success" && !user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    await logSecurityEvent({
      eventType,
      userId: user?.id ?? null,
      metadata: sanitizeMetadata(body.metadata),
      request,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to store security event.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
