import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { logSecurityEvent } from "@/lib/server/admin";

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

export async function POST(request: Request) {
  try {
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
