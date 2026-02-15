"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Plan = {
  id: string;
  name: string;
  monthlyCredits: number;
  priceCents: number | null;
  currency: string | null;
};

type CreditPack = {
  id: string;
  credits: number;
  priceCents: number | null;
  currency: string | null;
};

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const formatMoney = (priceCents: number | null, currency: string | null) => {
  if (typeof priceCents !== "number") {
    return "-";
  }

  const resolvedCurrency = currency?.toUpperCase() || "EUR";
  return `${(priceCents / 100).toFixed(2)} ${resolvedCurrency}`;
};

export default function PricingSection() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [creditPacks, setCreditPacks] = useState<CreditPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let isMounted = true;

    const loadPricing = async () => {
      setLoading(true);
      setErrorMessage("");

      const [plansResult, packsResult] = await Promise.all([
        supabase
          .from("subscription_plans")
          .select("id, display_name, monthly_credits, price_cents, currency")
          .order("price_cents", { ascending: true }),
        supabase
          .from("credit_packs")
          .select("*")
          .order("credits", { ascending: true }),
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
              name:
                typeof row.display_name === "string" && row.display_name.trim().length > 0
                  ? row.display_name
                  : id,
              monthlyCredits: toNumber(row.monthly_credits),
              priceCents:
                typeof row.price_cents === "number" ? row.price_cents : null,
              currency: typeof row.currency === "string" ? row.currency : null,
            } as Plan;
          })
          .filter((row): row is Plan => row !== null);

        setPlans(parsedPlans);
      }

      if (packsResult.error) {
        setErrorMessage((current) => current || packsResult.error.message);
        setCreditPacks([]);
      } else {
        const parsedPacks = ((packsResult.data as Record<string, unknown>[] | null) ?? [])
          .map((row) => {
            const id = typeof row.id === "string" ? row.id : null;
            if (!id) {
              return null;
            }

            const credits = toNumber(row.credits);
            if (credits <= 0) {
              return null;
            }

            return {
              id,
              credits,
              priceCents:
                typeof row.price_cents === "number" ? row.price_cents : null,
              currency: typeof row.currency === "string" ? row.currency : null,
            } as CreditPack;
          })
          .filter((row): row is CreditPack => row !== null);

        setCreditPacks(parsedPacks);
      }

      setLoading(false);
    };

    void loadPricing();

    return () => {
      isMounted = false;
    };
  }, []);

  const featuredPlanId = useMemo(
    () => plans.find((plan) => /pro/i.test(plan.name))?.id ?? null,
    [plans]
  );

  return (
    <section className="mt-10 space-y-10">
      <div>
        <div className="mb-6 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            Pricing
          </p>
          <h2 className="mt-2 text-3xl font-semibold text-[var(--primary)]">
            Flexible Plans for ECHO4
          </h2>
        </div>

        {loading ? (
          <p className="text-center text-sm text-[var(--muted)]">Loading plans...</p>
        ) : plans.length === 0 ? (
          <p className="text-center text-sm text-[var(--muted)]">
            No plans configured in database.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            {plans.map((plan) => {
              const featured = plan.id === featuredPlanId;

              return (
                <article
                  key={plan.id}
                  className={`app-card rounded-2xl p-6 transition duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-card)] ${
                    featured
                      ? "border-[var(--accent-soft)] bg-[var(--surface-soft)] ring-1 ring-[var(--accent-soft)]"
                      : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xl font-semibold text-[var(--primary)]">
                        {plan.name}
                      </h3>
                      <p className="mt-1 text-xs uppercase tracking-[0.1em] text-[var(--muted)]">
                        Plan ID: {plan.id}
                      </p>
                    </div>
                    {featured && (
                      <span className="rounded-full bg-[var(--primary)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#f8f2e5]">
                        Most Popular
                      </span>
                    )}
                  </div>

                  <p className="mt-5 text-3xl font-semibold text-[var(--primary)]">
                    {formatMoney(plan.priceCents, plan.currency)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-[var(--accent)]">
                    {plan.monthlyCredits} credits/month
                  </p>

                  <Link
                    href="/signup"
                    className={`mt-6 inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-medium transition ${
                      featured ? "btn-primary" : "btn-secondary"
                    }`}
                  >
                    Choose Plan
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <div className="mb-6 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            Buy Extra Credits
          </p>
          <h3 className="mt-2 text-2xl font-semibold text-[var(--primary)]">
            Top Up Anytime
          </h3>
        </div>

        {creditPacks.length === 0 ? (
          <p className="text-center text-sm text-[var(--muted)]">
            No credit packs configured in database.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {creditPacks.map((pack) => (
              <article
                key={pack.id}
                className="app-card rounded-2xl p-5 transition duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-card)]"
              >
                <p className="text-lg font-semibold text-[var(--primary)]">
                  {pack.credits} credits
                </p>
                <p className="mt-1 text-2xl font-semibold text-[var(--accent)]">
                  {formatMoney(pack.priceCents, pack.currency)}
                </p>
                <button
                  type="button"
                  className="btn-primary mt-5 inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-medium transition"
                >
                  Buy Credits
                </button>
              </article>
            ))}
          </div>
        )}
      </div>

      {errorMessage && <p className="text-center text-sm text-[var(--muted)]">{errorMessage}</p>}
    </section>
  );
}
