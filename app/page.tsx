"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import PricingSection from "@/components/pricing-section";
import { supabase } from "@/lib/supabase";

type ArenaShowcaseMode = "quiz" | "flag" | "ladder" | "review";
type ChatShowcaseMode = "workout" | "translation" | "critique" | "summary";

const ARENA_SHOWCASE: Array<{
  id: ArenaShowcaseMode;
  label: string;
  image: string;
  alt: string;
  caption: string;
}> = [
  {
    id: "quiz",
    label: "Quiz Duel",
    image: "/marketing/ekoarena-quiz.png",
    alt: "EkoArena quiz duel preview",
    caption: "Fast knowledge rounds with pressure and clean scoring.",
  },
  {
    id: "flag",
    label: "Flag Duel",
    image: "/marketing/ekoarena-flag.png",
    alt: "EkoArena flag duel preview",
    caption: "Visual recognition battles where every second matters.",
  },
  {
    id: "ladder",
    label: "Ranked Ladder",
    image: "/marketing/ekoarena-leaderboard.png",
    alt: "EkoArena ranked ladder preview",
    caption: "Climb rank tiers, protect streaks, and hold your position.",
  },
  {
    id: "review",
    label: "Match Review",
    image: "/marketing/ekoarena-review.png",
    alt: "EkoArena round review preview",
    caption: "Analyze each round and tighten your next run.",
  },
];

const WHY_EKOAI_CARDS = [
  {
    title: "Structured Thinking",
    punch: "Get clean answers fast.",
    benefit: "Summaries, clarity, and better reasoning flow.",
    glyph: "ST",
  },
  {
    title: "Competitive Arena",
    punch: "Feel real pressure.",
    benefit: "Duel others live in quiz and flag battles.",
    glyph: "AR",
  },
  {
    title: "Focused Workspace",
    punch: "Stay organized.",
    benefit: "Separate sessions, keep momentum, reduce noise.",
    glyph: "FW",
  },
];

const CHAT_SHOWCASE: Array<{
  id: ChatShowcaseMode;
  label: string;
  title: string;
  userPrompt: string;
  aiResponse: string;
  bullets?: string[];
}> = [
  {
    id: "workout",
    label: "Workout Plan",
    title: "Example conversations",
    userPrompt: "Build a 4 day workout plan for strength and mobility in 45 minutes.",
    aiResponse: "Here is a structured weekly split with progression and recovery notes.",
    bullets: [
      "Day 1 and Day 3 focus on compound strength",
      "Day 2 and Day 4 focus on mobility and conditioning",
      "Progress load weekly and keep one deload week every fifth week",
    ],
  },
  {
    id: "translation",
    label: "Translation",
    title: "Example conversations",
    userPrompt: "Translate this product page from French to English with a premium tone.",
    aiResponse:
      "Translation complete. I kept the meaning, polished the structure, and aligned the tone.",
    bullets: [
      "Literal translation avoided for natural phrasing",
      "Tone adapted for product marketing readability",
      "Final output split by section for fast review",
    ],
  },
  {
    id: "critique",
    label: "UI Critique",
    title: "Example conversations",
    userPrompt: "Review this dashboard screen and give precise UX fixes by priority.",
    aiResponse:
      "I identified top friction points and grouped fixes into quick wins and high impact redesigns.",
    bullets: [
      "Contrast and hierarchy issues listed with direct fixes",
      "Navigation flow simplified with concrete component updates",
      "Action plan includes effort and impact per change",
    ],
  },
  {
    id: "summary",
    label: "Bullet Summary",
    title: "Example conversations",
    userPrompt: "Summarize this technical meeting into concise bullet points for leadership.",
    aiResponse:
      "Summary generated with decisions, blockers, next steps, and owner assignments.",
    bullets: [
      "Key decisions extracted first",
      "Risks and blockers separated from tactical details",
      "Action items attached to owners and deadlines",
    ],
  },
];

export default function Home() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeShowcaseMode, setActiveShowcaseMode] = useState<ArenaShowcaseMode>("quiz");
  const [activeChatMode, setActiveChatMode] = useState<ChatShowcaseMode>("workout");
  const [arenaBackgroundShift, setArenaBackgroundShift] = useState(0);
  const arenaSectionRef = useRef<HTMLElement | null>(null);
  const activeShowcase =
    ARENA_SHOWCASE.find((mode) => mode.id === activeShowcaseMode) ?? ARENA_SHOWCASE[0];
  const activeChatShowcase =
    CHAT_SHOWCASE.find((mode) => mode.id === activeChatMode) ?? CHAT_SHOWCASE[0];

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

  useEffect(() => {
    if (checkingAuth) {
      return;
    }

    let frame = 0;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    const updateShift = () => {
      const arenaElement = arenaSectionRef.current;
      if (!arenaElement) {
        setArenaBackgroundShift(0);
        return;
      }

      const rect = arenaElement.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 1;

      const enterStart = viewportHeight * 0.92;
      const enterEnd = viewportHeight * 0.22;
      const enterProgress = clamp((enterStart - rect.top) / (enterStart - enterEnd));

      const exitStart = viewportHeight * 0.18;
      const exitEnd = -rect.height * 0.42;
      const exitProgress = clamp((exitStart - rect.bottom) / (exitStart - exitEnd));

      const nextValue = clamp(enterProgress - exitProgress);
      setArenaBackgroundShift((previous) =>
        Math.abs(previous - nextValue) > 0.01 ? nextValue : previous
      );
    };

    const onScroll = () => {
      if (frame) {
        return;
      }
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateShift();
      });
    };

    updateShift();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [checkingAuth]);

  if (checkingAuth) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell landing-root relative overflow-x-clip">
      <div
        className="landing-violet-shift pointer-events-none fixed inset-0 z-0 transition-opacity duration-700"
        style={{ opacity: arenaBackgroundShift }}
      />
      <div className="relative z-10">
        <section className="mx-auto w-full max-w-7xl space-y-20 py-6 sm:py-10">
          <article
            data-reveal
            className="hero-panel reveal-on-scroll hero-panel-animated relative flex min-h-[460px] flex-col justify-center overflow-hidden rounded-3xl p-8 sm:p-10 lg:min-h-[520px] lg:p-16"
          >
            <div className="hero-gradient-shift pointer-events-none absolute inset-0 opacity-45" />
            <div className="absolute inset-x-10 top-10 h-px neon-line opacity-85" />
            <div className="absolute bottom-14 right-10 h-px w-1/2 neon-line opacity-70" />
            <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
            <div className="absolute -left-16 bottom-8 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

            <div className="relative z-10 max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#dffbe9]">
                EkoAI Workspace
              </p>
              <h1 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl lg:text-6xl">
                Structured intelligence for real work.
                <br />
                Competitive edge when you want it.
              </h1>
              <p className="mt-5 max-w-2xl text-base text-[#d8efe0]">
                Powered by GPT-4o and refined with our custom interaction layer, EkoAI keeps conversations
                structured and smooth. EkoArena adds live competitive duels when you want pressure.
              </p>
              <p className="mt-3 text-sm font-medium text-[#e8faef]">A proving ground for competitive minds.</p>
            </div>

            <div className="relative z-10 mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/signup"
                className="landing-cta landing-cta-primary rounded-xl border border-[#94f2c0] bg-[#1f382b] px-6 py-3 text-base font-semibold text-[#f8f3e7] transition hover:bg-[#162a20]"
              >
                Start Free
              </Link>
              <a
                href="#arena"
                className="landing-cta rounded-xl border border-[#9fc8ae] bg-transparent px-6 py-3 text-base font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45"
              >
                Explore EkoArena
              </a>
              <a
                href="#pricing"
                className="text-sm font-semibold text-emerald-100 transition hover:text-emerald-50"
              >
                See Pricing
              </a>
            </div>

            <article className="arena-mini-card pointer-events-none absolute right-8 top-20 hidden w-[290px] rounded-2xl border border-emerald-200/35 bg-slate-950/72 p-4 text-sm text-slate-100 shadow-[0_18px_40px_rgba(8,19,15,0.42)] backdrop-blur lg:block">
              <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/80">EkoArena Preview</p>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-300">
                <span>Rank</span>
                <span className="font-semibold text-emerald-100">Bronze 1015 pts</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-2xl font-semibold">
                <span>3</span>
                <span className="text-slate-400">-</span>
                <span>2</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-300">
                <span>Round timer</span>
                <span className="rounded-full border border-emerald-200/40 bg-emerald-400/10 px-2 py-0.5 text-emerald-100">
                  12s
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div className="hero-mini-progress h-full w-2/3 rounded-full bg-emerald-300/80" />
              </div>
            </article>
          </article>

          <section id="why" data-reveal className="reveal-on-scroll scroll-mt-28">
            <header className="mb-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Why EkoAI
              </p>
              <h2 className="mt-2 text-3xl font-semibold text-[var(--primary)]">
                Built for clarity and competition
              </h2>
            </header>
            <div className="grid gap-5 md:grid-cols-3">
              {WHY_EKOAI_CARDS.map((card) => (
                <article
                  key={card.title}
                  className="feature-card-premium rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-soft)]"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300/35 bg-emerald-400/10 text-[11px] font-semibold tracking-[0.08em] text-[var(--primary)]">
                    {card.glyph}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold text-[var(--primary)]">{card.title}</h3>
                  <p className="mt-3 text-sm font-semibold text-[var(--primary)]">{card.punch}</p>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{card.benefit}</p>
                </article>
              ))}
            </div>
          </section>

          <section
            id="chat"
            data-reveal
            className="reveal-on-scroll scroll-mt-28 rounded-3xl border border-slate-800/80 bg-[linear-gradient(160deg,#06111d_0%,#0b1a28_55%,#101f2d_100%)] p-6 sm:p-10"
          >
            <header className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-100/80">Chat Workspace</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-50 sm:text-4xl">
                Meet the EkoAI Chat Workspace
              </h2>
              <p className="mx-auto mt-3 max-w-3xl text-sm text-slate-300 sm:text-base">
                Powered by GPT-4o and refined with our custom interaction layer. Built for clarity, structure,
                and smoother reasoning flow.
              </p>
            </header>

            <div className="mt-7 flex flex-wrap justify-center gap-2">
              {CHAT_SHOWCASE.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveChatMode(item.id)}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                    activeChatMode === item.id
                      ? "border-cyan-300/70 bg-cyan-400/20 text-cyan-50"
                      : "border-slate-700/80 bg-slate-900/55 text-slate-300 hover:border-slate-500 hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
              <article className="chat-shot-frame overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/72 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {activeChatShowcase.title}
                </p>
                <div key={activeChatMode} className="chat-shot-fade mt-4 space-y-3">
                  <div className="max-w-[80%] rounded-2xl border border-emerald-300/30 bg-emerald-500/14 px-4 py-3 text-sm text-emerald-50">
                    <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-emerald-200/85">You</p>
                    {activeChatShowcase.userPrompt}
                  </div>
                  <div className="rounded-2xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-sm text-slate-100">
                    <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-cyan-200/80">EkoAI</p>
                    <p>{activeChatShowcase.aiResponse}</p>
                    {activeChatShowcase.bullets && (
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-slate-300">
                        {activeChatShowcase.bullets.map((bullet) => (
                          <li key={bullet}>{bullet}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </article>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                {CHAT_SHOWCASE.map((item) => (
                  <button
                    key={`chat-thumb-${item.id}`}
                    type="button"
                    onClick={() => setActiveChatMode(item.id)}
                    className={`group rounded-xl border p-3 text-left transition ${
                      activeChatMode === item.id
                        ? "border-cyan-300/70 bg-slate-900/95"
                        : "border-slate-700/80 bg-slate-900/65 hover:border-slate-500/90"
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-100">{item.label}</p>
                    <p className="mt-1 text-xs text-slate-400">{item.userPrompt}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-7 grid gap-4 md:grid-cols-3">
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Structured responses</h3>
                <p className="mt-2 text-sm text-slate-300">Clarity first outputs you can use immediately.</p>
              </article>
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Organized sessions</h3>
                <p className="mt-2 text-sm text-slate-300">Keep context grouped so each thread stays focused.</p>
              </article>
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Fast iteration</h3>
                <p className="mt-2 text-sm text-slate-300">Tight feedback loops for faster execution every day.</p>
              </article>
            </div>

            <div className="mt-8 text-center">
              <Link
                href="/chat"
                className="landing-cta rounded-xl border border-cyan-300/45 bg-cyan-500/18 px-7 py-3 text-base font-semibold text-cyan-50 transition hover:bg-cyan-500/28"
              >
                Open Chat
              </Link>
            </div>
          </section>

          <section
            id="arena"
            ref={arenaSectionRef}
            data-reveal
            className="reveal-on-scroll scroll-mt-28 rounded-3xl border border-slate-800/80 bg-[linear-gradient(165deg,#040916_0%,#071228_58%,#1a1330_100%)] p-6 sm:p-10"
          >
            <header className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-200/85">
                EkoArena
              </p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-50 sm:text-4xl">
                Enter EkoArena
              </h2>
              <p className="mx-auto mt-3 max-w-3xl text-sm text-slate-300 sm:text-base">
                Compete in real time. Climb the leaderboard. Prove your knowledge.
              </p>
            </header>

            <div className="mt-8 flex flex-wrap justify-center gap-2">
              {ARENA_SHOWCASE.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setActiveShowcaseMode(mode.id)}
                  className={`arena-mode-button rounded-full border px-4 py-2 text-sm font-semibold transition ${
                    activeShowcaseMode === mode.id
                      ? "border-sky-300/70 bg-sky-400/20 text-sky-50"
                      : "border-slate-700/80 bg-slate-900/55 text-slate-300 hover:border-slate-500 hover:text-slate-100"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1fr)_230px]">
              <div className="arena-shot-frame relative overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/70 p-3">
                <span className="arena-score-badge absolute right-5 top-5 z-10 rounded-full border border-violet-300/45 bg-violet-500/20 px-3 py-1 text-xs font-semibold text-violet-100">
                  Score 3 - 2
                </span>
                <img
                  key={activeShowcaseMode}
                  src={activeShowcase.image}
                  alt={activeShowcase.alt}
                  className="arena-shot-fade h-full min-h-[520px] w-full rounded-xl object-cover"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                {ARENA_SHOWCASE.map((mode) => (
                  <button
                    key={`thumb-${mode.id}`}
                    type="button"
                    onClick={() => setActiveShowcaseMode(mode.id)}
                    className={`group relative overflow-hidden rounded-xl border p-1 text-left transition ${
                      activeShowcaseMode === mode.id
                        ? "border-sky-300/75 bg-slate-900/90"
                        : "border-slate-700/80 bg-slate-900/60 hover:border-slate-500/90"
                    }`}
                    aria-pressed={activeShowcaseMode === mode.id}
                  >
                    <img
                      src={mode.image}
                      alt={mode.alt}
                      className="marketing-thumb h-[118px] w-full rounded-lg object-cover"
                    />
                    <span className="pointer-events-none absolute inset-x-2 bottom-2 rounded-md bg-slate-950/78 px-2 py-1 text-xs font-semibold text-slate-100">
                      {mode.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-4 text-center text-sm font-semibold text-slate-100">
              {activeShowcase.caption}
            </p>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Real time multiplayer duels</h3>
                <p className="mt-2 text-sm text-slate-300">
                  Match live opponents in timed rounds with clear results and competitive pacing.
                </p>
              </article>
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Ranked competitive ladder</h3>
                <p className="mt-2 text-sm text-slate-300">
                  Build streaks, secure points, and push your rank in every session.
                </p>
              </article>
              <article className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5">
                <h3 className="text-base font-semibold text-slate-100">Flag battles and quiz challenges</h3>
                <p className="mt-2 text-sm text-slate-300">
                  Switch game styles without leaving the same competitive environment.
                </p>
              </article>
            </div>

            <div className="mt-8 text-center">
              <p className="mb-3 text-sm font-semibold text-sky-100">Prove it under pressure.</p>
              <Link
                href="/ekoarena?demo=true"
                className="landing-cta arena-cta-highlight rounded-xl border border-sky-300/45 bg-sky-500/20 px-7 py-3 text-base font-semibold text-sky-50 transition hover:bg-sky-500/32"
              >
                Enter EkoArena
              </Link>
            </div>
          </section>

          <div data-reveal className="reveal-on-scroll">
            <PricingSection />
          </div>
        </section>
      </div>
    </main>
  );
}

