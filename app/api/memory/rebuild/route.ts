import { NextResponse } from "next/server";
import { isMissingRelationError, rebuildGlobalMemoryProfile } from "@/lib/server/chat-memory";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getAuthenticatedUserDbClient } from "@/lib/server/request-db";

export const runtime = "nodejs";

const buildMissingTablesError = () =>
  "Memory tables are missing. Run migration `supabase/sql/2026-02-18-memory-modules.sql`.";

export async function POST(request: Request) {
  try {
    const context = await getAuthenticatedUserDbClient(request);

    if (!context) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "memory.rebuild",
      userId: context.user.id,
      userLimit: 4,
      ipLimit: 20,
      windowSeconds: 60,
      errorMessage: "Too many memory rebuild attempts. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    await rebuildGlobalMemoryProfile({
      dbClient: context.dbClient,
      userId: context.user.id,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (isMissingRelationError(error)) {
      return NextResponse.json({ error: buildMissingTablesError() }, { status: 500 });
    }

    const message = error instanceof Error ? error.message : "Failed to rebuild memory profile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
