"use client";

import { FormEvent, useEffect, useState } from "react";

type ToolResponse = {
  error?: string;
  [key: string]: unknown;
};

type SystemSettingsResponse = {
  settings?: {
    ai_requests_enabled?: boolean;
    stripe_enabled?: boolean;
    maintenance_mode?: boolean;
    updated_at?: string | null;
  };
  error?: string;
};

type AdminModeResponse = {
  mode?: "standard" | "unlimited";
  can_set_unlimited?: boolean;
  error?: string;
};

const parseApiError = (payload: unknown): string | null => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const maybePayload = payload as { error?: unknown };
  if (typeof maybePayload.error === "string" && maybePayload.error.trim().length > 0) {
    return maybePayload.error.trim();
  }

  return null;
};

const prettyJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

const formatDate = (value: string | null | undefined) => {
  if (!value) {
    return "-";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return parsed.toLocaleString();
};

export default function AdminSystemToolsPage() {
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [settingsError, setSettingsError] = useState("");
  const [adminModeError, setAdminModeError] = useState("");
  const [adminModeLoading, setAdminModeLoading] = useState(true);
  const [adminModeSaving, setAdminModeSaving] = useState(false);
  const [adminMode, setAdminMode] = useState<"standard" | "unlimited">("standard");
  const [canSetUnlimited, setCanSetUnlimited] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsUpdatedAt, setSettingsUpdatedAt] = useState<string | null>(null);
  const [settings, setSettings] = useState({
    aiRequestsEnabled: true,
    stripeEnabled: true,
    maintenanceMode: false,
  });

  const [renewalUserId, setRenewalUserId] = useState("");
  const [renewalPlanId, setRenewalPlanId] = useState("regular");
  const [purchaseUserId, setPurchaseUserId] = useState("");
  const [purchasePackId, setPurchasePackId] = useState("");
  const [webhookEventId, setWebhookEventId] = useState("");
  const [reconcileUserId, setReconcileUserId] = useState("");

  const loadSystemSettings = async () => {
    setSettingsLoading(true);
    setSettingsError("");

    try {
      const response = await fetch("/api/admin/system-settings", { method: "GET" });
      const payload = (await response.json().catch(() => ({}))) as SystemSettingsResponse;
      if (!response.ok) {
        throw new Error(
          parseApiError(payload) || `Failed to load system settings (HTTP ${response.status}).`
        );
      }

      setSettings({
        aiRequestsEnabled: payload.settings?.ai_requests_enabled !== false,
        stripeEnabled: payload.settings?.stripe_enabled !== false,
        maintenanceMode: payload.settings?.maintenance_mode === true,
      });
      setSettingsUpdatedAt(payload.settings?.updated_at ?? null);
    } catch (settingsLoadError) {
      setSettingsError(
        settingsLoadError instanceof Error
          ? settingsLoadError.message
          : "Failed to load system settings."
      );
    } finally {
      setSettingsLoading(false);
    }
  };

  const loadAdminMode = async () => {
    setAdminModeLoading(true);
    setAdminModeError("");

    try {
      const response = await fetch("/api/admin/mode", { method: "GET" });
      const payload = (await response.json().catch(() => ({}))) as AdminModeResponse;
      if (!response.ok) {
        throw new Error(parseApiError(payload) || `Failed to load admin mode (HTTP ${response.status}).`);
      }

      setAdminMode(payload.mode === "unlimited" ? "unlimited" : "standard");
      setCanSetUnlimited(payload.can_set_unlimited === true);
    } catch (adminModeLoadError) {
      setAdminModeError(
        adminModeLoadError instanceof Error
          ? adminModeLoadError.message
          : "Failed to load admin mode."
      );
    } finally {
      setAdminModeLoading(false);
    }
  };

  const updateAdminMode = async (nextMode: "standard" | "unlimited") => {
    setAdminModeSaving(true);
    setAdminModeError("");

    try {
      const response = await fetch("/api/admin/mode", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode: nextMode }),
      });
      const payload = (await response.json().catch(() => ({}))) as AdminModeResponse;
      if (!response.ok) {
        throw new Error(parseApiError(payload) || `Failed to update admin mode (HTTP ${response.status}).`);
      }

      const resolvedMode = payload.mode === "unlimited" ? "unlimited" : "standard";
      setAdminMode(resolvedMode);
      setCanSetUnlimited(payload.can_set_unlimited === true);
      setResult({
        ok: true,
        action: "update_admin_mode",
        mode: resolvedMode,
      });
    } catch (adminModeUpdateError) {
      setAdminModeError(
        adminModeUpdateError instanceof Error
          ? adminModeUpdateError.message
          : "Failed to update admin mode."
      );
    } finally {
      setAdminModeSaving(false);
    }
  };

  useEffect(() => {
    void loadSystemSettings();
    void loadAdminMode();
  }, []);

  const updateSystemSettings = async (nextSettings: {
    aiRequestsEnabled: boolean;
    stripeEnabled: boolean;
    maintenanceMode: boolean;
  }) => {
    setSettingsSaving(true);
    setSettingsError("");

    try {
      const response = await fetch("/api/admin/system-settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ai_requests_enabled: nextSettings.aiRequestsEnabled,
          stripe_enabled: nextSettings.stripeEnabled,
          maintenance_mode: nextSettings.maintenanceMode,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as SystemSettingsResponse;
      if (!response.ok) {
        throw new Error(
          parseApiError(payload) || `Failed to update system settings (HTTP ${response.status}).`
        );
      }

      setSettings({
        aiRequestsEnabled: payload.settings?.ai_requests_enabled !== false,
        stripeEnabled: payload.settings?.stripe_enabled !== false,
        maintenanceMode: payload.settings?.maintenance_mode === true,
      });
      setSettingsUpdatedAt(payload.settings?.updated_at ?? null);
      setResult({
        ok: true,
        action: "update_system_settings",
        settings: payload.settings ?? null,
      });
    } catch (settingsUpdateError) {
      setSettingsError(
        settingsUpdateError instanceof Error
          ? settingsUpdateError.message
          : "Failed to update system settings."
      );
    } finally {
      setSettingsSaving(false);
    }
  };

  const runAction = async (payload: Record<string, unknown>) => {
    const action = typeof payload.action === "string" ? payload.action : "action";
    setLoadingAction(action);
    setError("");
    setResult(null);

    try {
      const response = await fetch("/api/admin/system-tools", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const responsePayload = (await response.json().catch(() => ({}))) as ToolResponse;
      if (!response.ok) {
        throw new Error(responsePayload.error || "System tool action failed.");
      }
      setResult(responsePayload);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "System tool action failed.");
    } finally {
      setLoadingAction(null);
    }
  };

  const onSimulateRenewal = (event: FormEvent) => {
    event.preventDefault();
    if (!renewalUserId.trim() || !renewalPlanId.trim()) {
      setError("`user_id` and `plan_id` are required.");
      return;
    }
    void runAction({
      action: "simulate_stripe_renewal",
      user_id: renewalUserId.trim(),
      plan_id: renewalPlanId.trim(),
    });
  };

  const onSimulatePurchase = (event: FormEvent) => {
    event.preventDefault();
    if (!purchaseUserId.trim() || !purchasePackId.trim()) {
      setError("`user_id` and `pack_id` are required.");
      return;
    }
    void runAction({
      action: "simulate_credit_purchase",
      user_id: purchaseUserId.trim(),
      pack_id: purchasePackId.trim(),
    });
  };

  const onReprocessWebhook = (event: FormEvent) => {
    event.preventDefault();
    if (!webhookEventId.trim()) {
      setError("`event_id` is required.");
      return;
    }
    void runAction({
      action: "force_webhook_reprocessing",
      event_id: webhookEventId.trim(),
    });
  };

  const onReconcileLedger = (event: FormEvent) => {
    event.preventDefault();
    if (!reconcileUserId.trim()) {
      setError("`user_id` is required.");
      return;
    }
    void runAction({
      action: "force_ledger_reconciliation",
      user_id: reconcileUserId.trim(),
    });
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">System Tools</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Super Admin Controls</h2>
        <p className="mt-1 text-sm text-slate-400">
          Global runtime switches and internal operational actions.
        </p>
      </header>

      <div className="rounded-xl border border-amber-300/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
        Restricted endpoint: only `super_admin` can execute these operations.
      </div>

      {settingsError ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {settingsError}
        </div>
      ) : null}
      {adminModeError ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {adminModeError}
        </div>
      ) : null}

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-100">Admin access mode</p>
            <p className="mt-1 text-xs text-slate-400">
              `User mode` applies normal product limits. `Super admin unlimited` bypasses chat and Arena limits for your admin session only.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadAdminMode();
            }}
            disabled={adminModeLoading || adminModeSaving}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60"
          >
            Reload mode
          </button>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <button
            type="button"
            disabled={adminModeLoading || adminModeSaving || adminMode === "standard"}
            onClick={() => {
              void updateAdminMode("standard");
            }}
            className="rounded-xl border border-slate-700/85 bg-slate-950/80 px-3 py-3 text-left transition hover:border-emerald-300/35 disabled:opacity-60"
          >
            <p className="text-xs uppercase tracking-[0.1em] text-slate-500">User mode</p>
            <p className="mt-1 text-sm font-medium text-slate-100">Standard restrictions</p>
            <p className="mt-1 text-xs text-slate-400">Uses real credits, subscriptions and Arena access rules.</p>
          </button>

          <button
            type="button"
            disabled={
              adminModeLoading ||
              adminModeSaving ||
              !canSetUnlimited ||
              adminMode === "unlimited"
            }
            onClick={() => {
              void updateAdminMode("unlimited");
            }}
            className="rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-3 text-left transition hover:bg-emerald-500/20 disabled:opacity-60"
          >
            <p className="text-xs uppercase tracking-[0.1em] text-emerald-100/80">Super admin mode</p>
            <p className="mt-1 text-sm font-medium text-emerald-100">Unlimited access</p>
            <p className="mt-1 text-xs text-emerald-100/75">Bypasses chat credits, Arena lock and checkout requirements.</p>
          </button>
        </div>

        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
          Active mode:{" "}
          <span className="font-medium text-emerald-100">
            {adminModeLoading ? "Loading..." : adminMode === "unlimited" ? "Super admin unlimited" : "User mode"}
          </span>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-100">Global runtime switches</p>
            <p className="mt-1 text-xs text-slate-400">
              Last update: {formatDate(settingsUpdatedAt)}
              {settingsLoading ? " | Loading..." : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadSystemSettings();
            }}
            disabled={settingsLoading || settingsSaving}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60"
          >
            Reload
          </button>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              AI requests
            </p>
            <p className="mt-2 text-sm text-slate-200">
              {settings.aiRequestsEnabled ? "Enabled" : "Disabled"}
            </p>
            <button
              type="button"
              disabled={settingsLoading || settingsSaving}
              onClick={() => {
                void updateSystemSettings({
                  ...settings,
                  aiRequestsEnabled: !settings.aiRequestsEnabled,
                });
              }}
              className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {settings.aiRequestsEnabled ? "Disable AI globally" : "Enable AI globally"}
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Stripe processing
            </p>
            <p className="mt-2 text-sm text-slate-200">
              {settings.stripeEnabled ? "Enabled" : "Disabled"}
            </p>
            <button
              type="button"
              disabled={settingsLoading || settingsSaving}
              onClick={() => {
                void updateSystemSettings({
                  ...settings,
                  stripeEnabled: !settings.stripeEnabled,
                });
              }}
              className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {settings.stripeEnabled ? "Disable Stripe processing" : "Enable Stripe processing"}
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Maintenance mode
            </p>
            <p className="mt-2 text-sm text-slate-200">
              {settings.maintenanceMode ? "Enabled" : "Disabled"}
            </p>
            <button
              type="button"
              disabled={settingsLoading || settingsSaving}
              onClick={() => {
                void updateSystemSettings({
                  ...settings,
                  maintenanceMode: !settings.maintenanceMode,
                });
              }}
              className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {settings.maintenanceMode ? "Disable maintenance mode" : "Enable maintenance mode"}
            </button>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-2">
        <form onSubmit={onSimulateRenewal} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Simulate Stripe renewal event</p>
          <p className="mt-1 text-xs text-slate-400">Applies monthly plan credits for a user.</p>
          <div className="mt-3 grid gap-2">
            <input
              value={renewalUserId}
              onChange={(event) => setRenewalUserId(event.target.value)}
              placeholder="user_id"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
            <input
              value={renewalPlanId}
              onChange={(event) => setRenewalPlanId(event.target.value)}
              placeholder="plan_id (regular, power...)"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loadingAction === "simulate_stripe_renewal"}
            className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {loadingAction === "simulate_stripe_renewal" ? "Running..." : "Run simulation"}
          </button>
        </form>

        <form onSubmit={onSimulatePurchase} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Simulate credit purchase</p>
          <p className="mt-1 text-xs text-slate-400">Grants a credit pack directly via internal flow.</p>
          <div className="mt-3 grid gap-2">
            <input
              value={purchaseUserId}
              onChange={(event) => setPurchaseUserId(event.target.value)}
              placeholder="user_id"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
            <input
              value={purchasePackId}
              onChange={(event) => setPurchasePackId(event.target.value)}
              placeholder="pack_id (uuid from credit_packs_store)"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loadingAction === "simulate_credit_purchase"}
            className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {loadingAction === "simulate_credit_purchase" ? "Running..." : "Run simulation"}
          </button>
        </form>

        <form onSubmit={onReprocessWebhook} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Force webhook reprocessing</p>
          <p className="mt-1 text-xs text-slate-400">
            Marks a webhook event as failed to allow another processing attempt.
          </p>
          <div className="mt-3 grid gap-2">
            <input
              value={webhookEventId}
              onChange={(event) => setWebhookEventId(event.target.value)}
              placeholder="event_id (evt_...)"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loadingAction === "force_webhook_reprocessing"}
            className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {loadingAction === "force_webhook_reprocessing" ? "Running..." : "Reprocess event"}
          </button>
        </form>

        <form onSubmit={onReconcileLedger} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Force ledger reconciliation</p>
          <p className="mt-1 text-xs text-slate-400">
            Rebuilds profile credit balance to match ledger + active pack state.
          </p>
          <div className="mt-3 grid gap-2">
            <input
              value={reconcileUserId}
              onChange={(event) => setReconcileUserId(event.target.value)}
              placeholder="user_id"
              className="input-base rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loadingAction === "force_ledger_reconciliation"}
            className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {loadingAction === "force_ledger_reconciliation" ? "Running..." : "Run reconciliation"}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-sm font-medium text-slate-100">Result payload</p>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] text-slate-300">
          {result ? prettyJson(result) : "{}"}
        </pre>
      </section>
    </div>
  );
}
