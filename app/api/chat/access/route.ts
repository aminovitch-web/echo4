import { NextResponse } from "next/server";
import {
  canUserSendMessage,
  ensureUserBootstrap,
  FREE_TRIAL_MESSAGE_LIMIT,
} from "@/lib/server/billing";
import {
  getAiRuntimeSettings,
  intersectEnabledModels,
} from "@/lib/server/ai-runtime-settings";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { createAiDisabledResponse, getSystemSettings } from "@/lib/server/system-settings";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const systemSettings = await getSystemSettings();
    if (!systemSettings.aiRequestsEnabled) {
      return createAiDisabledResponse(systemSettings);
    }

    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    await ensureUserBootstrap(user.id, user.email ?? null);
    const accessDecision = await canUserSendMessage(user.id);
    const aiRuntimeSettings = await getAiRuntimeSettings();
    const allowedModels = intersectEnabledModels(
      accessDecision.allowedModels,
      aiRuntimeSettings.enabledModels
    );
    const resolvedEnforcedModel =
      accessDecision.enforcedModel && allowedModels.includes(accessDecision.enforcedModel)
        ? accessDecision.enforcedModel
        : allowedModels.length === 1
          ? allowedModels[0]
          : null;
    const hasEnabledModelForAccess = allowedModels.length > 0;

    return NextResponse.json({
      allowed: accessDecision.allowed && hasEnabledModelForAccess,
      reason: accessDecision.reason,
      credits_remaining: accessDecision.creditsRemaining,
      trial_messages_limit: FREE_TRIAL_MESSAGE_LIMIT,
      trial_messages_used: accessDecision.trialMessagesUsed,
      trial_messages_remaining: accessDecision.trialMessagesRemaining,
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
      enforced_model: resolvedEnforcedModel,
      allowed_models: allowedModels,
      credits_locked: accessDecision.creditsLocked,
      daily_credit_cap: accessDecision.dailyCreditCap,
      daily_credits_used: accessDecision.dailyCreditsUsed,
      ...(hasEnabledModelForAccess
        ? {}
        : { error: "No AI model is currently enabled for your access profile." }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load access state.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
