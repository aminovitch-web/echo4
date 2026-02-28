import { NextResponse } from "next/server";
import {
  buildArenaResultBadge,
  getArenaDifficultyTier,
  pickArenaSuggestedTopics,
  toPublicArenaQuestion,
} from "@/lib/server/arena";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { assertArenaAccess, isArenaAccessLimitError } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type ResetBody = {
  session_id?: unknown;
};

type ArenaSessionRow = {
  id: string;
  conversation_id: string;
  match_type: "quiz" | "flag" | null;
  topic: string;
  difficulty_start: number;
  difficulty_max: number;
  total_questions: number;
  score_user: number;
  score_echo: number;
  accuracy: number;
  avg_time_ms: number;
  status: string;
  current_question_index: number;
  timer_seconds: number;
  rounds: unknown;
  current_question: unknown;
  metadata: unknown;
  created_at: string | null;
  updated_at: string | null;
};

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

const parseBody = async (request: Request) => {
  let parsed: ResetBody;
  try {
    parsed = (await request.json()) as ResetBody;
  } catch {
    throw new Error("Invalid JSON body.");
  }

  const sessionId = typeof parsed.session_id === "string" ? parsed.session_id.trim() : "";
  if (!sessionId) {
    throw new Error("Field `session_id` is required.");
  }

  return sessionId;
};

const parseMetadata = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const normalizeSession = (row: ArenaSessionRow) => {
  const metadata = parseMetadata(row.metadata);
  const suggestedTopics =
    Array.isArray(metadata.suggested_topics) && metadata.suggested_topics.length > 0
      ? metadata.suggested_topics
          .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
          .filter((entry) => entry.length > 0)
          .slice(0, 10)
      : pickArenaSuggestedTopics(5);

  return {
    id: row.id,
    conversation_id: row.conversation_id,
    match_type: parseMatchType(row.match_type),
    topic: row.topic ?? "",
    difficulty_start: row.difficulty_start ?? 5,
    difficulty_tier: getArenaDifficultyTier(row.difficulty_start ?? 5),
    difficulty_max: row.difficulty_max ?? 5,
    total_questions: row.total_questions ?? 10,
    score_user: row.score_user ?? 0,
    score_echo: row.score_echo ?? 0,
    accuracy: row.accuracy ?? 0,
    avg_time_ms: row.avg_time_ms ?? 0,
    status:
      row.status === "starting" || row.status === "active" || row.status === "completed"
        ? row.status
        : "config",
    current_question_index: row.current_question_index ?? 0,
    timer_seconds: row.timer_seconds === 15 || row.timer_seconds === 45 ? row.timer_seconds : 30,
    rounds: Array.isArray(row.rounds) ? row.rounds : [],
    question: toPublicArenaQuestion(
      row.current_question && typeof row.current_question === "object"
        ? (row.current_question as Parameters<typeof toPublicArenaQuestion>[0])
        : null
    ),
    suggested_topics: suggestedTopics,
    result_badge: buildArenaResultBadge(row.score_user ?? 0, row.score_echo ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.session.reset",
      userLimit: 20,
      ipLimit: 60,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    await assertArenaAccess(user.id, {
      adminUnlimited: adminMode === "unlimited",
    });

    const sessionId = await parseBody(request);
    const adminClient = getSupabaseAdminClient();
    const { data: existing, error: existingError } = await adminClient
      .from("arena_sessions")
      .select("id, metadata")
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (existingError) {
      throw existingError;
    }

    if (!existing?.id) {
      return NextResponse.json({ error: "Arena session not found." }, { status: 404 });
    }

    const metadata = parseMetadata((existing as { metadata?: unknown }).metadata);
    const suggestedTopics =
      Array.isArray(metadata.suggested_topics) && metadata.suggested_topics.length > 0
        ? metadata.suggested_topics
        : pickArenaSuggestedTopics(5);

    const { data: updated, error: updateError } = await adminClient
      .from("arena_sessions")
      .update({
        topic: "",
        score_user: 0,
        score_echo: 0,
        accuracy: 0,
        avg_time_ms: 0,
        status: "config",
        current_question_index: 0,
        rounds: [],
        current_question: null,
        metadata: {
          ...metadata,
          suggested_topics: suggestedTopics,
          streak: 0,
          total_response_time_ms: 0,
          total_answered_rounds: 0,
        },
      })
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .select(
        "id, conversation_id, match_type, topic, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
      )
      .single();

    if (updateError || !updated) {
      throw updateError ?? new Error("Failed to reset Arena session.");
    }

    return NextResponse.json({
      session: normalizeSession(updated as ArenaSessionRow),
    });
  } catch (error) {
    if (isArenaAccessLimitError(error)) {
      return NextResponse.json(
        {
          code: error.code,
          error:
            "Free users can play 1 Arena match. Upgrade to Regular for unlimited competitive play.",
          access: error.access,
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to reset Arena session.") },
      { status: 500 }
    );
  }
}
