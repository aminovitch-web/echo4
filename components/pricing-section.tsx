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

function PlanCard({ plan, featured, choosing, mode, onChoose }: PlanCardProps) {
  const canCheckout = typeof plan.stripePriceId === "string" && plan.stripePriceId.length > 0;
  const unavailableHint =
    mode === "modal"
      ? "Checkout Stripe indisponible pour ce plan."
      : "Stripe checkout is unavailable for this plan.";

  return (
    <article
      className={`relative flex h-full flex-col overflow-hidden rounded-3xl border p-6 md:p-7 ${
        featured
          ? "border-emerald-300/55 bg-[linear-gradient(165deg,rgba(31,56,43,0.98)_0%,rgba(35,64,49,0.98)_100%)] text-[#ecf7ef] shadow-[0_24px_56px_rgba(22,50,37,0.28)] ring-1 ring-emerald-300/35"
          : "border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)] transition duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-card)]"
      }`}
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

          {featured && (
            <span className="rounded-full border border-emerald-200/45 bg-emerald-300/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-50">
              Most Popular
            </span>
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

type PricingSectionProps = {
  mode?: "page" | "modal";
};

export default function PricingSection({ mode = "page" }: PricingSectionProps) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [checkoutPlanId, setCheckoutPlanId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadPricing = async () => {
      setLoading(true);
      setErrorMessage("");

      const plansResult = await supabase
        .from("subscription_plans")
        .select(
          "id, display_name, monthly_credits, price_cents, currency, features, stripe_price_id"
        )
        .eq("active", true)
        .order("price_cents", { ascending: true });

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
              features: parseFeatures(row.features),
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

  const unavailableCount = plans.filter(
    (plan) => !(typeof plan.stripePriceId === "string" && plan.stripePriceId.length > 0)
  ).length;
  const allPlansUnavailable = plans.length > 0 && unavailableCount === plans.length;

  return (
    <section
      id={mode === "page" ? "pricing" : undefined}
      className={mode === "page" ? "mt-10" : "mt-0"}
    >
      <div className="mb-8 text-center">
        <p
          className={`text-xs font-semibold uppercase tracking-[0.16em] ${
            mode === "modal" ? "text-emerald-200/80" : "text-[var(--accent)]"
          }`}
        >
          Pricing
        </p>
        <h2
          className={`mt-2 text-3xl font-semibold ${
            mode === "modal" ? "text-slate-100" : "text-[var(--primary)]"
          }`}
        >
          Choose the plan that matches your workflow
        </h2>
        <p
          className={`mx-auto mt-3 max-w-2xl text-sm ${
            mode === "modal" ? "text-slate-300" : "text-[var(--muted)]"
          }`}
        >
          Transparent credits, clear limits, and premium performance for serious usage.
        </p>
      </div>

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

