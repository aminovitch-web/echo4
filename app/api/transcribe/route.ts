import OpenAI from "openai";
import { NextResponse } from "next/server";
import {
  canUserSendMessage,
  consumeSubscriptionCredit,
  ensureUserBootstrap,
  FREE_TRIAL_MESSAGE_LIMIT,
} from "@/lib/server/billing";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { consumeSharedRateLimit } from "@/lib/server/rate-limit";
import {
  recordAiRequestMetric,
  safeLogSystemEvent,
  touchUserLastActivity,
} from "@/lib/server/admin-observability";
import { getAdminSessionModeForUser, logSecurityEvent } from "@/lib/server/admin";
import { createAiDisabledResponse, getSystemSettings } from "@/lib/server/system-settings";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const REQUEST_LIMIT = 10;
const WINDOW_MS = 60_000;
const TRANSCRIPTION_MODEL =
  process.env.OPENAI_TRANSCRIBE_MODEL ?? "gpt-4o-mini-transcribe";
const TRANSCRIPTION_FALLBACK_MODEL = "whisper-1";

const getReadableTranscriptionError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return "Failed to transcribe audio.";
  }

  const maybeError = error as {
    message?: string;
    error?: { message?: string };
  };

  const nestedMessage = maybeError.error?.message?.trim();
  if (nestedMessage) {
    return nestedMessage;
  }

  const directMessage = maybeError.message?.trim();
  if (directMessage) {
    return directMessage;
  }

  return "Failed to transcribe audio.";
};

export async function POST(request: Request) {
  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey) {
    return NextResponse.json(
      { error: "Server configuration error." },
      { status: 500 }
    );
  }

  const systemSettings = await getSystemSettings();
  if (!systemSettings.aiRequestsEnabled) {
    return createAiDisabledResponse(systemSettings);
  }

  const { user } = await getAuthenticatedUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let rateLimitDecision: Awaited<ReturnType<typeof consumeSharedRateLimit>>;
  try {
    rateLimitDecision = await consumeSharedRateLimit({
      scope: "transcribe.post",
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
        route: "api/transcribe",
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
        enforcedModel: null,
        allowedModels: ["gpt-4o-mini", "gpt-4o", "gpt-4.1"],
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
        error: "Upgrade to continue using GPT-4 voice transcription.",
        paywall: true,
        trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
        trial_messages_used: accessDecision.trialMessagesUsed,
        trial_messages_remaining: accessDecision.trialMessagesRemaining,
      },
      { status: 402 }
    );
  }

  if (!isAdminUnlimitedMode && accessDecision.reason !== "active_subscription") {
    return NextResponse.json(
      {
        error:
          "Voice transcription is available on paid plans. Upgrade to continue.",
        paywall: true,
        trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
        trial_messages_used: accessDecision.trialMessagesUsed,
        trial_messages_remaining: accessDecision.trialMessagesRemaining,
      },
      { status: 402 }
    );
  }

  let remainingCreditsAfterDebit: number | null = accessDecision.creditsRemaining;
  if (!isAdminUnlimitedMode) {
    try {
      remainingCreditsAfterDebit = await consumeSubscriptionCredit(user.id, 1, {
        operation: "credit_debit",
        reason: "voice_transcription_subscription",
        source: "api.transcribe.post",
        metadata: {
          transcription_model: TRANSCRIPTION_MODEL,
        },
      });
    } catch {
      return NextResponse.json(
        { error: "Failed to consume subscription credits." },
        { status: 500 }
      );
    }

    if (remainingCreditsAfterDebit === null) {
      return NextResponse.json(
        {
          error: "No credits remaining for this billing period.",
          paywall: true,
          credits_remaining: 0,
        },
        { status: 402 }
      );
    }
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const audio = formData.get("audio");
  if (!(audio instanceof File)) {
    return NextResponse.json(
      { error: "Field `audio` is required." },
      { status: 400 }
    );
  }

  if (audio.size <= 0) {
    return NextResponse.json(
      { error: "Audio file is empty." },
      { status: 400 }
    );
  }

  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio file is too large (max 25MB)." },
      { status: 413 }
    );
  }

  if (audio.type && !audio.type.startsWith("audio/")) {
    return NextResponse.json(
      { error: "Invalid audio format. Please record again and retry." },
      { status: 400 }
    );
  }

  try {
    const openai = new OpenAI({ apiKey: openaiApiKey });

    const modelsToTry =
      TRANSCRIPTION_MODEL === TRANSCRIPTION_FALLBACK_MODEL
        ? [TRANSCRIPTION_FALLBACK_MODEL]
        : [TRANSCRIPTION_MODEL, TRANSCRIPTION_FALLBACK_MODEL];

    let lastError: unknown = null;
    for (const model of modelsToTry) {
      try {
        const result = await openai.audio.transcriptions.create({
          model,
          file: audio,
        });

        void recordAiRequestMetric({
          userId: user.id,
          route: "api/transcribe",
          model,
          success: true,
          inputChars: audio.size,
          outputChars: typeof result.text === "string" ? result.text.length : 0,
        });

        return NextResponse.json({
          text: result.text?.trim() ?? "",
          credits_remaining: remainingCreditsAfterDebit,
        });
      } catch (modelError) {
        lastError = modelError;
      }
    }

    throw lastError;
  } catch (error) {
    console.error("OpenAI transcription error:", error);
    void recordAiRequestMetric({
      userId: user.id,
      route: "api/transcribe",
      model: TRANSCRIPTION_MODEL,
      success: false,
      inputChars: audio.size,
      outputChars: 0,
      errorType: "openai_transcription_error",
      errorMessage: getReadableTranscriptionError(error),
    });
    void safeLogSystemEvent({
      eventType: "openai_api_error",
      severity: "error",
      userId: user.id,
      route: "api/transcribe",
      payload: {
        model: TRANSCRIPTION_MODEL,
        error: getReadableTranscriptionError(error),
      },
    });
    return NextResponse.json(
      { error: getReadableTranscriptionError(error) },
      { status: 500 }
    );
  }
}
