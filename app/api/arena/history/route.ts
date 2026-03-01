import { NextResponse } from "next/server";
import { buildArenaResultBadge, getArenaDifficultyTier } from "@/lib/server/arena";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type ArenaHistoryRow = {
  id: string;
  conversation_id: string;
  topic: string;
  match_type: "quiz" | "flag" | null;
  difficulty_start: number;
  difficulty_max: number;
  total_questions: number;
  score_user: number;
  score_echo: number;
  accuracy: number;
  avg_time_ms: number;
  status: string;
  created_at: string | null;
};

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (error && typeof error === "object") {
    const maybe = error as { message?: string; details?: string | null; hint?: string | null };
    const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .join(" | ");
    if (text.length > 0) {
      return text;
    }
  }
  return fallback;
};

const isMissingMatchTypeColumnError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybe = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };
  if (maybe.code === "42703") {
    return true;
  }
  const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
    .join(" ")
    .toLowerCase();
  return text.includes("match_type") && text.includes("does not exist");
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.history.list",
      userLimit: 30,
      ipLimit: 90,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const url = new URL(request.url);
    const page =
      typeof url.searchParams.get("page") === "string"
        ? clampInt(Number(url.searchParams.get("page") ?? 1), 1, 100_000)
        : 1;
    const perPage =
      typeof url.searchParams.get("per_page") === "string"
        ? clampInt(Number(url.searchParams.get("per_page") ?? 20), 1, 100)
        : 20;
    const completedOnly = (url.searchParams.get("completed_only") ?? "false").toLowerCase() === "true";
    const matchTypeRaw = (url.searchParams.get("match_type") ?? "").trim().toLowerCase();
    const matchTypeFilter =
      matchTypeRaw === "quiz" || matchTypeRaw === "flag" ? matchTypeRaw : "all";

    const from = (page - 1) * perPage;
    const to = from + perPage - 1;

    const adminClient = getSupabaseAdminClient();
    let query = adminClient
      .from("arena_sessions")
      .select(
        "id, conversation_id, topic, match_type, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, created_at",
        { count: "exact" }
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (completedOnly) {
      query = query.eq("status", "completed");
    }
    if (matchTypeFilter !== "all") {
      query = query.eq("match_type", matchTypeFilter);
    }

    let data: ArenaHistoryRow[] | null = null;
    let count: number | null = null;
    {
      const primary = await query;
      if (primary.error && isMissingMatchTypeColumnError(primary.error)) {
        let fallbackQuery = adminClient
          .from("arena_sessions")
          .select(
            "id, conversation_id, topic, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, created_at",
            { count: "exact" }
          )
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .range(from, to);

        if (completedOnly) {
          fallbackQuery = fallbackQuery.eq("status", "completed");
        }

        const fallback = await fallbackQuery;
        if (fallback.error) {
          throw fallback.error;
        }

        data = (((fallback.data as Array<Record<string, unknown>> | null) ?? []).map((row) => ({
          ...row,
          match_type: "quiz",
        })) as ArenaHistoryRow[]);
        count = fallback.count ?? null;
      } else if (primary.error) {
        throw primary.error;
      } else {
        data = (primary.data as ArenaHistoryRow[] | null) ?? null;
        count = primary.count ?? null;
      }
    }

    const rows = (data ?? []).map((row) => ({
      id: row.id,
      conversation_id: row.conversation_id,
      topic: row.topic?.trim().length > 0 ? row.topic : "Untitled duel",
      match_type: parseMatchType(row.match_type),
      difficulty_start: row.difficulty_start ?? 5,
      difficulty_tier: getArenaDifficultyTier(row.difficulty_start ?? 5),
      difficulty_max: row.difficulty_max ?? 5,
      total_questions: row.total_questions ?? 10,
      score_user: row.score_user ?? 0,
      score_echo: row.score_echo ?? 0,
      accuracy: row.accuracy ?? 0,
      avg_time_ms: row.avg_time_ms ?? 0,
      status: row.status ?? "config",
      created_at: row.created_at,
      result_badge: buildArenaResultBadge(row.score_user ?? 0, row.score_echo ?? 0),
    }));

    return NextResponse.json({
      items: rows,
      page,
      per_page: perPage,
      match_type: matchTypeFilter,
      total: typeof count === "number" ? count : rows.length,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load Arena history.") },
      { status: 500 }
    );
  }
}
