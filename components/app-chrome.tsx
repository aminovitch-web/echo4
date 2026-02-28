"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import AuthNav from "@/components/auth-nav";

type AppChromeProps = {
  children: React.ReactNode;
};

const LANDING_ANCHORS = [
  { id: "why", label: "Why EkoAI" },
  { id: "chat", label: "Chat Workspace" },
  { id: "arena", label: "EkoArena" },
  { id: "pricing", label: "Pricing" },
  { id: "credits", label: "Credits" },
];

export default function AppChrome({ children }: AppChromeProps) {
  const pathname = usePathname();
  const isLandingRoute = pathname === "/";
  const [activeAnchor, setActiveAnchor] = useState<string>("why");
  const isImmersiveRoute =
    pathname.startsWith("/chat") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/ekoarena") ||
    pathname.startsWith("/arena");

  useEffect(() => {
    if (!isLandingRoute) {
      return;
    }

    const updateActiveAnchor = () => {
      let nextAnchor = LANDING_ANCHORS[0]?.id ?? "why";
      const viewportOffset = 160;

      for (const anchor of LANDING_ANCHORS) {
        const element = document.getElementById(anchor.id);
        if (!element) {
          continue;
        }

        const { top } = element.getBoundingClientRect();
        if (top - viewportOffset <= 0) {
          nextAnchor = anchor.id;
        }
      }

      setActiveAnchor(nextAnchor);
    };

    updateActiveAnchor();
    window.addEventListener("scroll", updateActiveAnchor, { passive: true });
    window.addEventListener("hashchange", updateActiveAnchor);
    return () => {
      window.removeEventListener("scroll", updateActiveAnchor);
      window.removeEventListener("hashchange", updateActiveAnchor);
    };
  }, [isLandingRoute]);

  return (
    <div className="min-h-screen text-[var(--foreground)]">
      {!isImmersiveRoute && (
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:var(--surface)]/95 backdrop-blur">
          <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
            <div className="flex items-center justify-between gap-4">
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

              {isLandingRoute && (
                <nav className="hidden items-center gap-1 md:flex">
                  {LANDING_ANCHORS.map((anchor) => {
                    const isActive = activeAnchor === anchor.id;
                    return (
                      <a
                        key={anchor.id}
                        href={`#${anchor.id}`}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          isActive
                            ? "border border-emerald-300/45 bg-emerald-400/10 text-[var(--primary)]"
                            : "text-[var(--muted)] hover:text-[var(--primary)]"
                        }`}
                      >
                        {anchor.label}
                      </a>
                    );
                  })}
                </nav>
              )}

              <AuthNav />
            </div>

            {isLandingRoute && (
              <nav className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 md:hidden">
                {LANDING_ANCHORS.map((anchor) => {
                  const isActive = activeAnchor === anchor.id;
                  return (
                    <a
                      key={`mobile-${anchor.id}`}
                      href={`#${anchor.id}`}
                      className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        isActive
                          ? "border border-emerald-300/45 bg-emerald-400/10 text-[var(--primary)]"
                          : "border border-transparent text-[var(--muted)]"
                      }`}
                    >
                      {anchor.label}
                    </a>
                  );
                })}
              </nav>
            )}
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
