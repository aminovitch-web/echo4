"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type AiSettingsResponse = {
  settings?: {
    temperature?: number;
    top_p?: number;
    max_output_tokens?: number;
    frequency_penalty?: number;
    presence_penalty?: number;
    system_prompt_engine?: string;
    system_prompt_copilot?: string;
    enabled_models?: string[];
    default_model?: string;
    updated_at?: string | null;
  };
  defaults?: {
    temperature?: number;
    top_p?: number;
    max_output_tokens?: number;
    frequency_penalty?: number;
    presence_penalty?: number;
    system_prompt_engine?: string;
    system_prompt_copilot?: string;
    enabled_models?: string[];
    default_model?: string;
  };
  model_catalog?: string[];
  error?: string;
};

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

export default function AdminAiControlPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const [modelCatalog, setModelCatalog] = useState<string[]>([]);
  const [enabledModels, setEnabledModels] = useState<string[]>([]);
  const [defaultModel, setDefaultModel] = useState("gpt-4o-mini");

  const [temperature, setTemperature] = useState("1.1");
  const [topP, setTopP] = useState("1.0");
  const [maxOutputTokens, setMaxOutputTokens] = useState("4096");
  const [frequencyPenalty, setFrequencyPenalty] = useState("0");
  const [presencePenalty, setPresencePenalty] = useState("0");
  const [systemPromptEngine, setSystemPromptEngine] = useState("");
  const [systemPromptCopilot, setSystemPromptCopilot] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [defaults, setDefaults] = useState<NonNullable<AiSettingsResponse["defaults"]> | null>(null);

  const sortedCatalog = useMemo(() => {
    const set = new Set(modelCatalog);
    return [...set];
  }, [modelCatalog]);

  const loadAiSettings = async () => {
    setLoading(true);
    setError("");
    setStatusMessage("");

    try {
      const response = await fetch("/api/admin/ai-settings", {
        method: "GET",
      });
      const payload = (await response.json().catch(() => ({}))) as AiSettingsResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load AI settings.");
      }

      const settings = payload.settings ?? {};
      const codeDefaults = payload.defaults ?? null;
      const catalog = Array.isArray(payload.model_catalog) ? payload.model_catalog : [];
      const nextEnabledModels = Array.isArray(settings.enabled_models)
        ? settings.enabled_models
        : [];

      setDefaults(codeDefaults);
      setModelCatalog(catalog);
      setEnabledModels(nextEnabledModels.length > 0 ? nextEnabledModels : catalog.slice(0, 1));
      setDefaultModel(
        typeof settings.default_model === "string" && settings.default_model.length > 0
          ? settings.default_model
          : nextEnabledModels[0] ?? "gpt-4o-mini"
      );
      setTemperature(String(settings.temperature ?? 1.1));
      setTopP(String(settings.top_p ?? 1.0));
      setMaxOutputTokens(String(settings.max_output_tokens ?? 4096));
      setFrequencyPenalty(String(settings.frequency_penalty ?? 0));
      setPresencePenalty(String(settings.presence_penalty ?? 0));
      setSystemPromptEngine(settings.system_prompt_engine ?? "");
      setSystemPromptCopilot(settings.system_prompt_copilot ?? "");
      setUpdatedAt(settings.updated_at ?? null);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Failed to load AI settings.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const applyCodeDefaults = () => {
    if (!defaults) {
      setError("Code defaults unavailable.");
      return;
    }

    const nextEnabledModels = Array.isArray(defaults.enabled_models)
      ? defaults.enabled_models
      : sortedCatalog;
    const nextDefaultModel =
      typeof defaults.default_model === "string" && defaults.default_model.length > 0
        ? defaults.default_model
        : nextEnabledModels[0] ?? "gpt-4o-mini";

    setError("");
    setStatusMessage("Code defaults loaded. Click Save AI Settings to apply.");
    setEnabledModels(nextEnabledModels.length > 0 ? nextEnabledModels : sortedCatalog);
    setDefaultModel(nextDefaultModel);
    setTemperature(String(defaults.temperature ?? 1.1));
    setTopP(String(defaults.top_p ?? 1.0));
    setMaxOutputTokens(String(defaults.max_output_tokens ?? 4096));
    setFrequencyPenalty(String(defaults.frequency_penalty ?? 0));
    setPresencePenalty(String(defaults.presence_penalty ?? 0));
    setSystemPromptEngine(defaults.system_prompt_engine ?? "");
    setSystemPromptCopilot(defaults.system_prompt_copilot ?? "");
  };

  useEffect(() => {
    void loadAiSettings();
  }, []);

  const toggleModel = (model: string) => {
    setEnabledModels((current) => {
      const exists = current.includes(model);
      if (exists) {
        if (current.length <= 1) {
          return current;
        }

        const next = current.filter((entry) => entry !== model);
        if (!next.includes(defaultModel)) {
          setDefaultModel(next[0] ?? model);
        }
        return next;
      }

      return [...current, model];
    });
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setStatusMessage("");
    setError("");

    if (enabledModels.length === 0) {
      setError("Enable at least one model.");
      return;
    }

    if (!enabledModels.includes(defaultModel)) {
      setError("Default model must be enabled.");
      return;
    }

    const parsedTemperature = Number.parseFloat(temperature);
    const parsedTopP = Number.parseFloat(topP);
    const parsedMaxOutputTokens = Number.parseInt(maxOutputTokens, 10);
    const parsedFrequencyPenalty = Number.parseFloat(frequencyPenalty);
    const parsedPresencePenalty = Number.parseFloat(presencePenalty);

    if (!Number.isFinite(parsedTemperature) || parsedTemperature < 0 || parsedTemperature > 2) {
      setError("Temperature must be between 0 and 2.");
      return;
    }

    if (!Number.isFinite(parsedTopP) || parsedTopP <= 0 || parsedTopP > 1) {
      setError("Top P must be between 0 (excluded) and 1.");
      return;
    }

    if (
      !Number.isFinite(parsedMaxOutputTokens) ||
      parsedMaxOutputTokens <= 0 ||
      parsedMaxOutputTokens > 16384
    ) {
      setError("Max output tokens must be between 1 and 16384.");
      return;
    }

    if (
      !Number.isFinite(parsedFrequencyPenalty) ||
      parsedFrequencyPenalty < -2 ||
      parsedFrequencyPenalty > 2
    ) {
      setError("Frequency penalty must be between -2 and 2.");
      return;
    }

    if (
      !Number.isFinite(parsedPresencePenalty) ||
      parsedPresencePenalty < -2 ||
      parsedPresencePenalty > 2
    ) {
      setError("Presence penalty must be between -2 and 2.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/admin/ai-settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          temperature: parsedTemperature,
          top_p: parsedTopP,
          max_output_tokens: parsedMaxOutputTokens,
          frequency_penalty: parsedFrequencyPenalty,
          presence_penalty: parsedPresencePenalty,
          system_prompt_engine: systemPromptEngine,
          system_prompt_copilot: systemPromptCopilot,
          enabled_models: enabledModels,
          default_model: defaultModel,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as AiSettingsResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to save AI settings.");
      }

      setStatusMessage("AI runtime settings updated.");
      setUpdatedAt(payload.settings?.updated_at ?? new Date().toISOString());
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : "Failed to save AI settings.";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">AI Control</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Runtime AI Configuration</h2>
        <p className="mt-1 text-sm text-slate-400">
          Tune prompts, generation parameters, and allowed models at runtime.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
              Model Control
            </p>
            <p className="mt-2 text-sm text-slate-300">
              Add or remove models and choose the default routing model.
            </p>

            <div className="mt-3 grid gap-2">
              {sortedCatalog.map((model) => {
                const enabled = enabledModels.includes(model);
                const isDefault = defaultModel === model;

                return (
                  <div
                    key={model}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggleModel(model)}
                        className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                          enabled
                            ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25"
                            : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
                        }`}
                      >
                        {enabled ? "Remove" : "Add"}
                      </button>
                      <span className="text-sm text-slate-100">{model}</span>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-400">
                      <input
                        type="radio"
                        name="default_model"
                        value={model}
                        checked={isDefault}
                        onChange={() => setDefaultModel(model)}
                        disabled={!enabled}
                      />
                      Default
                    </label>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
              Generation Controls
            </p>
            <p className="mt-2 text-sm text-slate-300">
              Tune response style, sampling and cost envelope.
            </p>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-300">
                Temperature
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.01}
                  value={temperature}
                  onChange={(event) => setTemperature(event.target.value)}
                  className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs text-slate-300">
                Top P
                <input
                  type="number"
                  min={0.01}
                  max={1}
                  step={0.01}
                  value={topP}
                  onChange={(event) => setTopP(event.target.value)}
                  className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs text-slate-300">
                Max output tokens
                <input
                  type="number"
                  min={1}
                  max={16384}
                  step={1}
                  value={maxOutputTokens}
                  onChange={(event) => setMaxOutputTokens(event.target.value)}
                  className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs text-slate-300">
                Frequency penalty
                <input
                  type="number"
                  min={-2}
                  max={2}
                  step={0.01}
                  value={frequencyPenalty}
                  onChange={(event) => setFrequencyPenalty(event.target.value)}
                  className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs text-slate-300 sm:col-span-2">
                Presence penalty
                <input
                  type="number"
                  min={-2}
                  max={2}
                  step={0.01}
                  value={presencePenalty}
                  onChange={(event) => setPresencePenalty(event.target.value)}
                  className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
            </div>
          </section>
        </div>

        <section className="grid gap-4 xl:grid-cols-2">
          <label className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-xs text-slate-300">
            Core system prompt (engine)
            <textarea
              value={systemPromptEngine}
              onChange={(event) => setSystemPromptEngine(event.target.value)}
              rows={12}
              className="input-base mt-2 w-full resize-y rounded-xl px-3 py-2 text-sm"
            />
          </label>

          <label className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-xs text-slate-300">
            Core hidden prompt (copilot)
            <textarea
              value={systemPromptCopilot}
              onChange={(event) => setSystemPromptCopilot(event.target.value)}
              rows={12}
              className="input-base mt-2 w-full resize-y rounded-xl px-3 py-2 text-sm"
            />
          </label>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">
            Last update: {formatDate(updatedAt)}
            {loading ? " | Loading..." : ""}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyCodeDefaults}
              disabled={loading || saving || !defaults}
              className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60"
            >
              Load Code Defaults
            </button>
            <button
              type="button"
              onClick={() => {
                void loadAiSettings();
              }}
              disabled={loading || saving}
              className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60"
            >
              Reload
            </button>
            <button
              type="submit"
              disabled={saving || loading}
              className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save AI Settings"}
            </button>
          </div>
        </div>

        {statusMessage ? (
          <div className="rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
            {statusMessage}
          </div>
        ) : null}
      </form>
    </div>
  );
}
