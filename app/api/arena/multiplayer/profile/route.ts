import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";
import { getArenaPlayerProfile, upsertArenaPlayerProfile } from "@/lib/server/arena-multiplayer";

export const runtime = "nodejs";

type ProfileBody = {
  pseudo?: unknown;
  mode?: unknown;
};

const parseMode = (value: unknown) => (value === "flag" ? "flag" : "quiz");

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

    const url = new URL(request.url);
    const profile = await getArenaPlayerProfile(
      user.id,
      parseMode(url.searchParams.get("mode"))
    );
    return NextResponse.json({ profile });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load multiplayer profile.") },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.multiplayer.profile.update",
      userLimit: 20,
      ipLimit: 60,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: ProfileBody;
    try {
      body = (await request.json()) as ProfileBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const pseudo = typeof body.pseudo === "string" ? body.pseudo : "";
    if (pseudo.trim().length < 3) {
      return NextResponse.json({ error: "Pseudo must be at least 3 characters." }, { status: 400 });
    }

    const profile = await upsertArenaPlayerProfile({
      userId: user.id,
      pseudo,
      mode: parseMode(body.mode),
    });
    return NextResponse.json({ profile });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to update multiplayer profile.") },
      { status: 500 }
    );
  }
}
