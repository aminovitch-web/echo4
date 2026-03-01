import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { assertArenaAccess, isArenaAccessLimitError } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import {
  assertGameTypeActive,
  isGameDisabledError,
} from "@/lib/server/game-settings";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import {
  getArenaDifficultyTier,
  getRandomArenaTopic,
  pickArenaSuggestedTopics,
  toPublicArenaQuestion,
} from "@/lib/server/arena";

export const runtime = "nodejs";

type ConversationRow = {
  id: string;
  title: string | null;
  updated_at: string | null;
  is_pinned: boolean | null;
  pinned_at: string | null;
  project_id: string | null;
  is_archived: boolean | null;
  archived_at: string | null;
  conversation_type: string | null;
};

type ArenaSessionRow = {
  id: string;
  conversation_id: string;
  user_id: string;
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

const normalizeConversationType = (value: unknown) => (value === "arena" ? "arena" : "chat");

const parseRounds = (value: unknown) =>
  Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];

const parseMetadata = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

const normalizeArenaSession = (row: ArenaSessionRow) => {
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
    topic: typeof row.topic === "string" ? row.topic : "",
    match_type: parseMatchType(row.match_type),
    difficulty_start: typeof row.difficulty_start === "number" ? row.difficulty_start : 5,
    difficulty_tier: getArenaDifficultyTier(
      typeof row.difficulty_start === "number" ? row.difficulty_start : 5
    ),
    difficulty_max: typeof row.difficulty_max === "number" ? row.difficulty_max : 5,
    total_questions: typeof row.total_questions === "number" ? row.total_questions : 10,
    score_user: typeof row.score_user === "number" ? row.score_user : 0,
    score_echo: typeof row.score_echo === "number" ? row.score_echo : 0,
    accuracy: typeof row.accuracy === "number" ? row.accuracy : 0,
    avg_time_ms: typeof row.avg_time_ms === "number" ? row.avg_time_ms : 0,
    status:
      row.status === "starting" || row.status === "active" || row.status === "completed"
        ? row.status
        : "config",
    current_question_index:
      typeof row.current_question_index === "number" ? row.current_question_index : 0,
    timer_seconds:
      row.timer_seconds === 15 || row.timer_seconds === 45 ? row.timer_seconds : 30,
    rounds: parseRounds(row.rounds),
    question: toPublicArenaQuestion(
      row.current_question && typeof row.current_question === "object"
        ? (row.current_question as Parameters<typeof toPublicArenaQuestion>[0])
        : null
    ),
    suggested_topics: suggestedTopics,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};

const ensureArenaSessionForConversation = async (input: {
  userId: string;
  conversationId: string;
}) => {
  const adminClient = getSupabaseAdminClient();

  const { data: existing, error: existingError } = await adminClient
    .from("arena_sessions")
    .select(
      "id, conversation_id, user_id, topic, match_type, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
    )
    .eq("conversation_id", input.conversationId)
    .eq("user_id", input.userId)
    .maybeSingle();

  if (existingError) {
    throw existingError;
  }

  if (existing) {
    return normalizeArenaSession(existing as ArenaSessionRow);
  }

  const suggestedTopics = pickArenaSuggestedTopics(5);
  const { data: created, error: createError } = await adminClient
    .from("arena_sessions")
    .insert({
      user_id: input.userId,
      conversation_id: input.conversationId,
      topic: "",
      match_type: "quiz",
      difficulty_start: 5,
      difficulty_max: 5,
      total_questions: 10,
      score_user: 0,
      score_echo: 0,
      accuracy: 0,
      avg_time_ms: 0,
      status: "config",
      current_question_index: 0,
      timer_seconds: 30,
      rounds: [],
      current_question: null,
      metadata: {
        suggested_topics: suggestedTopics,
      },
    })
    .select(
      "id, conversation_id, user_id, topic, match_type, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
    )
    .single();

  if (createError || !created) {
    throw createError ?? new Error("Failed to create arena session.");
  }

  return normalizeArenaSession(created as ArenaSessionRow);
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const url = new URL(request.url);
    const conversationId = (url.searchParams.get("conversation_id") ?? "").trim();
    if (!conversationId) {
      return NextResponse.json(
        { error: "Query parameter `conversation_id` is required." },
        { status: 400 }
      );
    }

    const adminClient = getSupabaseAdminClient();
    const { data: conversation, error: conversationError } = await adminClient
      .from("conversations")
      .select(
        "id, title, updated_at, is_pinned, pinned_at, project_id, is_archived, archived_at, conversation_type"
      )
      .eq("id", conversationId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (conversationError) {
      throw conversationError;
    }

    if (!conversation?.id) {
      return NextResponse.json({ error: "Arena conversation not found." }, { status: 404 });
    }

    const normalizedType = normalizeConversationType(
      (conversation as { conversation_type?: unknown }).conversation_type
    );
    if (normalizedType !== "arena") {
      return NextResponse.json(
        { error: "This conversation is not an Arena session." },
        { status: 409 }
      );
    }

    const session = await ensureArenaSessionForConversation({
      userId: user.id,
      conversationId,
    });

    return NextResponse.json({
      conversation: conversation as ConversationRow,
      session,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load Arena session.") },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.session.create",
      userLimit: 10,
      ipLimit: 30,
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

    const adminClient = getSupabaseAdminClient();
    const title = `EkoArena - ${getRandomArenaTopic()}`;
    const { data: conversation, error: conversationError } = await adminClient
      .from("conversations")
      .insert({
        user_id: user.id,
        title,
        conversation_type: "arena",
      })
      .select(
        "id, title, updated_at, is_pinned, pinned_at, project_id, is_archived, archived_at, conversation_type"
      )
      .single();

    if (conversationError || !conversation?.id) {
      throw conversationError ?? new Error("Failed to create Arena conversation.");
    }

    const session = await ensureArenaSessionForConversation({
      userId: user.id,
      conversationId: conversation.id as string,
    });

    return NextResponse.json({
      conversation: conversation as ConversationRow,
      session,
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
      { error: getErrorMessage(error, "Failed to create Arena session.") },
      { status: 500 }
    );
  }
}

