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
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const isImmersiveRoute =
    pathname.startsWith("/chat") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/ekoarena") ||
    pathname.startsWith("/arena");

  useEffect(() => {
    if (!isMobileMenuOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isMobileMenuOpen]);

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

              <div className="hidden md:block">
                <AuthNav />
              </div>

              {isLandingRoute && (
                <button
                  type="button"
                  aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={isMobileMenuOpen}
                  onClick={() => setIsMobileMenuOpen((current) => !current)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--primary)] transition hover:border-[var(--accent-soft)] md:hidden"
                >
                  <span className="sr-only">Toggle menu</span>
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
                    {isMobileMenuOpen ? (
                      <path
                        d="M6 6 18 18M18 6 6 18"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.8"
                      />
                    ) : (
                      <>
                        <path d="M4 7h16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                        <path d="M4 12h16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                        <path d="M4 17h16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                      </>
                    )}
                  </svg>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {isLandingRoute && !isImmersiveRoute && (
        <div
          className={`fixed inset-0 z-30 bg-black/50 transition-opacity duration-300 md:hidden ${
            isMobileMenuOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setIsMobileMenuOpen(false)}
        >
          <div
            className={`absolute left-0 right-0 top-[61px] border-b border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)] transition-all duration-300 ${
              isMobileMenuOpen ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0"
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <nav className="grid gap-2">
              {LANDING_ANCHORS.map((anchor) => {
                const isActive = activeAnchor === anchor.id;
                return (
                  <a
                    key={`mobile-drawer-${anchor.id}`}
                    href={`#${anchor.id}`}
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      isActive
                        ? "border border-emerald-300/45 bg-emerald-400/10 text-[var(--primary)]"
                        : "border border-transparent text-[var(--muted)] hover:text-[var(--primary)]"
                    }`}
                  >
                    {anchor.label}
                  </a>
                );
              })}
            </nav>
            <div className="mt-3 border-t border-[var(--border)] pt-3">
              <AuthNav />
            </div>
          </div>
        </div>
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
