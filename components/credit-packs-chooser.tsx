"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type CreditPack = {
  id: string;
  name: string;
  credits: number;
  priceCents: number;
  currency: string;
  expiresAfterDays: number;
};

type CreditPacksChooserProps = {
  onCheckoutRedirect?: () => void;
};

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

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

export default function CreditPacksChooser({ onCheckoutRedirect }: CreditPacksChooserProps) {
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [checkoutPackId, setCheckoutPackId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadPacks = async () => {
      setLoading(true);
      setErrorMessage("");

      const { data, error } = await supabase
        .from("credit_packs_store")
        .select("id, name, credits, price_cents, currency, expires_after_days")
        .eq("active", true)
        .order("price_cents", { ascending: true });

      if (!isMounted) {
        return;
      }

      if (error) {
        setErrorMessage(error.message);
        setPacks([]);
        setLoading(false);
        return;
      }

      const parsedPacks = ((data as Record<string, unknown>[] | null) ?? [])
        .map((row) => {
          const id = typeof row.id === "string" ? row.id : null;
          if (!id) {
            return null;
          }

          const name =
            typeof row.name === "string" && row.name.trim().length > 0
              ? row.name
              : "Credit Pack";
          const credits = toNumber(row.credits);
          const priceCents = toNumber(row.price_cents);
          const currency =
            typeof row.currency === "string" && row.currency.trim().length > 0
              ? row.currency
              : "eur";
          const expiresAfterDays = toNumber(row.expires_after_days) || 365;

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

      setPacks(parsedPacks);
      setLoading(false);
    };

    void loadPacks();

    return () => {
      isMounted = false;
    };
  }, []);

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
        throw new Error("You must be signed in to buy credits.");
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
        window.sessionStorage.setItem("echo4_credit_checkout_pending", "1");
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

  return (
    <div>
      {loading ? (
        <p className="text-center text-sm text-slate-300">Loading credit packs...</p>
      ) : packs.length === 0 ? (
        <p className="text-center text-sm text-slate-300">No credit packs available.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {packs.map((pack) => {
            const validityText =
              pack.expiresAfterDays === 365
                ? "Credits valid for 12 months"
                : `Credits valid for ${pack.expiresAfterDays} days`;
            const choosing = checkoutPackId === pack.id;

            return (
              <article
                key={pack.id}
                className="rounded-2xl border border-emerald-300/30 bg-slate-900/65 p-5 shadow-[0_0_24px_rgba(16,185,129,0.12)]"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/80">
                  Credit Pack
                </p>
                <h3 className="mt-2 text-xl font-semibold text-slate-100">{pack.name}</h3>
                <p className="mt-3 text-3xl font-semibold text-slate-100">
                  {pack.credits.toLocaleString()}
                  <span className="ml-1 text-sm font-medium text-slate-300">credits</span>
                </p>
                <p className="mt-1 text-sm font-medium text-emerald-100">
                  {formatMoney(pack.priceCents, pack.currency)}
                </p>
                <p className="mt-3 text-xs text-slate-300">No subscription required</p>
                <p className="text-xs text-slate-400">{validityText}</p>
                <button
                  type="button"
                  onClick={() => {
                    void handleChooseCreditPack(pack.id);
                  }}
                  disabled={choosing}
                  className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-4 py-2.5 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {choosing ? "Redirecting..." : "Buy Credits"}
                </button>
              </article>
            );
          })}
        </div>
      )}

      {errorMessage && <p className="mt-4 text-center text-sm text-red-200">{errorMessage}</p>}
    </div>
  );
}
