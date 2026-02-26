import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { submitMultiplayerAnswer } from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

type AnswerBody = {
  answer?: unknown;
  timed_out?: unknown;
  response_time_ms?: unknown;
};

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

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
      scope: "arena.multiplayer.answer",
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

    let body: AnswerBody;
    try {
      body = (await request.json()) as AnswerBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const answer = typeof body.answer === "string" ? body.answer : "";
    const timedOut = Boolean(body.timed_out);
    const responseTimeMs =
      typeof body.response_time_ms === "number" && Number.isFinite(body.response_time_ms)
        ? clampInt(body.response_time_ms, 0, 180_000)
        : 0;

    const room = await submitMultiplayerAnswer({
      roomId: normalizedRoomId,
      userId: user.id,
      answer,
      timedOut,
      responseTimeMs,
    });

    return NextResponse.json({ room });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to submit multiplayer answer.") },
      { status: 500 }
    );
  }
}
