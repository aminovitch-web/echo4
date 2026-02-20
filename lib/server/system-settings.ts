import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

type SystemSettingsRow = {
  id: string;
  ai_requests_enabled: boolean | null;
  stripe_enabled: boolean | null;
  maintenance_mode: boolean | null;
  updated_at: string | null;
};

export type SystemSettings = {
  aiRequestsEnabled: boolean;
  stripeEnabled: boolean;
  maintenanceMode: boolean;
  updatedAt: string | null;
};

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  aiRequestsEnabled: true,
  stripeEnabled: true,
  maintenanceMode: false,
  updatedAt: null,
};

const CACHE_TTL_MS = 5_000;
let cachedSettings: { value: SystemSettings; expiresAt: number } | null = null;

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42P01" || maybeError.code === "PGRST205") {
    return true;
  }

  const errorText = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") && errorText.includes("schema cache"))
  );
};

const asBoolean = (value: unknown, fallback: boolean) =>
  typeof value === "boolean" ? value : fallback;

const normalizeSystemSettings = (
  row: Partial<SystemSettingsRow> | null | undefined
): SystemSettings => ({
  aiRequestsEnabled: asBoolean(row?.ai_requests_enabled, DEFAULT_SYSTEM_SETTINGS.aiRequestsEnabled),
  stripeEnabled: asBoolean(row?.stripe_enabled, DEFAULT_SYSTEM_SETTINGS.stripeEnabled),
  maintenanceMode: asBoolean(row?.maintenance_mode, DEFAULT_SYSTEM_SETTINGS.maintenanceMode),
  updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
});

const cacheSettings = (settings: SystemSettings) => {
  cachedSettings = {
    value: settings,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
};

const readCachedSettings = () => {
  if (!cachedSettings) {
    return null;
  }

  if (Date.now() >= cachedSettings.expiresAt) {
    cachedSettings = null;
    return null;
  }

  return cachedSettings.value;
};

export const clearSystemSettingsCache = () => {
  cachedSettings = null;
};

export const getSystemSettings = async (options?: { skipCache?: boolean }) => {
  if (!options?.skipCache) {
    const cacheHit = readCachedSettings();
    if (cacheHit) {
      return cacheHit;
    }
  }

  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("system_settings")
    .select("id, ai_requests_enabled, stripe_enabled, maintenance_mode, updated_at")
    .eq("id", "default")
    .maybeSingle();

  if (error) {
    if (isMissingRelationError(error)) {
      cacheSettings(DEFAULT_SYSTEM_SETTINGS);
      return DEFAULT_SYSTEM_SETTINGS;
    }
    throw error;
  }

  const settings = normalizeSystemSettings((data as SystemSettingsRow | null) ?? null);
  cacheSettings(settings);
  return settings;
};

export const upsertSystemSettings = async (input: {
  aiRequestsEnabled: boolean;
  stripeEnabled: boolean;
  maintenanceMode: boolean;
  updatedBy?: string | null;
}) => {
  const adminClient = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { error } = await adminClient.from("system_settings").upsert(
    {
      id: "default",
      ai_requests_enabled: input.aiRequestsEnabled,
      stripe_enabled: input.stripeEnabled,
      maintenance_mode: input.maintenanceMode,
      updated_by: input.updatedBy ?? null,
      updated_at: nowIso,
    },
    { onConflict: "id" }
  );

  if (error) {
    throw error;
  }

  const next: SystemSettings = {
    aiRequestsEnabled: input.aiRequestsEnabled,
    stripeEnabled: input.stripeEnabled,
    maintenanceMode: input.maintenanceMode,
    updatedAt: nowIso,
  };
  cacheSettings(next);
  return next;
};

export const createAiDisabledResponse = (settings: SystemSettings) =>
  NextResponse.json(
    {
      error: "AI requests are temporarily disabled.",
      code: "AI_REQUESTS_DISABLED",
      ai_requests_enabled: false,
      maintenance_mode: settings.maintenanceMode,
    },
    { status: 503 }
  );

export const createStripeDisabledResponse = (settings: SystemSettings) =>
  NextResponse.json(
    {
      error: "Stripe processing is temporarily disabled.",
      code: "STRIPE_DISABLED",
      stripe_enabled: false,
      maintenance_mode: settings.maintenanceMode,
    },
    { status: 503 }
  );
