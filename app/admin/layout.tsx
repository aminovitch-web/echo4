import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminSignoutButton from "@/components/admin-signout-button";
import {
  ADMIN_SESSION_COOKIE_NAME,
  verifyAdminSessionToken,
} from "@/lib/server/admin-session";
import { getAdminRoleByUserId } from "@/lib/server/admin";

const ADMIN_SECTIONS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/ledger", label: "Ledger" },
  { href: "/admin/revenue", label: "Revenue" },
  { href: "/admin/monitoring", label: "Monitoring" },
  { href: "/admin/ai-control", label: "AI Control" },
  { href: "/admin/logs", label: "Logs" },
  { href: "/admin/security", label: "IP & Security" },
  { href: "/admin/system-tools", label: "System Tools" },
];

const ADMIN_GAME_SECTIONS = [{ href: "/admin/games", label: "Games" }];

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? null;
  const parsedSession = verifyAdminSessionToken(sessionToken);

  if (!parsedSession) {
    redirect("/admin-access");
  }

  const role = await getAdminRoleByUserId(parsedSession.userId);
  if (!role) {
    redirect("/chat");
  }

  return (
    <div className="min-h-screen bg-[#020a1f] text-slate-100">
      <div className="mx-auto flex w-full max-w-[1600px] gap-4 p-4 md:p-6">
        <aside className="sticky top-4 hidden h-[calc(100vh-2rem)] w-64 shrink-0 flex-col rounded-3xl border border-emerald-300/25 bg-slate-950/85 p-4 shadow-[0_0_56px_rgba(16,185,129,0.14)] backdrop-blur-xl md:flex">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-emerald-100/85">EkoAI</p>
            <h1 className="mt-2 text-xl font-semibold text-slate-100">Admin Panel</h1>
            <p className="mt-1 text-xs text-slate-400">Role: {role}</p>
          </div>

          <nav className="mt-5 flex-1 space-y-2">
            {ADMIN_SECTIONS.map((section) => (
              <Link
                key={section.href}
                href={section.href}
                className="block rounded-xl border border-slate-800/90 bg-slate-900/70 px-3 py-2 text-sm text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100"
              >
                {section.label}
              </Link>
            ))}

            <div className="pt-2">
              <p className="px-1 text-[11px] uppercase tracking-[0.14em] text-slate-500">
                Games
              </p>
              <div className="mt-2 space-y-2">
                {ADMIN_GAME_SECTIONS.map((section) => (
                  <Link
                    key={section.href}
                    href={section.href}
                    className="block rounded-xl border border-emerald-300/25 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100 transition hover:border-emerald-300/45 hover:bg-emerald-500/15"
                  >
                    {section.label}
                  </Link>
                ))}
              </div>
            </div>
          </nav>

          <div className="pt-4">
            <AdminSignoutButton />
          </div>
        </aside>

        <main className="min-h-[calc(100vh-2rem)] flex-1 rounded-3xl border border-emerald-300/20 bg-slate-950/75 p-4 shadow-[0_0_56px_rgba(16,185,129,0.1)] backdrop-blur-xl md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
