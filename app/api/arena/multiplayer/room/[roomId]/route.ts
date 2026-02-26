import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getMultiplayerRoomForUser, leaveMultiplayerRoom } from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
};

export async function GET(
  request: Request,
  context: { params: { roomId: string } | Promise<{ roomId: string }> }
) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { roomId } = await context.params;
    const normalizedRoomId = typeof roomId === "string" ? roomId.trim() : "";
    if (!normalizedRoomId) {
      return NextResponse.json({ error: "Invalid room id." }, { status: 400 });
    }

    const room = await getMultiplayerRoomForUser(normalizedRoomId, user.id);
    return NextResponse.json({ room });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load multiplayer room.") },
      { status: 500 }
    );
  }
}

export async function DELETE(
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
      scope: "arena.multiplayer.leave",
      userLimit: 20,
      ipLimit: 60,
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

    const room = await leaveMultiplayerRoom({
      roomId: normalizedRoomId,
      userId: user.id,
    });

    return NextResponse.json({ room, left: true });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to leave multiplayer room.") },
      { status: 500 }
    );
  }
}
