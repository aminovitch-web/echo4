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

  useEffect(() => {
    if (checkingAuth) {
      return;
    }

    const elements = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (elements.length === 0) {
      return;
    }

    if (!("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            return;
          }
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.14 }
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [checkingAuth]);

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
        <article
          data-reveal
          className="hero-panel reveal-on-scroll hero-panel-animated relative flex min-h-[400px] flex-col justify-center overflow-hidden rounded-3xl p-10 lg:min-h-[440px] lg:p-16"
        >
          <div className="hero-gradient-shift pointer-events-none absolute inset-0 opacity-45" />
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-85" />
          <div className="absolute bottom-14 right-10 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <div className="absolute -left-16 bottom-8 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-[#dffbe9]">
            EkoAI Workspace
          </p>
          <h1 className="relative mt-4 max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl lg:text-6xl">
            EkoAI The Intelligent Workspace and Competitive EkoArena
          </h1>
          <p className="relative mt-5 max-w-2xl text-base text-[#d8efe0]">
            EkoAI is a GPT-4o powered AI workspace enhanced with a custom interaction layer for
            smoother reasoning and structured conversations. EkoArena brings real time
            multiplayer quiz and flag duels.
          </p>
          <div className="relative mt-8 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="landing-cta rounded-xl border border-[#94f2c0] bg-[#1f382b] px-6 py-3 text-base font-semibold text-[#f8f3e7] transition hover:bg-[#162a20]"
            >
              Start Free
            </Link>
            <Link
              href="/pricing"
              className="landing-cta rounded-xl border border-[#9fc8ae] bg-transparent px-6 py-3 text-base font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45"
            >
              View Plans
            </Link>
          </div>
        </article>

        <section data-reveal className="reveal-on-scroll">
          <header className="mb-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
              Why EkoAI
            </p>
            <h2 className="mt-2 text-3xl font-semibold text-[var(--primary)]">More Than Just Chat</h2>
          </header>
          <div className="grid gap-5 md:grid-cols-3">
            <article className="feature-card-premium rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-soft)]">
              <h3 className="text-lg font-semibold text-[var(--primary)]">Enhanced AI Engine</h3>
              <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
                Powered by GPT-4o and refined with our interaction architecture to deliver cleaner
                outputs, better structure, and smoother conversations.
              </p>
            </article>
            <article className="feature-card-premium rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-soft)]">
              <h3 className="text-lg font-semibold text-[var(--primary)]">EkoArena</h3>
              <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
                Compete in real time multiplayer quiz duels, ranked flag battles, and AI
                challenges. Climb the leaderboard and test your knowledge under pressure.
              </p>
            </article>
            <article className="feature-card-premium rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-soft)]">
              <h3 className="text-lg font-semibold text-[var(--primary)]">Focused Workspace</h3>
              <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
                Organize projects, isolate sessions, and maintain high performance daily workflows.
              </p>
            </article>
          </div>
        </section>

        <div data-reveal className="reveal-on-scroll">
          <PricingSection />
        </div>
      </section>
    </main>
  );
}

