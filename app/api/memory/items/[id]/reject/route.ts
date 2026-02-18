import { NextResponse } from "next/server";
import {
  MEMORY_ITEM_MAX_TEXT_CHARS,
  isMissingRelationError,
  normalizeMemoryItemCategory,
  normalizeMemoryItemStatus,
  rebuildGlobalMemoryProfile,
} from "@/lib/server/chat-memory";
import { getAuthenticatedUserDbClient } from "@/lib/server/request-db";

export const runtime = "nodejs";

type MemoryItemRow = {
  id: string;
  user_id: string;
  memory_text: string | null;
  category: string | null;
  status: string | null;
  confidence: number | null;
  source_conversation_id: string | null;
  source_message_id: string | null;
  created_at: string | null;
  updated_at: string | null;
};

const toMemoryItem = (row: MemoryItemRow) => ({
  id: row.id,
  memory_text: (row.memory_text ?? "").slice(0, MEMORY_ITEM_MAX_TEXT_CHARS),
  category: normalizeMemoryItemCategory(row.category),
  status: normalizeMemoryItemStatus(row.status),
  confidence: typeof row.confidence === "number" ? row.confidence : null,
  source_conversation_id: row.source_conversation_id,
  source_message_id: row.source_message_id,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

const buildMissingTablesError = () =>
  "Memory tables are missing. Run migration `supabase/sql/2026-02-18-memory-modules.sql`.";

export async function POST(
  request: Request,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await routeContext.params;
    const memoryItemId = typeof id === "string" ? id.trim() : "";

    if (!memoryItemId) {
      return NextResponse.json({ error: "Missing memory item id." }, { status: 400 });
    }

    const authContext = await getAuthenticatedUserDbClient(request);
    if (!authContext) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { data, error } = await authContext.dbClient
      .from("user_memory_items")
      .update({
        status: "rejected",
        updated_at: new Date().toISOString(),
      })
      .eq("id", memoryItemId)
      .eq("user_id", authContext.user.id)
      .select(
        "id, user_id, memory_text, category, status, confidence, source_conversation_id, source_message_id, created_at, updated_at"
      )
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json(
          { error: buildMissingTablesError() },
          { status: 500 }
        );
      }

      throw error;
    }

    if (!data) {
      return NextResponse.json({ error: "Memory item not found." }, { status: 404 });
    }

    await rebuildGlobalMemoryProfile({
      dbClient: authContext.dbClient,
      userId: authContext.user.id,
    });

    return NextResponse.json({ item: toMemoryItem(data as MemoryItemRow) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to reject memory item.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
