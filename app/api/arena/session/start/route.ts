import { NextResponse } from "next/server";
import {
  buildArenaResultBadge,
  generateArenaQuestion,
  getArenaDifficultyTier,
  getDifficultyFromTier,
  getRandomArenaTopic,
  parseArenaDifficultyTier,
  pickArenaSuggestedTopics,
  toPublicArenaQuestion,
  type ArenaDifficultyTier,
} from "@/lib/server/arena";
import { randomUUID } from "crypto";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { assertArenaAccess, isArenaAccessLimitError } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import {
  assertGameTypeActive,
  isGameDisabledError,
} from "@/lib/server/game-settings";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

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

type StartBody = {
  session_id?: unknown;
  topic?: unknown;
  difficulty_tier?: unknown;
  difficulty_start?: unknown;
  total_questions?: unknown;
  timer_seconds?: unknown;
};

const INTRO_LINES = [
  "Initializing Arena...",
  "Setting difficulty...",
  "Echo is entering the arena...",
];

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

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

const parseStartBody = async (request: Request) => {
  let parsed: StartBody;
  try {
    parsed = (await request.json()) as StartBody;
  } catch {
    throw new Error("Invalid JSON body.");
  }

  const sessionId = typeof parsed.session_id === "string" ? parsed.session_id.trim() : "";
  if (!sessionId) {
    throw new Error("Field `session_id` is required.");
  }

  const parsedTier = parseArenaDifficultyTier(parsed.difficulty_tier);
  const fallbackDifficulty =
    typeof parsed.difficulty_start === "number" && Number.isFinite(parsed.difficulty_start)
      ? clampInt(parsed.difficulty_start, 1, 10)
      : 5;

  const difficultyTier: ArenaDifficultyTier = parsedTier ?? getArenaDifficultyTier(fallbackDifficulty);
  const difficulty = getDifficultyFromTier(difficultyTier);

  const totalQuestionsRaw =
    typeof parsed.total_questions === "number" && Number.isFinite(parsed.total_questions)
      ? Math.round(parsed.total_questions)
      : 10;
  const totalQuestions = [5, 10, 15].includes(totalQuestionsRaw) ? totalQuestionsRaw : 10;

  const timerRaw =
    typeof parsed.timer_seconds === "number" && Number.isFinite(parsed.timer_seconds)
      ? Math.round(parsed.timer_seconds)
      : 30;
  const timerSeconds = timerRaw === 15 || timerRaw === 45 ? timerRaw : 30;

  const topicCandidate = typeof parsed.topic === "string" ? parsed.topic.trim() : "";
  const topic = topicCandidate.length > 0 ? topicCandidate.slice(0, 120) : getRandomArenaTopic();

  return {
    sessionId,
    topic,
    difficulty,
    difficultyTier,
    totalQuestions,
    timerSeconds,
  };
};

const parseMetadata = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const normalizeSessionResponse = (row: ArenaSessionRow) => {
  const metadata = parseMetadata(row.metadata);
  const suggestedTopics =
    Array.isArray(metadata.suggested_topics) && metadata.suggested_topics.length > 0
      ? metadata.suggested_topics
          .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
          .filter((entry) => entry.length > 0)
          .slice(0, 10)
      : pickArenaSuggestedTopics(5);

  const difficultyStart = row.difficulty_start ?? 5;

  return {
    id: row.id,
    conversation_id: row.conversation_id,
    match_type: parseMatchType(row.match_type),
    topic: row.topic ?? "",
    difficulty_start: difficultyStart,
    difficulty_tier: getArenaDifficultyTier(difficultyStart),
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
      scope: "arena.session.start",
      userLimit: 20,
      ipLimit: 60,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    await assertGameTypeActive("arena_solo");
    await assertArenaAccess(user.id, {
      adminUnlimited: adminMode === "unlimited",
    });

    const payload = await parseStartBody(request);
    const adminClient = getSupabaseAdminClient();
    const { data: sessionRow, error: sessionError } = await adminClient
      .from("arena_sessions")
      .select(
        "id, conversation_id, match_type, topic, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
      )
      .eq("id", payload.sessionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (sessionError) {
      throw sessionError;
    }

    if (!sessionRow?.id) {
      return NextResponse.json({ error: "Arena session not found." }, { status: 404 });
    }

    const metadata = {
      suggested_topics: pickArenaSuggestedTopics(5),
      streak: 0,
      total_response_time_ms: 0,
      total_answered_rounds: 0,
      difficulty_tier: payload.difficultyTier,
      match_key: `arena-session:${payload.sessionId}:${randomUUID()}`,
    };

    const firstQuestion = await generateArenaQuestion({
      topic: payload.topic,
      difficulty: payload.difficulty,
      questionIndex: 1,
      totalQuestions: payload.totalQuestions,
      variationKey: String(metadata.match_key),
      mode: payload.topic.trim().length > 0 ? "fixed" : "random",
    });

    const { data: updatedRow, error: updateError } = await adminClient
      .from("arena_sessions")
      .update({
        topic: payload.topic,
        difficulty_start: payload.difficulty,
        difficulty_max: payload.difficulty,
        total_questions: payload.totalQuestions,
        score_user: 0,
        score_echo: 0,
        accuracy: 0,
        avg_time_ms: 0,
        status: "active",
        current_question_index: 1,
        timer_seconds: payload.timerSeconds,
        rounds: [],
        current_question: firstQuestion,
        metadata,
      })
      .eq("id", payload.sessionId)
      .eq("user_id", user.id)
      .select(
        "id, conversation_id, match_type, topic, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
      )
      .single();

    if (updateError || !updatedRow) {
      throw updateError ?? new Error("Failed to start Arena duel.");
    }

    return NextResponse.json({
      session: normalizeSessionResponse(updatedRow as ArenaSessionRow),
      intro_lines: INTRO_LINES,
    });
  } catch (error) {
    if (isGameDisabledError(error)) {
      return NextResponse.json(
        {
          code: error.code,
          error: "This game mode is currently disabled by admin settings.",
          game_type: error.gameType,
        },
        { status: 403 }
      );
    }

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
      { error: getErrorMessage(error, "Failed to start Arena duel.") },
      { status: 500 }
    );
  }
}
