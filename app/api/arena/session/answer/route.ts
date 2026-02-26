import { NextResponse } from "next/server";
import {
  buildArenaResultBadge,
  evaluateArenaAnswer,
  generateArenaQuestion,
  getArenaDifficultyTier,
  getVerdictPoints,
  simulateEchoVerdict,
  toPublicArenaQuestion,
  type ArenaQuestionInternal,
  type ArenaVerdict,
} from "@/lib/server/arena";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { recordArenaMatchCompletion } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type AnswerBody = {
  session_id?: unknown;
  answer?: unknown;
  response_time_ms?: unknown;
  timed_out?: unknown;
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

type ArenaRoundRow = {
  index: number;
  question: string;
  options: string[];
  answer_mode: "mcq" | "text";
  user_answer: string;
  timed_out: boolean;
  verdict_user: ArenaVerdict;
  verdict_echo: ArenaVerdict;
  points_user: number;
  points_echo: number;
  score_user: number;
  score_echo: number;
  difficulty: number;
  explanation: string;
  echo_answer: string;
  echo_taunt: string;
  response_time_ms: number;
  answered_at: string;
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const maybe = error as { message?: string; details?: string | null; hint?: string | null };
    const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
      .join(" | ");
    if (text.length > 0) {
      return text;
    }
  }

  return fallback;
};

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

const parseRounds = (value: unknown) =>
  Array.isArray(value) ? (value as ArenaRoundRow[]) : ([] as ArenaRoundRow[]);

const parseMetadata = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const parseQuestion = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as ArenaQuestionInternal;
};

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const parseBody = async (request: Request) => {
  let parsed: AnswerBody;
  try {
    parsed = (await request.json()) as AnswerBody;
  } catch {
    throw new Error("Invalid JSON body.");
  }

  const sessionId = typeof parsed.session_id === "string" ? parsed.session_id.trim() : "";
  if (!sessionId) {
    throw new Error("Field `session_id` is required.");
  }

  const answer = typeof parsed.answer === "string" ? parsed.answer.trim().slice(0, 200) : "";
  const responseTimeMs =
    typeof parsed.response_time_ms === "number" && Number.isFinite(parsed.response_time_ms)
      ? clampInt(parsed.response_time_ms, 0, 180_000)
      : 0;
  const timedOut = Boolean(parsed.timed_out);

  return {
    sessionId,
    answer,
    responseTimeMs,
    timedOut,
  };
};

const normalizeSessionResponse = (row: ArenaSessionRow) => {
  const metadata = parseMetadata(row.metadata);
  const suggestedTopics =
    Array.isArray(metadata.suggested_topics) && metadata.suggested_topics.length > 0
      ? metadata.suggested_topics
          .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
          .filter((entry) => entry.length > 0)
          .slice(0, 10)
      : [];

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
    rounds: parseRounds(row.rounds),
    question: toPublicArenaQuestion(parseQuestion(row.current_question)),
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
      scope: "arena.session.answer",
      userLimit: 60,
      ipLimit: 120,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const payload = await parseBody(request);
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

    const normalizedSession = sessionRow as ArenaSessionRow;
    if (normalizedSession.status !== "active") {
      return NextResponse.json(
        { error: "Arena session is not active. Start the duel first." },
        { status: 409 }
      );
    }

    const currentQuestion = parseQuestion(normalizedSession.current_question);
    if (!currentQuestion) {
      return NextResponse.json(
        { error: "Current Arena question is unavailable." },
        { status: 409 }
      );
    }

    const userEvaluation = evaluateArenaAnswer({
      question: currentQuestion,
      answer: payload.answer,
      timedOut: payload.timedOut,
    });

    const verdictEcho = simulateEchoVerdict(currentQuestion.difficulty ?? normalizedSession.difficulty_max ?? 5);
    const pointsEcho = getVerdictPoints(verdictEcho);

    const previousRounds = parseRounds(normalizedSession.rounds);
    const nextScoreUser = (normalizedSession.score_user ?? 0) + userEvaluation.pointsUser;
    const nextScoreEcho = (normalizedSession.score_echo ?? 0) + pointsEcho;
    const currentDifficulty = clampInt(
      currentQuestion.difficulty ?? normalizedSession.difficulty_max ?? 5,
      1,
      10
    );

    const metadata = parseMetadata(normalizedSession.metadata);
    const matchKey =
      typeof metadata.match_key === "string" && metadata.match_key.trim().length > 0
        ? metadata.match_key.trim()
        : `arena-session:${payload.sessionId}:legacy`;
    const previousStreak =
      typeof metadata.streak === "number" && Number.isFinite(metadata.streak) ? metadata.streak : 0;
    const nextStreak = userEvaluation.verdictUser === "correct" ? previousStreak + 1 : 0;
    const difficultyIncreased = nextStreak >= 2 && currentDifficulty < 10;
    const nextDifficulty = difficultyIncreased ? currentDifficulty + 1 : currentDifficulty;
    const updatedDifficultyMax = Math.max(normalizedSession.difficulty_max ?? 5, nextDifficulty);

    const roundRow: ArenaRoundRow = {
      index: normalizedSession.current_question_index ?? previousRounds.length + 1,
      question: currentQuestion.question,
      options: currentQuestion.options,
      answer_mode: currentQuestion.answer_mode,
      user_answer: payload.answer,
      timed_out: payload.timedOut,
      verdict_user: userEvaluation.verdictUser,
      verdict_echo: verdictEcho,
      points_user: userEvaluation.pointsUser,
      points_echo: pointsEcho,
      score_user: nextScoreUser,
      score_echo: nextScoreEcho,
      difficulty: currentDifficulty,
      explanation: userEvaluation.explanation.slice(0, 250),
      echo_answer: userEvaluation.echoAnswer,
      echo_taunt: userEvaluation.echoTaunt,
      response_time_ms: payload.responseTimeMs,
      answered_at: new Date().toISOString(),
    };

    const nextRounds = [...previousRounds, roundRow];
    const totalQuestions = normalizedSession.total_questions ?? 10;
    const answeredRounds = nextRounds.length;
    const completed = answeredRounds >= totalQuestions;

    const previousTotalResponseMs =
      typeof metadata.total_response_time_ms === "number" &&
      Number.isFinite(metadata.total_response_time_ms)
        ? metadata.total_response_time_ms
        : 0;
    const previousTotalAnswered =
      typeof metadata.total_answered_rounds === "number" && Number.isFinite(metadata.total_answered_rounds)
        ? metadata.total_answered_rounds
        : 0;
    const totalResponseMs = previousTotalResponseMs + payload.responseTimeMs;
    const totalAnswered = previousTotalAnswered + 1;
    const avgResponseMs =
      totalAnswered > 0 ? Math.round(totalResponseMs / totalAnswered) : payload.responseTimeMs;

    const weightedCorrectCount = nextRounds.reduce((sum, row) => {
      if (row.verdict_user === "correct") {
        return sum + 1;
      }
      if (row.verdict_user === "partial") {
        return sum + 0.5;
      }
      return sum;
    }, 0);

    const accuracy = Number(((weightedCorrectCount / Math.max(totalQuestions, 1)) * 100).toFixed(2));

    let nextQuestion: ArenaQuestionInternal | null = null;
    let nextQuestionIndex = normalizedSession.current_question_index ?? 1;

    if (!completed) {
      nextQuestionIndex = (normalizedSession.current_question_index ?? 1) + 1;
      nextQuestion = await generateArenaQuestion({
        topic: normalizedSession.topic ?? "",
        difficulty: nextDifficulty,
        questionIndex: nextQuestionIndex,
        totalQuestions,
        variationKey: matchKey,
        mode: (normalizedSession.topic ?? "").trim().length > 0 ? "fixed" : "random",
      });
    }

    const nextStatus = completed ? "completed" : "active";
    const { data: updatedRow, error: updateError } = await adminClient
      .from("arena_sessions")
      .update({
        score_user: nextScoreUser,
        score_echo: nextScoreEcho,
        difficulty_max: updatedDifficultyMax,
        avg_time_ms: avgResponseMs,
        accuracy,
        status: nextStatus,
        current_question_index: nextQuestionIndex,
        rounds: nextRounds,
        current_question: nextQuestion,
        metadata: {
          ...metadata,
          match_key: matchKey,
          streak: nextStreak,
          total_response_time_ms: totalResponseMs,
          total_answered_rounds: totalAnswered,
        },
      })
      .eq("id", payload.sessionId)
      .eq("user_id", user.id)
      .select(
        "id, conversation_id, match_type, topic, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
      )
      .single();

    if (updateError || !updatedRow) {
      throw updateError ?? new Error("Failed to resolve Arena round.");
    }

    if (completed) {
      try {
        await recordArenaMatchCompletion({
          userId: user.id,
          matchKey,
          source: "solo",
          matchType: parseMatchType(normalizedSession.match_type),
        });
      } catch (recordError) {
        console.warn(
          "[arena] failed to record solo completion",
          recordError instanceof Error ? recordError.message : recordError
        );
      }
    }

    return NextResponse.json({
      session: normalizeSessionResponse(updatedRow as ArenaSessionRow),
      result: {
        index: roundRow.index,
        userAnswer: roundRow.user_answer,
        timedOut: roundRow.timed_out,
        verdictUser: roundRow.verdict_user,
        verdictEcho: roundRow.verdict_echo,
        pointsUser: roundRow.points_user,
        pointsEcho: roundRow.points_echo,
        explanation: roundRow.explanation,
        echoAnswer: roundRow.echo_answer,
        echoTaunt: roundRow.echo_taunt,
        scoreUser: nextScoreUser,
        scoreEcho: nextScoreEcho,
        difficulty: currentDifficulty,
        nextDifficulty,
        difficultyIncreased,
        message: roundRow.timed_out ? "Time's up." : null,
      },
      completed,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to submit Arena answer.") },
      { status: 500 }
    );
  }
}
