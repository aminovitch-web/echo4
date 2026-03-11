import OpenAI from "openai";

const MODEL_CACHE_TTL_MS = 1000 * 60 * 5;
const FALLBACK_MODELS = ["gpt-4o", "gpt-4o-mini", "gpt-4.1"];

let cachedModelCatalog: { models: string[]; expiresAt: number } | null = null;
let inflightModelCatalogRequest: Promise<string[]> | null = null;

const normalizeModelId = (value: unknown) => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const uniqueSortedModels = (models: string[]) =>
  [...new Set(models)].sort((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: "base" })
  );

const loadOpenAiModelCatalog = async () => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return [...FALLBACK_MODELS];
  }

  const client = new OpenAI({ apiKey });
  const discoveredModelIds: string[] = [];

  let page = await client.models.list();
  for (const item of page.data) {
    const modelId = normalizeModelId(item?.id);
    if (modelId) {
      discoveredModelIds.push(modelId);
    }
  }

  while (page.hasNextPage()) {
    page = await page.getNextPage();
    for (const item of page.data) {
      const modelId = normalizeModelId(item?.id);
      if (modelId) {
        discoveredModelIds.push(modelId);
      }
    }
  }

  const normalized = uniqueSortedModels(discoveredModelIds);
  return normalized.length > 0 ? normalized : [...FALLBACK_MODELS];
};

export const getOpenAiModelCatalog = async () => {
  const now = Date.now();
  if (cachedModelCatalog && cachedModelCatalog.expiresAt > now) {
    return cachedModelCatalog.models;
  }

  if (!inflightModelCatalogRequest) {
    inflightModelCatalogRequest = loadOpenAiModelCatalog()
      .then((models) => {
        cachedModelCatalog = {
          models,
          expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
        };
        return models;
      })
      .finally(() => {
        inflightModelCatalogRequest = null;
      });
  }

  return inflightModelCatalogRequest;
};

export const resolveSuperAdminRequestedModel = (
  requestedModel: unknown,
  modelCatalog: string[],
  fallbackModel = "gpt-4o"
) => {
  const normalizedRequested = normalizeModelId(requestedModel);
  if (normalizedRequested && modelCatalog.includes(normalizedRequested)) {
    return normalizedRequested;
  }

  if (modelCatalog.includes(fallbackModel)) {
    return fallbackModel;
  }

  return modelCatalog[0] ?? fallbackModel;
};

