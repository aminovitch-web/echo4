import { NextResponse } from "next/server";
import {
  logAdminAction,
  requireAdminFromSessionCookie,
  setAdminSessionCookie,
} from "@/lib/server/admin";
import type { AdminExperienceMode } from "@/lib/server/admin-session";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";

export const runtime = "nodejs";

type Body = {
  mode?: unknown;
};

const isMode = (value: unknown): value is AdminExperienceMode =>
  value === "standard" || value === "unlimited";

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    return NextResponse.json({
      mode: guard.mode,
      can_set_unlimited: guard.role === "super_admin",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load admin mode.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request, {
      requireSuperAdmin: true,
    });
    if (!guard.ok) {
      return guard.response;
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.mode.update",
      userId: guard.userId,
      userLimit: 20,
      ipLimit: 80,
      windowSeconds: 60,
      errorMessage: "Too many admin mode updates. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: Body;
    try {
      body = (await request.json()) as Body;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    if (!isMode(body.mode)) {
      return NextResponse.json(
        { error: "Field `mode` must be `standard` or `unlimited`." },
        { status: 400 }
      );
    }

    const nextMode: AdminExperienceMode = body.mode;
    const response = NextResponse.json({
      mode: nextMode,
      can_set_unlimited: true,
    });

    setAdminSessionCookie(response, {
      userId: guard.userId,
      role: guard.role,
      mode: nextMode,
    });

    await logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "update_admin_mode",
      payloadBefore: { mode: guard.mode },
      payloadAfter: { mode: nextMode },
      metadata: {
        route: "api/admin/mode",
      },
      request,
    });

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update admin mode.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
