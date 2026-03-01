import { getSupabaseAdminClient } from "@/lib/server/supabase";

export type GameSettingType =
  | "arena_solo"
  | "arena_multiplayer_quiz"
  | "arena_multiplayer_flag";

export type GameSettingRecord = {
  game_type: GameSettingType;
  is_active: boolean;
  updated_at: string | null;
  updated_by_admin_id: string | null;
};

export type GameSettingAuditRecord = {
  id: number;
  game_type: GameSettingType;
  previous_is_active: boolean;
  new_is_active: boolean;
  updated_at: string | null;
  updated_by_admin_id: string | null;
  notes: Record<string, unknown>;
};

export class GameDisabledError extends Error {
  code: "GAME_DISABLED";
  gameType: GameSettingType;

  constructor(gameType: GameSettingType) {
    super("Game mode is currently disabled.");
    this.name = "GameDisabledError";
    this.code = "GAME_DISABLED";
    this.gameType = gameType;
  }
}

const DEFAULT_SETTINGS: GameSettingRecord[] = [
  {
    game_type: "arena_solo",
    is_active: true,
    updated_at: null,
    updated_by_admin_id: null,
  },
  {
    game_type: "arena_multiplayer_quiz",
    is_active: true,
    updated_at: null,
    updated_by_admin_id: null,
  },
  {
    game_type: "arena_multiplayer_flag",
    is_active: true,
    updated_at: null,
    updated_by_admin_id: null,
  },
];

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybe = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };
  if (maybe.code === "42P01" || maybe.code === "PGRST205") {
    return true;
  }
  const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
    .join(" ")
    .toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("could not find the table") && text.includes("schema cache"))
  );
};

const asGameType = (value: unknown): GameSettingType => {
  if (value === "arena_multiplayer_quiz") return "arena_multiplayer_quiz";
  if (value === "arena_multiplayer_flag") return "arena_multiplayer_flag";
  return "arena_solo";
};

const normalizeRecord = (value: Partial<GameSettingRecord>): GameSettingRecord => ({
  game_type: asGameType(value.game_type),
  is_active: value.is_active !== false,
  updated_at: typeof value.updated_at === "string" ? value.updated_at : null,
  updated_by_admin_id:
    typeof value.updated_by_admin_id === "string" ? value.updated_by_admin_id : null,
});

const mergeWithDefaults = (rows: GameSettingRecord[]) => {
  const byType = new Map<GameSettingType, GameSettingRecord>();
  for (const item of rows) {
    byType.set(item.game_type, item);
  }
  return DEFAULT_SETTINGS.map((defaults) => byType.get(defaults.game_type) ?? defaults);
};

export const listGameSettings = async (): Promise<GameSettingRecord[]> => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("game_settings")
    .select("game_type, is_active, updated_at, updated_by_admin_id")
    .order("game_type", { ascending: true });

  if (error) {
    if (isMissingRelationError(error)) {
      return DEFAULT_SETTINGS;
    }
    throw error;
  }

  const rows = ((data as Array<Partial<GameSettingRecord>> | null) ?? []).map(normalizeRecord);
  return mergeWithDefaults(rows);
};

export const listGameSettingsAudit = async (limit = 25): Promise<GameSettingAuditRecord[]> => {
  const adminClient = getSupabaseAdminClient();
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const { data, error } = await adminClient
    .from("game_settings_audit")
    .select(
      "id, game_type, previous_is_active, new_is_active, updated_at, updated_by_admin_id, notes"
    )
    .order("updated_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    if (isMissingRelationError(error)) {
      return [];
    }
    throw error;
  }

  return ((data as Array<Partial<GameSettingAuditRecord>> | null) ?? []).map((item) => ({
    id: typeof item.id === "number" ? item.id : 0,
    game_type: asGameType(item.game_type),
    previous_is_active: item.previous_is_active !== false,
    new_is_active: item.new_is_active !== false,
    updated_at: typeof item.updated_at === "string" ? item.updated_at : null,
    updated_by_admin_id:
      typeof item.updated_by_admin_id === "string" ? item.updated_by_admin_id : null,
    notes: item.notes && typeof item.notes === "object" ? (item.notes as Record<string, unknown>) : {},
  }));
};

export const isGameTypeActive = async (gameType: GameSettingType) => {
  const settings = await listGameSettings();
  const target = settings.find((item) => item.game_type === gameType);
  return target ? target.is_active : true;
};

export const assertGameTypeActive = async (gameType: GameSettingType) => {
  const active = await isGameTypeActive(gameType);
  if (!active) {
    throw new GameDisabledError(gameType);
  }
};

export const isGameDisabledError = (error: unknown): error is GameDisabledError =>
  error instanceof GameDisabledError;

export const updateGameSetting = async (input: {
  gameType: GameSettingType;
  isActive: boolean;
  adminUserId: string;
  notes?: Record<string, unknown>;
}) => {
  const adminClient = getSupabaseAdminClient();

  const { data: existing, error: readError } = await adminClient
    .from("game_settings")
    .select("game_type, is_active, updated_at, updated_by_admin_id")
    .eq("game_type", input.gameType)
    .maybeSingle();

  if (readError && !isMissingRelationError(readError)) {
    throw readError;
  }

  const previous = normalizeRecord(
    (existing as Partial<GameSettingRecord> | null) ?? {
      game_type: input.gameType,
      is_active: true,
      updated_at: null,
      updated_by_admin_id: null,
    }
  );

  const nowIso = new Date().toISOString();
  const { data: updated, error: upsertError } = await adminClient
    .from("game_settings")
    .upsert(
      {
        game_type: input.gameType,
        is_active: input.isActive,
        updated_at: nowIso,
        updated_by_admin_id: input.adminUserId,
      },
      { onConflict: "game_type" }
    )
    .select("game_type, is_active, updated_at, updated_by_admin_id")
    .single();

  if (upsertError) {
    throw upsertError;
  }

  const { error: auditError } = await adminClient.from("game_settings_audit").insert({
    game_type: input.gameType,
    previous_is_active: previous.is_active,
    new_is_active: input.isActive,
    updated_at: nowIso,
    updated_by_admin_id: input.adminUserId,
    notes: input.notes ?? {},
  });

  if (auditError && !isMissingRelationError(auditError)) {
    throw auditError;
  }

  return normalizeRecord((updated as Partial<GameSettingRecord> | null) ?? previous);
};
