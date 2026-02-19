import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  canUserSendMessage,
  consumeSubscriptionCredit,
  ensureUserBootstrap,
  FREE_TRIAL_MESSAGE_LIMIT,
  isModelAllowedForAccess,
} from "@/lib/server/billing";
import {
  loadChatMemoryContext,
  maybeExtractMemoryCandidates,
  maybeRefreshConversationSummary,
  rebuildGlobalMemoryProfile,
} from "@/lib/server/chat-memory";
import {
  buildChatSystemPrompts,
  CHAT_GENERATION_TEMPERATURE,
  CHAT_GENERATION_TOP_P,
  parseSelectedModel,
} from "@/lib/server/chat-prompt";
import { consumeSharedRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const CONTEXT_CHAR_LIMIT = 12_000;
const RECENT_MESSAGES_LIMIT = 18;
const MESSAGE_CHAR_LIMIT = 15_000;
const REQUEST_LIMIT = 20;
const WINDOW_MS = 60_000;

type EditAndRegenerateBody = {
  conversation_id?: unknown;
  message_id?: unknown;
  content?: unknown;
  selected_model?: unknown;
};

type ConversationRow = {
  id: string;
  is_archived?: boolean | null;
};

type MessageRow = {
  id: string;
  role: string;
  content: string | null;
  created_at: string | null;
};

type OpenAiInputMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

const normalizeContent = (value: string | null) => {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
};

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey || !supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: "Server configuration error." }, { status: 500 });
  }

  let body: EditAndRegenerateBody;

  try {
    body = (await request.json()) as EditAndRegenerateBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const conversationId =
    typeof body.conversation_id === "string" ? body.conversation_id.trim() : "";
  const messageId = typeof body.message_id === "string" ? body.message_id.trim() : "";
  const editedContent = typeof body.content === "string" ? body.content.trim() : "";
  let selectedModel = parseSelectedModel(body.selected_model);

  if (!conversationId) {
    return NextResponse.json({ error: "Field `conversation_id` is required." }, { status: 400 });
  }

  if (!messageId) {
    return NextResponse.json({ error: "Field `message_id` is required." }, { status: 400 });
  }

  if (!editedContent) {
    return NextResponse.json({ error: "Field `content` is required." }, { status: 400 });
  }

  if (editedContent.length > MESSAGE_CHAR_LIMIT) {
    return NextResponse.json(
      { error: `Message must be ${MESSAGE_CHAR_LIMIT} characters or fewer.` },
      { status: 400 }
    );
  }

  const authHeader = request.headers.get("authorization");
  const accessToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error: userError,
  } = await authClient.auth.getUser(accessToken);

  if (userError || !user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let rateLimitDecision: Awaited<ReturnType<typeof consumeSharedRateLimit>>;
  try {
    rateLimitDecision = await consumeSharedRateLimit({
      scope: "chat.edit.post",
      key: user.id,
      limit: REQUEST_LIMIT,
      windowSeconds: Math.floor(WINDOW_MS / 1000),
    });
  } catch {
    return NextResponse.json(
      { error: "Rate limiter unavailable. Try again shortly." },
      { status: 503 }
    );
  }

  if (!rateLimitDecision.allowed) {
    const retryAfterSeconds = (() => {
      if (!rateLimitDecision.resetAt) {
        return Math.floor(WINDOW_MS / 1000);
      }

      const resetAtMs = Date.parse(rateLimitDecision.resetAt);
      if (Number.isNaN(resetAtMs)) {
        return Math.floor(WINDOW_MS / 1000);
      }

      return Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000));
    })();

    const response = NextResponse.json(
      {
        error: "Rate limit exceeded. Try again in a minute.",
        retry_after_seconds: retryAfterSeconds,
      },
      { status: 429 }
    );
    response.headers.set("Retry-After", retryAfterSeconds.toString());
    return response;
  }

  try {
    await ensureUserBootstrap(user.id, user.email ?? null);
  } catch {
    return NextResponse.json(
      { error: "Failed to initialize user account." },
      { status: 500 }
    );
  }

  let accessDecision: Awaited<ReturnType<typeof canUserSendMessage>>;

  try {
    accessDecision = await canUserSendMessage(user.id);
  } catch {
    return NextResponse.json(
      { error: "Failed to evaluate access permissions." },
      { status: 500 }
    );
  }

  if (!accessDecision.allowed) {
    return NextResponse.json(
      {
        error: "Upgrade to continue using GPT-4.",
        paywall: true,
        trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
        trial_messages_used: accessDecision.trialMessagesUsed,
        trial_messages_remaining: accessDecision.trialMessagesRemaining,
      },
      { status: 402 }
    );
  }

  if (accessDecision.enforcedModel) {
    selectedModel = accessDecision.enforcedModel;
  } else if (!isModelAllowedForAccess(selectedModel, accessDecision)) {
    selectedModel = accessDecision.allowedModels[0] ?? selectedModel;
  }

  let remainingCreditsAfterDebit = accessDecision.creditsRemaining ?? null;

  if (
    accessDecision.reason === "active_subscription" ||
    accessDecision.reason === "trial" ||
    accessDecision.reason === "credit_pack"
  ) {
    try {
      remainingCreditsAfterDebit = await consumeSubscriptionCredit(user.id, 1);
    } catch {
      return NextResponse.json(
        { error: "Failed to consume subscription credits." },
        { status: 500 }
      );
    }

    if (remainingCreditsAfterDebit === null) {
      const isTrial = accessDecision.reason === "trial";
      return NextResponse.json(
        {
          error: isTrial
            ? "Free trial exhausted."
            : "No credits remaining for this billing period.",
          paywall: true,
          credits_remaining: 0,
          ...(isTrial
            ? {
                trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
                trial_messages_used: FREE_TRIAL_MESSAGE_LIMIT,
                trial_messages_remaining: 0,
              }
            : {}),
        },
        { status: 402 }
      );
    }
  }

  const dbClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });

  const { data: conversationRow, error: conversationError } = await dbClient
    .from("conversations")
    .select("id, is_archived")
    .eq("id", conversationId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (conversationError) {
    return NextResponse.json({ error: "Failed to validate conversation." }, { status: 500 });
  }

  if (!(conversationRow as ConversationRow | null)?.id) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  if ((conversationRow as ConversationRow | null)?.is_archived) {
    return NextResponse.json(
      { error: "This conversation is archived. Unarchive it before editing/regenerating." },
      { status: 409 }
    );
  }

  const { data: historyRows, error: historyError } = await dbClient
    .from("messages")
    .select("id, role, content, created_at")
    .eq("user_id", user.id)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (historyError) {
    return NextResponse.json({ error: "Failed to load conversation history." }, { status: 500 });
  }

  const orderedHistory = ((historyRows as MessageRow[] | null) ?? []).filter(
    (row) => typeof row.id === "string" && row.id.length > 0
  );

  const targetIndex = orderedHistory.findIndex((row) => row.id === messageId);

  if (targetIndex < 0) {
    return NextResponse.json({ error: "Target message not found." }, { status: 404 });
  }

  const targetMessage = orderedHistory[targetIndex];
  if (targetMessage.role !== "user") {
    return NextResponse.json(
      { error: "Only user messages can be edited." },
      { status: 400 }
    );
  }

  const { error: targetUpdateError } = await dbClient
    .from("messages")
    .update({ content: editedContent })
    .eq("id", messageId)
    .eq("user_id", user.id)
    .eq("conversation_id", conversationId)
    .eq("role", "user");

  if (targetUpdateError) {
    return NextResponse.json({ error: "Failed to update message." }, { status: 500 });
  }

  const immediateNextMessage = orderedHistory[targetIndex + 1] ?? null;
  const assistantMessageToReplace =
    immediateNextMessage && immediateNextMessage.role === "assistant"
      ? immediateNextMessage
      : null;

  const followingMessageIds = (
    assistantMessageToReplace
      ? orderedHistory.slice(targetIndex + 2)
      : orderedHistory.slice(targetIndex + 1)
  ).map((row) => row.id);

  if (followingMessageIds.length > 0) {
    const { error: deleteFollowingError } = await dbClient
      .from("messages")
      .delete()
      .eq("user_id", user.id)
      .eq("conversation_id", conversationId)
      .in("id", followingMessageIds);

    if (deleteFollowingError) {
      return NextResponse.json(
        { error: "Failed to prune outdated messages." },
        { status: 500 }
      );
    }
  }

  const messagesUpToEdited = [
    ...orderedHistory.slice(0, targetIndex),
    {
      id: messageId,
      role: "user",
      content: editedContent,
      created_at: targetMessage.created_at,
    } as MessageRow,
  ]
    .filter((row) => row.role === "user" || row.role === "assistant")
    .map((row) => ({
      role: row.role as "user" | "assistant",
      content: normalizeContent(row.content),
    }))
    .filter(
      (row) => row.content.length > 0 && !row.content.startsWith("[ERROR]")
    );

  let memoryContext = {
    customInstructionsEnabled: false,
    customInstructions: null as string | null,
    globalMemoryEnabled: false,
    conversationSummary: null as string | null,
    globalMemoryProfile: null as string | null,
  };

  try {
    memoryContext = await loadChatMemoryContext({
      dbClient,
      userId: user.id,
      conversationId,
    });
  } catch (memoryContextError) {
    console.error("Failed to load chat memory context (edit route):", memoryContextError);
  }

  const selectedMessagesDesc: Array<{ role: "user" | "assistant"; content: string }> = [];
  let totalContextChars = 0;

  for (let index = messagesUpToEdited.length - 1; index >= 0; index -= 1) {
    if (selectedMessagesDesc.length >= RECENT_MESSAGES_LIMIT) {
      break;
    }

    const historyMessage = messagesUpToEdited[index];
    const contentLength = historyMessage.content.length;

    if (
      selectedMessagesDesc.length > 0 &&
      totalContextChars + contentLength > CONTEXT_CHAR_LIMIT
    ) {
      break;
    }

    selectedMessagesDesc.push(historyMessage);
    totalContextChars += contentLength;

    if (totalContextChars >= CONTEXT_CHAR_LIMIT) {
      break;
    }
  }

  const selectedMessagesAsc = selectedMessagesDesc.reverse();

  const openAiInput: OpenAiInputMessage[] = [
    ...buildChatSystemPrompts().map((content) => ({
      role: "system" as const,
      content,
    })),
    ...(memoryContext.customInstructionsEnabled && memoryContext.customInstructions
      ? [
          {
            role: "system" as const,
            content: `Custom Instructions:\n${memoryContext.customInstructions}`,
          },
        ]
      : []),
    ...(memoryContext.globalMemoryEnabled && memoryContext.globalMemoryProfile
      ? [
          {
            role: "system" as const,
            content: `Global Memory Profile:\n${memoryContext.globalMemoryProfile}`,
          },
        ]
      : []),
    ...(memoryContext.conversationSummary
      ? [
          {
            role: "system" as const,
            content: `Conversation Summary (older context):\n${memoryContext.conversationSummary}`,
          },
        ]
      : []),
    ...selectedMessagesAsc,
  ];

  const openai = new OpenAI({
    apiKey: openaiApiKey,
  });
  let assistantMessageId: string;

  if (assistantMessageToReplace) {
    const { error: updateAssistantError } = await dbClient
      .from("messages")
      .update({
        content: "",
        type: "text",
        file_url: null,
        attachments: null,
      })
      .eq("id", assistantMessageToReplace.id)
      .eq("user_id", user.id)
      .eq("conversation_id", conversationId)
      .eq("role", "assistant");

    if (updateAssistantError) {
      return NextResponse.json(
        { error: "Failed to prepare regenerated assistant message." },
        { status: 500 }
      );
    }

    assistantMessageId = assistantMessageToReplace.id;
  } else {
    const { data: insertedAssistantMessage, error: insertAssistantError } = await dbClient
      .from("messages")
      .insert({
        user_id: user.id,
        conversation_id: conversationId,
        role: "assistant",
        content: "",
        type: "text",
        file_url: null,
        attachments: null,
      })
      .select("id")
      .single();

    if (insertAssistantError || !insertedAssistantMessage?.id) {
      return NextResponse.json(
        { error: "Failed to prepare regenerated assistant message." },
        { status: 500 }
      );
    }

    assistantMessageId = insertedAssistantMessage.id as string;
  }

  const markAssistantError = async () => {
    await dbClient
      .from("messages")
      .update({ content: "[ERROR] Failed to regenerate reply." })
      .eq("id", assistantMessageId)
      .eq("user_id", user.id)
      .eq("conversation_id", conversationId)
      .eq("role", "assistant");
  };

  const encoder = new TextEncoder();

  return new Response(
    new ReadableStream({
      start(controller) {
        const pushEvent = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        const closeStream = () => {
          try {
            controller.close();
          } catch {
            // no-op
          }
        };

        void (async () => {
          try {
            pushEvent({
              type: "meta",
              conversation_id: conversationId,
              edited_message_id: messageId,
              removed_message_count: followingMessageIds.length,
              assistant_message_id: assistantMessageId,
              model: selectedModel,
            });

            const responseStream = await openai.responses.create(
              {
                model: selectedModel,
                input: openAiInput,
                temperature: CHAT_GENERATION_TEMPERATURE,
                top_p: CHAT_GENERATION_TOP_P,
                stream: true,
              },
              { signal: request.signal }
            );

            let streamedReply = "";

            for await (const event of responseStream) {
              if (event.type !== "response.output_text.delta") {
                continue;
              }

              if (!event.delta) {
                continue;
              }

              streamedReply += event.delta;
              pushEvent({ type: "delta", text: event.delta });
            }

            const assistantReply = normalizeContent(streamedReply);
            if (!assistantReply) {
              await markAssistantError();
              pushEvent({ type: "error", error: "Model returned an empty response." });
              pushEvent({ type: "done" });
              closeStream();
              return;
            }

            const { error: assistantUpdateError } = await dbClient
              .from("messages")
              .update({
                content: assistantReply,
                type: "text",
                file_url: null,
                attachments: null,
              })
              .eq("id", assistantMessageId)
              .eq("user_id", user.id)
              .eq("conversation_id", conversationId)
              .eq("role", "assistant");

            if (assistantUpdateError) {
              await markAssistantError();
              pushEvent({
                type: "error",
                error: "Failed to store regenerated assistant message.",
              });
              pushEvent({ type: "done" });
              closeStream();
              return;
            }

            const memorySourceMessages = [
              ...messagesUpToEdited,
              { role: "assistant" as const, content: assistantReply },
            ];

            void (async () => {
              try {
                await maybeRefreshConversationSummary({
                  dbClient,
                  openai,
                  userId: user.id,
                  conversationId,
                  model: selectedModel,
                  messagesAsc: memorySourceMessages,
                });
              } catch (conversationSummaryError) {
                console.error(
                  "Conversation summary refresh error (edit route):",
                  conversationSummaryError
                );
              }

              try {
                await maybeExtractMemoryCandidates({
                  dbClient,
                  openai,
                  userId: user.id,
                  conversationId,
                  model: selectedModel,
                  messagesAsc: memorySourceMessages,
                  enabled: memoryContext.globalMemoryEnabled,
                });
              } catch (memoryCandidateError) {
                console.error(
                  "Memory candidate extraction error (edit route):",
                  memoryCandidateError
                );
              }

              try {
                if (memoryContext.globalMemoryEnabled) {
                  await rebuildGlobalMemoryProfile({
                    dbClient,
                    userId: user.id,
                  });
                }
              } catch (memoryRebuildError) {
                console.error(
                  "Global memory profile rebuild error (edit route):",
                  memoryRebuildError
                );
              }
            })();

            pushEvent({
              type: "done",
              conversation_id: conversationId,
              edited_message_id: messageId,
              assistant_message_id: assistantMessageId,
              credits_remaining:
                typeof remainingCreditsAfterDebit === "number"
                  ? remainingCreditsAfterDebit
                  : undefined,
              model: selectedModel,
            });
            closeStream();
          } catch (error) {
            console.error("Edit/regenerate stream error:", error);
            await markAssistantError();
            pushEvent({ type: "error", error: "Failed to generate assistant response." });
            pushEvent({ type: "done" });
            closeStream();
          }
        })();
      },
    }),
    {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    }
  );
}
