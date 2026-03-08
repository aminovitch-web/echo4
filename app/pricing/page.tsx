"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PricingSection from "@/components/pricing-section";
import { supabase } from "@/lib/supabase";

export default function PricingPage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let mounted = true;

    const checkSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!mounted) {
        return;
      }

      if (session) {
        router.replace("/chat?open_subscriptions=1");
        return;
      }

      setCheckingSession(false);
    };

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.replace("/chat?open_subscriptions=1");
        return;
      }

      setCheckingSession(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  if (checkingSession) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="mx-auto w-full max-w-7xl space-y-8">
        <article className="hero-panel relative overflow-hidden rounded-3xl p-8 sm:p-10">
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-80" />
          <div className="absolute -right-14 -top-14 h-44 w-44 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <p className="relative text-xs font-semibold uppercase tracking-[0.18em] text-[#dffbe9]">
            EkoAI Plans
          </p>
          <h1 className="relative mt-3 text-3xl font-semibold text-[#ecf7ef] sm:text-4xl">
            Pick your plan and scale your edge
          </h1>
          <p className="relative mt-3 max-w-2xl text-sm text-[#d8efe0] sm:text-base">
            Start free, then unlock faster responses, higher limits, and full competitive access with
            Stripe-managed subscriptions.
          </p>
          <div className="relative mt-6 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="rounded-xl border border-[#94f2c0] bg-[#1f382b] px-5 py-2.5 text-sm font-semibold text-[#f8f3e7] transition hover:bg-[#162a20]"
            >
              Start Free
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-[#9fc8ae] bg-transparent px-5 py-2.5 text-sm font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45"
            >
              Sign in
            </Link>
          </div>
        </article>

        <PricingSection mode="page" />
      </section>
    </main>
  );
}
