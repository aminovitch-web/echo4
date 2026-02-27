"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import AuthNav from "@/components/auth-nav";

type AppChromeProps = {
  children: React.ReactNode;
};

export default function AppChrome({ children }: AppChromeProps) {
  const pathname = usePathname();
  const isImmersiveRoute =
    pathname.startsWith("/chat") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/ekoarena") ||
    pathname.startsWith("/arena");

  return (
    <div className="min-h-screen text-[var(--foreground)]">
      {!isImmersiveRoute && (
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:var(--surface)]/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
            <Link href="/" className="group inline-flex items-center gap-3">
              <span className="logo-mark inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold transition group-hover:scale-105">
                E4
              </span>
              <span>
                <span className="block text-sm font-semibold tracking-[0.14em] text-[var(--primary)]">
                  EkoAI
                </span>
                <span className="block text-[11px] text-[var(--muted)]">
                  Powered by GPT-4o
                </span>
              </span>
            </Link>

            <AuthNav />
          </div>
        </header>
      )}

      {children}

      {!isImmersiveRoute && (
        <footer className="border-t border-[var(--border)] bg-[color:var(--surface)]/90">
          <div className="mx-auto max-w-7xl px-4 py-3 text-center text-xs text-[var(--muted)] sm:px-6">
            EkoAI : Powered by GPT-4o
          </div>
        </footer>
      )}
    </div>
  );
}
