import Link from "next/link";

export type EkoArenaDemoView = "quiz" | "flag" | "leaderboard" | "review";

type EkoArenaDemoModeProps = {
  view: EkoArenaDemoView;
};

const DEMO_VIEWS: Array<{ id: EkoArenaDemoView; label: string }> = [
  { id: "quiz", label: "Quiz Duel" },
  { id: "flag", label: "Flag Duel" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "review", label: "Round Review" },
];

function FlagDemo() {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-sky-300/30 bg-slate-900/70 p-5">
        <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-sky-200/30 bg-slate-950/80 p-5 shadow-[0_24px_56px_rgba(8,34,53,0.45)]">
          <svg
            viewBox="0 0 1200 720"
            className="h-auto w-full rounded-xl shadow-[0_20px_48px_rgba(0,0,0,0.4)]"
            role="img"
            aria-label="Flag demo image"
          >
            <rect width="1200" height="720" fill="#0B4EA2" />
            <rect width="1200" height="360" fill="#F2F2F2" />
            <rect y="480" width="1200" height="240" fill="#C62828" />
            <polygon points="0,0 560,360 0,720" fill="#0B4EA2" />
            <circle cx="180" cy="360" r="90" fill="#F2C94C" />
          </svg>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          A. Chile
        </button>
        <button className="rounded-xl border border-emerald-300/55 bg-emerald-500/20 px-4 py-3 text-left text-sm font-semibold text-emerald-100">
          B. Czech Republic
        </button>
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          C. Slovakia
        </button>
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          D. Croatia
        </button>
      </div>
    </div>
  );
}

function QuizDemo() {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-violet-300/30 bg-slate-900/70 p-5">
        <p className="text-lg font-semibold text-slate-100">
          Which protocol secures modern HTTPS traffic?
        </p>
        <p className="mt-2 text-sm text-slate-300">
          Choose the strongest answer before the round ends.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          A. FTP
        </button>
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          B. SMTP
        </button>
        <button className="rounded-xl border border-emerald-300/55 bg-emerald-500/20 px-4 py-3 text-left text-sm font-semibold text-emerald-100">
          C. TLS
        </button>
        <button className="rounded-xl border border-slate-700/80 bg-slate-900/65 px-4 py-3 text-left text-sm text-slate-100">
          D. DHCP
        </button>
      </div>
    </div>
  );
}

function LeaderboardDemo() {
  return (
    <div className="rounded-2xl border border-violet-300/30 bg-slate-900/70 p-5">
      <h3 className="text-lg font-semibold text-slate-100">EkoArena Leaderboard</h3>
      <div className="mt-4 divide-y divide-slate-800">
        {[
          ["1", "NovaStrike", "1840 pts", "78% win"],
          ["2", "AminEko", "1765 pts", "74% win"],
          ["3", "VectorMind", "1710 pts", "71% win"],
          ["4", "QuizPulse", "1688 pts", "69% win"],
          ["5", "FlagRush", "1652 pts", "67% win"],
        ].map((row) => (
          <div key={row[0]} className="grid grid-cols-4 gap-3 px-2 py-3 text-sm">
            <span className="font-semibold text-violet-100">#{row[0]}</span>
            <span className="text-slate-100">{row[1]}</span>
            <span className="text-slate-200">{row[2]}</span>
            <span className="text-slate-400">{row[3]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReviewDemo() {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-violet-300/30 bg-slate-900/70 p-5">
        <p className="text-sm uppercase tracking-[0.12em] text-violet-200/80">Round Review</p>
        <p className="mt-2 text-lg font-semibold text-slate-100">
          Correct answer: Czech Republic
        </p>
        <p className="mt-1 text-sm text-slate-300">
          You answered correctly in 8.4s. Opponent answered in 11.2s.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-300/40 bg-emerald-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.12em] text-emerald-200/80">You</p>
          <p className="mt-1 text-base font-semibold text-emerald-100">Correct +1</p>
        </div>
        <div className="rounded-xl border border-red-300/40 bg-red-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.12em] text-red-200/80">Opponent</p>
          <p className="mt-1 text-base font-semibold text-red-100">Wrong +0</p>
        </div>
      </div>
    </div>
  );
}

export default function EkoArenaDemoMode({ view }: EkoArenaDemoModeProps) {
  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_16%_20%,rgba(34,211,238,0.14),transparent_36%),radial-gradient(circle_at_80%_15%,rgba(139,92,246,0.18),transparent_42%),radial-gradient(circle_at_72%_84%,rgba(16,185,129,0.15),transparent_44%)]" />

      <section className="relative mx-auto w-full max-w-6xl space-y-4">
        <div className="rounded-3xl border border-violet-300/30 bg-slate-900/75 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-200/80">
                EkoArena Demo
              </p>
              <h1 className="mt-2 text-3xl font-semibold text-slate-50">
                High Quality Marketing Preview
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                Demo mode is deterministic. Live matchmaking is disabled.
              </p>
            </div>
            <div className="rounded-xl border border-slate-700/80 bg-slate-950/80 px-4 py-3">
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Score</p>
              <p className="mt-1 text-3xl font-semibold text-slate-50">3 - 2</p>
              <p className="text-xs text-slate-400">Q 6 / 10 | 14s</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {DEMO_VIEWS.map((item) => (
              <Link
                key={item.id}
                href={`/ekoarena?demo=true&view=${item.id}`}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  view === item.id
                    ? "border-violet-300/55 bg-violet-500/20 text-violet-100"
                    : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-violet-300/45"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-700/80 bg-slate-900/70 p-5">
          {view === "quiz" ? <QuizDemo /> : null}
          {view === "flag" ? <FlagDemo /> : null}
          {view === "leaderboard" ? <LeaderboardDemo /> : null}
          {view === "review" ? <ReviewDemo /> : null}
        </div>
      </section>
    </main>
  );
}
