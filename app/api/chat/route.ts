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

const REQUEST_LIMIT = 20;
const WINDOW_MS = 60_000;
const CONTEXT_CHAR_LIMIT = 12_000;
const RECENT_MESSAGES_LIMIT = 18;
const USER_MESSAGE_CAP = 500;
const MESSAGE_CHAR_LIMIT = 15_000;
const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const DEFAULT_CONVERSATION_TITLE = "New chat";
const MAX_CONVERSATION_TITLE_LENGTH = 60;
const TITLE_EARLY_MIN_MESSAGES = 2;
const TITLE_EARLY_MAX_MESSAGES = 4;
const TITLE_DEEP_MIN_TOTAL_MESSAGES = 6;
const TITLE_DEEP_MIN_USER_MESSAGES = 3;
const TITLE_DEEP_MIN_CONTEXT_CHARS = 700;
const TITLE_TIME_FALLBACK_MIN_MESSAGES = 2;
const TITLE_TIME_FALLBACK_AGE_MS = 1000 * 60 * 3;
const TITLE_PROVISIONAL_UPGRADE_MIN_MESSAGES = 5;
const TITLE_REGEN_MIN_MESSAGES_DELTA = 6;
const TITLE_TOPIC_SHIFT_THRESHOLD = 0.35;
const TITLE_MAX_SOURCE_MESSAGES = 40;
const TITLE_SOURCE_CHAR_LIMIT = 10_000;
const TITLE_CACHE_TTL_MS = 1000 * 60 * 60 * 6;
const TITLE_ATTEMPT_COOLDOWN_MS = 1000 * 60 * 2;

type TitleMode = "early" | "deep";
type TitleCacheEntry = {
  title: string;
  messageCount: number;
  topicSignature: string[];
  mode: TitleMode;
  lastAttemptAt: number;
  updatedAt: number;
};

const titleCache = new Map<string, TitleCacheEntry>();

type ChatBody = {
  message?: unknown;
  conversation_id?: unknown;
  attachments?: unknown;
  selected_model?: unknown;
};

type MessageAttachment = {
  type: "image";
  url: string;
};

type OpenAiStreamEvent = Record<string, unknown>;
type OpenAiResponseStream = AsyncIterable<OpenAiStreamEvent>;
type OpenAiInputMessage =
  | {
      role: "system" | "user" | "assistant";
      content: string;
    }
  | {
      role: "user";
      content: Array<
        | { type: "input_text"; text: string }
        | { type: "input_image"; image_url: string; detail: "auto" | "low" | "high" }
      >;
    };

const getInputMessageCharCount = (message: OpenAiInputMessage) => {
  if (typeof message.content === "string") {
    return message.content.length;
  }

  return message.content.reduce((sum, block) => {
    if (block.type === "input_text") {
      return sum + block.text.length;
    }
    return sum;
  }, 0);
};

type MessageRow = {
  id?: string;
  role: string;
  content: string | null;
  created_at?: string;
};

type MessageIdRow = {
  id: string;
};

type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "my",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "we",
  "with",
  "you",
  "your",
]);

const TITLE_TRAILING_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "au",
  "aux",
  "d",
  "de",
  "des",
  "du",
  "en",
  "et",
  "for",
  "la",
  "le",
  "les",
  "of",
  "or",
  "the",
  "to",
]);

const sanitizeConversationTitle = (value: string) => {
  const withoutQuotes = value.replace(/["'`]/g, "");
  const withoutEdgePunctuation = withoutQuotes
    .replace(/^[\s\p{P}\p{S}]+/gu, "")
    .replace(/[\s\p{P}\p{S}]+$/gu, "");
  const normalizedWhitespace = withoutEdgePunctuation.replace(/\s+/g, " ").trim();
  const words = normalizedWhitespace.split(" ").filter(Boolean).slice(0, 7);

  while (words.length > 0) {
    const lastWord = words[words.length - 1]?.toLowerCase();
    if (!lastWord || !TITLE_TRAILING_STOP_WORDS.has(lastWord)) {
      break;
    }
    words.pop();
  }

  return words.join(" ").slice(0, MAX_CONVERSATION_TITLE_LENGTH).trim();
};

const isGenericConversationTitle = (title: string) => {
  const normalized = title.trim().toLowerCase();
  return (
    normalized.length === 0 ||
    normalized === DEFAULT_CONVERSATION_TITLE.toLowerCase() ||
    normalized === "chat" ||
    normalized === "new conversation" ||
    normalized === "conversation"
  );
};

const hasValidTitleWordCount = (title: string) => {
  const wordCount = title.trim().split(/\s+/).filter(Boolean).length;
  return wordCount >= 3 && wordCount <= 7;
};

const tokenizeContent = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

const buildTopicSignature = (messages: ConversationMessage[]) => {
  const counts = new Map<string, number>();

  for (const message of messages) {
    const tokens = tokenizeContent(message.content);
    const weight = message.role === "user" ? 2 : 1;

    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + weight);
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([token]) => token);
};

const computeJaccardSimilarity = (left: string[], right: string[]) => {
  if (left.length === 0 && right.length === 0) {
    return 1;
  }

  if (left.length === 0 || right.length === 0) {
    return 0;
  }

  const leftSet = new Set(left);
  const rightSet = new Set(right);
  let intersection = 0;

  for (const token of leftSet) {
    if (rightSet.has(token)) {
      intersection += 1;
    }
  }

  const union = new Set([...leftSet, ...rightSet]).size;
  return union === 0 ? 0 : intersection / union;
};

const readTitleCache = (conversationId: string) => {
  const cacheEntry = titleCache.get(conversationId);
  if (!cacheEntry) {
    return null;
  }

  if (Date.now() - cacheEntry.updatedAt > TITLE_CACHE_TTL_MS) {
    titleCache.delete(conversationId);
    return null;
  }

  return cacheEntry;
};

const getParsedDateMs = (value: string | null) => {
  if (!value) {
    return null;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
};

const buildTitleSummaryInput = (messages: ConversationMessage[]) => {
  const scopedMessages = messages.slice(-TITLE_MAX_SOURCE_MESSAGES);
  let remainingChars = TITLE_SOURCE_CHAR_LIMIT;
  const chunks: string[] = [];

  for (let index = scopedMessages.length - 1; index >= 0; index -= 1) {
    const message = scopedMessages[index];
    const prefix = message.role === "user" ? "User" : "Assistant";
    const cleanContent = message.content.replace(/\s+/g, " ").trim();
    if (!cleanContent) {
      continue;
    }

    const maxContentLength = Math.max(remainingChars - 20, 0);
    if (maxContentLength <= 0) {
      break;
    }

    const cropped = cleanContent.slice(0, maxContentLength);
    const chunk = `${prefix}: ${cropped}`;

    if (chunk.length > remainingChars) {
      break;
    }

    chunks.push(chunk);
    remainingChars -= chunk.length;
  }

  return chunks.reverse().join("\n");
};

const buildFallbackTitleFromSignature = (signature: string[]) => {
  if (signature.length < 3) {
    return null;
  }

  const words = signature
    .slice(0, 5)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return sanitizeConversationTitle(words.join(" "));
};

const parseMessageAttachments = (
  value: unknown
): { attachments: MessageAttachment[]; valid: boolean } => {
  if (value == null) {
    return { attachments: [], valid: true };
  }

  if (!Array.isArray(value)) {
    return { attachments: [], valid: false };
  }

  const parsed: MessageAttachment[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      return { attachments: [], valid: false };
    }

    const type =
      "type" in entry && entry.type === "image" ? "image" : null;
    const url = "url" in entry && typeof entry.url === "string" ? entry.url.trim() : "";

    if (!type || !url) {
      return { attachments: [], valid: false };
    }

    parsed.push({ type, url });
  }

  return { attachments: parsed, valid: true };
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
  const code =
    nested && typeof nested.code === "string" ? nested.code : null;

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
    return NextResponse.json(
      { error: "Server configuration error." },
      { status: 500 }
    );
  }

  const systemSettings = await getSystemSettings();
  if (!systemSettings.aiRequestsEnabled) {
    return createAiDisabledResponse(systemSettings);
  }

  let body: ChatBody = {};
  let message = "";
  let conversationIdInput: unknown;
  let hasConversationIdField = false;
  const attachments: File[] = [];
  let messageAttachments: MessageAttachment[] = [];
  let selectedModelInput: unknown = null;

  const contentType = request.headers.get("content-type") ?? "";
  const isMultipartRequest = contentType.includes("multipart/form-data");

  if (isMultipartRequest) {
    let formData: FormData;

    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
    }

    const rawMessage = formData.get("message");
    message = typeof rawMessage === "string" ? rawMessage.trim() : "";
    hasConversationIdField = formData.has("conversation_id");
    conversationIdInput = formData.get("conversation_id");
    selectedModelInput = formData.get("selected_model");
    const rawAttachmentsJson = formData.get("attachments_json");

    if (typeof rawAttachmentsJson === "string" && rawAttachmentsJson.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawAttachmentsJson);
      } catch {
        return NextResponse.json(
          { error: "Invalid `attachments_json` payload." },
          { status: 400 }
        );
      }

      const parsed = parseMessageAttachments(parsedJson);
      if (!parsed.valid) {
        return NextResponse.json(
          { error: "Field `attachments_json` must be a valid image attachment array." },
          { status: 400 }
        );
      }
      messageAttachments = parsed.attachments;
    }

    const incomingAttachments = formData.getAll("attachments");
    for (const entry of incomingAttachments) {
      if (!(entry instanceof File)) {
        return NextResponse.json(
          { error: "Invalid attachment payload." },
          { status: 400 }
        );
      }

      attachments.push(entry);
    }
  } else {
    try {
      body = (await request.json()) as ChatBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    message = typeof body.message === "string" ? body.message.trim() : "";
    hasConversationIdField = Object.prototype.hasOwnProperty.call(
      body,
      "conversation_id"
    );
    conversationIdInput = body.conversation_id;
    selectedModelInput = body.selected_model;

    const parsed = parseMessageAttachments(body.attachments);
    if (!parsed.valid) {
      return NextResponse.json(
        { error: "Field `attachments` must be a valid image attachment array." },
        { status: 400 }
      );
    }
    messageAttachments = parsed.attachments;
  }

  const requestedModelId =
    typeof selectedModelInput === "string" ? selectedModelInput.trim() : "";
  let selectedModel: string = parseSelectedModel(selectedModelInput);
  const aiRuntimeSettings = await getAiRuntimeSettings();

  if (attachments.length > MAX_ATTACHMENTS) {
    return NextResponse.json(
      { error: `You can attach up to ${MAX_ATTACHMENTS} files per message.` },
      { status: 400 }
    );
  }

  for (const attachment of attachments) {
    if (attachment.size <= 0) {
      return NextResponse.json(
        { error: `Attachment \`${attachment.name}\` is empty.` },
        { status: 400 }
      );
    }

    if (attachment.size > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { error: `Attachment \`${attachment.name}\` exceeds the 10MB limit.` },
        { status: 413 }
      );
    }

    if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(attachment.type)) {
      return NextResponse.json(
        { error: `Attachment type is not supported for \`${attachment.name}\`.` },
        { status: 400 }
      );
    }
  }

  if (messageAttachments.length > MAX_ATTACHMENTS) {
    return NextResponse.json(
      { error: `You can attach up to ${MAX_ATTACHMENTS} images per message.` },
      { status: 400 }
    );
  }

  if (!message && attachments.length === 0 && messageAttachments.length === 0) {
    return NextResponse.json(
      { error: "Provide a message or at least one attachment." },
      { status: 400 }
    );
  }

  if (message.length > MESSAGE_CHAR_LIMIT) {
    return NextResponse.json(
      { error: `Message must be ${MESSAGE_CHAR_LIMIT} characters or fewer.` },
      { status: 400 }
    );
  }

  const userMessageContent = message;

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
      scope: "chat.post",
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
        route: "api/chat",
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
            ? "chat_message_trial"
            : accessDecision.reason === "credit_pack"
              ? "chat_message_credit_pack"
              : "chat_message_subscription",
        source: "api.chat.post",
        metadata: {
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

  const cleanupOldMessages = async () => {
    const { count, error: countError } = await dbClient
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id);

    if (countError) {
      throw countError;
    }

    const totalMessages = count ?? 0;
    if (totalMessages <= USER_MESSAGE_CAP) {
      return;
    }

    const deleteCount = totalMessages - USER_MESSAGE_CAP;
    const { data: oldestRows, error: oldestRowsError } = await dbClient
      .from("messages")
      .select("id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(deleteCount);

    if (oldestRowsError) {
      throw oldestRowsError;
    }

    const oldestIds = ((oldestRows as MessageIdRow[] | null) ?? []).map(
      (row) => row.id
    );

    if (oldestIds.length === 0) {
      return;
    }

    const { error: deleteError } = await dbClient
      .from("messages")
      .delete()
      .eq("user_id", user.id)
      .in("id", oldestIds);

    if (deleteError) {
      throw deleteError;
    }
  };

  if (!hasConversationIdField) {
    return NextResponse.json(
      { error: "Field `conversation_id` is required (use null for a new chat)." },
      { status: 400 }
    );
  }

  let conversationId: string;
  let conversationTitle: string;
  let conversationCreatedAt: string | null = null;

  if (typeof conversationIdInput === "string") {
    const trimmedConversationIdInput = conversationIdInput.trim();
    conversationIdInput =
      trimmedConversationIdInput.toLowerCase() === "null"
        ? null
        : trimmedConversationIdInput;
  }

  if (conversationIdInput === null) {
    const { data: newConversation, error: createConversationError } = await dbClient
      .from("conversations")
      .insert({
        user_id: user.id,
        title: DEFAULT_CONVERSATION_TITLE,
      })
      .select("id, title, created_at")
      .single();

    if (createConversationError || !newConversation?.id) {
      return NextResponse.json(
        { error: "Failed to create conversation." },
        { status: 500 }
      );
    }

    conversationId = newConversation.id as string;
    conversationTitle = (newConversation.title as string) || DEFAULT_CONVERSATION_TITLE;
    conversationCreatedAt =
      typeof newConversation.created_at === "string"
        ? newConversation.created_at
        : new Date().toISOString();
  } else if (typeof conversationIdInput === "string" && conversationIdInput.trim()) {
    conversationId = conversationIdInput.trim();

    const { data: existingConversation, error: existingConversationError } =
      await dbClient
        .from("conversations")
        .select("id, title, created_at, is_archived")
        .eq("id", conversationId)
        .eq("user_id", user.id)
        .maybeSingle();

    if (existingConversationError) {
      return NextResponse.json(
        { error: "Failed to validate conversation." },
        { status: 500 }
      );
    }

    if (!existingConversation) {
      return NextResponse.json(
        { error: "Conversation not found." },
        { status: 404 }
      );
    }

    if ((existingConversation as { is_archived?: boolean | null }).is_archived) {
      return NextResponse.json(
        { error: "This conversation is archived. Unarchive it before sending messages." },
        { status: 409 }
      );
    }

    conversationTitle =
      (existingConversation.title as string) || DEFAULT_CONVERSATION_TITLE;
    conversationCreatedAt =
      typeof existingConversation.created_at === "string"
        ? existingConversation.created_at
        : null;
  } else {
    return NextResponse.json(
      { error: "Field `conversation_id` must be a string or null." },
      { status: 400 }
    );
  }

  const { error: userMessageError } = await dbClient.from("messages").insert({
    user_id: user.id,
    conversation_id: conversationId,
    role: "user",
    content: userMessageContent,
    type: "text",
    file_url: null,
    attachments: messageAttachments.length > 0 ? messageAttachments : null,
  });

  if (userMessageError) {
    return NextResponse.json(
      { error: "Failed to store user message." },
      { status: 500 }
    );
  }

  try {
    await cleanupOldMessages();
  } catch {
    return NextResponse.json(
      { error: "Failed to clean up old messages." },
      { status: 500 }
    );
  }

  const { data: placeholderMessage, error: placeholderInsertError } = await dbClient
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

  if (placeholderInsertError || !placeholderMessage?.id) {
    return NextResponse.json(
      { error: "Failed to create assistant placeholder message." },
      { status: 500 }
    );
  }

  const placeholderId = placeholderMessage.id as string;

  const markAssistantError = async () => {
    await dbClient
      .from("messages")
      .update({ content: "[ERROR] Failed to generate reply." })
      .eq("id", placeholderId)
      .eq("user_id", user.id)
      .eq("conversation_id", conversationId)
      .eq("role", "assistant");
  };

  try {
    await cleanupOldMessages();
  } catch {
    await markAssistantError();
    return NextResponse.json(
      { error: "Failed to clean up old messages." },
      { status: 500 }
    );
  }

  const { data: historyRows, error: historyError } = await dbClient
    .from("messages")
    .select("role, content, created_at")
    .eq("user_id", user.id)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false });

  if (historyError) {
    await markAssistantError();
    return NextResponse.json(
      { error: "Failed to load conversation history." },
      { status: 500 }
    );
  }

  const allMessagesDesc = ((historyRows as MessageRow[] | null) ?? [])
    .filter(
      (historyMessage) => {
        if (
          historyMessage.role !== "user" &&
          historyMessage.role !== "assistant"
        ) {
          return false;
        }

        if (typeof historyMessage.content !== "string") {
          return false;
        }

        const trimmedContent = historyMessage.content.trim();
        return (
          trimmedContent.length > 0 &&
          !trimmedContent.startsWith("[ERROR]")
        );
      }
    )
    .map((historyMessage) => ({
      role: historyMessage.role as "user" | "assistant",
      content: historyMessage.content as string,
    }));

  const allMessagesAsc = [...allMessagesDesc].reverse();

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
    console.error("Failed to load chat memory context:", memoryContextError);
  }

  const selectedMessagesDesc: Array<{ role: "user" | "assistant"; content: string }> =
    [];
  let totalContextChars = 0;

  for (const historyMessage of allMessagesDesc) {
    if (selectedMessagesDesc.length >= RECENT_MESSAGES_LIMIT) {
      break;
    }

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

  const recentMessagesAsc = selectedMessagesDesc.reverse();

  const lastMessage = recentMessagesAsc[recentMessagesAsc.length - 1];
  const hasNewUserMessage =
    messageAttachments.length === 0 &&
    lastMessage?.role === "user" &&
    lastMessage.content === userMessageContent;

  const currentUserInputMessage: OpenAiInputMessage =
    messageAttachments.length > 0
      ? {
          role: "user",
          content: [
            ...(message.length > 0
              ? [{ type: "input_text" as const, text: message }]
              : []),
            ...messageAttachments.map((attachment) => ({
              type: "input_image" as const,
              image_url: attachment.url,
              detail: "auto" as const,
            })),
          ],
        }
      : {
          role: "user",
          content: userMessageContent,
        };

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
    ...recentMessagesAsc,
    ...(hasNewUserMessage
      ? []
      : [currentUserInputMessage]),
  ];
  const estimatedInputChars = openAiInput.reduce(
    (sum, inputMessage) => sum + getInputMessageCharCount(inputMessage),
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

            const reply = streamedReply.trim();

            if (!reply) {
              await markAssistantError();
              pushEvent({ type: "error", error: "Model returned an empty response." });
              pushEvent({ type: "done" });
              closeStream();
              return;
            }

            const { error: assistantMessageError } = await dbClient
              .from("messages")
              .update({ content: reply })
              .eq("id", placeholderId)
              .eq("user_id", user.id)
              .eq("conversation_id", conversationId)
              .eq("role", "assistant");

            if (assistantMessageError) {
              pushEvent({ type: "error", error: "Failed to store assistant message." });
              pushEvent({ type: "done" });
              closeStream();
              return;
            }

            const titleSourceMessages: ConversationMessage[] = [
              ...allMessagesAsc,
              { role: "assistant", content: reply },
            ];

            void (async () => {
              try {
                await maybeRefreshConversationSummary({
                  dbClient,
                  openai,
                  userId: user.id,
                  conversationId,
                  model: selectedModel,
                  messagesAsc: titleSourceMessages,
                });
              } catch (conversationSummaryError) {
                console.error(
                  "Conversation summary refresh error:",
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
                  messagesAsc: titleSourceMessages,
                  enabled: memoryContext.globalMemoryEnabled,
                });
              } catch (memoryCandidateError) {
                console.error(
                  "Memory candidate extraction error:",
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
                console.error("Global memory profile rebuild error:", memoryRebuildError);
              }
            })();

            const titleMessageCount = titleSourceMessages.length;
            const titleUserMessageCount = titleSourceMessages.filter(
              (conversationMessage) => conversationMessage.role === "user"
            ).length;
            const titleContextChars = titleSourceMessages.reduce(
              (sum, conversationMessage) => sum + conversationMessage.content.length,
              0
            );
            const topicSignature = buildTopicSignature(titleSourceMessages);
            const cacheEntry = readTitleCache(conversationId);
            const nowForTitle = Date.now();
            const isDefaultConversationTitle = isGenericConversationTitle(conversationTitle);
            const conversationAgeMs = (() => {
              const parsed = getParsedDateMs(conversationCreatedAt);
              return parsed ? Math.max(0, nowForTitle - parsed) : 0;
            })();

            const topicSimilarity = cacheEntry
              ? computeJaccardSimilarity(cacheEntry.topicSignature, topicSignature)
              : 0;
            const topicShiftDetected = cacheEntry
              ? topicSimilarity < TITLE_TOPIC_SHIFT_THRESHOLD
              : false;
            const messagesSinceCache = cacheEntry
              ? titleMessageCount - cacheEntry.messageCount
              : 0;
            const recentlyAttempted =
              cacheEntry &&
              nowForTitle - cacheEntry.lastAttemptAt < TITLE_ATTEMPT_COOLDOWN_MS;

            const shouldGenerateEarly =
              isDefaultConversationTitle &&
              titleMessageCount >= TITLE_EARLY_MIN_MESSAGES &&
              titleMessageCount <= TITLE_EARLY_MAX_MESSAGES &&
              topicSignature.length > 0;

            const shouldGenerateFromTimeFallback =
              isDefaultConversationTitle &&
              titleMessageCount >= TITLE_TIME_FALLBACK_MIN_MESSAGES &&
              conversationAgeMs >= TITLE_TIME_FALLBACK_AGE_MS &&
              topicSignature.length > 0;

            const shouldGenerateDeep =
              isDefaultConversationTitle &&
              titleMessageCount >= TITLE_DEEP_MIN_TOTAL_MESSAGES &&
              titleUserMessageCount >= TITLE_DEEP_MIN_USER_MESSAGES &&
              titleContextChars >= TITLE_DEEP_MIN_CONTEXT_CHARS &&
              topicSignature.length > 0;

            const shouldUpgradeProvisional =
              cacheEntry?.mode === "early" &&
              titleMessageCount >=
                cacheEntry.messageCount + TITLE_PROVISIONAL_UPGRADE_MIN_MESSAGES &&
              (topicShiftDetected || titleMessageCount >= TITLE_DEEP_MIN_TOTAL_MESSAGES);

            const shouldRegenerateDeep =
              !isDefaultConversationTitle &&
              Boolean(cacheEntry) &&
              messagesSinceCache >= TITLE_REGEN_MIN_MESSAGES_DELTA &&
              topicShiftDetected;

            let titleGenerationMode: TitleMode | null = null;

            if (!recentlyAttempted) {
              if (shouldGenerateDeep || shouldUpgradeProvisional || shouldRegenerateDeep) {
                titleGenerationMode = "deep";
              } else if (shouldGenerateEarly || shouldGenerateFromTimeFallback) {
                titleGenerationMode = "early";
              }
            }

            if (
              !cacheEntry &&
              !isDefaultConversationTitle &&
              topicSignature.length > 0
            ) {
              titleCache.set(conversationId, {
                title: conversationTitle,
                messageCount: titleMessageCount,
                topicSignature,
                mode: "deep",
                lastAttemptAt: nowForTitle,
                updatedAt: nowForTitle,
              });
            }

            if (titleGenerationMode) {
              let generatedConversationTitle: string | null = null;
              const attemptStartedAt = Date.now();

              try {
                const titleSummary = buildTitleSummaryInput(titleSourceMessages);
                if (titleSummary) {
                  const titleSystemPrompt =
                    titleGenerationMode === "early"
                      ? "Generate a concise provisional chat title from limited context. Output only one title of 3 to 7 words, no quotes."
                      : "Generate a precise chat title from full conversation context. Output only one title of 3 to 7 words, no quotes.";

                  const titleResponse = await openai.responses.create({
                    model: selectedModel,
                    input: [
                      {
                        role: "system",
                        content: titleSystemPrompt,
                      },
                      {
                        role: "user",
                        content: `Create a concise title that reflects the main conversation topic. Avoid generic labels.\n\n${titleSummary}`,
                      },
                    ],
                  });

                  const sanitizedTitle = sanitizeConversationTitle(
                    titleResponse.output_text?.trim() ?? ""
                  );

                  if (
                    sanitizedTitle &&
                    hasValidTitleWordCount(sanitizedTitle) &&
                    !isGenericConversationTitle(sanitizedTitle)
                  ) {
                    generatedConversationTitle = sanitizedTitle;
                  }
                }
              } catch (titleError) {
                console.error("Conversation title generation error:", titleError);
              }

              if (!generatedConversationTitle && isDefaultConversationTitle) {
                const fallbackTitle = buildFallbackTitleFromSignature(topicSignature);
                if (fallbackTitle && hasValidTitleWordCount(fallbackTitle)) {
                  generatedConversationTitle = fallbackTitle;
                }
              }

              if (
                generatedConversationTitle &&
                generatedConversationTitle.toLowerCase() !==
                  conversationTitle.toLowerCase()
              ) {
                const { error: updateConversationTitleError } = await dbClient
                  .from("conversations")
                  .update({ title: generatedConversationTitle })
                  .eq("id", conversationId)
                  .eq("user_id", user.id);

                if (updateConversationTitleError) {
                  console.error(
                    "Conversation title update error:",
                    updateConversationTitleError
                  );
                } else {
                  conversationTitle = generatedConversationTitle;
                }
              }

              titleCache.set(conversationId, {
                title: generatedConversationTitle ?? conversationTitle,
                messageCount: titleMessageCount,
                topicSignature,
                mode:
                  generatedConversationTitle && titleGenerationMode === "deep"
                    ? "deep"
                    : titleGenerationMode,
                lastAttemptAt: attemptStartedAt,
                updatedAt: Date.now(),
              });
            }

            const finalTelemetry = usageTokensFromProvider
              ? buildAiCostTelemetry({
                  model: selectedModel,
                  requestTokens: usageTokensFromProvider.requestTokens,
                  responseTokens: usageTokensFromProvider.responseTokens,
                })
              : buildEstimatedAiCostTelemetryFromChars({
                  model: selectedModel,
                  inputChars: estimatedInputChars,
                  outputChars: reply.length,
                });
            const projection = buildCostProjection(
              finalTelemetry.requestTokens,
              finalTelemetry.responseTokens,
              finalTelemetry.totalCostUsd
            );

            const nextRemainingCredits = remainingCreditsAfterDebit;

            void recordAiRequestMetric({
              userId: user.id,
              route: "api/chat",
              model: selectedModel,
              success: true,
              inputChars: estimatedInputChars,
              outputChars: reply.length,
            });

            pushEvent({
              type: "done",
              conversation_id: conversationId,
              credits_remaining:
                typeof nextRemainingCredits === "number"
                  ? nextRemainingCredits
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
            closeStream();
          } catch (error) {
            console.error("OpenAI API error:", error);
            void recordAiRequestMetric({
              userId: user.id,
              route: "api/chat",
              model: selectedModel,
              success: false,
              inputChars: estimatedInputChars,
              outputChars: 0,
              errorType: "openai_api_error",
              errorMessage: error instanceof Error ? error.message : "Failed to generate response.",
            });
            void safeLogSystemEvent({
              eventType: "openai_api_error",
              severity: "error",
              userId: user.id,
              route: "api/chat",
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
                : "Failed to generate response.",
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

