import { NextResponse } from "next/server";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { logAdminAction, requireAdminFromSessionCookie } from "@/lib/server/admin";
import {
  listGameSettings,
  listGameSettingsAudit,
  updateGameSetting,
  type GameSettingType,
} from "@/lib/server/game-settings";

export const runtime = "nodejs";

type UpdateBody = {
  game_type?: unknown;
  is_active?: unknown;
};

const GAME_TYPES: GameSettingType[] = [
  "arena_solo",
  "arena_multiplayer_quiz",
  "arena_multiplayer_flag",
];

const isGameType = (value: unknown): value is GameSettingType =>
  typeof value === "string" && GAME_TYPES.includes(value as GameSettingType);

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
};

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const [settings, audit] = await Promise.all([
      listGameSettings(),
      listGameSettingsAudit(40),
    ]);

    return NextResponse.json({
      settings,
      audit_history: audit,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load game settings.") },
      { status: 500 }
    );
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
      scope: "admin.game_settings.update",
      userId: guard.userId,
      userLimit: 20,
      ipLimit: 60,
      windowSeconds: 60,
      errorMessage: "Too many game settings updates. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: UpdateBody;
    try {
      body = (await request.json()) as UpdateBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    if (!isGameType(body.game_type)) {
      return NextResponse.json(
        { error: "Field `game_type` is invalid." },
        { status: 400 }
      );
    }

    if (typeof body.is_active !== "boolean") {
      return NextResponse.json(
        { error: "Field `is_active` must be boolean." },
        { status: 400 }
      );
    }

    const previousSettings = await listGameSettings();
    const previous = previousSettings.find((item) => item.game_type === body.game_type) ?? null;

    const updated = await updateGameSetting({
      gameType: body.game_type,
      isActive: body.is_active,
      adminUserId: guard.userId,
      notes: {
        route: "api/admin/game-settings",
      },
    });

    await logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "update_game_setting",
      payloadBefore: previous
        ? {
            game_type: previous.game_type,
            is_active: previous.is_active,
            updated_at: previous.updated_at,
            updated_by_admin_id: previous.updated_by_admin_id,
          }
        : null,
      payloadAfter: {
        game_type: updated.game_type,
        is_active: updated.is_active,
        updated_at: updated.updated_at,
        updated_by_admin_id: updated.updated_by_admin_id,
      },
      metadata: {
        route: "api/admin/game-settings",
      },
      request,
    });

    return NextResponse.json({ setting: updated });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to update game setting.") },
      { status: 500 }
    );
  }
}

