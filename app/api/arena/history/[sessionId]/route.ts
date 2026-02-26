import { NextResponse } from "next/server";
import { buildArenaResultBadge, getArenaDifficultyTier, toPublicArenaQuestion } from "@/lib/server/arena";
import { getAdminRoleByUserId, logSystemEvent } from "@/lib/server/admin";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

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

const parseMetadata = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const parseRounds = (value: unknown) =>
  Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];

const parseMatchType = (value: unknown): "quiz" | "flag" =>
  value === "flag" ? "flag" : "quiz";

export async function GET(
  request: Request,
  context: { params: { sessionId: string } | Promise<{ sessionId: string }> }
) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.history.delete",
      userLimit: 15,
      ipLimit: 45,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const { sessionId } = await context.params;
    const normalizedSessionId = typeof sessionId === "string" ? sessionId.trim() : "";
    if (!normalizedSessionId) {
      return NextResponse.json({ error: "Invalid session id." }, { status: 400 });
    }

    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("arena_sessions")
      .select(
        "id, conversation_id, user_id, topic, match_type, difficulty_start, difficulty_max, total_questions, score_user, score_echo, accuracy, avg_time_ms, status, current_question_index, timer_seconds, rounds, current_question, metadata, created_at, updated_at"
      )
      .eq("id", normalizedSessionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data?.id) {
      return NextResponse.json({ error: "Arena history item not found." }, { status: 404 });
    }

    const row = data as ArenaSessionRow;
    const metadata = parseMetadata(row.metadata);
    const suggestedTopics =
      Array.isArray(metadata.suggested_topics) && metadata.suggested_topics.length > 0
        ? metadata.suggested_topics
            .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
            .filter((entry) => entry.length > 0)
            .slice(0, 10)
        : [];

    return NextResponse.json({
      session: {
        id: row.id,
        conversation_id: row.conversation_id,
        user_id: row.user_id,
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
        current_question_index: row.current_question_index ?? 0,
        timer_seconds: row.timer_seconds === 15 || row.timer_seconds === 45 ? row.timer_seconds : 30,
        rounds: parseRounds(row.rounds),
        question: toPublicArenaQuestion(
          row.current_question && typeof row.current_question === "object"
            ? (row.current_question as Parameters<typeof toPublicArenaQuestion>[0])
            : null
        ),
        suggested_topics: suggestedTopics,
        result_badge: buildArenaResultBadge(row.score_user ?? 0, row.score_echo ?? 0),
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load Arena history detail.") },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: { sessionId: string } | Promise<{ sessionId: string }> }
) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { sessionId } = await context.params;
    const normalizedSessionId = typeof sessionId === "string" ? sessionId.trim() : "";
    if (!normalizedSessionId) {
      return NextResponse.json({ error: "Invalid session id." }, { status: 400 });
    }

    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("arena_sessions")
      .select("id, conversation_id, user_id, topic, match_type, status")
      .eq("id", normalizedSessionId)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data?.id) {
      return NextResponse.json({ error: "Arena session not found." }, { status: 404 });
    }

    const row = data as Pick<
      ArenaSessionRow,
      "id" | "conversation_id" | "user_id" | "topic" | "match_type" | "status"
    >;

    const isOwner = row.user_id === user.id;
    let isAdmin = false;
    if (!isOwner) {
      const role = await getAdminRoleByUserId(user.id);
      isAdmin = role === "admin" || role === "super_admin";
    }
    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    if (row.status === "active") {
      return NextResponse.json(
        { error: "Cannot delete an active Arena session." },
        { status: 409 }
      );
    }

    const { data: linkedConversation, error: linkedConversationError } = await adminClient
      .from("conversations")
      .select("id")
      .eq("id", row.conversation_id)
      .eq("user_id", row.user_id)
      .eq("conversation_type", "arena")
      .maybeSingle();
    if (linkedConversationError) {
      throw linkedConversationError;
    }
    if (!linkedConversation?.id) {
      return NextResponse.json(
        { error: "Arena session mapping is invalid. Deletion blocked." },
        { status: 409 }
      );
    }

    const { error: deleteSessionError } = await adminClient
      .from("arena_sessions")
      .delete()
      .eq("id", row.id);
    if (deleteSessionError) {
      throw deleteSessionError;
    }

    const { error: deleteConversationError } = await adminClient
      .from("conversations")
      .delete()
      .eq("id", row.conversation_id)
      .eq("user_id", row.user_id)
      .eq("conversation_type", "arena");
    if (deleteConversationError) {
      throw deleteConversationError;
    }

    try {
      await logSystemEvent({
        eventType: "arena_session_deleted",
        severity: "info",
        userId: row.user_id,
        actorUserId: user.id,
        route: "/api/arena/history/[sessionId]",
        payload: {
          session_id: row.id,
          conversation_id: row.conversation_id,
          match_type: parseMatchType(row.match_type),
          topic: row.topic?.trim().slice(0, 120) ?? "",
          deleted_by_admin: !isOwner,
        },
      });
    } catch {
      // Do not fail deletion if observability logging is unavailable.
    }

    return NextResponse.json({
      success: true,
      deleted_session_id: row.id,
      deleted_conversation_id: row.conversation_id,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to delete Arena session.") },
      { status: 500 }
    );
  }
}
