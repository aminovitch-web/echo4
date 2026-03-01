"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";

const LazySeriesLineChart = dynamic(
  () =>
    import("@/components/admin/product-intelligence-charts").then(
      (mod) => mod.SeriesLineChart
    ),
  { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-xl bg-slate-900/40" /> }
);
const LazyRetentionLineChart = dynamic(
  () =>
    import("@/components/admin/product-intelligence-charts").then(
      (mod) => mod.RetentionLineChart
    ),
  { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-xl bg-slate-900/40" /> }
);
const LazyHistogramBarChart = dynamic(
  () =>
    import("@/components/admin/product-intelligence-charts").then(
      (mod) => mod.HistogramBarChart
    ),
  { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-xl bg-slate-900/40" /> }
);

type GameType = "arena_solo" | "arena_multiplayer_quiz" | "arena_multiplayer_flag";

type DashboardResponse = {
  widgets?: {
    mrr: number;
    total_revenue: number;
    active_subscribers: number;
    new_subscriptions_30d: number;
    cancellations_30d: number;
    churn_rate_percent: number;
  };
  revenue_series?: Array<{ date: string; revenue: number }>;
  subscription_growth_series?: Array<{ date: string; subscriptions: number }>;
  global_overview?: {
    total_games_today: number;
    total_games_week: number;
    total_games_month: number;
    active_players_today: number;
    avg_match_duration_seconds: number;
    avg_score_difference: number;
    trends: {
      today_vs_yesterday_pct: number;
      week_vs_last_week_pct: number;
    };
    comparisons: {
      today: number;
      yesterday: number;
      this_week: number;
      last_week: number;
    };
  };
  retention_metrics?: {
    d1_retention_pct: number;
    d7_retention_pct: number;
    avg_matches_per_user: number;
    avg_arena_sessions_per_user: number;
    users_more_than_3_matches_pct: number;
    users_single_match_never_returned_pct: number;
    cohort_retention_14d: Array<{ date: string; d1_retention_pct: number; cohort_users: number }>;
  };
  economics?: {
    total_gpt_cost_today_usd: number;
    total_gpt_cost_week_usd: number;
    avg_cost_per_match_usd: number;
    avg_cost_per_user_usd: number;
    cost_split: {
      today: { chat_usd: number; arena_usd: number };
      week: { chat_usd: number; arena_usd: number };
    };
    top_10_users_by_token_usage: Array<{ user_id: string; tokens_used: number }>;
    total_tokens_consumed_today: number;
    avg_tokens_per_match: number;
  };
  conversion_funnel?: {
    total_free_users: number;
    total_regular_users: number;
    total_premium_users: number;
    free_users_played_allowed_duel: number;
    free_users_blocked_after_limit: number;
    users_upgraded_after_being_blocked: number;
    conversion_free_to_regular_pct: number;
    conversion_regular_to_premium_pct: number;
    funnel: {
      signed_up: number;
      played_first_duel: number;
      hit_limit: number;
      upgraded: number;
    };
  };
  matchmaking_health?: {
    avg_time_to_find_match_seconds: number;
    matches_started: number;
    matches_cancelled: number;
    players_waiting_in_queue: number;
    avg_queue_time_seconds: number;
    abandoned_before_completion_pct: number;
    timeout_rate_pct: number;
    alerts: {
      queue_time_high: boolean;
      abandon_rate_high: boolean;
    };
  };
  match_quality?: {
    score_distribution_histogram: Array<{ bucket: string; count: number }>;
    close_matches_pct: number;
    blowout_matches_pct: number;
    win_rate_distribution_by_percentile: Array<{ percentile: string; win_rate_pct: number }>;
    ladder_progression_speed_per_week: number;
  };
  technical_performance?: {
    avg_gpt_response_latency_ms: number;
    avg_arena_response_latency_ms: number;
    error_rate_last_24h_pct: number;
    api_timeout_count_last_24h: number;
    failed_match_attempts_last_24h: number;
    server_error_rate_last_24h_pct: number;
  };
  game_settings?: {
    settings: Array<{
      game_type: GameType;
      is_active: boolean;
      updated_at: string | null;
      updated_by_admin_id: string | null;
    }>;
    audit_history: Array<{
      id: number;
      game_type: GameType;
      previous_is_active: boolean;
      new_is_active: boolean;
      updated_at: string | null;
      updated_by_admin_id: string | null;
      notes: Record<string, unknown>;
    }>;
  };
  match_activity_feed?: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
    rows: Array<{
      id: string;
      game_type: "quiz" | "flag";
      status: string;
      created_at: string | null;
      started_at: string | null;
      finished_at: string | null;
      queue_duration_seconds: number;
      was_abandoned: boolean;
      score_difference: number;
      players: Array<{ role: string; user_id: string | null; pseudo: string | null }>;
    }>;
  };
  error?: string;
};

const currency = (value: number | null | undefined) =>
  `USD ${Number(value ?? 0).toFixed(2)}`;
const usdPrecise = (value: number | null | undefined) =>
  `USD ${Number(value ?? 0).toFixed(6)}`;
const pct = (value: number | null | undefined) => `${Number(value ?? 0).toFixed(2)}%`;
const seconds = (value: number | null | undefined) => `${Number(value ?? 0).toFixed(2)}s`;
const ms = (value: number | null | undefined) => `${Number(value ?? 0).toFixed(2)}ms`;

const trendTone = (value: number) =>
  value > 0 ? "text-emerald-300" : value < 0 ? "text-rose-300" : "text-slate-300";

const settingLabel = (value: GameType) => {
  if (value === "arena_solo") return "EkoArena Solo";
  if (value === "arena_multiplayer_quiz") return "EkoArena Multiplayer Quiz";
  return "EkoArena Multiplayer Flag";
};

const WidgetCard = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{label}</p>
    <p className="mt-2 text-2xl font-semibold text-slate-100">{value}</p>
  </div>
);

export default function ProductIntelligenceCockpit({
  sectionLabel = "Games",
}: {
  sectionLabel?: string;
}) {
  const [feedPage, setFeedPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [updatingGameType, setUpdatingGameType] = useState<GameType | null>(null);
  const [error, setError] = useState("");
  const [data, setData] = useState<DashboardResponse>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/dashboard?page=${feedPage}&per_page=12`,
        { method: "GET" }
      );
      const payload = (await response.json().catch(() => ({}))) as DashboardResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load dashboard.");
      }
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, [feedPage]);

  useEffect(() => {
    void load();
  }, [load]);

  const setGameActive = async (gameType: GameType, isActive: boolean) => {
    setUpdatingGameType(gameType);
    setError("");
    try {
      const response = await fetch("/api/admin/game-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          game_type: gameType,
          is_active: isActive,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to update game setting.");
      }
      await load();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Failed to update game setting."
      );
    } finally {
      setUpdatingGameType(null);
    }
  };

  const widgets = useMemo(
    () =>
      data.widgets ?? {
        mrr: 0,
        total_revenue: 0,
        active_subscribers: 0,
        new_subscriptions_30d: 0,
        cancellations_30d: 0,
        churn_rate_percent: 0,
      },
    [data.widgets]
  );

  const globalOverview = data.global_overview;
  const retention = data.retention_metrics;
  const economics = data.economics;
  const conversion = data.conversion_funnel;
  const matchmaking = data.matchmaking_health;
  const quality = data.match_quality;
  const technical = data.technical_performance;
  const gameSettings = data.game_settings?.settings ?? [];
  const gameSettingsAudit = data.game_settings?.audit_history ?? [];
  const feed = data.match_activity_feed;

  const revenueSeries = (data.revenue_series ?? []).map((item) => ({
    date: item.date,
    value: item.revenue,
  }));
  const growthSeries = (data.subscription_growth_series ?? []).map((item) => ({
    date: item.date,
    value: item.subscriptions,
  }));

  return (
    <div className="space-y-5 pb-6">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">
          {sectionLabel}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">
          EkoArena Analytics and Administration
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Product health, retention, conversion, game quality, cost, and technical signals.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <WidgetCard label="Current MRR" value={currency(widgets.mrr)} />
        <WidgetCard label="Total Revenue" value={currency(widgets.total_revenue)} />
        <WidgetCard label="Active Subscribers" value={String(widgets.active_subscribers)} />
        <WidgetCard label="New Subs (30d)" value={String(widgets.new_subscriptions_30d)} />
        <WidgetCard label="Cancellations (30d)" value={String(widgets.cancellations_30d)} />
        <WidgetCard label="Churn Rate" value={`${widgets.churn_rate_percent.toFixed(2)}%`} />
      </section>

      {globalOverview ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-slate-100">Global Game Overview</p>
            <div className="flex items-center gap-4 text-xs">
              <span className={trendTone(globalOverview.trends.today_vs_yesterday_pct)}>
                Today vs yesterday: {pct(globalOverview.trends.today_vs_yesterday_pct)}
              </span>
              <span className={trendTone(globalOverview.trends.week_vs_last_week_pct)}>
                This week vs last week: {pct(globalOverview.trends.week_vs_last_week_pct)}
              </span>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <WidgetCard label="Games Today" value={String(globalOverview.total_games_today)} />
            <WidgetCard label="Games This Week" value={String(globalOverview.total_games_week)} />
            <WidgetCard label="Games This Month" value={String(globalOverview.total_games_month)} />
            <WidgetCard
              label="Active Players Today"
              value={String(globalOverview.active_players_today)}
            />
            <WidgetCard
              label="Average Match Duration"
              value={seconds(globalOverview.avg_match_duration_seconds)}
            />
            <WidgetCard
              label="Average Score Difference"
              value={Number(globalOverview.avg_score_difference ?? 0).toFixed(2)}
            />
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Revenue over time</p>
          <LazySeriesLineChart data={revenueSeries} valueLabel="Revenue" />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Subscription growth</p>
          <LazySeriesLineChart
            data={growthSeries}
            valueLabel="Subscriptions"
            color="#60a5fa"
          />
        </div>
      </section>

      {retention ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Retention Metrics</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <WidgetCard label="D1 Retention" value={pct(retention.d1_retention_pct)} />
            <WidgetCard label="D7 Retention" value={pct(retention.d7_retention_pct)} />
            <WidgetCard
              label="Average Matches Per User"
              value={Number(retention.avg_matches_per_user ?? 0).toFixed(2)}
            />
            <WidgetCard
              label="Average Arena Sessions Per User"
              value={Number(retention.avg_arena_sessions_per_user ?? 0).toFixed(2)}
            />
            <WidgetCard
              label="Users With >3 Matches"
              value={pct(retention.users_more_than_3_matches_pct)}
            />
            <WidgetCard
              label="One Match And Never Returned"
              value={pct(retention.users_single_match_never_returned_pct)}
            />
          </div>
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/45 p-3">
            <p className="mb-2 text-xs uppercase tracking-[0.12em] text-slate-400">
              Cohort retention (last 14 days)
            </p>
            <LazyRetentionLineChart data={retention.cohort_retention_14d} />
          </div>
        </section>
      ) : null}

      {economics ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Economics and Cost Monitoring</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <WidgetCard label="GPT Cost Today" value={usdPrecise(economics.total_gpt_cost_today_usd)} />
            <WidgetCard label="GPT Cost This Week" value={usdPrecise(economics.total_gpt_cost_week_usd)} />
            <WidgetCard label="Average Cost Per Match" value={usdPrecise(economics.avg_cost_per_match_usd)} />
            <WidgetCard label="Average Cost Per User" value={usdPrecise(economics.avg_cost_per_user_usd)} />
            <WidgetCard label="Chat Cost Today" value={usdPrecise(economics.cost_split.today.chat_usd)} />
            <WidgetCard label="Arena Cost Today" value={usdPrecise(economics.cost_split.today.arena_usd)} />
            <WidgetCard label="Tokens Today" value={String(economics.total_tokens_consumed_today)} />
            <WidgetCard
              label="Average Tokens Per Match"
              value={Number(economics.avg_tokens_per_match ?? 0).toFixed(2)}
            />
          </div>
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/45 p-3">
            <p className="mb-2 text-xs uppercase tracking-[0.12em] text-slate-400">
              Top 10 users by token usage
            </p>
            <div className="space-y-2">
              {economics.top_10_users_by_token_usage.length === 0 ? (
                <p className="text-xs text-slate-500">No usage data available yet.</p>
              ) : (
                economics.top_10_users_by_token_usage.map((row, index) => (
                  <div
                    key={`${row.user_id}-${index}`}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-300">{row.user_id}</span>
                    <span className="font-semibold text-slate-100">{row.tokens_used}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      ) : null}

      {conversion ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Conversion and Upgrade Funnel</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <WidgetCard label="Free Users" value={String(conversion.total_free_users)} />
            <WidgetCard label="Regular Users" value={String(conversion.total_regular_users)} />
            <WidgetCard label="Premium Users" value={String(conversion.total_premium_users)} />
            <WidgetCard
              label="Free to Regular"
              value={pct(conversion.conversion_free_to_regular_pct)}
            />
            <WidgetCard
              label="Regular to Premium"
              value={pct(conversion.conversion_regular_to_premium_pct)}
            />
            <WidgetCard
              label="Free Played Allowed Duel"
              value={String(conversion.free_users_played_allowed_duel)}
            />
            <WidgetCard
              label="Free Blocked After Limit"
              value={String(conversion.free_users_blocked_after_limit)}
            />
            <WidgetCard
              label="Upgraded After Blocked"
              value={String(conversion.users_upgraded_after_being_blocked)}
            />
          </div>
          <div className="mt-4 grid gap-2 md:grid-cols-4">
            {[
              ["Signed up", conversion.funnel.signed_up],
              ["Played first duel", conversion.funnel.played_first_duel],
              ["Hit limit", conversion.funnel.hit_limit],
              ["Upgraded", conversion.funnel.upgraded],
            ].map(([label, value], idx) => (
              <div
                key={`${label}-${idx}`}
                className="rounded-lg border border-slate-800 bg-slate-950/45 px-3 py-3"
              >
                <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{label}</p>
                <p className="mt-1 text-lg font-semibold text-slate-100">{String(value)}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-2">
        {matchmaking ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Matchmaking Health</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <WidgetCard
                label="Avg Time To Find Match"
                value={seconds(matchmaking.avg_time_to_find_match_seconds)}
              />
              <WidgetCard
                label="Avg Queue Time"
                value={seconds(matchmaking.avg_queue_time_seconds)}
              />
              <WidgetCard label="Matches Started" value={String(matchmaking.matches_started)} />
              <WidgetCard label="Matches Cancelled" value={String(matchmaking.matches_cancelled)} />
              <WidgetCard
                label="Players Waiting In Queue"
                value={String(matchmaking.players_waiting_in_queue)}
              />
              <WidgetCard
                label="Abandoned Before Completion"
                value={pct(matchmaking.abandoned_before_completion_pct)}
              />
              <WidgetCard label="Timeout Rate" value={pct(matchmaking.timeout_rate_pct)} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-md border px-2 py-1 ${
                  matchmaking.alerts.queue_time_high
                    ? "border-rose-400/40 bg-rose-500/10 text-rose-200"
                    : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                Queue alert: {matchmaking.alerts.queue_time_high ? "high" : "normal"}
              </span>
              <span
                className={`rounded-md border px-2 py-1 ${
                  matchmaking.alerts.abandon_rate_high
                    ? "border-rose-400/40 bg-rose-500/10 text-rose-200"
                    : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                Abandon alert: {matchmaking.alerts.abandon_rate_high ? "high" : "normal"}
              </span>
            </div>
          </div>
        ) : null}

        {quality ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Match Quality</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <WidgetCard label="Close Matches (<=1)" value={pct(quality.close_matches_pct)} />
              <WidgetCard label="Blowout Matches (>=5)" value={pct(quality.blowout_matches_pct)} />
              <WidgetCard
                label="Ladder Progression Speed / Week"
                value={Number(quality.ladder_progression_speed_per_week ?? 0).toFixed(2)}
              />
            </div>
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/45 p-3">
              <p className="mb-2 text-xs uppercase tracking-[0.12em] text-slate-400">
                Score distribution
              </p>
              <LazyHistogramBarChart data={quality.score_distribution_histogram} />
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {quality.win_rate_distribution_by_percentile.map((row) => (
                <div
                  key={row.percentile}
                  className="rounded-lg border border-slate-800 bg-slate-950/45 px-3 py-2 text-xs"
                >
                  <span className="text-slate-400">{row.percentile}</span>
                  <span className="float-right font-semibold text-slate-100">
                    {pct(row.win_rate_pct)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {technical ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Technical Performance</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <WidgetCard label="Average GPT Latency" value={ms(technical.avg_gpt_response_latency_ms)} />
            <WidgetCard
              label="Average Arena Latency"
              value={ms(technical.avg_arena_response_latency_ms)}
            />
            <WidgetCard
              label="Error Rate (24h)"
              value={pct(technical.error_rate_last_24h_pct)}
            />
            <WidgetCard
              label="API Timeout Count (24h)"
              value={String(technical.api_timeout_count_last_24h)}
            />
            <WidgetCard
              label="Failed Match Attempts (24h)"
              value={String(technical.failed_match_attempts_last_24h)}
            />
            <WidgetCard
              label="Server Error Rate (24h)"
              value={pct(technical.server_error_rate_last_24h_pct)}
            />
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-sm font-medium text-slate-100">Game Activation Control</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {gameSettings.map((setting) => (
            <div
              key={setting.game_type}
              className="rounded-xl border border-slate-800 bg-slate-950/45 p-3"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">
                {settingLabel(setting.game_type)}
              </p>
              <p className="mt-1 text-sm text-slate-300">
                Status:{" "}
                <span className={setting.is_active ? "text-emerald-300" : "text-rose-300"}>
                  {setting.is_active ? "active" : "disabled"}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setGameActive(setting.game_type, !setting.is_active)}
                disabled={updatingGameType === setting.game_type}
                className="mt-3 rounded-md border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {updatingGameType === setting.game_type
                  ? "Updating..."
                  : setting.is_active
                    ? "Disable"
                    : "Enable"}
              </button>
              <p className="mt-2 text-[11px] text-slate-500">
                Updated at: {setting.updated_at ?? "n/a"}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/45 p-3">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Audit history</p>
          <div className="mt-2 space-y-2">
            {gameSettingsAudit.length === 0 ? (
              <p className="text-xs text-slate-500">No audit event yet.</p>
            ) : (
              gameSettingsAudit.map((row) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-xs text-slate-300"
                >
                  <span className="font-medium text-slate-100">{settingLabel(row.game_type)}</span>
                  {" | "}
                  {row.previous_is_active ? "active" : "disabled"} -&gt;{" "}
                  {row.new_is_active ? "active" : "disabled"}
                  {" | "}
                  {row.updated_at ?? "n/a"}
                  {" | "}
                  admin: {row.updated_by_admin_id ?? "n/a"}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-sm font-medium text-slate-100">Match Activity Feed</p>
        <div className="mt-3 space-y-2">
          {(feed?.rows ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No match activity found.</p>
          ) : (
            (feed?.rows ?? []).map((row) => (
              <div
                key={row.id}
                className="rounded-lg border border-slate-800 bg-slate-950/45 px-3 py-2 text-xs text-slate-300"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-100">{row.id}</span>
                  <span className="rounded border border-slate-700 px-1.5 py-0.5">
                    {row.game_type}
                  </span>
                  <span className="rounded border border-slate-700 px-1.5 py-0.5">
                    {row.status}
                  </span>
                  {row.was_abandoned ? (
                    <span className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-rose-200">
                      abandoned
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 text-slate-400">
                  queue: {row.queue_duration_seconds}s | score diff: {row.score_difference} | created:{" "}
                  {row.created_at ?? "n/a"}
                </div>
                <div className="mt-1 text-slate-500">
                  players:{" "}
                  {row.players
                    .map((player) => player.pseudo || player.user_id || player.role)
                    .join(" vs ")}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-400">
            Page {feed?.page ?? 1} / {feed?.total_pages ?? 1} - Total {(feed?.total ?? 0).toString()}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFeedPage((current) => Math.max(1, current - 1))}
              disabled={(feed?.page ?? 1) <= 1 || loading}
              className="rounded-md border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() =>
                setFeedPage((current) =>
                  Math.min(feed?.total_pages ?? current, current + 1)
                )
              }
              disabled={(feed?.page ?? 1) >= (feed?.total_pages ?? 1) || loading}
              className="rounded-md border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {loading ? <p className="text-xs text-slate-500">Loading dashboard...</p> : null}
    </div>
  );
}
