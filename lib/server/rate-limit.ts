import { getSupabaseAdminClient } from "@/lib/server/supabase";

type ConsumeSharedRateLimitArgs = {
  scope: string;
  key: string;
  limit: number;
  windowSeconds: number;
};

export type SharedRateLimitDecision = {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAt: string | null;
};

type ConsumeRateLimitRow = {
  allowed: boolean | null;
  request_count: number | null;
  reset_at: string | null;
};

const toPositiveInteger = (value: number, fallback: number) => {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : fallback;
};

export const consumeSharedRateLimit = async ({
  scope,
  key,
  limit,
  windowSeconds,
}: ConsumeSharedRateLimitArgs): Promise<SharedRateLimitDecision> => {
  const normalizedScope = scope.trim();
  const normalizedKey = key.trim();

  if (!normalizedScope) {
    throw new Error("Rate limit scope is required.");
  }

  if (!normalizedKey) {
    throw new Error("Rate limit key is required.");
  }

  const normalizedLimit = toPositiveInteger(limit, 1);
  const normalizedWindowSeconds = toPositiveInteger(windowSeconds, 1);
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient.rpc("consume_rate_limit", {
    p_scope: normalizedScope,
    p_key: normalizedKey,
    p_limit: normalizedLimit,
    p_window_seconds: normalizedWindowSeconds,
  });

  if (error) {
    throw error;
  }

  const row = (Array.isArray(data) ? data[0] : data) as ConsumeRateLimitRow | null;

  if (!row) {
    throw new Error("Rate limit function returned no result.");
  }

  const count =
    typeof row.request_count === "number" && Number.isFinite(row.request_count)
      ? Math.max(0, Math.floor(row.request_count))
      : 0;
  const remaining = Math.max(0, normalizedLimit - count);

  return {
    allowed: Boolean(row.allowed),
    count,
    remaining,
    resetAt: typeof row.reset_at === "string" ? row.reset_at : null,
  };
};

