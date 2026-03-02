import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { assertArenaAccess, isArenaAccessLimitError } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import {
  assertGameTypeActive,
  isGameDisabledError,
} from "@/lib/server/game-settings";
import {
  getMatchmakingQueueSnapshot,
  joinRandomMultiplayerRoom,
} from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

type MatchmakingBody = {
  pseudo?: unknown;
  game_mode?: unknown;
  topic?: unknown;
  mode?: unknown;
  difficulty?: unknown;
  difficulty_level?: unknown;
  total_questions?: unknown;
  timer_seconds?: unknown;
};

const parseGameMode = (value: unknown) => (value === "flag" ? "flag" : "quiz");

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

const parsePositiveIntEnv = (value: string | undefined, fallback: number) => {
  if (typeof value !== "string" || value.trim().length === 0) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

const ARENA_MATCHMAKING_USER_LIMIT = parsePositiveIntEnv(
  process.env.ARENA_MATCHMAKING_USER_LIMIT,
  20
);
const ARENA_MATCHMAKING_IP_LIMIT = parsePositiveIntEnv(
  process.env.ARENA_MATCHMAKING_IP_LIMIT,
  300
);
const ARENA_MATCHMAKING_WINDOW_SECONDS = parsePositiveIntEnv(
  process.env.ARENA_MATCHMAKING_WINDOW_SECONDS,
  60
);

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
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
      scope: "arena.multiplayer.matchmaking.snapshot",
      userLimit: 120,
      ipLimit: 300,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const url = new URL(request.url);
    const gameMode = parseGameMode(url.searchParams.get("game_mode"));
    const snapshot = await getMatchmakingQueueSnapshot({
      gameMode,
      flagAnswerMode: "mcq",
    });
    return NextResponse.json({ matchmaking: snapshot });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load matchmaking snapshot.") },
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
      scope: "arena.multiplayer.matchmaking",
      userLimit: ARENA_MATCHMAKING_USER_LIMIT,
      ipLimit: ARENA_MATCHMAKING_IP_LIMIT,
      windowSeconds: ARENA_MATCHMAKING_WINDOW_SECONDS,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    let body: MatchmakingBody;
    try {
      body = (await request.json()) as MatchmakingBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const pseudo = typeof body.pseudo === "string" ? body.pseudo : "";
    if (pseudo.trim().length < 3) {
      return NextResponse.json({ error: "Pseudo must be at least 3 characters." }, { status: 400 });
    }

    const modeRaw = typeof body.mode === "string" ? body.mode.trim().toLowerCase() : "";
    const mode = modeRaw === "fixed" || modeRaw === "random" || modeRaw === "mixed" ? modeRaw : "mixed";
    const gameMode = parseGameMode(body.game_mode);
    await assertGameTypeActive(
      gameMode === "flag" ? "arena_multiplayer_flag" : "arena_multiplayer_quiz"
    );
    await assertArenaAccess(user.id, {
      adminUnlimited: adminMode === "unlimited",
    });

    const topicInput =
      typeof body.topic === "string" ? body.topic.trim().slice(0, 120) : "";
    const topic = mode === "random" ? "" : topicInput;
    if (mode === "fixed" && topic.length === 0) {
      return NextResponse.json(
        { error: "Topic is required when mode is fixed." },
        { status: 400 }
      );
    }

    const difficultyLevelRaw =
      typeof body.difficulty_level === "string" ? body.difficulty_level.trim().toLowerCase() : "";
    const difficultyFromLevel =
      difficultyLevelRaw === "easy"
        ? 2
        : difficultyLevelRaw === "hard"
          ? 8
          : difficultyLevelRaw === "medium"
            ? 5
            : null;
    const difficulty =
      difficultyFromLevel ??
      (typeof body.difficulty === "number" && Number.isFinite(body.difficulty)
        ? clampInt(body.difficulty, 1, 10)
        : 5);
    const totalQuestionsRaw =
      typeof body.total_questions === "number" && Number.isFinite(body.total_questions)
        ? Math.round(body.total_questions)
        : 10;
    const totalQuestions =
      totalQuestionsRaw === 5 || totalQuestionsRaw === 15 ? totalQuestionsRaw : 10;
    const timerRaw =
      typeof body.timer_seconds === "number" && Number.isFinite(body.timer_seconds)
        ? Math.round(body.timer_seconds)
        : 30;
    const timerSeconds = timerRaw === 15 || timerRaw === 45 ? timerRaw : 30;

    const room = await joinRandomMultiplayerRoom({
      userId: user.id,
      pseudo,
      gameMode,
      topic,
      difficulty,
      totalQuestions,
      timerSeconds,
    });

    return NextResponse.json({ room });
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
      { error: getErrorMessage(error, "Failed to join matchmaking.") },
      { status: 500 }
    );
  }
}
