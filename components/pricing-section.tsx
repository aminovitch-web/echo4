"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Plan = {
  id: string;
  displayName: string;
  monthlyCredits: number;
  priceCents: number | null;
  currency: string | null;
  features: string[];
  stripePriceId: string | null;
};

type CreditPack = {
  id: string;
  name: string;
  credits: number;
  priceCents: number;
  currency: string;
  expiresAfterDays: number;
};

const FREE_TRIAL_MESSAGES = 10;
const DISCOVERY_ARENA_BULLET = "Arena trial: 1 duel only";
const REGULAR_ARENA_BULLETS = [
  "Full competitive access to EkoArena",
  "Ranked ladder and match history",
  "Full multiplayer access",
];
const DISCOVERY_FEATURES_FALLBACK = [
  "Great for discovering the platform",
  "Natural and human-like AI",
  "Standard response speed",
  "Designed for lightweight usage",
];

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const parseFeatures = (value: unknown): string[] => {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parseFeatures(parsed);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
};

const normalizePlanFeatures = (planId: string, features: string[]) => {
  if (planId.toLowerCase() === "regular") {
    const missingRegularBullets = REGULAR_ARENA_BULLETS.filter(
      (expected) =>
        !features.some((feature) => feature.toLowerCase() === expected.toLowerCase())
    );
    return missingRegularBullets.length > 0
      ? [...features, ...missingRegularBullets]
      : features;
  }

  if (planId.toLowerCase() !== "discovery") {
    return features;
  }

  const filtered = features.filter((feature) => !/\b(gpt-?4|4o)\b/i.test(feature));
  const baseFeatures = filtered.length > 0 ? filtered : DISCOVERY_FEATURES_FALLBACK;
  const hasTrialLimit = baseFeatures.some(
    (feature) => feature.toLowerCase() === DISCOVERY_ARENA_BULLET.toLowerCase()
  );
  return hasTrialLimit ? baseFeatures : [...baseFeatures, DISCOVERY_ARENA_BULLET];
};

const formatMoney = (priceCents: number | null, currency: string | null) => {
  if (typeof priceCents !== "number") {
    return "Custom";
  }

  const amount = (priceCents / 100).toFixed(2);
  const resolvedCurrency = (currency || "EUR").toLowerCase();

  if (resolvedCurrency === "eur") {
    return `\u20AC${amount}`;
  }

  return `${amount} ${resolvedCurrency.toUpperCase()}`;
};

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4" fill="none">
      <path
        d="M4.2 10.4 8 14l7.8-8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

type PlanCardProps = {
  plan: Plan;
  featured: boolean;
  choosing: boolean;
  mode: "page" | "modal";
  onChoose: (planId: string) => Promise<void>;
};

type CreditPackCardProps = {
  pack: CreditPack;
  choosing: boolean;
  onChoose: (packId: string) => Promise<void>;
};

function PlanCard({ plan, featured, choosing, mode, onChoose }: PlanCardProps) {
  const canCheckout = typeof plan.stripePriceId === "string" && plan.stripePriceId.length > 0;
  const unavailableHint =
    mode === "modal"
      ? "Checkout Stripe indisponible pour ce plan."
      : "Stripe checkout is unavailable for this plan.";

  return (
    <article
      className={`relative flex h-full flex-col overflow-hidden rounded-3xl border p-6 md:p-7 hover:-translate-y-1 hover:scale-[1.01] ${
        featured
          ? "border-emerald-300/55 bg-[linear-gradient(165deg,rgba(31,56,43,0.98)_0%,rgba(35,64,49,0.98)_100%)] text-[#ecf7ef] shadow-[0_24px_56px_rgba(22,50,37,0.28)] ring-1 ring-emerald-300/35 hover:shadow-[0_30px_60px_rgba(22,50,37,0.34)]"
          : "border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)]"
      }`}
      style={{
        transition:
          "transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease",
      }}
    >
      <div
        className={`pointer-events-none absolute inset-0 ${
          featured
            ? "bg-[radial-gradient(circle_at_top_right,rgba(138,255,191,0.16),transparent_44%)]"
            : "bg-[radial-gradient(circle_at_top_right,rgba(138,255,191,0.08),transparent_40%)]"
        }`}
      />

      <div className="relative z-10 flex h-full flex-col">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              className={`text-2xl font-semibold ${
                featured ? "text-[#f2fbf5]" : "text-[var(--primary)]"
              }`}
            >
              {plan.displayName}
            </h3>
            <p
              className={`mt-1 text-xs uppercase tracking-[0.12em] ${
                featured ? "text-emerald-100/80" : "text-[var(--muted)]"
              }`}
            >
              {plan.id}
            </p>
          </div>

          {(featured || plan.id === "regular") && (
            <div className="flex flex-col items-end gap-2">
              {featured && (
                <span className="pricing-popular-badge rounded-full border border-emerald-200/45 bg-emerald-300/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-50">
                  Most Popular
                </span>
              )}
              {plan.id === "regular" && (
                <span className="pricing-competitive-badge rounded-full border border-emerald-200/45 bg-emerald-300/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-50">
                  Best for competitive users
                </span>
              )}
            </div>
          )}
        </div>

        <p
          className={`mt-6 text-4xl font-semibold tracking-tight ${
            featured ? "text-[#f2fbf5]" : "text-[var(--primary)]"
          }`}
        >
          {formatMoney(plan.priceCents, plan.currency)}
          <span
            className={`ml-1 text-base font-medium ${
              featured ? "text-emerald-100/75" : "text-[var(--muted)]"
            }`}
          >
            /month
          </span>
        </p>

        <p
          className={`mt-2 text-sm font-medium ${
            featured ? "text-emerald-100" : "text-[var(--accent)]"
          }`}
        >
          {plan.monthlyCredits.toLocaleString()} credits / month
        </p>

        <ul className="mt-6 flex-1 space-y-3">
          {plan.features.map((feature, index) => (
            <li key={`${plan.id}-feature-${index}`} className="flex items-start gap-2.5 text-sm">
              <span
                className={`mt-[1px] inline-flex shrink-0 ${
                  featured ? "text-emerald-200" : "text-[var(--primary)]"
                }`}
              >
                <CheckIcon />
              </span>
              <span className={featured ? "text-emerald-50/95" : "text-[var(--foreground)]"}>
                {feature}
              </span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => {
            void onChoose(plan.id);
          }}
          disabled={choosing || !canCheckout}
          className={`mt-7 inline-flex w-full items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-100 ${
            canCheckout
              ? featured
                ? "border-emerald-200/55 bg-emerald-300/20 text-emerald-50 hover:bg-emerald-300/30"
                : "border-[var(--primary)] bg-[var(--primary)] text-[#f9f4e6] hover:bg-[var(--primary-hover)]"
              : featured
                ? "border-amber-300/45 bg-amber-300/20 text-amber-50"
                : "border-amber-700/45 bg-amber-100/90 text-amber-900"
          }`}
          title={
            canCheckout
              ? "Choose plan"
              : "Missing stripe_price_id for this plan."
          }
        >
          {canCheckout
            ? choosing
              ? "Redirecting..."
              : "Choose Plan"
            : "Unavailable"}
        </button>
        {!canCheckout && (
          <p
            className={`mt-2 text-center text-xs ${
              featured ? "text-amber-100/85" : "text-amber-800"
            }`}
          >
            {unavailableHint}
          </p>
        )}
      </div>
    </article>
  );
}

function CreditPackCard({ pack, choosing, onChoose }: CreditPackCardProps) {
  const validityText =
    pack.expiresAfterDays === 365
      ? "Credits valid for 12 months"
      : `Credits valid for ${pack.expiresAfterDays} days`;

  return (
    <article className="rounded-2xl border border-[var(--border)]/70 bg-[var(--surface-soft)]/55 p-5 shadow-[var(--shadow-soft)]">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
        Credit Pack
      </p>
      <h3 className="mt-2 text-xl font-semibold text-[var(--primary)]">{pack.name}</h3>
      <p className="mt-3 text-3xl font-semibold text-[var(--primary)]">
        {pack.credits.toLocaleString()}
        <span className="ml-1 text-sm font-medium text-[var(--muted)]">credits</span>
      </p>
      <p className="mt-1 text-sm font-medium text-[var(--accent)]">
        {formatMoney(pack.priceCents, pack.currency)}
      </p>
      <p className="mt-3 text-xs text-[var(--muted)]">No subscription required</p>
      <p className="text-xs text-[var(--muted)]">{validityText}</p>
      <button
        type="button"
        onClick={() => {
          void onChoose(pack.id);
        }}
        disabled={choosing}
        className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--primary)] transition hover:border-[var(--accent-soft)] hover:bg-[#f4ecdb] disabled:cursor-not-allowed disabled:opacity-70"
      >
        {choosing ? "Redirecting..." : "Buy Credits"}
      </button>
    </article>
  );
}

type PricingSectionProps = {
  mode?: "page" | "modal";
  focus?: "all" | "plans" | "packs";
  onCheckoutRedirect?: () => void;
  showHeader?: boolean;
};

export default function PricingSection({
  mode = "page",
  focus = "all",
  onCheckoutRedirect,
  showHeader = true,
}: PricingSectionProps) {
  const showPlans = focus !== "packs";
  const showCreditPacks = focus !== "plans";
  const isPacksOnly = !showPlans && showCreditPacks;
  const [plans, setPlans] = useState<Plan[]>([]);
  const [creditPacks, setCreditPacks] = useState<CreditPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [checkoutPlanId, setCheckoutPlanId] = useState<string | null>(null);
  const [checkoutPackId, setCheckoutPackId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadPricing = async () => {
      setLoading(true);
      setErrorMessage("");

      const [plansResult, creditPacksResult] = await Promise.all([
        supabase
          .from("subscription_plans")
          .select(
            "id, display_name, monthly_credits, price_cents, currency, features, stripe_price_id"
          )
          .eq("active", true)
          .order("price_cents", { ascending: true }),
        supabase
          .from("credit_packs_store")
          .select("id, name, credits, price_cents, currency, expires_after_days")
          .eq("active", true)
          .order("price_cents", { ascending: true }),
      ]);

      if (!isMounted) {
        return;
      }

      if (plansResult.error) {
        setErrorMessage(plansResult.error.message);
        setPlans([]);
      } else {
        const parsedPlans = ((plansResult.data as Record<string, unknown>[] | null) ?? [])
          .map((row) => {
            const id = typeof row.id === "string" ? row.id : null;
            if (!id) {
              return null;
            }

            return {
              id,
              displayName:
                typeof row.display_name === "string" && row.display_name.trim().length > 0
                  ? row.display_name
                  : id,
              monthlyCredits: toNumber(row.monthly_credits),
              priceCents: typeof row.price_cents === "number" ? row.price_cents : null,
              currency: typeof row.currency === "string" ? row.currency : null,
              features: normalizePlanFeatures(id, parseFeatures(row.features)),
              stripePriceId:
                typeof row.stripe_price_id === "string" ? row.stripe_price_id : null,
            } as Plan;
          })
          .filter((row): row is Plan => row !== null);

        setPlans(
          parsedPlans.sort((left, right) => {
            const leftPrice =
              typeof left.priceCents === "number" ? left.priceCents : Number.MAX_SAFE_INTEGER;
            const rightPrice =
              typeof right.priceCents === "number" ? right.priceCents : Number.MAX_SAFE_INTEGER;
            return leftPrice - rightPrice;
          })
        );
      }

      if (creditPacksResult.error) {
        setErrorMessage((current) => current || creditPacksResult.error.message);
        setCreditPacks([]);
      } else {
        const parsedPacks = ((creditPacksResult.data as Record<string, unknown>[] | null) ?? [])
          .map((row) => {
            const id = typeof row.id === "string" ? row.id : null;
            if (!id) {
              return null;
            }

            const priceCents = toNumber(row.price_cents);
            const credits = toNumber(row.credits);
            const expiresAfterDays = toNumber(row.expires_after_days) || 365;
            const currency =
              typeof row.currency === "string" && row.currency.trim().length > 0
                ? row.currency
                : "eur";
            const name =
              typeof row.name === "string" && row.name.trim().length > 0
                ? row.name
                : "Credit Pack";

            return {
              id,
              name,
              credits,
              priceCents,
              currency,
              expiresAfterDays,
            } as CreditPack;
          })
          .filter((pack): pack is CreditPack => pack !== null && pack.credits > 0);

        setCreditPacks(parsedPacks);
      }

      setLoading(false);
    };

    void loadPricing();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleChoosePlan = async (planId: string) => {
    if (checkoutPlanId) {
      return;
    }

    setCheckoutPlanId(planId);
    setErrorMessage("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        if (typeof window !== "undefined") {
          window.location.href = `/signup?plan=${encodeURIComponent(planId)}`;
        }
        return;
      }

      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ plan_id: planId }),
      });

      const payload = (await response.json()) as { url?: string; error?: string };

      if (!response.ok) {
        throw new Error(payload.error || "Unable to create checkout session.");
      }

      if (!payload.url) {
        throw new Error("Missing checkout URL.");
      }

      if (typeof window !== "undefined") {
        onCheckoutRedirect?.();
        window.location.href = payload.url;
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to start checkout.";
      setErrorMessage(message);
    } finally {
      setCheckoutPlanId(null);
    }
  };

  const handleChooseCreditPack = async (packId: string) => {
    if (checkoutPackId) {
      return;
    }

    setCheckoutPackId(packId);
    setErrorMessage("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        if (typeof window !== "undefined") {
          window.location.href = `/signup?pack=${encodeURIComponent(packId)}`;
        }
        return;
      }

      const response = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ pack_id: packId }),
      });

      const payload = (await response.json()) as { url?: string; error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Unable to create credit pack checkout session.");
      }

      if (!payload.url) {
        throw new Error("Missing checkout URL.");
      }

      if (typeof window !== "undefined") {
        onCheckoutRedirect?.();
        window.location.href = payload.url;
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to start credit pack checkout.";
      setErrorMessage(message);
    } finally {
      setCheckoutPackId(null);
    }
  };

  const unavailableCount = plans.filter(
    (plan) => !(typeof plan.stripePriceId === "string" && plan.stripePriceId.length > 0)
  ).length;
  const allPlansUnavailable = plans.length > 0 && unavailableCount === plans.length;

  return (
    <section
      id={mode === "page" ? "pricing" : undefined}
      className={mode === "page" ? "mt-10 scroll-mt-28" : "mt-0"}
    >
      {showHeader && (
        <div className="mb-8 text-center">
          {showPlans && (
            <p
              className={`text-sm font-semibold ${
                mode === "modal" ? "text-emerald-100" : "text-[var(--primary)]"
              }`}
            >
              Unlock the full EkoAI experience.
            </p>
          )}
          <p
            className={`text-xs font-semibold uppercase tracking-[0.16em] ${
              mode === "modal" ? "text-emerald-200/80" : "text-[var(--accent)]"
            }`}
          >
            {isPacksOnly ? "Credit Packs" : "Pricing"}
          </p>
          <h2
            className={`mt-2 text-3xl font-semibold ${
              mode === "modal" ? "text-slate-100" : "text-[var(--primary)]"
            }`}
          >
            {isPacksOnly
              ? "Choose the credit pack that fits your usage"
              : "Choose the plan that matches your workflow"}
          </h2>
          <p
            className={`mx-auto mt-3 max-w-2xl text-sm ${
              mode === "modal" ? "text-slate-300" : "text-[var(--muted)]"
            }`}
          >
            {isPacksOnly
              ? "Top up your credits without changing your subscription privileges."
              : "Transparent credits, clear limits, and premium performance for serious usage."}
          </p>
          {showPlans && (
            <div
              className={`mx-auto mt-4 max-w-2xl rounded-2xl border px-4 py-3 text-sm ${
                mode === "modal"
                  ? "border-emerald-300/35 bg-emerald-500/10 text-emerald-50"
                  : "border-emerald-500/35 bg-emerald-50/80 text-emerald-900"
              }`}
            >
              Free trial: {FREE_TRIAL_MESSAGES} messages to explore the experience. Free tier includes 1
              EkoArena duel total.
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p
          className={`text-center text-sm ${
            mode === "modal" ? "text-slate-300" : "text-[var(--muted)]"
          }`}
        >
          Loading plans...
        </p>
      ) : plans.length === 0 ? (
        <p
          className={`text-center text-sm ${
            mode === "modal" ? "text-slate-300" : "text-[var(--muted)]"
          }`}
        >
          No plans configured in database.
        </p>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {plans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                featured={plan.id === "regular"}
                choosing={checkoutPlanId === plan.id}
                mode={mode}
                onChoose={handleChoosePlan}
              />
            ))}
          </div>
          {unavailableCount > 0 && (
            <div
              className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
                allPlansUnavailable
                  ? "border-red-300/45 bg-red-500/10 text-red-200"
                  : mode === "modal"
                    ? "border-amber-300/40 bg-amber-500/10 text-amber-100"
                    : "border-amber-500/35 bg-amber-100/70 text-amber-900"
              }`}
            >
              {allPlansUnavailable
                ? "Aucun plan n'est relié à Stripe. Renseigne stripe_price_id pour chaque plan."
                : `${unavailableCount} plan(s) non disponible(s): stripe_price_id manquant.`}
            </div>
          )}

          {mode === "page" && showPlans && (
            <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)]/85 p-4 shadow-[var(--shadow-soft)]">
              <p className="text-sm font-semibold text-[var(--primary)]">Free vs Regular</p>
              <div className="mt-3 grid gap-3 text-sm md:grid-cols-3">
                <div className="rounded-xl border border-[var(--border)]/70 bg-[var(--surface-soft)]/65 p-3">
                  <p className="text-xs uppercase tracking-[0.14em] text-[var(--accent)]">Arena access</p>
                  <p className="mt-1 font-semibold text-[var(--foreground)]">1 duel total vs unlimited</p>
                </div>
                <div className="rounded-xl border border-[var(--border)]/70 bg-[var(--surface-soft)]/65 p-3">
                  <p className="text-xs uppercase tracking-[0.14em] text-[var(--accent)]">Ranked ladder</p>
                  <p className="mt-1 font-semibold text-[var(--foreground)]">Locked vs included</p>
                </div>
                <div className="rounded-xl border border-[var(--border)]/70 bg-[var(--surface-soft)]/65 p-3">
                  <p className="text-xs uppercase tracking-[0.14em] text-[var(--accent)]">Match history</p>
                  <p className="mt-1 font-semibold text-[var(--foreground)]">Locked vs included</p>
                </div>
              </div>
            </div>
          )}

          {mode === "page" && (
            <div id="credits" className="mt-10 scroll-mt-28">
              <div className="mb-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]/90">
                  Need More Credits?
                </p>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Add usage fuel without changing your subscription privileges.
                </p>
              </div>
              {creditPacks.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-3">
                  {creditPacks.map((pack) => (
                    <CreditPackCard
                      key={pack.id}
                      pack={pack}
                      choosing={checkoutPackId === pack.id}
                      onChoose={handleChooseCreditPack}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-center text-sm text-[var(--muted)]">
                  No credit packs configured yet.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {errorMessage && (
        <p
          className={`mt-4 text-center text-sm ${
            mode === "modal" ? "text-red-200" : "text-[var(--danger-text)]"
          }`}
        >
          {errorMessage}
        </p>
      )}
    </section>
  );
}

