"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AdminSignoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    if (loading) return;
    setLoading(true);

    try {
      await fetch("/api/admin/session", {
        method: "DELETE",
      });
    } finally {
      router.replace("/chat");
      router.refresh();
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
    >
      {loading ? "Exiting..." : "Exit Admin"}
    </button>
  );
}

