import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { heartbeatMultiplayerRoom } from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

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
      scope: "arena.multiplayer.heartbeat",
      userLimit: 90,
      ipLimit: 180,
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

    const room = await heartbeatMultiplayerRoom({
      roomId: normalizedRoomId,
      userId: user.id,
    });
    return NextResponse.json({ room });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to heartbeat multiplayer room.") },
      { status: 500 }
    );
  }
}
