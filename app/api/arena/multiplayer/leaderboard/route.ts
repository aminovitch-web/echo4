import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import {
  getArenaLeaderboard,
  type ArenaLeaderboardPeriod,
} from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

type ArenaMultiplayerGameMode = "quiz" | "flag";

const parseMode = (value: string | null): ArenaMultiplayerGameMode =>
  value === "flag" ? "flag" : "quiz";

const parsePeriod = (value: string | null): ArenaLeaderboardPeriod => {
  if (value === "today" || value === "7d" || value === "30d" || value === "all") {
    return value;
  }
  return "7d";
};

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
      scope: "arena.multiplayer.leaderboard",
      userLimit: 120,
      ipLimit: 240,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const url = new URL(request.url);
    const mode = parseMode(url.searchParams.get("mode"));
    const period = parsePeriod(url.searchParams.get("period"));
    const leaderboard = await getArenaLeaderboard({ mode, period });
    return NextResponse.json({ leaderboard });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load multiplayer leaderboard.") },
      { status: 500 }
    );
  }
}
