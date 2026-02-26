import { NextResponse } from "next/server";
import {
  consumeSharedRateLimit,
  type SharedRateLimitDecision,
} from "@/lib/server/rate-limit";

type ArenaRateLimitInput = {
  request: Request;
  userId: string;
  scope: string;
  userLimit: number;
  windowSeconds: number;
  ipLimit?: number;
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

const createRateLimitResponse = (
  scope: "ip" | "user",
  retryAfterSeconds: number
) => {
  const response = NextResponse.json(
    {
      error: "Too many Arena requests. Try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
      scope,
      retry_after_seconds: retryAfterSeconds,
    },
    { status: 429 }
  );
  response.headers.set("Retry-After", retryAfterSeconds.toString());
  return response;
};

export const enforceArenaRateLimit = async (
  input: ArenaRateLimitInput
): Promise<NextResponse | null> => {
  const {
    request,
    userId,
    scope,
    userLimit,
    windowSeconds,
    ipLimit = Math.max(userLimit * 3, userLimit),
  } = input;

  const clientIp = readClientIpForRateLimit(request);

  let ipDecision: SharedRateLimitDecision;
  try {
    ipDecision = await consumeSharedRateLimit({
      scope: `${scope}.ip`,
      key: clientIp,
      limit: ipLimit,
      windowSeconds,
    });
  } catch {
    return NextResponse.json(
      { error: "Rate limiter unavailable. Try again shortly." },
      { status: 503 }
    );
  }

  if (!ipDecision.allowed) {
    return createRateLimitResponse(
      "ip",
      computeRetryAfterSeconds(ipDecision, windowSeconds)
    );
  }

  let userDecision: SharedRateLimitDecision;
  try {
    userDecision = await consumeSharedRateLimit({
      scope: `${scope}.user`,
      key: userId,
      limit: userLimit,
      windowSeconds,
    });
  } catch {
    return NextResponse.json(
      { error: "Rate limiter unavailable. Try again shortly." },
      { status: 503 }
    );
  }

  if (!userDecision.allowed) {
    return createRateLimitResponse(
      "user",
      computeRetryAfterSeconds(userDecision, windowSeconds)
    );
  }

  return null;
};
