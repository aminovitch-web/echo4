"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import PricingSection from "@/components/pricing-section";
import { supabase } from "@/lib/supabase";

type ArenaShowcaseMode = "quiz" | "flag" | "ladder" | "review";
type ChatShowcaseMode = "saas_analysis" | "advanced_structuring" | "thinking_clarity" | "brutal_ui";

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
    title: "Sharp Thinking",
    punch: "Cut noise fast.",
    benefit: "Get direct answers, clear structure, and execution-ready outputs.",
    glyph: "ST",
  },
  {
    title: "Competitive Edge",
    punch: "Train under pressure.",
    benefit: "Jump into live duels and ranked runs when you want real stakes.",
    glyph: "AR",
  },
  {
    title: "Focused Workspace",
    punch: "Stay in control.",
    benefit: "Keep projects clean, preserve context, and move faster every day.",
    glyph: "FW",
  },
];

const CHAT_SHOWCASE: Array<{
  id: ChatShowcaseMode;
  label: string;
  promptTitle: string;
  userPrompt: string;
  assistantLead: string;
  sections: Array<{
    title: string;
    points: string[];
  }>;
}> = [
  {
    id: "saas_analysis",
    label: "Critical SaaS Analysis",
    promptTitle: "Example conversations",
    userPrompt: "Analyze this SaaS landing page critically.",
    assistantLead: "Here is a direct analysis with priority issues and practical fixes.",
    sections: [
      {
        title: "UI and hierarchy",
        points: [
          "Hero value proposition is readable but lacks a clear emotional hook.",
          "Primary CTA contrast is moderate, so urgency drops on first view.",
          "Section hierarchy stays clean but card rhythm still feels template driven.",
        ],
      },
      {
        title: "Positioning weaknesses",
        points: [
          "Messaging explains features but does not clearly separate EkoAI from generic chat tools.",
          "Competitive value appears too late, so the differentiation hook arrives after attention drops.",
        ],
      },
      {
        title: "Market positioning adjustments",
        points: [
          "Lead with structured reasoning outcomes, then frame EkoArena as optional pressure mode.",
          "Tighten copy for decision makers who care about clarity, speed, and execution quality.",
        ],
      },
    ],
  },
  {
    id: "advanced_structuring",
    label: "Advanced Structuring",
    promptTitle: "Example conversations",
    userPrompt: "Turn this messy meeting transcript into an actionable roadmap.",
    assistantLead: "Roadmap generated with phases, milestones, owners, and deadlines.",
    sections: [
      {
        title: "Phase 1 | Stabilize scope",
        points: [
          "Milestone: freeze requirements by Friday and align dependencies.",
          "Owner: Product Lead.",
          "Output: approved scope brief and risk map.",
        ],
      },
      {
        title: "Phase 2 | Build core",
        points: [
          "Milestone: integrated prototype in 14 days with blocker tracking.",
          "Owner: Engineering Manager.",
          "Output: alpha release and validation checklist.",
        ],
      },
      {
        title: "Phase 3 | Launch readiness",
        points: [
          "Milestone: complete QA, analytics instrumentation, and handoff.",
          "Owner: Ops and Growth.",
          "Output: go live checklist with accountable owners.",
        ],
      },
    ],
  },
  {
    id: "thinking_clarity",
    label: "Thinking Clarity",
    promptTitle: "Example conversations",
    userPrompt: "Explain this complex topic with progressive reasoning clarity.",
    assistantLead: "I will layer the explanation from intuition to expert depth.",
    sections: [
      {
        title: "Layer 1 | Intuition",
        points: [
          "Define the core concept in plain language with one concrete analogy.",
          "Validate understanding before introducing technical depth.",
        ],
      },
      {
        title: "Layer 2 | Mechanism",
        points: [
          "Break the system into inputs, transformations, and outputs.",
          "Show where state changes and why each step matters.",
        ],
      },
      {
        title: "Layer 3 | Expert depth",
        points: [
          "Add edge cases, failure modes, and implementation tradeoffs.",
          "Close with a compact decision framework for practical use.",
        ],
      },
    ],
  },
  {
    id: "brutal_ui",
    label: "Brutal UI Critique",
    promptTitle: "Example conversations",
    userPrompt: "Brutally critique this product interface.",
    assistantLead: "Sharp review below, focused on friction and cognitive load.",
    sections: [
      {
        title: "Immediate friction",
        points: [
          "Primary action is visually diluted by nearby secondary controls.",
          "First screen presents too many equal weight blocks, slowing decisions.",
        ],
      },
      {
        title: "Cognitive load",
        points: [
          "Grouping is shallow, so users must repeatedly rescan the interface.",
          "Label tone shifts between technical and marketing language without structure.",
        ],
      },
      {
        title: "Concrete fixes",
        points: [
          "Promote one primary action per screen and demote secondary actions.",
          "Rebuild hierarchy in this order: context, action, validation.",
          "Reduce decorative noise and reserve emphasis for critical decisions only.",
        ],
      },
    ],
  },
];

const CHAT_HIGHLIGHTS = [
  {
    title: "Structured responses",
    text: "Clarity first outputs that remain usable under real workload pressure.",
  },
  {
    title: "Organized sessions",
    text: "Focused contexts that preserve signal and reduce decision fatigue.",
  },
  {
    title: "Fast iteration",
    text: "Tighter reasoning loops for quicker execution and cleaner outcomes.",
  },
];

const CHAT_MODE_TILT_MAX_DEGREES = 5;

const supportsDesktopTilt = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
  window.innerWidth >= 1024;

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

const normalizeArenaObserverRatio = (ratio: number) => clampUnit(ratio * 1.42);

export default function Home() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeShowcaseMode, setActiveShowcaseMode] = useState<ArenaShowcaseMode>("quiz");
  const [activeChatMode, setActiveChatMode] = useState<ChatShowcaseMode>("saas_analysis");
  const [arenaBackgroundShift, setArenaBackgroundShift] = useState(0);
  const [chatTilt, setChatTilt] = useState({ rotateX: 0, rotateY: 0 });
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
    if (checkingAuth || !("IntersectionObserver" in window)) {
      return;
    }

    const arenaElement = arenaSectionRef.current;
    if (!arenaElement) {
      return;
    }

    const thresholds = Array.from({ length: 41 }, (_, index) => index / 40);
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) {
          return;
        }

        const nextShift = normalizeArenaObserverRatio(entry.intersectionRatio);
        setArenaBackgroundShift((previous) =>
          Math.abs(previous - nextShift) > 0.01 ? nextShift : previous
        );
      },
      {
        threshold: thresholds,
        rootMargin: "-8% 0px -8% 0px",
      }
    );

    observer.observe(arenaElement);
    return () => observer.disconnect();
  }, [checkingAuth]);

  const handleChatTiltMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!supportsDesktopTilt()) {
      return;
    }

    const { currentTarget } = event;
    const rect = currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const rotateY = (x - 0.5) * CHAT_MODE_TILT_MAX_DEGREES * 2;
    const rotateX = (0.5 - y) * CHAT_MODE_TILT_MAX_DEGREES * 1.2;
    setChatTilt({ rotateX, rotateY });
  };

  const handleChatTiltLeave = () => {
    setChatTilt({ rotateX: 0, rotateY: 0 });
  };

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
        className="landing-violet-shift pointer-events-none fixed inset-0 z-0"
        style={{ opacity: arenaBackgroundShift }}
      />
      <div className="relative z-10">
        <section className="mx-auto w-full max-w-7xl space-y-14 py-4 sm:space-y-20 sm:py-10">
          <article
            data-reveal
            className="hero-panel reveal-on-scroll hero-panel-animated relative flex min-h-[360px] flex-col justify-center overflow-hidden rounded-3xl p-4 sm:min-h-[460px] sm:p-10 lg:min-h-[520px] lg:p-16"
          >
            <div className="hero-gradient-shift pointer-events-none absolute inset-0 opacity-45" />
            <div className="absolute inset-x-10 top-10 h-px neon-line opacity-85" />
            <div className="absolute bottom-14 right-10 h-px w-1/2 neon-line opacity-70" />
            <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
            <div className="absolute -left-16 bottom-8 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

            <div className="relative z-10 max-w-3xl min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#dffbe9]">
                EkoAI Workspace
              </p>
              <h1 className="mt-4 break-words text-[clamp(1.6rem,8vw,2.35rem)] font-semibold leading-tight sm:text-5xl lg:text-6xl">
                Think sharper. Execute faster. Compete harder.
                <br />
                One workspace, two modes.
              </h1>
              <p className="mt-5 max-w-2xl text-sm text-[#d8efe0] sm:text-base">
                EkoAI gives you direct, structured conversations for real decisions and real output.
                EkoArena adds live duels and ranked pressure when you want to test your edge.
              </p>
              <ul className="mt-4 space-y-1.5 text-sm text-[#e8faef]">
                <li>Direct feedback that helps you move, not stall.</li>
                <li>Focused sessions built for deep work and fast iteration.</li>
                <li>Competitive duels that turn knowledge into performance.</li>
              </ul>
            </div>

            <div className="relative z-10 mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                href="/signup"
                className="landing-cta landing-cta-primary inline-flex h-11 w-full items-center justify-center rounded-xl border border-[#94f2c0] bg-[#1f382b] px-6 text-base font-semibold text-[#f8f3e7] transition hover:bg-[#162a20] sm:h-auto sm:w-auto sm:py-3"
              >
                Start Free
              </Link>
              <a
                href="#arena"
                className="landing-cta inline-flex h-11 w-full items-center justify-center rounded-xl border border-[#9fc8ae] bg-transparent px-6 text-base font-semibold text-[#e7f8ef] transition hover:bg-[#173126]/45 sm:h-auto sm:w-auto sm:py-3"
              >
                Enter the Arena
              </a>
              <a
                href="#pricing"
                className="inline-flex h-11 items-center justify-center text-sm font-semibold text-emerald-100 transition hover:text-emerald-50 sm:h-auto"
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

            <article className="workspace-mini-card pointer-events-none absolute bottom-10 right-10 hidden w-[360px] rounded-2xl border border-emerald-200/30 bg-slate-950/72 p-4 text-sm text-slate-100 shadow-[0_22px_44px_rgba(7,18,14,0.42)] backdrop-blur xl:block">
              <p className="text-[11px] uppercase tracking-[0.14em] text-emerald-100/85">Workspace Preview</p>
              <div className="mt-3 space-y-2">
                <div className="rounded-xl border border-emerald-300/30 bg-emerald-500/12 px-3 py-2 text-emerald-50">
                  Summarize this roadmap into priorities for product and engineering.
                </div>
                <div className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-slate-100">
                  Priority 1: lock scope and owner map. Priority 2: ship alpha in two weeks. Priority
                  3: harden analytics and launch checklist.
                </div>
              </div>
            </article>
          </article>

          <section id="why" data-reveal className="reveal-on-scroll scroll-mt-24 sm:scroll-mt-28">
            <header className="mb-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Why EkoAI
              </p>
              <h2 className="mt-2 text-3xl font-semibold text-[var(--primary)]">
                Built to make you think better and win harder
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
            className="reveal-on-scroll scroll-mt-24 rounded-3xl border border-slate-800/80 bg-[linear-gradient(160deg,#06111d_0%,#0b1a28_55%,#101f2d_100%)] p-4 sm:scroll-mt-28 sm:p-10"
          >
            <header className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-100/80">Chat Workspace</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-50 sm:text-4xl">
                Meet the EkoAI Chat Workspace
              </h2>
              <p className="mx-auto mt-3 max-w-3xl text-sm text-slate-300 sm:text-base">
                A focused chat environment for precise thinking, cleaner structure, and faster execution.
              </p>
            </header>

            <div className="mt-7 -mx-1 flex flex-nowrap justify-start gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:pb-0">
              {CHAT_SHOWCASE.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveChatMode(item.id)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${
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
              <div
                className="chat-shot-stage"
                onMouseMove={handleChatTiltMove}
                onMouseLeave={handleChatTiltLeave}
              >
                <article
                  className="chat-shot-frame overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/72 p-3 sm:p-4"
                  style={{
                    transform: `perspective(1200px) rotateX(${chatTilt.rotateX.toFixed(
                      2
                    )}deg) rotateY(${chatTilt.rotateY.toFixed(2)}deg)`,
                  }}
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                    {activeChatShowcase.promptTitle}
                  </p>
                  <div key={activeChatMode} className="chat-shot-fade mt-4 space-y-3">
                    <div className="max-w-full rounded-2xl border border-emerald-300/30 bg-emerald-500/14 px-4 py-3 text-sm text-emerald-50 sm:max-w-[82%]">
                      <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-emerald-200/85">You</p>
                      {activeChatShowcase.userPrompt}
                    </div>
                    <div className="rounded-2xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-sm text-slate-100">
                      <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-cyan-200/80">EkoAI</p>
                      <p className="font-medium text-slate-100">{activeChatShowcase.assistantLead}</p>
                      <div className="mt-3 space-y-3">
                        {activeChatShowcase.sections.map((section) => (
                          <section key={`${activeChatMode}-${section.title}`}>
                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-cyan-100/85">
                              {section.title}
                            </p>
                            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-slate-300">
                              {section.points.map((point) => (
                                <li key={point}>{point}</li>
                              ))}
                            </ul>
                          </section>
                        ))}
                      </div>
                    </div>
                  </div>
                </article>
              </div>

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
              {CHAT_HIGHLIGHTS.map((item) => (
                <article
                  key={item.title}
                  className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-5"
                >
                  <h3 className="text-base font-semibold text-slate-100">{item.title}</h3>
                  <p className="mt-2 text-sm text-slate-300">{item.text}</p>
                </article>
              ))}
            </div>

            <div className="mt-8 text-center">
              <Link
                href="/chat"
                className="landing-cta inline-flex h-11 w-full items-center justify-center rounded-xl border border-cyan-300/45 bg-cyan-500/18 px-7 text-base font-semibold text-cyan-50 transition hover:bg-cyan-500/28 sm:h-auto sm:w-auto sm:py-3"
              >
                Open Chat
              </Link>
            </div>
          </section>

          <section
            id="arena"
            ref={arenaSectionRef}
            data-reveal
            className="arena-cinematic-shell reveal-on-scroll scroll-mt-24 rounded-3xl border border-slate-800/80 bg-[linear-gradient(165deg,#040916_0%,#071228_58%,#1a1330_100%)] p-4 sm:scroll-mt-28 sm:p-10"
            style={{
              transform: `scale(${(0.98 + arenaBackgroundShift * 0.02).toFixed(4)})`,
            }}
          >
            <div
              className="arena-cinematic-content"
              style={{
                opacity: 0.7 + arenaBackgroundShift * 0.3,
                transform: `translateY(${Math.max(0, (1 - arenaBackgroundShift) * 12).toFixed(2)}px)`,
              }}
            >
            <header className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-200/85">
                EkoArena
              </p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-50 sm:text-4xl">
                Enter EkoArena
              </h2>
              <p className="mx-auto mt-3 max-w-3xl text-sm text-slate-300 sm:text-base">
                Compete in real time. Climb the leaderboard. Switch between quiz duels and flag
                battles inside one competitive environment.
              </p>
            </header>

            <div className="mt-8 -mx-1 flex flex-nowrap justify-start gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:pb-0">
              {ARENA_SHOWCASE.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setActiveShowcaseMode(mode.id)}
                  className={`arena-mode-button shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${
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
                  className="arena-shot-fade h-full min-h-[240px] w-full rounded-xl object-cover sm:min-h-[300px] lg:min-h-[520px]"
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
                className="landing-cta arena-cta-highlight inline-flex h-11 w-full items-center justify-center rounded-xl border border-sky-300/45 bg-sky-500/20 px-7 text-base font-semibold text-sky-50 transition hover:bg-sky-500/32 sm:h-auto sm:w-auto sm:py-3"
              >
                Enter EkoArena
              </Link>
            </div>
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

