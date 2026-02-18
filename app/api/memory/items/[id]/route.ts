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

const readMemoryItemId = (params: { id?: string }) =>
  typeof params.id === "string" ? params.id.trim() : "";

export async function PATCH(
  request: Request,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const params = await routeContext.params;
    const memoryItemId = readMemoryItemId(params);
    if (!memoryItemId) {
      return NextResponse.json({ error: "Missing memory item id." }, { status: 400 });
    }

    const authContext = await getAuthenticatedUserDbClient(request);
    if (!authContext) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as
      | {
          memory_text?: unknown;
          category?: unknown;
        }
      | null;

    const memoryText =
      typeof body?.memory_text === "string" ? body.memory_text.trim() : "";

    if (!memoryText) {
      return NextResponse.json({ error: "Field `memory_text` is required." }, { status: 400 });
    }

    if (memoryText.length > MEMORY_ITEM_MAX_TEXT_CHARS) {
      return NextResponse.json(
        {
          error: `Field \`memory_text\` must be ${MEMORY_ITEM_MAX_TEXT_CHARS} characters or fewer.`,
        },
        { status: 400 }
      );
    }

    const category = normalizeMemoryItemCategory(body?.category);

    const { data, error } = await authContext.dbClient
      .from("user_memory_items")
      .update({
        memory_text: memoryText,
        category,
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

    if (normalizeMemoryItemStatus((data as MemoryItemRow).status) === "accepted") {
      await rebuildGlobalMemoryProfile({
        dbClient: authContext.dbClient,
        userId: authContext.user.id,
      });
    }

    return NextResponse.json({ item: toMemoryItem(data as MemoryItemRow) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update memory item.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const params = await routeContext.params;
    const memoryItemId = readMemoryItemId(params);
    if (!memoryItemId) {
      return NextResponse.json({ error: "Missing memory item id." }, { status: 400 });
    }

    const authContext = await getAuthenticatedUserDbClient(request);
    if (!authContext) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { data: existingData, error: existingError } = await authContext.dbClient
      .from("user_memory_items")
      .select(
        "id, user_id, memory_text, category, status, confidence, source_conversation_id, source_message_id, created_at, updated_at"
      )
      .eq("id", memoryItemId)
      .eq("user_id", authContext.user.id)
      .maybeSingle();

    if (existingError) {
      if (isMissingRelationError(existingError)) {
        return NextResponse.json(
          { error: buildMissingTablesError() },
          { status: 500 }
        );
      }

      throw existingError;
    }

    if (!existingData) {
      return NextResponse.json({ error: "Memory item not found." }, { status: 404 });
    }

    const { error: deleteError } = await authContext.dbClient
      .from("user_memory_items")
      .delete()
      .eq("id", memoryItemId)
      .eq("user_id", authContext.user.id);

    if (deleteError) {
      if (isMissingRelationError(deleteError)) {
        return NextResponse.json(
          { error: buildMissingTablesError() },
          { status: 500 }
        );
      }

      throw deleteError;
    }

    await rebuildGlobalMemoryProfile({
      dbClient: authContext.dbClient,
      userId: authContext.user.id,
    });

    return NextResponse.json({ item: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete memory item.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
