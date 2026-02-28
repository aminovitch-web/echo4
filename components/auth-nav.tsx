"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AuthNav() {
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      setIsAuthenticated(Boolean(session));
      setLoading(false);
    };

    void loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAuthenticated(Boolean(session));
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  if (loading) {
    return (
      <nav className="flex items-center gap-2">
        <span className="inline-flex h-11 items-center rounded-lg border border-[var(--border)] px-4 text-sm text-[var(--muted)] md:h-auto md:px-3 md:py-1.5 md:text-xs">
          Loading...
        </span>
      </nav>
    );
  }

  if (!isAuthenticated) {
    return (
      <nav className="flex items-center gap-2">
        <Link
          href="/login"
          className="btn-secondary inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium transition md:h-auto md:px-3 md:py-1.5 md:text-xs"
        >
          Login
        </Link>
        <Link
          href="/signup"
          className="btn-primary inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium transition md:h-auto md:px-3 md:py-1.5 md:text-xs"
        >
          Sign up
        </Link>
      </nav>
    );
  }

  return (
    <nav className="flex items-center gap-2">
      <Link
        href="/chat"
        className="btn-primary inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium transition md:h-auto md:px-3 md:py-1.5 md:text-xs"
      >
        Chat
      </Link>
      <Link
        href="/chat"
        className="btn-secondary inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium transition md:h-auto md:px-3 md:py-1.5 md:text-xs"
      >
        Settings
      </Link>
      <button
        type="button"
        onClick={handleLogout}
        className="inline-flex h-11 items-center rounded-lg border border-[var(--border)] px-4 text-sm font-medium text-[var(--muted)] transition hover:border-[var(--accent-soft)] hover:text-[var(--primary)] md:h-auto md:px-3 md:py-1.5 md:text-xs"
      >
        Logout
      </button>
    </nav>
  );
}
