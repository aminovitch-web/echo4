import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { getArenaAccessStateWithOverride } from "@/lib/server/arena-access";
import { enforceArenaRateLimit } from "@/lib/server/arena-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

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

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceArenaRateLimit({
      request,
      userId: user.id,
      scope: "arena.access.get",
      userLimit: 60,
      ipLimit: 180,
      windowSeconds: 60,
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    const access = await getArenaAccessStateWithOverride(user.id, {
      adminUnlimited: adminMode === "unlimited",
    });
    return NextResponse.json(
      { access },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to load Arena access state.") },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  }
}
