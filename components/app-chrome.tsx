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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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

  useEffect(() => {
    if (!isLandingRoute || !mobileMenuOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isLandingRoute, mobileMenuOpen]);

  return (
    <div className="min-h-screen text-[var(--foreground)]">
      {!isImmersiveRoute && (
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color:var(--surface)]/95 backdrop-blur">
          <div className="relative mx-auto max-w-7xl px-4 py-3 sm:px-6">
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
                    Structured workspace and competitive arena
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
                  onClick={() => setMobileMenuOpen((value) => !value)}
                  aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileMenuOpen}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--primary)] transition hover:border-[var(--accent-soft)] md:hidden"
                >
                  <span className="sr-only">Menu</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5" fill="none">
                    {mobileMenuOpen ? (
                      <path
                        d="M5 5 15 15M15 5 5 15"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.8"
                      />
                    ) : (
                      <>
                        <path d="M4 6h12" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                        <path d="M4 10h12" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                        <path d="M4 14h12" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
                      </>
                    )}
                  </svg>
                </button>
              )}

              {!isLandingRoute && (
                <div className="md:hidden">
                  <AuthNav />
                </div>
              )}
            </div>

            {isLandingRoute && mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/50 md:hidden"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <nav className="absolute inset-x-0 top-full z-50 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-4 shadow-[var(--shadow-soft)] md:hidden">
                  <div className="space-y-1">
                    {LANDING_ANCHORS.map((anchor) => {
                      const isActive = activeAnchor === anchor.id;
                      return (
                        <a
                          key={`mobile-${anchor.id}`}
                          href={`#${anchor.id}`}
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold transition ${
                            isActive
                              ? "border border-emerald-300/45 bg-emerald-400/10 text-[var(--primary)]"
                              : "text-[var(--muted)] hover:text-[var(--primary)]"
                          }`}
                        >
                          {anchor.label}
                        </a>
                      );
                    })}
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Link
                      href="/login"
                      onClick={() => setMobileMenuOpen(false)}
                      className="btn-secondary inline-flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold"
                    >
                      Login
                    </Link>
                    <Link
                      href="/signup"
                      onClick={() => setMobileMenuOpen(false)}
                      className="btn-primary inline-flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold"
                    >
                      Sign up
                    </Link>
                  </div>
                </nav>
              </>
            )}
          </div>
        </header>
      )}

      {children}

      {!isImmersiveRoute && (
        <footer className="border-t border-[var(--border)] bg-[color:var(--surface)]/90">
          <div className="mx-auto max-w-7xl px-4 py-3 text-center text-xs text-[var(--muted)] sm:px-6">
            EkoAI: Structured intelligence and competitive duels
          </div>
        </footer>
      )}
    </div>
  );
}
