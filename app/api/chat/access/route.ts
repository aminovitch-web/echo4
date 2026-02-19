import { NextResponse } from "next/server";
import {
  canUserSendMessage,
  ensureUserBootstrap,
  FREE_TRIAL_MESSAGE_LIMIT,
} from "@/lib/server/billing";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    await ensureUserBootstrap(user.id, user.email ?? null);
    const accessDecision = await canUserSendMessage(user.id);

    return NextResponse.json({
      allowed: accessDecision.allowed,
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
      enforced_model: accessDecision.enforcedModel,
      allowed_models: accessDecision.allowedModels,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load access state.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
