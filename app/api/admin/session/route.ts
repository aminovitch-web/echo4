import { NextResponse } from "next/server";
import {
  clearAdminSessionCookie,
  logAdminAction,
  logSecurityEvent,
  requireAdminFromBearer,
  requireAdminFromSessionCookie,
  setAdminSessionCookie,
} from "@/lib/server/admin";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const preAuthRateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.session.login",
      ipLimit: 30,
      windowSeconds: 60,
      errorMessage: "Too many admin login attempts. Try again shortly.",
    });
    if (preAuthRateLimitResponse) {
      return preAuthRateLimitResponse;
    }

    const guard = await requireAdminFromBearer(request);
    if (!guard.ok) {
      const { user } = await getAuthenticatedUserFromRequest(request);
      void logSecurityEvent({
        eventType: "login_failed",
        userId: user?.id ?? null,
        request,
        metadata: {
          scope: "admin",
          reason: "admin_guard_failed",
        },
      });
      return guard.response;
    }

    const response = NextResponse.json({
      authenticated: true,
      role: guard.role,
      user_id: guard.userId,
      mode: "standard",
    });
    setAdminSessionCookie(response, {
      userId: guard.userId,
      role: guard.role,
      mode: "standard",
    });

    void logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "admin_login",
      metadata: {
        scope: "admin_session",
      },
      request,
    });

    void logSecurityEvent({
      eventType: "login_success",
      userId: guard.userId,
      request,
      metadata: {
        scope: "admin",
      },
    });

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to establish admin session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    return NextResponse.json({
      authenticated: true,
      role: guard.role,
      user_id: guard.userId,
      mode: guard.mode,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to validate admin session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const rateLimitResponse = await enforceApiRateLimit({
    request,
    scope: "admin.session.logout",
    ipLimit: 60,
    windowSeconds: 60,
    errorMessage: "Too many admin logout attempts. Try again shortly.",
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const guard = await requireAdminFromSessionCookie(request).catch(() => null);
  if (guard && guard.ok) {
    void logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "admin_logout",
      metadata: {
        scope: "admin_session",
      },
      request,
    });
  }

  const response = NextResponse.json({ authenticated: false });
  clearAdminSessionCookie(response);
  return response;
}
