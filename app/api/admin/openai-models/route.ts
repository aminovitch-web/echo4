import { NextResponse } from "next/server";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { requireAdminFromBearer } from "@/lib/server/admin";
import { getOpenAiModelCatalog } from "@/lib/server/openai-models";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromBearer(request, { requireSuperAdmin: true });
    if (!guard.ok) {
      return guard.response;
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.openai_models.read",
      userId: guard.userId,
      userLimit: 30,
      ipLimit: 120,
      windowSeconds: 60,
      errorMessage: "Too many OpenAI catalog requests. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const models = await getOpenAiModelCatalog();
    const defaultModel = models.includes("gpt-4o") ? "gpt-4o" : models[0] ?? null;

    return NextResponse.json({
      models,
      default_model: defaultModel,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load OpenAI models.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

