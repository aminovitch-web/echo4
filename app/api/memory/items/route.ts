import { NextResponse } from "next/server";
import { isMissingRelationError, rebuildGlobalMemoryProfile } from "@/lib/server/chat-memory";
import { getAuthenticatedUserDbClient } from "@/lib/server/request-db";

export const runtime = "nodejs";

const PROFILE_TEXT_MAX_CHARS = 1_800;

const buildMissingTablesError = () =>
  "Memory tables are missing. Run migration `supabase/sql/2026-02-18-memory-modules.sql`.";

const normalizeProfileText = (value: string | null | undefined) =>
  typeof value === "string"
    ? value.replace(/\s+$/g, "").slice(0, PROFILE_TEXT_MAX_CHARS)
    : "";

export async function GET(request: Request) {
  try {
    const context = await getAuthenticatedUserDbClient(request);

    if (!context) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const readProfile = async () => {
      const { data, error } = await context.dbClient
        .from("user_memory_profiles")
        .select("memory_text, updated_at, source_message_count")
        .eq("user_id", context.user.id)
        .maybeSingle();

      if (error) {
        if (isMissingRelationError(error)) {
          return {
            missingTables: true as const,
            profileText: "",
            profileUpdatedAt: null as string | null,
            sourceMessageCount: 0,
          };
        }
        throw error;
      }

      return {
        missingTables: false as const,
        profileText: normalizeProfileText(
          (data as { memory_text?: string | null } | null)?.memory_text ?? ""
        ),
        profileUpdatedAt:
          typeof (data as { updated_at?: unknown } | null)?.updated_at === "string"
            ? ((data as { updated_at: string }).updated_at)
            : null,
        sourceMessageCount:
          typeof (data as { source_message_count?: unknown } | null)?.source_message_count ===
          "number"
            ? ((data as { source_message_count: number }).source_message_count)
            : 0,
      };
    };

    let profile = await readProfile();

    if (profile.missingTables) {
      return NextResponse.json({ error: buildMissingTablesError() }, { status: 500 });
    }

    if (!profile.profileText) {
      await rebuildGlobalMemoryProfile({
        dbClient: context.dbClient,
        userId: context.user.id,
      });
      profile = await readProfile();
      if (profile.missingTables) {
        return NextResponse.json({ error: buildMissingTablesError() }, { status: 500 });
      }
    }

    return NextResponse.json({
      profile_text: profile.profileText,
      profile_updated_at: profile.profileUpdatedAt,
      source_message_count: profile.sourceMessageCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load memory profile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const context = await getAuthenticatedUserDbClient(request);

    if (!context) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { error: deleteError } = await context.dbClient
      .from("user_memory_items")
      .delete()
      .eq("user_id", context.user.id);

    if (deleteError) {
      if (isMissingRelationError(deleteError)) {
        return NextResponse.json({ error: buildMissingTablesError() }, { status: 500 });
      }
      throw deleteError;
    }

    const { error: clearProfileError } = await context.dbClient
      .from("user_memory_profiles")
      .upsert(
        {
          user_id: context.user.id,
          memory_text: "",
          source_message_count: 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

    if (clearProfileError && !isMissingRelationError(clearProfileError)) {
      throw clearProfileError;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to clear global memory.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

