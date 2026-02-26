import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { voteMultiplayerTopic } from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

type VoteBody = {
  option_id?: unknown;
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
};

export async function POST(
  request: Request,
  context: { params: { roomId: string } | Promise<{ roomId: string }> }
) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.multiplayer.vote",
      userLimit: 30,
      ipLimit: 90,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const { roomId } = await context.params;
    const normalizedRoomId = typeof roomId === "string" ? roomId.trim() : "";
    if (!normalizedRoomId) {
      return NextResponse.json({ error: "Invalid room id." }, { status: 400 });
    }

    let body: VoteBody;
    try {
      body = (await request.json()) as VoteBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const optionId = typeof body.option_id === "string" ? body.option_id.trim() : "";
    if (!optionId) {
      return NextResponse.json({ error: "option_id is required." }, { status: 400 });
    }

    const room = await voteMultiplayerTopic({
      roomId: normalizedRoomId,
      userId: user.id,
      optionId,
    });
    return NextResponse.json({ room });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to submit topic vote.") },
      { status: 500 }
    );
  }
}
