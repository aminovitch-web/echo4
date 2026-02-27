"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type AdminSessionResponse = {
  authenticated?: boolean;
  role?: string;
  user_id?: string;
  error?: string;
};

export default function AdminAccessPage() {
  const router = useRouter();
  const [status, setStatus] = useState("Checking admin credentials...");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) {
          throw new Error(sessionError.message);
        }

        if (!session?.access_token) {
          router.replace("/login");
          return;
        }

        if (!cancelled) {
          setStatus("Opening secure admin session...");
        }

        const response = await fetch("/api/admin/session", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });

        const payload = (await response.json().catch(() => ({}))) as AdminSessionResponse;
        if (!response.ok) {
          throw new Error(payload.error || "You do not have admin access.");
        }

        if (cancelled) {
          return;
        }

        setStatus("Redirecting to admin panel...");
        router.replace("/admin/dashboard");
      } catch (accessError) {
        if (cancelled) {
          return;
        }
        const message = accessError instanceof Error ? accessError.message : "Admin access failed.";
        setError(message);
        setStatus("Admin access denied.");
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-[#020a1f] px-4 py-8 text-slate-100">
      <div className="mx-auto w-full max-w-xl rounded-3xl border border-emerald-300/25 bg-slate-950/80 p-5 shadow-[0_0_60px_rgba(16,185,129,0.14)] backdrop-blur-xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-100/85">
          EkoAI
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-100">Admin Access</h1>
        <p className="mt-2 text-sm text-slate-300">{status}</p>

        {error ? (
          <div className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => router.push("/chat")}
            className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
          >
            Back to chat
          </button>
          <button
            type="button"
            onClick={() => router.push("/admin/dashboard")}
            className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
          >
            Open admin panel
          </button>
        </div>
      </div>
    </div>
  );
}
