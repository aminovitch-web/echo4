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
        <span className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)]">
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
          className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium transition"
        >
          Login
        </Link>
        <Link
          href="/signup"
          className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium transition"
        >
          Sign up
        </Link>
      </nav>
    );
  }

  return (
    <nav className="flex items-center gap-2">
      <Link
        href="/dashboard"
        className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium transition"
      >
        Dashboard
      </Link>
      <Link
        href="/chat"
        className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium transition"
      >
        Chat
      </Link>
      <Link
        href="/settings"
        className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium transition"
      >
        Settings
      </Link>
      <button
        type="button"
        onClick={handleLogout}
        className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] transition hover:border-[var(--accent-soft)] hover:text-[var(--primary)]"
      >
        Logout
      </button>
    </nav>
  );
}
