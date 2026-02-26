import { NextResponse } from "next/server";
import { logAdminAction, requireAdminFromSessionCookie } from "@/lib/server/admin";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSystemSettings, upsertSystemSettings } from "@/lib/server/system-settings";

export const runtime = "nodejs";

type Body = {
  ai_requests_enabled?: unknown;
  stripe_enabled?: unknown;
  maintenance_mode?: unknown;
};

const asOptionalBoolean = (value: unknown) =>
  typeof value === "boolean" ? value : null;

const getUnknownErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; code?: unknown; details?: unknown };
    const messageText =
      typeof candidate.message === "string" && candidate.message.trim().length > 0
        ? candidate.message.trim()
        : null;
    const codeText =
      typeof candidate.code === "string" && candidate.code.trim().length > 0
        ? candidate.code.trim()
        : null;
    const detailsText =
      typeof candidate.details === "string" && candidate.details.trim().length > 0
        ? candidate.details.trim()
        : null;

    if (messageText) {
      return [codeText ? `code=${codeText}` : null, `message=${messageText}`, detailsText ? `details=${detailsText}` : null]
        .filter(Boolean)
        .join(" | ");
    }
  }

  return fallback;
};

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const settings = await getSystemSettings({ skipCache: true });
    return NextResponse.json({
      settings: {
        ai_requests_enabled: settings.aiRequestsEnabled,
        stripe_enabled: settings.stripeEnabled,
        maintenance_mode: settings.maintenanceMode,
        updated_at: settings.updatedAt,
      },
    });
  } catch (error) {
    const message = getUnknownErrorMessage(error, "Failed to load system settings.");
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
      scope: "admin.system_settings.update",
      userId: guard.userId,
      userLimit: 12,
      ipLimit: 40,
      windowSeconds: 60,
      errorMessage: "Too many system settings updates. Try again shortly.",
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

    const before = await getSystemSettings({ skipCache: true });
    const nextAiRequestsEnabled =
      asOptionalBoolean(body.ai_requests_enabled) ?? before.aiRequestsEnabled;
    const nextStripeEnabled = asOptionalBoolean(body.stripe_enabled) ?? before.stripeEnabled;
    const nextMaintenanceMode =
      asOptionalBoolean(body.maintenance_mode) ?? before.maintenanceMode;

    const updated = await upsertSystemSettings({
      aiRequestsEnabled: nextAiRequestsEnabled,
      stripeEnabled: nextStripeEnabled,
      maintenanceMode: nextMaintenanceMode,
      updatedBy: guard.userId,
    });

    await logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "update_system_settings",
      payloadBefore: {
        ai_requests_enabled: before.aiRequestsEnabled,
        stripe_enabled: before.stripeEnabled,
        maintenance_mode: before.maintenanceMode,
      },
      payloadAfter: {
        ai_requests_enabled: updated.aiRequestsEnabled,
        stripe_enabled: updated.stripeEnabled,
        maintenance_mode: updated.maintenanceMode,
      },
      metadata: {
        route: "api/admin/system-settings",
      },
      request,
    });

    return NextResponse.json({
      settings: {
        ai_requests_enabled: updated.aiRequestsEnabled,
        stripe_enabled: updated.stripeEnabled,
        maintenance_mode: updated.maintenanceMode,
        updated_at: updated.updatedAt,
      },
    });
  } catch (error) {
    const message = getUnknownErrorMessage(error, "Failed to update system settings.");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
