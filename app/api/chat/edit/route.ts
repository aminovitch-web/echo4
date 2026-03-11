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
  type ChatModel,
  parseSelectedModel,
} from "@/lib/server/chat-prompt";
import {
  getAiRuntimeSettings,
  intersectEnabledModels,
} from "@/lib/server/ai-runtime-settings";
import { consumeSharedRateLimit } from "@/lib/server/rate-limit";
import {
  buildAiCostTelemetry,
  buildEstimatedAiCostTelemetryFromChars,
  recordAiRequestMetric,
  safeLogSystemEvent,
  touchUserLastActivity,
} from "@/lib/server/admin-observability";
import {
  getAdminRoleByUserId,
  getAdminSessionModeForUser,
  logSecurityEvent,
} from "@/lib/server/admin";
import {
  getOpenAiModelCatalog,
  resolveSuperAdminRequestedModel,
} from "@/lib/server/openai-models";
import { createAiDisabledResponse, getSystemSettings } from "@/lib/server/system-settings";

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

type OpenAiStreamEvent = Record<string, unknown>;
type OpenAiResponseStream = AsyncIterable<OpenAiStreamEvent>;

const normalizeContent = (value: string | null) => {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
};

const getOpenAiErrorMessage = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return "Unknown OpenAI error.";
  }

  const maybeError = error as {
    message?: unknown;
    error?: { message?: unknown; type?: unknown; code?: unknown };
    status?: unknown;
  };
  const nested = maybeError.error;
  const message =
    (typeof nested?.message === "string" ? nested.message : null) ??
    (typeof maybeError.message === "string" ? maybeError.message : null) ??
    "Unknown OpenAI error.";
  const status =
    typeof maybeError.status === "number" && Number.isFinite(maybeError.status)
      ? maybeError.status
      : null;
  const code = nested && typeof nested.code === "string" ? nested.code : null;

  return status || code
    ? `${message}${status ? ` (status ${status})` : ""}${code ? ` [${code}]` : ""}`
    : message;
};

const isUnsupportedModelTuningError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    message?: unknown;
    status?: unknown;
    error?: { message?: unknown };
  };
  const status =
    typeof maybeError.status === "number" && Number.isFinite(maybeError.status)
      ? maybeError.status
      : null;
  const rawMessage =
    (maybeError.error && typeof maybeError.error.message === "string"
      ? maybeError.error.message
      : null) ??
    (typeof maybeError.message === "string" ? maybeError.message : "");
  const normalized = rawMessage.toLowerCase();

  if (status !== 400) {
    return false;
  }

  return (
    normalized.includes("unsupported parameter") ||
    normalized.includes("unknown parameter") ||
    normalized.includes("not supported") ||
    normalized.includes("temperature") ||
    normalized.includes("top_p") ||
    normalized.includes("frequency_penalty") ||
    normalized.includes("presence_penalty") ||
    normalized.includes("max_output_tokens")
  );
};

const createResponseStreamWithFallback = async ({
  openai,
  model,
  input,
  aiRuntimeSettings,
  signal,
}: {
  openai: OpenAI;
  model: string;
  input: OpenAiInputMessage[];
  aiRuntimeSettings: {
    temperature: number;
    topP: number;
    maxOutputTokens: number;
    frequencyPenalty: number;
    presencePenalty: number;
  };
  signal: AbortSignal;
}): Promise<OpenAiResponseStream> => {
  const fullPayload = {
    model,
    input,
    temperature: aiRuntimeSettings.temperature,
    top_p: aiRuntimeSettings.topP,
    max_output_tokens: aiRuntimeSettings.maxOutputTokens,
    frequency_penalty: aiRuntimeSettings.frequencyPenalty,
    presence_penalty: aiRuntimeSettings.presencePenalty,
    stream: true,
  } as Record<string, unknown>;

  try {
    return (await openai.responses.create(fullPayload as never, {
      signal,
    })) as unknown as OpenAiResponseStream;
  } catch (error) {
    if (!isUnsupportedModelTuningError(error)) {
      throw error;
    }

    const fallbackPayload = {
      model,
      input,
      stream: true,
    } as Record<string, unknown>;

    return (await openai.responses.create(fallbackPayload as never, {
      signal,
    })) as unknown as OpenAiResponseStream;
  }
};

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey || !supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: "Server configuration error." }, { status: 500 });
  }

  const systemSettings = await getSystemSettings();
  if (!systemSettings.aiRequestsEnabled) {
    return createAiDisabledResponse(systemSettings);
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
  const requestedModelId =
    typeof body.selected_model === "string" ? body.selected_model.trim() : "";
  let selectedModel: string = parseSelectedModel(body.selected_model);
  const aiRuntimeSettings = await getAiRuntimeSettings();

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

    void logSecurityEvent({
      eventType: "suspicious_activity",
      userId: user.id,
      request,
      metadata: {
        route: "api/chat/edit",
        reason: "rate_limit_exceeded",
        retry_after_seconds: retryAfterSeconds,
      },
    });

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

  void touchUserLastActivity(user.id);

  let isSuperAdminRole = false;
  try {
    const adminRole = await getAdminRoleByUserId(user.id);
    isSuperAdminRole = adminRole === "super_admin";
  } catch {
    isSuperAdminRole = false;
  }

  let accessDecision: Awaited<ReturnType<typeof canUserSendMessage>>;
  let isAdminUnlimitedMode = false;

  try {
    const adminMode = await getAdminSessionModeForUser(request, user.id);
    if (adminMode === "unlimited") {
      isAdminUnlimitedMode = true;
      accessDecision = {
        allowed: true,
        reason: "active_subscription",
        activePlan: {
          userId: user.id,
          planId: "super_admin_unlimited",
          status: "active",
          currentPeriodStart: null,
          currentPeriodEnd: null,
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          displayName: "Super Admin Unlimited",
          monthlyCredits: null,
          priceCents: 0,
          currency: "eur",
          stripePriceId: null,
        },
        trialMessagesUsed: 0,
        trialMessagesRemaining: 0,
        creditsRemaining: 999999,
        enforcedModel: "gpt-4o",
        allowedModels: ["gpt-4o"],
        creditsLocked: false,
        dailyCreditCap: null,
        dailyCreditsUsed: 0,
      };
    } else {
      accessDecision = await canUserSendMessage(user.id);
    }
  } catch {
    return NextResponse.json(
      { error: "Failed to evaluate access permissions." },
      { status: 500 }
    );
  }

  if (!accessDecision.allowed) {
    if (accessDecision.reason === "credits_locked") {
      return NextResponse.json(
        {
          error: "Your credits are currently locked. Contact support.",
          code: "CREDITS_LOCKED",
          credits_locked: true,
        },
        { status: 403 }
      );
    }

    if (accessDecision.reason === "daily_credit_cap_exceeded") {
      return NextResponse.json(
        {
          error: "Daily credit cap reached for this account.",
          code: "DAILY_CREDIT_CAP_EXCEEDED",
          daily_credit_cap: accessDecision.dailyCreditCap,
          daily_credits_used: accessDecision.dailyCreditsUsed,
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      {
        error: "Upgrade to continue.",
        paywall: true,
        reason: accessDecision.reason,
        active_plan: accessDecision.activePlan
          ? {
              id: accessDecision.activePlan.planId,
              display_name: accessDecision.activePlan.displayName,
              status: accessDecision.activePlan.status,
              current_period_start: accessDecision.activePlan.currentPeriodStart,
              current_period_end: accessDecision.activePlan.currentPeriodEnd,
              monthly_credits: accessDecision.activePlan.monthlyCredits,
              price_cents: accessDecision.activePlan.priceCents,
              currency: accessDecision.activePlan.currency,
            }
          : null,
        trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
        trial_messages_used: accessDecision.trialMessagesUsed,
        trial_messages_remaining: accessDecision.trialMessagesRemaining,
      },
      { status: 402 }
    );
  }

  const runtimeAllowedModels: ChatModel[] = isAdminUnlimitedMode
    ? ["gpt-4o"]
    : intersectEnabledModels(accessDecision.allowedModels, aiRuntimeSettings.enabledModels);

  if (!isSuperAdminRole && runtimeAllowedModels.length === 0) {
    return NextResponse.json(
      { error: "No AI model is currently enabled for this account profile." },
      { status: 503 }
    );
  }

  if (isSuperAdminRole) {
    let modelCatalog: string[];
    try {
      modelCatalog = await getOpenAiModelCatalog();
    } catch {
      modelCatalog = ["gpt-4o"];
    }

    selectedModel = resolveSuperAdminRequestedModel(
      requestedModelId,
      modelCatalog,
      "gpt-4o"
    );
  } else if (
    accessDecision.enforcedModel &&
    runtimeAllowedModels.includes(accessDecision.enforcedModel)
  ) {
    selectedModel = accessDecision.enforcedModel;
  } else if (!isModelAllowedForAccess(parseSelectedModel(selectedModel), { allowedModels: runtimeAllowedModels })) {
    selectedModel = runtimeAllowedModels.includes(aiRuntimeSettings.defaultModel)
      ? aiRuntimeSettings.defaultModel
      : runtimeAllowedModels[0];
  }

  let remainingCreditsAfterDebit = accessDecision.creditsRemaining ?? null;

  if (
    !isAdminUnlimitedMode &&
    (accessDecision.reason === "active_subscription" ||
      accessDecision.reason === "trial" ||
      accessDecision.reason === "credit_pack")
  ) {
    try {
      remainingCreditsAfterDebit = await consumeSubscriptionCredit(user.id, 1, {
        operation: "credit_debit",
        reason:
          accessDecision.reason === "trial"
            ? "edit_regenerate_trial"
            : accessDecision.reason === "credit_pack"
              ? "edit_regenerate_credit_pack"
              : "edit_regenerate_subscription",
        source: "api.chat.edit.post",
        metadata: {
          conversation_id: conversationId,
          message_id: messageId,
          selected_model: selectedModel,
        },
      });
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
          reason: isTrial ? "trial_exhausted" : "subscription_credits_exhausted",
          active_plan: accessDecision.activePlan
            ? {
                id: accessDecision.activePlan.planId,
                display_name: accessDecision.activePlan.displayName,
                status: accessDecision.activePlan.status,
                current_period_start: accessDecision.activePlan.currentPeriodStart,
                current_period_end: accessDecision.activePlan.currentPeriodEnd,
                monthly_credits: accessDecision.activePlan.monthlyCredits,
                price_cents: accessDecision.activePlan.priceCents,
                currency: accessDecision.activePlan.currency,
              }
            : null,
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
    ...[aiRuntimeSettings.systemPromptEngine, aiRuntimeSettings.systemPromptCopilot]
      .map((prompt) => prompt.trim())
      .filter((prompt) => prompt.length > 0)
      .map((content) => ({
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
  const estimatedInputChars = openAiInput.reduce(
    (sum, inputMessage) => sum + inputMessage.content.length,
    0
  );
  const buildCostProjection = (requestTokens: number, responseTokens: number, totalCostUsd: number) => ({
    projected_messages: 30,
    projected_total_tokens: (requestTokens + responseTokens) * 30,
    projected_total_cost_usd: Number((totalCostUsd * 30).toFixed(6)),
  });
  const initialTelemetry = buildEstimatedAiCostTelemetryFromChars({
    model: selectedModel,
    inputChars: estimatedInputChars,
    outputChars: 0,
  });
  const initialProjection = buildCostProjection(
    initialTelemetry.requestTokens,
    initialTelemetry.responseTokens,
    initialTelemetry.totalCostUsd
  );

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
              telemetry: {
                request_tokens: initialTelemetry.requestTokens,
                response_tokens: initialTelemetry.responseTokens,
                total_tokens: initialTelemetry.totalTokens,
                request_cost_usd: initialTelemetry.requestCostUsd,
                response_cost_usd: initialTelemetry.responseCostUsd,
                total_cost_usd: initialTelemetry.totalCostUsd,
              },
              projection: initialProjection,
            });

            const responseStream = await createResponseStreamWithFallback({
              openai,
              model: selectedModel,
              input: openAiInput,
              aiRuntimeSettings,
              signal: request.signal,
            });

            let streamedReply = "";
            let usageTokensFromProvider: {
              requestTokens: number;
              responseTokens: number;
              totalTokens: number;
            } | null = null;

            for await (const event of responseStream) {
              const eventType = typeof event.type === "string" ? event.type : "";
              if (eventType === "response.completed") {
                const maybeResponse =
                  event.response && typeof event.response === "object"
                    ? (event.response as { usage?: unknown })
                    : null;
                const maybeUsage =
                  maybeResponse?.usage && typeof maybeResponse.usage === "object"
                    ? (maybeResponse.usage as {
                        input_tokens?: unknown;
                        output_tokens?: unknown;
                        total_tokens?: unknown;
                      })
                    : null;
                if (maybeUsage) {
                  const requestTokens =
                    typeof maybeUsage.input_tokens === "number" &&
                    Number.isFinite(maybeUsage.input_tokens) &&
                    maybeUsage.input_tokens >= 0
                      ? Math.floor(maybeUsage.input_tokens)
                      : 0;
                  const responseTokens =
                    typeof maybeUsage.output_tokens === "number" &&
                    Number.isFinite(maybeUsage.output_tokens) &&
                    maybeUsage.output_tokens >= 0
                      ? Math.floor(maybeUsage.output_tokens)
                      : 0;
                  const totalTokensRaw =
                    typeof maybeUsage.total_tokens === "number" &&
                    Number.isFinite(maybeUsage.total_tokens) &&
                    maybeUsage.total_tokens >= 0
                      ? Math.floor(maybeUsage.total_tokens)
                      : requestTokens + responseTokens;

                  usageTokensFromProvider = {
                    requestTokens,
                    responseTokens,
                    totalTokens: Math.max(totalTokensRaw, requestTokens + responseTokens),
                  };
                }
                continue;
              }

              if (eventType !== "response.output_text.delta") {
                continue;
              }

              const delta = typeof event.delta === "string" ? event.delta : "";
              if (!delta) {
                continue;
              }

              streamedReply += delta;
              pushEvent({ type: "delta", text: delta });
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

            const finalTelemetry = usageTokensFromProvider
              ? buildAiCostTelemetry({
                  model: selectedModel,
                  requestTokens: usageTokensFromProvider.requestTokens,
                  responseTokens: usageTokensFromProvider.responseTokens,
                })
              : buildEstimatedAiCostTelemetryFromChars({
                  model: selectedModel,
                  inputChars: estimatedInputChars,
                  outputChars: assistantReply.length,
                });
            const projection = buildCostProjection(
              finalTelemetry.requestTokens,
              finalTelemetry.responseTokens,
              finalTelemetry.totalCostUsd
            );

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
              telemetry: {
                request_tokens: finalTelemetry.requestTokens,
                response_tokens: finalTelemetry.responseTokens,
                total_tokens: finalTelemetry.totalTokens,
                request_cost_usd: finalTelemetry.requestCostUsd,
                response_cost_usd: finalTelemetry.responseCostUsd,
                total_cost_usd: finalTelemetry.totalCostUsd,
              },
              projection,
            });
            void recordAiRequestMetric({
              userId: user.id,
              route: "api/chat/edit",
              model: selectedModel,
              success: true,
              inputChars: estimatedInputChars,
              outputChars: assistantReply.length,
            });
            closeStream();
          } catch (error) {
            console.error("Edit/regenerate stream error:", error);
            void recordAiRequestMetric({
              userId: user.id,
              route: "api/chat/edit",
              model: selectedModel,
              success: false,
              inputChars: estimatedInputChars,
              outputChars: 0,
              errorType: "openai_api_error",
              errorMessage:
                error instanceof Error ? error.message : "Failed to generate assistant response.",
            });
            void safeLogSystemEvent({
              eventType: "openai_api_error",
              severity: "error",
              userId: user.id,
              route: "api/chat/edit",
              payload: {
                model: selectedModel,
                error: error instanceof Error ? error.message : String(error),
              },
            });
            await markAssistantError();
            const openAiErrorMessage = getOpenAiErrorMessage(error);
            pushEvent({
              type: "error",
              error: isSuperAdminRole
                ? `Model request failed (${selectedModel}): ${openAiErrorMessage}`
                : "Failed to generate assistant response.",
            });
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
