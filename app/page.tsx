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
      <section className="mx-auto w-full max-w-7xl space-y-16 py-4 sm:py-8">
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
            Structured Intelligence. Real Competition.
          </h1>
          <p className="relative mt-5 max-w-2xl text-base text-[#d8efe0]">
            EkoAI delivers structured AI conversations refined for clarity and performance.
            EkoArena brings real time multiplayer duels and ranked challenges.
          </p>
          <div className="relative mt-8 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="landing-cta landing-cta-primary rounded-xl border border-[#94f2c0] bg-[#1f382b] px-6 py-3 text-base font-semibold text-[#f8f3e7] transition hover:bg-[#162a20]"
            >
              Start Free
            </Link>
            <Link
              href="/ekoarena?demo=true"
              className="landing-cta rounded-xl border border-[#9fc8ae] bg-transparent px-6 py-3 text-base font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45"
            >
              Explore EkoArena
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

        <section data-reveal className="reveal-on-scroll rounded-3xl border border-slate-800/80 bg-[linear-gradient(165deg,#040916_0%,#071228_60%,#0c1330_100%)] p-6 sm:p-10">
          <header className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-200/85">
              EkoArena Showcase
            </p>
            <h2 className="mt-3 text-3xl font-semibold text-slate-50 sm:text-4xl">
              Enter EkoArena
            </h2>
            <p className="mx-auto mt-3 max-w-3xl text-sm text-slate-300 sm:text-base">
              Compete in real time. Climb the leaderboard. Prove your knowledge.
            </p>
          </header>

          <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/60 p-3">
              <img
                src="/marketing/ekoarena-quiz.png"
                alt="EkoArena quiz duel preview"
                className="marketing-shot h-auto w-full rounded-xl object-cover"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              <img
                src="/marketing/ekoarena-flag.png"
                alt="EkoArena flag duel preview"
                className="marketing-thumb h-full min-h-[110px] w-full rounded-xl border border-slate-700/80 object-cover"
              />
              <img
                src="/marketing/ekoarena-leaderboard.png"
                alt="EkoArena leaderboard preview"
                className="marketing-thumb h-full min-h-[110px] w-full rounded-xl border border-slate-700/80 object-cover"
              />
              <img
                src="/marketing/ekoarena-review.png"
                alt="EkoArena round review preview"
                className="marketing-thumb h-full min-h-[110px] w-full rounded-xl border border-slate-700/80 object-cover"
              />
            </div>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
              <h3 className="text-base font-semibold text-slate-100">Real time multiplayer duels</h3>
              <p className="mt-2 text-sm text-slate-300">
                Match live opponents in timed quiz rounds with deterministic scoring and clean round transitions.
              </p>
            </article>
            <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
              <h3 className="text-base font-semibold text-slate-100">Ranked competitive ladder</h3>
              <p className="mt-2 text-sm text-slate-300">
                Track rank progression, points, and streaks while climbing the EkoArena leaderboard.
              </p>
            </article>
            <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
              <h3 className="text-base font-semibold text-slate-100">Flag battles and quiz challenges</h3>
              <p className="mt-2 text-sm text-slate-300">
                Switch between high speed flag battles and structured quiz challenges built for repeated play.
              </p>
            </article>
          </div>

          <div className="mt-8 text-center">
            <Link
              href="/ekoarena?demo=true"
              className="landing-cta rounded-xl border border-sky-300/45 bg-sky-500/20 px-6 py-3 text-base font-semibold text-sky-50 transition hover:bg-sky-500/30"
            >
              Enter EkoArena
            </Link>
          </div>
        </section>

        <div data-reveal className="reveal-on-scroll">
          <PricingSection />
        </div>
      </section>
    </main>
  );
}

