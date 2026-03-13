import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const parseDateMs = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
};

const average = (values: number[]) => {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
};

const round = (value: number, digits: number) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  const factor = 10 ** digits;
  return Math.round(safeValue * factor) / factor;
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  const details = typeof candidate.details === "string" ? candidate.details : "";
  const combined = `${message} ${details}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    combined.includes("does not exist") ||
    combined.includes("relation")
  );
};

type TimelineEvent = {
  event_at: string | null;
  event_type: string | null;
  reference_id: string | null;
  payload: Record<string, unknown> | null;
};

type MessageActivityRow = {
  id: string | null;
  conversation_id: string | null;
  role: string | null;
  content: string | null;
  created_at: string | null;
};

type ArenaSessionRow = {
  id: string;
  topic: string | null;
  status: string | null;
  total_questions: number | null;
  score_user: number | null;
  score_echo: number | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
};

type ArenaRoomRow = {
  id: string;
  topic: string | null;
  game_mode: string | null;
  status: string | null;
  player_one_id: string | null;
  player_two_id: string | null;
  score_player_one: number | null;
  score_player_two: number | null;
  queue_duration_seconds: number | null;
  was_abandoned: boolean | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  match_start_time: string | null;
  match_end_time: string | null;
  updated_at: string | null;
};

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const { id } = await context.params;
    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "User id is required." }, { status: 400 });
    }

    const userId = id.trim();
    const adminClient = getSupabaseAdminClient();

    const [
      authUserRes,
      profileRes,
      preferencesRes,
      adminStateRes,
      subscriptionsRes,
      ledgerRes,
      purchasesRes,
      invoiceRes,
      messagesCountRes,
      messageRowsRes,
      firstMessageRes,
      lastMessageRes,
      conversationsCountRes,
      aiMetricsRes,
      arenaSessionsRes,
      arenaRoomsRes,
    ] = await Promise.all([
      adminClient.auth.admin.getUserById(userId),
      adminClient.from("profiles").select("*").eq("id", userId).maybeSingle(),
      adminClient.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
      adminClient.from("user_admin_state").select("*").eq("user_id", userId).maybeSingle(),
      adminClient
        .from("user_subscriptions")
        .select(
          "id, plan_id, status, provider, provider_subscription_id, current_period_start, current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id, created_at, updated_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      adminClient
        .from("credit_ledger")
        .select(
          "id, operation, reason, source, credits_delta, balance_before, balance_after, stripe_event_id, stripe_reference, metadata, created_at"
        )
        .eq("user_id", userId)
        .order("id", { ascending: false })
        .limit(200),
      adminClient
        .from("user_credit_purchases")
        .select("credits_granted, credits_remaining, expires_at, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      adminClient
        .from("billing_invoices")
        .select("amount_paid_cents, status, created_at")
        .eq("user_id", userId),
      adminClient
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      adminClient
        .from("messages")
        .select("id, conversation_id, role, content, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(400),
      adminClient
        .from("messages")
        .select("created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from("messages")
        .select("created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      adminClient
        .from("ai_request_metrics")
        .select(
          "route, estimated_total_tokens, estimated_cost_usd, success, created_at"
        )
        .eq("user_id", userId),
      adminClient
        .from("arena_sessions")
        .select(
          "id, topic, status, total_questions, score_user, score_echo, metadata, created_at, updated_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(500),
      adminClient
        .from("arena_multiplayer_rooms")
        .select(
          "id, topic, game_mode, status, player_one_id, player_two_id, score_player_one, score_player_two, queue_duration_seconds, was_abandoned, created_at, started_at, finished_at, match_start_time, match_end_time, updated_at"
        )
        .or(`player_one_id.eq.${userId},player_two_id.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    if (authUserRes.error) {
      return NextResponse.json({ error: authUserRes.error.message }, { status: 500 });
    }
    if (profileRes.error) throw profileRes.error;
    if (preferencesRes.error) throw preferencesRes.error;
    if (adminStateRes.error) throw adminStateRes.error;
    if (subscriptionsRes.error) throw subscriptionsRes.error;
    if (ledgerRes.error) throw ledgerRes.error;
    if (purchasesRes.error) throw purchasesRes.error;
    if (invoiceRes.error) throw invoiceRes.error;
    if (messagesCountRes.error) throw messagesCountRes.error;
    if (messageRowsRes.error) throw messageRowsRes.error;
    if (firstMessageRes.error) throw firstMessageRes.error;
    if (lastMessageRes.error) throw lastMessageRes.error;
    if (conversationsCountRes.error) throw conversationsCountRes.error;
    if (aiMetricsRes.error) throw aiMetricsRes.error;
    if (arenaSessionsRes.error) throw arenaSessionsRes.error;
    if (arenaRoomsRes.error) throw arenaRoomsRes.error;

    const authUser = authUserRes.data.user;
    if (!authUser) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    const purchases =
      (purchasesRes.data as Array<{
        credits_granted: number | null;
        credits_remaining: number | null;
        expires_at: string | null;
        created_at: string | null;
      }> | null) ?? [];

    const ledger =
      (ledgerRes.data as Array<{
        id: number;
        operation: string | null;
        reason: string | null;
        source: string | null;
        credits_delta: number | null;
        balance_before: number | null;
        balance_after: number | null;
        stripe_event_id: string | null;
        stripe_reference: string | null;
        metadata: Record<string, unknown> | null;
        created_at: string | null;
      }> | null) ?? [];

    const invoices =
      (invoiceRes.data as Array<{
        amount_paid_cents: number | null;
        status: string | null;
        created_at: string | null;
      }> | null) ?? [];

    const aiMetrics =
      (aiMetricsRes.data as Array<{
        route: string | null;
        estimated_total_tokens: number | null;
        estimated_cost_usd: number | null;
        success: boolean | null;
      }> | null) ?? [];
    const messageRows = (messageRowsRes.data as MessageActivityRow[] | null) ?? [];
    const arenaSessions = (arenaSessionsRes.data as ArenaSessionRow[] | null) ?? [];
    const arenaRooms = (arenaRoomsRes.data as ArenaRoomRow[] | null) ?? [];

    const totalCreditsPurchased = purchases.reduce(
      (sum, row) => sum + toNumber(row.credits_granted),
      0
    );
    const totalCreditsConsumed = Math.abs(
      ledger.reduce((sum, row) => {
        const delta = toNumber(row.credits_delta);
        return delta < 0 ? sum + delta : sum;
      }, 0)
    );
    const totalRevenueCents = invoices.reduce(
      (sum, row) => sum + Math.max(0, toNumber(row.amount_paid_cents)),
      0
    );
    const messageCount = messagesCountRes.count ?? 0;
    const tokenUsageTotal = aiMetrics.reduce(
      (sum, row) => sum + toNumber(row.estimated_total_tokens),
      0
    );
    const tokenCostTotal = aiMetrics.reduce(
      (sum, row) => sum + toNumber(row.estimated_cost_usd),
      0
    );
    const chatConversationsCount = conversationsCountRes.count ?? 0;
    const firstMessageAt =
      (firstMessageRes.data as { created_at: string | null } | null)?.created_at ?? null;
    const lastMessageAt =
      (lastMessageRes.data as { created_at: string | null } | null)?.created_at ?? null;

    const tokenBreakdownMap = new Map<string, number>();
    for (const row of aiMetrics) {
      const routeKey = row.route ?? "unknown";
      tokenBreakdownMap.set(
        routeKey,
        (tokenBreakdownMap.get(routeKey) ?? 0) + toNumber(row.estimated_total_tokens)
      );
    }

    const tokenBreakdown = [...tokenBreakdownMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([route, tokens]) => ({ route, tokens }));

    const queueDurations = arenaRooms
      .map((row) => toNumber(row.queue_duration_seconds))
      .filter((value) => value > 0);
    const matchDurations = arenaRooms
      .map((row) => {
        const startedAt =
          parseDateMs(row.match_start_time) ??
          parseDateMs(row.started_at) ??
          parseDateMs(row.created_at);
        const finishedAt =
          parseDateMs(row.match_end_time) ??
          parseDateMs(row.finished_at) ??
          parseDateMs(row.updated_at);
        if (!startedAt || !finishedAt || finishedAt <= startedAt) return 0;
        return Math.floor((finishedAt - startedAt) / 1000);
      })
      .filter((value) => value > 0);

    const multiplayerCompleted = arenaRooms.filter(
      (row) =>
        (row.status ?? "").toLowerCase() === "finished" &&
        Boolean(row.player_two_id) &&
        !Boolean(row.was_abandoned)
    );
    const multiplayerAbandoned = arenaRooms.filter(
      (row) =>
        Boolean(row.was_abandoned) ||
        (row.status ?? "").toLowerCase() === "abandoned"
    );
    const multiplayerWaiting = arenaRooms.filter(
      (row) => (row.status ?? "").toLowerCase() === "waiting"
    );
    const multiplayerActive = arenaRooms.filter((row) =>
      new Set(["active", "revealing"]).has((row.status ?? "").toLowerCase())
    );

    const scoreDiffs = multiplayerCompleted
      .map((row) => {
        const isPlayerOne = row.player_one_id === userId;
        const userScore = isPlayerOne
          ? toNumber(row.score_player_one)
          : toNumber(row.score_player_two);
        const opponentScore = isPlayerOne
          ? toNumber(row.score_player_two)
          : toNumber(row.score_player_one);
        return Math.abs(userScore - opponentScore);
      })
      .filter((value) => Number.isFinite(value));

    const gameModes = new Set<string>();
    for (const row of arenaRooms) {
      if (row.game_mode && row.game_mode.trim().length > 0) {
        gameModes.add(row.game_mode.trim().toLowerCase());
      }
    }
    for (const row of arenaSessions) {
      const metadata =
        row.metadata && typeof row.metadata === "object" ? row.metadata : null;
      const maybeMode = metadata?.["match_type"];
      if (typeof maybeMode === "string" && maybeMode.trim().length > 0) {
        gameModes.add(maybeMode.trim().toLowerCase());
      }
    }

    const topicMap = new Map<string, number>();
    const registerTopic = (value: string | null | undefined) => {
      const topic = (value ?? "").trim();
      if (!topic) return;
      topicMap.set(topic, (topicMap.get(topic) ?? 0) + 1);
    };
    for (const row of arenaSessions) registerTopic(row.topic);
    for (const row of arenaRooms) registerTopic(row.topic);

    const topTopics = [...topicMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([topic, count]) => ({ topic, count }));

    const lastGameAtMs = Math.max(
      0,
      ...arenaSessions.map(
        (row) => parseDateMs(row.updated_at) ?? parseDateMs(row.created_at) ?? 0
      ),
      ...arenaRooms.map(
        (row) =>
          parseDateMs(row.match_end_time) ??
          parseDateMs(row.finished_at) ??
          parseDateMs(row.updated_at) ??
          parseDateMs(row.created_at) ??
          0
      )
    );
    const lastSignInMs = parseDateMs(authUser.last_sign_in_at ?? null) ?? 0;
    const lastAdminActivityMs =
      parseDateMs((adminStateRes.data as { last_activity_at?: string | null } | null)?.last_activity_at ?? null) ?? 0;
    const lastChatActivityMs = parseDateMs(lastMessageAt) ?? 0;
    const lastSeenAtMs = Math.max(lastSignInMs, lastAdminActivityMs, lastChatActivityMs, lastGameAtMs);
    const nowMs = Date.now();

    const journey = {
      last_seen_at: lastSeenAtMs > 0 ? new Date(lastSeenAtMs).toISOString() : null,
      inactive_days: lastSeenAtMs > 0 ? round((nowMs - lastSeenAtMs) / (24 * 60 * 60 * 1000), 2) : null,
      first_message_at: firstMessageAt,
      last_message_at: lastMessageAt,
      chat_messages_count: messageCount,
      chat_conversations_count: chatConversationsCount,
      arena_sessions_total: arenaSessions.length,
      arena_sessions_completed: arenaSessions.filter((row) => (row.status ?? "").toLowerCase() === "completed").length,
      arena_multiplayer_total: arenaRooms.length,
      arena_multiplayer_completed: multiplayerCompleted.length,
      arena_multiplayer_abandoned: multiplayerAbandoned.length,
      arena_multiplayer_waiting: multiplayerWaiting.length,
      arena_multiplayer_active: multiplayerActive.length,
      arena_abandon_rate_percent:
        arenaRooms.length > 0 ? round((multiplayerAbandoned.length / arenaRooms.length) * 100, 2) : 0,
      avg_queue_seconds: round(average(queueDurations), 2),
      avg_match_duration_seconds: round(average(matchDurations), 2),
      total_match_duration_seconds: matchDurations.reduce((sum, value) => sum + value, 0),
      avg_score_difference: round(average(scoreDiffs), 2),
      game_modes_played: [...gameModes],
      last_game_at: lastGameAtMs > 0 ? new Date(lastGameAtMs).toISOString() : null,
      top_topics: topTopics,
    };

    let timelineFromDb: TimelineEvent[] = [];
    const timelineRes = await adminClient
      .from("user_activity_timeline")
      .select("event_at, event_type, reference_id, payload")
      .eq("user_id", userId)
      .order("event_at", { ascending: false })
      .limit(300);

    if (timelineRes.error) {
      if (!isMissingRelationError(timelineRes.error)) {
        throw timelineRes.error;
      }
    } else {
      timelineFromDb = (timelineRes.data as TimelineEvent[] | null) ?? [];
    }

    const derivedTimeline: TimelineEvent[] = [
      ...messageRows.map((row) => ({
        event_at: row.created_at ?? null,
        event_type: row.role === "assistant" ? "assistant_message" : "user_message",
        reference_id: row.conversation_id ?? row.id ?? null,
        payload: {
          message_id: row.id,
          conversation_id: row.conversation_id,
          chars: (row.content ?? "").length,
        },
      })),
      ...arenaSessions.map((row) => ({
        event_at: row.updated_at ?? row.created_at ?? null,
        event_type: `arena_session_${(row.status ?? "unknown").toLowerCase()}`,
        reference_id: row.id,
        payload: {
          topic: row.topic,
          total_questions: row.total_questions,
          score_user: row.score_user,
          score_echo: row.score_echo,
        },
      })),
      ...arenaRooms.map((row) => {
        const status = (row.status ?? "unknown").toLowerCase();
        const isAbandoned = Boolean(row.was_abandoned) || status === "abandoned";
        const isPlayerOne = row.player_one_id === userId;
        const userScore = isPlayerOne ? toNumber(row.score_player_one) : toNumber(row.score_player_two);
        const opponentScore = isPlayerOne ? toNumber(row.score_player_two) : toNumber(row.score_player_one);
        const startedAt =
          parseDateMs(row.match_start_time) ??
          parseDateMs(row.started_at) ??
          parseDateMs(row.created_at);
        const endedAt =
          parseDateMs(row.match_end_time) ??
          parseDateMs(row.finished_at) ??
          parseDateMs(row.updated_at);
        const durationSeconds =
          startedAt && endedAt && endedAt > startedAt
            ? Math.floor((endedAt - startedAt) / 1000)
            : null;

        return {
          event_at:
            row.match_end_time ??
            row.finished_at ??
            row.updated_at ??
            row.match_start_time ??
            row.started_at ??
            row.created_at ??
            null,
          event_type: isAbandoned
            ? "arena_match_abandoned"
            : status === "finished"
            ? "arena_match_finished"
            : status === "waiting"
            ? "arena_queue_joined"
            : "arena_match_active",
          reference_id: row.id,
          payload: {
            game_mode: row.game_mode,
            topic: row.topic,
            queue_seconds: toNumber(row.queue_duration_seconds),
            duration_seconds: durationSeconds,
            user_score: userScore,
            opponent_score: opponentScore,
            opponent_id: isPlayerOne ? row.player_two_id : row.player_one_id,
          },
        } satisfies TimelineEvent;
      }),
      ...ledger.map((row) => ({
        event_at: row.created_at ?? null,
        event_type: `credits_${(row.operation ?? row.reason ?? "event").toLowerCase()}`,
        reference_id: String(row.id),
        payload: {
          delta: row.credits_delta,
          before: row.balance_before,
          after: row.balance_after,
          source: row.source,
        },
      })),
      ...((subscriptionsRes.data as Array<{
        id: string | null;
        status: string | null;
        plan_id: string | null;
        created_at: string | null;
        updated_at: string | null;
      }> | null) ?? []).map((row) => ({
        event_at: row.updated_at ?? row.created_at ?? null,
        event_type: `subscription_${(row.status ?? "updated").toLowerCase()}`,
        reference_id: row.id,
        payload: {
          plan_id: row.plan_id,
          status: row.status,
        },
      })),
    ];

    const timelineDedup = new Set<string>();
    const timeline = [...timelineFromDb, ...derivedTimeline]
      .filter((row) => row.event_at)
      .sort((a, b) => {
        const left = parseDateMs(a.event_at) ?? 0;
        const right = parseDateMs(b.event_at) ?? 0;
        return right - left;
      })
      .filter((row) => {
        const key = `${row.event_at}|${row.event_type ?? ""}|${row.reference_id ?? ""}`;
        if (timelineDedup.has(key)) return false;
        timelineDedup.add(key);
        return true;
      })
      .slice(0, 300);

    return NextResponse.json({
      user: {
        id: authUser.id,
        email: authUser.email ?? null,
        created_at: authUser.created_at ?? null,
        last_sign_in_at: authUser.last_sign_in_at ?? null,
        raw_user_meta_data: authUser.user_metadata ?? {},
      },
      profile: profileRes.data ?? null,
      preferences: preferencesRes.data ?? null,
      admin_state: adminStateRes.data ?? null,
      subscriptions: subscriptionsRes.data ?? [],
      ledger,
      timeline,
      journey,
      totals: {
        credits_purchased: totalCreditsPurchased,
        credits_consumed: totalCreditsConsumed,
        revenue_generated_eur: Number((totalRevenueCents / 100).toFixed(2)),
        message_count: messageCount,
        token_usage_total: tokenUsageTotal,
        token_cost_total_usd: Number(tokenCostTotal.toFixed(6)),
        token_usage_breakdown: tokenBreakdown,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load user detail.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
