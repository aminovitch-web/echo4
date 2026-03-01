import {
  listGameSettings,
  listGameSettingsAudit,
  type GameSettingAuditRecord,
  type GameSettingRecord,
} from "@/lib/server/game-settings";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_SUBS = new Set(["active", "trialing", "past_due"]);

type SubscriptionRow = {
  user_id: string | null;
  plan_id: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  subscription_plans:
    | {
        id: string | null;
        display_name: string | null;
        price_cents: number | null;
      }
    | Array<{
        id: string | null;
        display_name: string | null;
        price_cents: number | null;
      }>
    | null;
};

type InvoiceRow = {
  user_id: string | null;
  amount_paid_cents: number | null;
  created_at: string | null;
  status: string | null;
};

type ArenaSessionRow = {
  id: string;
  user_id: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  score_user: number | null;
  score_echo: number | null;
  avg_time_ms: number | null;
  total_questions: number | null;
  match_type: string | null;
};

type ArenaRoomRow = {
  id: string;
  game_mode: string | null;
  status: string | null;
  player_one_id: string | null;
  player_two_id: string | null;
  player_one_pseudo: string | null;
  player_two_pseudo: string | null;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  match_start_time: string | null;
  match_end_time: string | null;
  queue_duration_seconds: number | null;
  was_abandoned: boolean | null;
  score_player_one: number | null;
  score_player_two: number | null;
};

type MatchEventRow = {
  user_id: string | null;
  created_at: string | null;
};

type UsageLogRow = {
  user_id: string | null;
  context_type: "chat" | "arena" | null;
  route: string | null;
  tokens_used: number | null;
  cost_estimate: number | null;
  created_at: string | null;
};

type AiMetricRow = {
  user_id: string | null;
  route: string | null;
  estimated_total_tokens: number | null;
  estimated_cost_usd: number | null;
  success: boolean | null;
  created_at: string | null;
};

type ApiLogRow = {
  endpoint: string | null;
  response_time_ms: number | null;
  status_code: number | null;
  created_at: string | null;
};

type ArenaAnswerRow = {
  timed_out: boolean | null;
  created_at: string | null;
};

type ArenaStatRow = {
  user_id: string | null;
  total_matches: number | null;
  wins: number | null;
  elo_points: number | null;
  created_at: string | null;
};

type ProfileRow = {
  id: string | null;
};

type AuthUserLite = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  raw_user_meta_data?: Record<string, unknown> | null;
};

type NormalizedMatch = {
  id: string;
  source: "solo" | "multiplayer";
  game_type: "quiz" | "flag";
  created_at_ms: number;
  finished_at_ms: number | null;
  started_at_ms: number | null;
  duration_seconds: number | null;
  score_diff: number;
  players: string[];
  was_abandoned: boolean;
  queue_duration_seconds: number | null;
  status: string;
};

const toIsoDate = (value: Date) => value.toISOString().slice(0, 10);
const currency = (cents: number) => Number((cents / 100).toFixed(2));
const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const parseTs = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const startOfUtcDay = (value: Date) => {
  const copy = new Date(value);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
};

const startOfUtcWeek = (value: Date) => {
  const start = startOfUtcDay(value);
  const day = start.getUTCDay();
  start.setUTCDate(start.getUTCDate() - ((day + 6) % 7));
  return start;
};

const avg = (values: number[]) =>
  values.length > 0
    ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2))
    : 0;

const pct = (num: number, den: number) =>
  den > 0 ? Number(((num / den) * 100).toFixed(2)) : 0;

const pctChange = (current: number, previous: number) => {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(2));
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const maybe = error as { code?: string; message?: string; details?: string | null; hint?: string | null };
  if (maybe.code === "42P01" || maybe.code === "PGRST205") return true;
  const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""].join(" ").toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("could not find the table") && text.includes("schema cache"))
  );
};

const normalizeMode = (value: string | null | undefined): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const classifyPlan = (value: string | null | undefined): "free" | "regular" | "premium" => {
  const plan = (value ?? "").trim().toLowerCase();
  if (plan === "regular") return "regular";
  if (plan === "power" || plan === "pro_plus" || plan === "premium") return "premium";
  return "free";
};

const extractPlan = (relation: SubscriptionRow["subscription_plans"]) => {
  if (!relation) return null;
  return Array.isArray(relation) ? relation[0] ?? null : relation;
};

const buildPercentiles = (values: number[]) => {
  if (values.length === 0) {
    return [
      { percentile: "P25", win_rate_pct: 0 },
      { percentile: "P50", win_rate_pct: 0 },
      { percentile: "P75", win_rate_pct: 0 },
      { percentile: "P90", win_rate_pct: 0 },
    ];
  }
  const sorted = [...values].sort((a, b) => a - b);
  const at = (ratio: number) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * ratio)));
    return Number(sorted[idx]?.toFixed(2) ?? 0);
  };
  return [
    { percentile: "P25", win_rate_pct: at(0.25) },
    { percentile: "P50", win_rate_pct: at(0.5) },
    { percentile: "P75", win_rate_pct: at(0.75) },
    { percentile: "P90", win_rate_pct: at(0.9) },
  ];
};

const parseCsvSet = (value: string | undefined) =>
  new Set(
    (value ?? "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0)
  );

const isTruthyFlag = (value: unknown) => {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  }
  return false;
};

const isLikelyTestUser = (user: AuthUserLite) => {
  const email = (user.email ?? "").toLowerCase();
  const localPart = email.split("@")[0] ?? "";
  const localPartPatterns = [
    /^e2e[-_.+]/,
    /[-_.+]e2e([-.+]|$)/,
    /^test[-_.+]/,
    /[-_.+]test([-.+]|$)/,
    /^qa[-_.+]/,
    /[-_.+]qa([-.+]|$)/,
    /playwright/,
    /cypress/,
  ];
  if (
    localPartPatterns.some((pattern) => pattern.test(localPart))
  ) {
    return true;
  }
  if (email.endsWith("@example.com") || email.endsWith("@mailinator.com")) {
    return true;
  }

  const metadata = user.user_metadata ?? user.raw_user_meta_data ?? {};
  const flags = [
    "e2e",
    "is_e2e",
    "isE2E",
    "test",
    "is_test",
    "isTest",
    "qa_seed",
    "qaSeed",
  ];
  return flags.some((flag) => isTruthyFlag((metadata as Record<string, unknown>)[flag]));
};

const listAllAuthUsers = async (adminClient: ReturnType<typeof getSupabaseAdminClient>) => {
  const users: AuthUserLite[] = [];
  const perPage = 200;
  let page = 1;
  let total: number | null = null;

  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw error;
    }
    const batch = (data?.users as AuthUserLite[] | null) ?? [];
    users.push(...batch);
    total = typeof data?.total === "number" ? data.total : total;

    if (batch.length < perPage) break;
    if (typeof total === "number" && users.length >= total) break;
    page += 1;
  }

  return users;
};

export const getAdminProductIntelligence = async (input?: { page?: number; perPage?: number }) => {
  const adminClient = getSupabaseAdminClient();
  const now = new Date();
  const nowMs = now.getTime();

  const todayStart = startOfUtcDay(now);
  const yesterdayStart = new Date(todayStart.getTime() - DAY_MS);
  const tomorrowStart = new Date(todayStart.getTime() + DAY_MS);
  const weekStart = startOfUtcWeek(now);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY_MS);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const last14Start = new Date(todayStart.getTime() - 13 * DAY_MS);
  const last24hStart = new Date(nowMs - DAY_MS);
  const last30StartIso = new Date(nowMs - 30 * DAY_MS).toISOString();
  const last90StartIso = new Date(nowMs - 90 * DAY_MS).toISOString();

  const page = Math.max(1, input?.page ?? 1);
  const perPage = Math.min(50, Math.max(5, input?.perPage ?? 12));
  const rangeFrom = (page - 1) * perPage;
  const rangeTo = rangeFrom + perPage - 1;

  const [
    subscriptionsRes,
    invoicesRes,
    sessionsRes,
    roomsRes,
    eventsRes,
    usageRes,
    aiMetricRes,
    apiLogRes,
    answersRes,
    arenaStatsRes,
    profileRes,
    feedRes,
    settings,
    audit,
  ] = await Promise.all([
    adminClient
      .from("user_subscriptions")
      .select("user_id, plan_id, status, created_at, updated_at, stripe_customer_id, subscription_plans(id, display_name, price_cents)"),
    adminClient
      .from("billing_invoices")
      .select("user_id, amount_paid_cents, created_at, status")
      .order("created_at", { ascending: true }),
    adminClient
      .from("arena_sessions")
      .select("id, user_id, status, created_at, updated_at, score_user, score_echo, avg_time_ms, total_questions, match_type")
      .gte("created_at", last90StartIso),
    adminClient
      .from("arena_multiplayer_rooms")
      .select("id, game_mode, status, player_one_id, player_two_id, player_one_pseudo, player_two_pseudo, created_at, updated_at, started_at, finished_at, match_start_time, match_end_time, queue_duration_seconds, was_abandoned, score_player_one, score_player_two")
      .gte("created_at", last90StartIso),
    adminClient.from("arena_user_match_events").select("user_id, created_at"),
    adminClient
      .from("ai_usage_logs")
      .select("user_id, context_type, route, tokens_used, cost_estimate, created_at")
      .gte("created_at", last30StartIso),
    adminClient
      .from("ai_request_metrics")
      .select("user_id, route, estimated_total_tokens, estimated_cost_usd, success, created_at")
      .gte("created_at", last30StartIso),
    adminClient.from("api_logs").select("endpoint, response_time_ms, status_code, created_at").gte("created_at", last30StartIso),
    adminClient.from("arena_multiplayer_answers").select("timed_out, created_at").gte("created_at", last30StartIso),
    adminClient.from("arena_stats").select("user_id, total_matches, wins, elo_points, created_at"),
    adminClient.from("profiles").select("id"),
    adminClient
      .from("arena_multiplayer_rooms")
      .select("id, game_mode, status, player_one_id, player_two_id, player_one_pseudo, player_two_pseudo, created_at, updated_at, started_at, finished_at, match_start_time, match_end_time, queue_duration_seconds, was_abandoned, score_player_one, score_player_two", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(rangeFrom, rangeTo),
    listGameSettings(),
    listGameSettingsAudit(30),
  ]);

  const throwIfHardError = (error: unknown) => {
    if (!error) return;
    if (isMissingRelationError(error)) return;
    throw error;
  };

  throwIfHardError(subscriptionsRes.error);
  throwIfHardError(invoicesRes.error);
  throwIfHardError(sessionsRes.error);
  throwIfHardError(roomsRes.error);
  throwIfHardError(eventsRes.error);
  throwIfHardError(usageRes.error);
  throwIfHardError(aiMetricRes.error);
  throwIfHardError(apiLogRes.error);
  throwIfHardError(answersRes.error);
  throwIfHardError(arenaStatsRes.error);
  throwIfHardError(profileRes.error);
  throwIfHardError(feedRes.error);

  const subscriptionsRaw = (subscriptionsRes.data as SubscriptionRow[] | null) ?? [];
  const invoicesRaw = (invoicesRes.data as InvoiceRow[] | null) ?? [];
  const sessionsRaw = (sessionsRes.data as ArenaSessionRow[] | null) ?? [];
  const roomsRaw = (roomsRes.data as ArenaRoomRow[] | null) ?? [];
  const eventsRaw = (eventsRes.data as MatchEventRow[] | null) ?? [];
  const usageLogsRaw = (usageRes.data as UsageLogRow[] | null) ?? [];
  const aiMetricsRaw = (aiMetricRes.data as AiMetricRow[] | null) ?? [];
  const apiLogs = (apiLogRes.data as ApiLogRow[] | null) ?? [];
  const answers = (answersRes.data as ArenaAnswerRow[] | null) ?? [];
  const arenaStatsRaw = (arenaStatsRes.data as ArenaStatRow[] | null) ?? [];
  const profilesRaw = (profileRes.data as ProfileRow[] | null) ?? [];
  const feedRowsRaw = (feedRes.data as ArenaRoomRow[] | null) ?? [];

  const authUsers = await listAllAuthUsers(adminClient);
  const excludedUserIds = parseCsvSet(
    process.env.ADMIN_ANALYTICS_EXCLUDED_USER_IDS ??
      process.env.ANALYTICS_EXCLUDED_USER_IDS
  );
  for (const user of authUsers) {
    if (excludedUserIds.has(user.id.toLowerCase()) || isLikelyTestUser(user)) {
      excludedUserIds.add(user.id.toLowerCase());
    }
  }

  const isExcludedUser = (userId: string | null | undefined) =>
    typeof userId === "string" && excludedUserIds.has(userId.toLowerCase());
  const hasExcludedPlayer = (row: ArenaRoomRow) =>
    isExcludedUser(row.player_one_id) || isExcludedUser(row.player_two_id);

  const subscriptions = subscriptionsRaw.filter((row) => !isExcludedUser(row.user_id));
  const invoices = invoicesRaw.filter((row) => !isExcludedUser(row.user_id));
  const sessions = sessionsRaw.filter((row) => !isExcludedUser(row.user_id));
  const rooms = roomsRaw.filter((row) => !hasExcludedPlayer(row));
  const events = eventsRaw.filter((row) => !isExcludedUser(row.user_id));
  const usageLogs = usageLogsRaw.filter((row) => !isExcludedUser(row.user_id));
  const aiMetrics = aiMetricsRaw.filter((row) => !isExcludedUser(row.user_id));
  const arenaStats = arenaStatsRaw.filter((row) => !isExcludedUser(row.user_id));
  const profiles = profilesRaw.filter((row) => !isExcludedUser(row.id));
  const feedRows = feedRowsRaw.filter((row) => !hasExcludedPlayer(row));

  const normalizedMatches: NormalizedMatch[] = [];
  const finishedMatches: NormalizedMatch[] = [];

  for (const row of sessions) {
    const createdAt = parseTs(row.created_at) ?? parseTs(row.updated_at) ?? 0;
    if (createdAt <= 0) continue;
    const updatedAt = parseTs(row.updated_at);
    const avgMs = toNumber(row.avg_time_ms);
    const questions = toNumber(row.total_questions);
    const duration = avgMs > 0 && questions > 0 ? Math.round((avgMs * questions) / 1000) : null;
    const match: NormalizedMatch = {
      id: row.id,
      source: "solo",
      game_type: normalizeMode(row.match_type),
      created_at_ms: createdAt,
      finished_at_ms: updatedAt,
      started_at_ms: createdAt,
      duration_seconds: duration,
      score_diff: Math.abs(toNumber(row.score_user) - toNumber(row.score_echo)),
      players: row.user_id ? [row.user_id] : [],
      was_abandoned: false,
      queue_duration_seconds: null,
      status: (row.status ?? "config").toLowerCase(),
    };
    normalizedMatches.push(match);
    if (match.status === "completed") finishedMatches.push(match);
  }

  for (const row of rooms) {
    const createdAt = parseTs(row.created_at) ?? parseTs(row.updated_at) ?? 0;
    if (createdAt <= 0) continue;
    const startedAt = parseTs(row.match_start_time) ?? parseTs(row.started_at);
    const finishedAt = parseTs(row.match_end_time) ?? parseTs(row.finished_at);
    const duration = startedAt !== null && finishedAt !== null ? Math.max(0, Math.round((finishedAt - startedAt) / 1000)) : null;
    const status = (row.status ?? "waiting").toLowerCase();
    const match: NormalizedMatch = {
      id: row.id,
      source: "multiplayer",
      game_type: normalizeMode(row.game_mode),
      created_at_ms: createdAt,
      finished_at_ms: finishedAt,
      started_at_ms: startedAt,
      duration_seconds: duration,
      score_diff: Math.abs(toNumber(row.score_player_one) - toNumber(row.score_player_two)),
      players: [row.player_one_id, row.player_two_id].filter((value): value is string => !!value),
      was_abandoned: Boolean(row.was_abandoned) || status === "abandoned",
      queue_duration_seconds: toNumber(row.queue_duration_seconds),
      status,
    };
    normalizedMatches.push(match);
    if (status === "finished") finishedMatches.push(match);
  }

  const inRange = (ts: number, start: number, end: number) => ts >= start && ts < end;
  const countFinished = (start: number, end: number) =>
    finishedMatches.filter((match) => inRange(match.finished_at_ms ?? match.created_at_ms, start, end)).length;

  const gamesToday = countFinished(todayStart.getTime(), tomorrowStart.getTime());
  const gamesYesterday = countFinished(yesterdayStart.getTime(), todayStart.getTime());
  const gamesWeek = countFinished(weekStart.getTime(), tomorrowStart.getTime());
  const gamesLastWeek = countFinished(lastWeekStart.getTime(), weekStart.getTime());
  const gamesMonth = countFinished(monthStart.getTime(), tomorrowStart.getTime());

  const playersToday = new Set<string>();
  for (const match of finishedMatches) {
    const pivot = match.finished_at_ms ?? match.created_at_ms;
    if (!inRange(pivot, todayStart.getTime(), tomorrowStart.getTime())) continue;
    for (const player of match.players) playersToday.add(player);
  }

  const retentionDaysByUser = new Map<string, Set<string>>();
  const retentionCountByUser = new Map<string, number>();
  for (const row of events) {
    if (!row.user_id) continue;
    const createdAt = parseTs(row.created_at);
    if (createdAt === null) continue;
    const key = toIsoDate(new Date(createdAt));
    if (!retentionDaysByUser.has(row.user_id)) retentionDaysByUser.set(row.user_id, new Set());
    retentionDaysByUser.get(row.user_id)?.add(key);
    retentionCountByUser.set(row.user_id, (retentionCountByUser.get(row.user_id) ?? 0) + 1);
  }

  let d1Eligible = 0;
  let d1Returned = 0;
  let d7Eligible = 0;
  let d7Returned = 0;
  const cohort = new Map<string, { users: number; retained: number }>();

  for (const [userId, daySet] of retentionDaysByUser.entries()) {
    const days = [...daySet].sort((a, b) => a.localeCompare(b));
    const first = days[0];
    if (!first) continue;
    const firstMs = Date.parse(`${first}T00:00:00.000Z`);
    const day1 = toIsoDate(new Date(firstMs + DAY_MS));
    const day7 = toIsoDate(new Date(firstMs + 7 * DAY_MS));

    if (firstMs <= yesterdayStart.getTime()) {
      d1Eligible += 1;
      if (daySet.has(day1)) d1Returned += 1;
    }
    if (firstMs <= todayStart.getTime() - 7 * DAY_MS) {
      d7Eligible += 1;
      if (daySet.has(day7)) d7Returned += 1;
    }
    if (firstMs >= last14Start.getTime()) {
      const current = cohort.get(first) ?? { users: 0, retained: 0 };
      current.users += 1;
      if (daySet.has(day1)) current.retained += 1;
      cohort.set(first, current);
    }

    retentionCountByUser.set(userId, retentionCountByUser.get(userId) ?? 0);
  }

  const cohortSeries = Array.from({ length: 14 }).map((_, idx) => {
    const date = toIsoDate(new Date(last14Start.getTime() + idx * DAY_MS));
    const row = cohort.get(date) ?? { users: 0, retained: 0 };
    return { date, cohort_users: row.users, d1_retention_pct: pct(row.retained, row.users) };
  });

  const usage = usageLogs.length > 0
    ? usageLogs
        .map((row) => ({
          user_id: row.user_id,
          context_type: row.context_type === "arena" ? "arena" : "chat",
          tokens_used: toNumber(row.tokens_used),
          cost_estimate: toNumber(row.cost_estimate),
          created_at_ms: parseTs(row.created_at) ?? 0,
        }))
        .filter((row) => row.created_at_ms > 0)
    : aiMetrics
        .map((row) => ({
          user_id: row.user_id,
          context_type: (row.route ?? "").toLowerCase().includes("/arena") ? "arena" : "chat",
          tokens_used: toNumber(row.estimated_total_tokens),
          cost_estimate: toNumber(row.estimated_cost_usd),
          created_at_ms: parseTs(row.created_at) ?? 0,
        }))
        .filter((row) => row.created_at_ms > 0);

  const usageToday = usage.filter((row) => row.created_at_ms >= todayStart.getTime());
  const usageWeek = usage.filter((row) => row.created_at_ms >= weekStart.getTime());

  const tokenByUser = new Map<string, number>();
  const costSplitToday = { chat: 0, arena: 0 };
  const costSplitWeek = { chat: 0, arena: 0 };
  for (const row of usage) {
    const contextType = row.context_type === "arena" ? "arena" : "chat";
    if (row.user_id) tokenByUser.set(row.user_id, (tokenByUser.get(row.user_id) ?? 0) + row.tokens_used);
    if (row.created_at_ms >= todayStart.getTime()) costSplitToday[contextType] += row.cost_estimate;
    if (row.created_at_ms >= weekStart.getTime()) costSplitWeek[contextType] += row.cost_estimate;
  }

  const topTokens = [...tokenByUser.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([user_id, tokens_used]) => ({ user_id, tokens_used }));

  const latestSubByUser = new Map<string, SubscriptionRow>();
  for (const sub of subscriptions) {
    if (!sub.user_id) continue;
    const existing = latestSubByUser.get(sub.user_id);
    const existingTs = parseTs(existing?.updated_at ?? existing?.created_at) ?? 0;
    const nextTs = parseTs(sub.updated_at ?? sub.created_at) ?? 0;
    if (!existing || nextTs > existingTs) latestSubByUser.set(sub.user_id, sub);
  }

  const allUsers = new Set<string>();
  for (const profile of profiles) if (profile.id) allUsers.add(profile.id);
  for (const userId of latestSubByUser.keys()) allUsers.add(userId);
  for (const userId of retentionCountByUser.keys()) allUsers.add(userId);

  let freeUsers = 0;
  let regularUsers = 0;
  let premiumUsers = 0;
  let freeBlocked = 0;
  let upgradedAfterBlocked = 0;
  let blockedCandidates = 0;

  for (const userId of allUsers) {
    const sub = latestSubByUser.get(userId);
    const planClass = ACTIVE_SUBS.has((sub?.status ?? "").toLowerCase())
      ? classifyPlan(sub?.plan_id)
      : "free";

    if (planClass === "free") freeUsers += 1;
    if (planClass === "regular") regularUsers += 1;
    if (planClass === "premium") premiumUsers += 1;

    const matches = retentionCountByUser.get(userId) ?? 0;
    if (matches >= 1) {
      blockedCandidates += 1;
      if (planClass === "free") freeBlocked += 1;
      else upgradedAfterBlocked += 1;
    }
  }

  const waitingRooms = rooms.filter((row) => (row.status ?? "").toLowerCase() === "waiting");
  const startedRooms = rooms.filter((row) => (parseTs(row.match_start_time) ?? parseTs(row.started_at)) !== null);
  const cancelledRooms = rooms.filter((row) => {
    const status = (row.status ?? "").toLowerCase();
    const started = parseTs(row.match_start_time) ?? parseTs(row.started_at);
    return status === "waiting" || (status === "abandoned" && started === null);
  });

  const queueTimes = startedRooms.map((row) => toNumber(row.queue_duration_seconds)).filter((row) => row > 0);
  const abandonedStarted = startedRooms.filter((row) => Boolean(row.was_abandoned) || (row.status ?? "").toLowerCase() === "abandoned").length;
  const timeoutCount = answers.filter((row) => row.timed_out === true).length;

  const finishedDiffs = rooms
    .filter((row) => (row.status ?? "").toLowerCase() === "finished")
    .map((row) => Math.abs(toNumber(row.score_player_one) - toNumber(row.score_player_two)));

  const histogram = [
    { bucket: "0", count: 0 },
    { bucket: "1", count: 0 },
    { bucket: "2", count: 0 },
    { bucket: "3-4", count: 0 },
    { bucket: "5+", count: 0 },
  ];
  for (const diff of finishedDiffs) {
    if (diff === 0) histogram[0]!.count += 1;
    else if (diff === 1) histogram[1]!.count += 1;
    else if (diff === 2) histogram[2]!.count += 1;
    else if (diff <= 4) histogram[3]!.count += 1;
    else histogram[4]!.count += 1;
  }

  const winRates = arenaStats
    .filter((row) => toNumber(row.total_matches) > 0)
    .map((row) => pct(toNumber(row.wins), toNumber(row.total_matches)));

  const progressionSpeed = avg(
    arenaStats
      .map((row) => {
        const createdAt = parseTs(row.created_at);
        if (createdAt === null) return 0;
        const weeks = Math.max(1 / 7, (nowMs - createdAt) / (7 * DAY_MS));
        return Math.max(0, (toNumber(row.elo_points) - 1000) / weeks);
      })
      .filter((value) => Number.isFinite(value))
  );

  const api24h = apiLogs.filter((row) => {
    const ts = parseTs(row.created_at);
    return ts !== null && ts >= last24hStart.getTime();
  });

  const gptLatencies = api24h
    .filter((row) => (row.endpoint ?? "").toLowerCase().includes("/api/chat"))
    .map((row) => toNumber(row.response_time_ms))
    .filter((row) => row > 0);

  const arenaLatencies = api24h
    .filter((row) => (row.endpoint ?? "").toLowerCase().includes("/api/arena"))
    .map((row) => toNumber(row.response_time_ms))
    .filter((row) => row > 0);

  const ai24h = aiMetrics.filter((row) => {
    const ts = parseTs(row.created_at);
    return ts !== null && ts >= last24hStart.getTime();
  });

  const apiErrors24h = api24h.filter((row) => toNumber(row.status_code) >= 500).length;
  const aiErrors24h = ai24h.filter((row) => row.success === false).length;
  const timeout24h = api24h.filter((row) => [408, 504, 522, 524].includes(toNumber(row.status_code))).length;
  const failedMatches24h = rooms.filter((row) => {
    const createdAt = parseTs(row.created_at);
    if (createdAt === null || createdAt < last24hStart.getTime()) return false;
    const started = parseTs(row.match_start_time) ?? parseTs(row.started_at);
    return (row.status ?? "").toLowerCase() === "abandoned" && started === null;
  }).length;

  const revenueMap = new Map<string, number>();
  const growthMap = new Map<string, number>();
  for (let offset = 89; offset >= 0; offset -= 1) {
    const day = toIsoDate(new Date(nowMs - offset * DAY_MS));
    revenueMap.set(day, 0);
    growthMap.set(day, 0);
  }

  for (const row of invoices) {
    const ts = parseTs(row.created_at);
    if (ts === null) continue;
    const day = toIsoDate(new Date(ts));
    if (!revenueMap.has(day)) continue;
    revenueMap.set(day, (revenueMap.get(day) ?? 0) + Math.max(0, toNumber(row.amount_paid_cents)));
  }

  for (const row of subscriptions) {
    const ts = parseTs(row.created_at);
    if (ts === null) continue;
    const day = toIsoDate(new Date(ts));
    if (!growthMap.has(day)) continue;
    growthMap.set(day, (growthMap.get(day) ?? 0) + 1);
  }

  const activeSubs = subscriptions.filter((row) => ACTIVE_SUBS.has((row.status ?? "").toLowerCase()));
  const mrrCents = activeSubs.reduce((sum, row) => sum + toNumber(extractPlan(row.subscription_plans)?.price_cents), 0);
  const totalRevenueCents = invoices.reduce((sum, row) => sum + Math.max(0, toNumber(row.amount_paid_cents)), 0);

  const feed = feedRows.map((row) => ({
    id: row.id,
    game_type: normalizeMode(row.game_mode),
    status: row.status ?? "waiting",
    created_at: row.created_at,
    started_at: row.match_start_time ?? row.started_at,
    finished_at: row.match_end_time ?? row.finished_at,
    queue_duration_seconds: toNumber(row.queue_duration_seconds),
    was_abandoned: Boolean(row.was_abandoned) || (row.status ?? "").toLowerCase() === "abandoned",
    score_difference: Math.abs(toNumber(row.score_player_one) - toNumber(row.score_player_two)),
    players: [
      { role: "player_one", user_id: row.player_one_id, pseudo: row.player_one_pseudo },
      { role: "player_two", user_id: row.player_two_id, pseudo: row.player_two_pseudo },
    ],
  }));

  return {
    generated_at: new Date().toISOString(),
    widgets: {
      mrr: currency(mrrCents),
      total_revenue: currency(totalRevenueCents),
      active_subscribers: activeSubs.length,
      new_subscriptions_30d: subscriptions.filter((row) => {
        const ts = parseTs(row.created_at);
        return ts !== null && ts >= nowMs - 30 * DAY_MS;
      }).length,
      cancellations_30d: subscriptions.filter((row) => {
        if ((row.status ?? "").toLowerCase() !== "canceled") return false;
        const ts = parseTs(row.updated_at);
        return ts !== null && ts >= nowMs - 30 * DAY_MS;
      }).length,
      churn_rate_percent: activeSubs.length > 0
        ? Number(
            (
              (subscriptions.filter((row) => (row.status ?? "").toLowerCase() === "canceled").length / activeSubs.length) *
              100
            ).toFixed(2)
          )
        : 0,
    },
    global_overview: {
      total_games_today: gamesToday,
      total_games_week: gamesWeek,
      total_games_month: gamesMonth,
      active_players_today: playersToday.size,
      avg_match_duration_seconds: avg(finishedMatches.map((row) => row.duration_seconds ?? 0).filter((row) => row > 0)),
      avg_score_difference: avg(finishedMatches.map((row) => row.score_diff)),
      trends: {
        today_vs_yesterday_pct: pctChange(gamesToday, gamesYesterday),
        week_vs_last_week_pct: pctChange(gamesWeek, gamesLastWeek),
      },
      comparisons: {
        today: gamesToday,
        yesterday: gamesYesterday,
        this_week: gamesWeek,
        last_week: gamesLastWeek,
      },
    },
    retention_metrics: {
      d1_retention_pct: pct(d1Returned, d1Eligible),
      d7_retention_pct: pct(d7Returned, d7Eligible),
      avg_matches_per_user: avg([...retentionCountByUser.values()]),
      avg_arena_sessions_per_user: retentionDaysByUser.size > 0 ? Number((sessions.length / retentionDaysByUser.size).toFixed(2)) : 0,
      users_more_than_3_matches_pct: pct([...retentionCountByUser.values()].filter((count) => count > 3).length, retentionCountByUser.size),
      users_single_match_never_returned_pct: pct([...retentionCountByUser.values()].filter((count) => count === 1).length, retentionCountByUser.size),
      cohort_retention_14d: cohortSeries,
    },
    economics: {
      total_gpt_cost_today_usd: Number(usageToday.reduce((sum, row) => sum + row.cost_estimate, 0).toFixed(6)),
      total_gpt_cost_week_usd: Number(usageWeek.reduce((sum, row) => sum + row.cost_estimate, 0).toFixed(6)),
      avg_cost_per_match_usd: gamesWeek > 0 ? Number((usageWeek.reduce((sum, row) => sum + row.cost_estimate, 0) / gamesWeek).toFixed(6)) : 0,
      avg_cost_per_user_usd: (() => {
        const users = new Set(usageWeek.map((row) => row.user_id).filter((id): id is string => !!id));
        return users.size > 0
          ? Number((usageWeek.reduce((sum, row) => sum + row.cost_estimate, 0) / users.size).toFixed(6))
          : 0;
      })(),
      cost_split: {
        today: {
          chat_usd: Number(costSplitToday.chat.toFixed(6)),
          arena_usd: Number(costSplitToday.arena.toFixed(6)),
        },
        week: {
          chat_usd: Number(costSplitWeek.chat.toFixed(6)),
          arena_usd: Number(costSplitWeek.arena.toFixed(6)),
        },
      },
      top_10_users_by_token_usage: topTokens,
      total_tokens_consumed_today: usageToday.reduce((sum, row) => sum + row.tokens_used, 0),
      avg_tokens_per_match: gamesWeek > 0
        ? Number((usageWeek.reduce((sum, row) => sum + row.tokens_used, 0) / gamesWeek).toFixed(2))
        : 0,
    },
    conversion_funnel: {
      total_free_users: freeUsers,
      total_regular_users: regularUsers,
      total_premium_users: premiumUsers,
      free_users_played_allowed_duel: freeBlocked,
      free_users_blocked_after_limit: freeBlocked,
      users_upgraded_after_being_blocked: upgradedAfterBlocked,
      conversion_free_to_regular_pct: pct(upgradedAfterBlocked, blockedCandidates),
      conversion_regular_to_premium_pct: pct(premiumUsers, regularUsers + premiumUsers),
      funnel: {
        signed_up: allUsers.size,
        played_first_duel: [...retentionCountByUser.values()].filter((count) => count >= 1).length,
        hit_limit: blockedCandidates,
        upgraded: upgradedAfterBlocked,
      },
    },
    matchmaking_health: {
      avg_time_to_find_match_seconds: avg(queueTimes),
      matches_started: startedRooms.length,
      matches_cancelled: cancelledRooms.length,
      players_waiting_in_queue: waitingRooms.reduce((sum, row) => sum + (row.player_two_id ? 2 : 1), 0),
      avg_queue_time_seconds: avg(queueTimes),
      abandoned_before_completion_pct: pct(abandonedStarted, startedRooms.length),
      timeout_rate_pct: pct(timeoutCount, answers.length),
      alerts: {
        queue_time_high: avg(queueTimes) > 45,
        abandon_rate_high: pct(abandonedStarted, startedRooms.length) > 20,
      },
    },
    match_quality: {
      score_distribution_histogram: histogram,
      close_matches_pct: pct(finishedDiffs.filter((row) => row <= 1).length, finishedDiffs.length),
      blowout_matches_pct: pct(finishedDiffs.filter((row) => row >= 5).length, finishedDiffs.length),
      win_rate_distribution_by_percentile: buildPercentiles(winRates),
      ladder_progression_speed_per_week: progressionSpeed,
    },
    technical_performance: {
      avg_gpt_response_latency_ms: avg(gptLatencies),
      avg_arena_response_latency_ms: avg(arenaLatencies),
      error_rate_last_24h_pct: pct(aiErrors24h + apiErrors24h, ai24h.length + api24h.length),
      api_timeout_count_last_24h: timeout24h,
      failed_match_attempts_last_24h: failedMatches24h,
      server_error_rate_last_24h_pct: pct(apiErrors24h, api24h.length),
    },
    revenue_series: [...revenueMap.entries()].map(([date, amount]) => ({ date, revenue: currency(amount) })),
    subscription_growth_series: [...growthMap.entries()].map(([date, count]) => ({ date, subscriptions: count })),
    game_settings: {
      settings: settings as GameSettingRecord[],
      audit_history: audit as GameSettingAuditRecord[],
    },
    match_activity_feed: {
      page,
      per_page: perPage,
      total: rooms.length,
      total_pages: Math.max(1, Math.ceil(rooms.length / perPage)),
      rows: feed,
    },
    data_quality: {
      excluded_test_users: excludedUserIds.size,
    },
  };
};
