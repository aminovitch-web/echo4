"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PricingSection from "@/components/pricing-section";
import { supabase } from "@/lib/supabase";

export default function Home() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!isMounted) {
        return;
      }

      if (session) {
        router.replace("/chat");
        return;
      }

      setCheckingAuth(false);
    };

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.replace("/chat");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  if (checkingAuth) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="mx-auto w-full max-w-7xl space-y-10">
        <article className="hero-panel relative flex min-h-[400px] flex-col justify-center overflow-hidden rounded-3xl p-10 lg:min-h-[440px] lg:p-16">
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-85" />
          <div className="absolute bottom-14 right-10 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <div className="absolute -left-16 bottom-8 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-[#dffbe9]">
            ECHO4 AI Workspace
          </p>
          <h1 className="relative mt-4 max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl lg:text-6xl">
            Your AI conversations, powered by GPT-4o
          </h1>
          <p className="relative mt-5 max-w-2xl text-base text-[#d8efe0]">
            Build with confidence using context-aware chat, organized conversation memory,
            and a premium interface designed for fast execution.
          </p>
          <p className="relative mt-6 text-sm opacity-80">
            Trusted by thousands of users &bull; Secure &bull; Context-aware sessions
          </p>

          <div className="relative mt-8 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="rounded-xl border border-[#94f2c0] bg-[#1f382b] px-6 py-3 text-base font-semibold text-[#f8f3e7] transition hover:bg-[#162a20]"
            >
              Get Started
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-[#9fc8ae] bg-transparent px-6 py-3 text-base font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45"
            >
              Login
            </Link>
          </div>
        </article>

        <PricingSection />
      </section>
    </main>
  );
}

