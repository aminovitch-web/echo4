import Link from "next/link";

const QUICK_LINKS = [
  {
    href: "/admin/revenue",
    title: "Revenue",
    description: "Track MRR, plan mix, and billing performance.",
  },
  {
    href: "/admin/users",
    title: "Users",
    description: "Inspect accounts, plans, and usage signals.",
  },
  {
    href: "/admin/games",
    title: "Games",
    description: "Open the full EkoArena Product Intelligence cockpit.",
  },
  {
    href: "/admin/system-tools",
    title: "System Tools",
    description: "Run maintenance actions and admin operations.",
  },
];

export default function AdminDashboardPage() {
  return (
    <div className="space-y-5 pb-6">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Dashboard</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Admin Overview</h2>
        <p className="mt-1 text-sm text-slate-400">
          Core admin entry point. All EkoArena analytics and match intelligence are now grouped in Games.
        </p>
      </header>

      <section className="grid gap-3 md:grid-cols-2">
        {QUICK_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-emerald-300/35 hover:bg-slate-900"
          >
            <p className="text-sm font-semibold text-slate-100">{link.title}</p>
            <p className="mt-1 text-sm text-slate-400">{link.description}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
