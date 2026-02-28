import { getUserActivePlan } from "@/lib/server/billing";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import type { ArenaMultiplayerGameMode } from "@/lib/server/arena";

export const ARENA_ACCESS_LIMIT_CODE = "ARENA_ACCESS_LIMIT_REACHED" as const;

type ArenaMatchCompletionSource = "solo" | "multiplayer";
type ArenaTier = "free" | "regular_plus";

export type ArenaAccessState = {
  code: typeof ARENA_ACCESS_LIMIT_CODE;
  subscription_tier: ArenaTier;
  active_plan_id: string | null;
  active_plan_name: string | null;
  free_limit: number;
  completed_matches: number;
  remaining_matches: number | null;
  unlimited_access: boolean;
  locked: boolean;
  upgrade_url: string;
};

type ArenaAccessOptions = {
  adminUnlimited?: boolean;
};

const DEFAULT_FREE_LIMIT = 1;
const DEFAULT_UPGRADE_URL = "/chat?open_subscriptions=1";
const DEFAULT_UNLIMITED_PLAN_IDS = ["regular", "power", "pro_plus"];

const parsePositiveInteger = (value: string | undefined, fallback: number) => {
  if (typeof value !== "string" || value.trim().length === 0) {
    return fallback;
  }

  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.max(1, Math.floor(parsed));
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybe = error as { code?: string; message?: string; details?: string | null; hint?: string | null };
  if (maybe.code === "42P01" || maybe.code === "PGRST205") {
    return true;
  }

  const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""].join(" ").toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("could not find the table") && text.includes("schema cache"))
  );
};

const getArenaFreeLimit = () =>
  parsePositiveInteger(process.env.ARENA_FREE_MATCH_LIMIT, DEFAULT_FREE_LIMIT);

const getArenaUpgradeUrl = () => {
  const raw = process.env.ARENA_UPGRADE_URL;
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return DEFAULT_UPGRADE_URL;
  }
  return raw.trim();
};

const getUnlimitedPlanIds = () => {
  const raw = process.env.ARENA_UNLIMITED_PLAN_IDS;
  const base = (raw ?? DEFAULT_UNLIMITED_PLAN_IDS.join(","))
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  return new Set(base.length > 0 ? base : DEFAULT_UNLIMITED_PLAN_IDS);
};

const getRecordedCompletionCount = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { count, error } = await adminClient
    .from("arena_user_match_events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if (error) {
    if (isMissingRelationError(error)) {
      return 0;
    }
    throw error;
  }

  return typeof count === "number" && Number.isFinite(count) ? count : 0;
};

const getLegacySoloCompletionCount = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { count, error } = await adminClient
    .from("arena_sessions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "completed");

  if (error) {
    if (isMissingRelationError(error)) {
      return 0;
    }
    throw error;
  }

  return typeof count === "number" && Number.isFinite(count) ? count : 0;
};

const getLegacyMultiplayerCompletionCount = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { count, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select("id", { count: "exact", head: true })
    .eq("status", "finished")
    .or(`player_one_id.eq.${userId},player_two_id.eq.${userId}`);

  if (error) {
    if (isMissingRelationError(error)) {
      return 0;
    }
    throw error;
  }

  return typeof count === "number" && Number.isFinite(count) ? count : 0;
};

const getCompletedMatchesCount = async (userId: string) => {
  const [recorded, soloLegacy, multiplayerLegacy] = await Promise.all([
    getRecordedCompletionCount(userId),
    getLegacySoloCompletionCount(userId),
    getLegacyMultiplayerCompletionCount(userId),
  ]);

  return Math.max(recorded, soloLegacy + multiplayerLegacy);
};

const isRegularOrAbovePlan = (planId: string | null | undefined) => {
  if (typeof planId !== "string" || planId.trim().length === 0) {
    return false;
  }

  const allowed = getUnlimitedPlanIds();
  return allowed.has(planId.trim().toLowerCase());
};

export const getArenaAccessState = async (userId: string): Promise<ArenaAccessState> => {
  return getArenaAccessStateWithOptions(userId, {});
};

const getArenaAccessStateWithOptions = async (
  userId: string,
  options: ArenaAccessOptions
): Promise<ArenaAccessState> => {
  if (options.adminUnlimited) {
    return {
      code: ARENA_ACCESS_LIMIT_CODE,
      subscription_tier: "regular_plus",
      active_plan_id: "super_admin_unlimited",
      active_plan_name: "Super Admin Unlimited",
      free_limit: getArenaFreeLimit(),
      completed_matches: 0,
      remaining_matches: null,
      unlimited_access: true,
      locked: false,
      upgrade_url: getArenaUpgradeUrl(),
    };
  }

  const [activePlan, completedMatches] = await Promise.all([
    getUserActivePlan(userId),
    getCompletedMatchesCount(userId),
  ]);

  const unlimitedAccess = isRegularOrAbovePlan(activePlan?.planId);
  const freeLimit = getArenaFreeLimit();
  const locked = !unlimitedAccess && completedMatches >= freeLimit;

  return {
    code: ARENA_ACCESS_LIMIT_CODE,
    subscription_tier: unlimitedAccess ? "regular_plus" : "free",
    active_plan_id: activePlan?.planId ?? null,
    active_plan_name: activePlan?.displayName ?? null,
    free_limit: freeLimit,
    completed_matches: completedMatches,
    remaining_matches: unlimitedAccess ? null : Math.max(0, freeLimit - completedMatches),
    unlimited_access: unlimitedAccess,
    locked,
    upgrade_url: getArenaUpgradeUrl(),
  };
};

export class ArenaAccessLimitError extends Error {
  code: typeof ARENA_ACCESS_LIMIT_CODE;
  access: ArenaAccessState;

  constructor(access: ArenaAccessState) {
    super("Unlock Unlimited Arena Battles");
    this.name = "ArenaAccessLimitError";
    this.code = ARENA_ACCESS_LIMIT_CODE;
    this.access = access;
  }
}

export const isArenaAccessLimitError = (error: unknown): error is ArenaAccessLimitError =>
  error instanceof ArenaAccessLimitError;

export const getArenaAccessStateWithOverride = async (
  userId: string,
  options?: ArenaAccessOptions
) => getArenaAccessStateWithOptions(userId, options ?? {});

export const assertArenaAccess = async (
  userId: string,
  options?: ArenaAccessOptions
) => {
  const access = await getArenaAccessStateWithOptions(userId, options ?? {});
  if (access.locked) {
    throw new ArenaAccessLimitError(access);
  }
  return access;
};

export const recordArenaMatchCompletion = async (input: {
  userId: string;
  matchKey: string;
  source: ArenaMatchCompletionSource;
  matchType: ArenaMultiplayerGameMode;
}) => {
  const matchKey = input.matchKey.trim();
  if (matchKey.length === 0) {
    return;
  }

  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient.from("arena_user_match_events").upsert(
    {
      user_id: input.userId,
      match_key: matchKey,
      source: input.source,
      match_type: input.matchType,
    },
    {
      onConflict: "user_id,match_key",
      ignoreDuplicates: true,
    }
  );

  if (error) {
    if (isMissingRelationError(error)) {
      return;
    }
    throw error;
  }
};
