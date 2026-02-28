"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import ArenaPanel from "@/components/arena/arena-panel";
import ArenaMultiplayerPanel from "@/components/arena/arena-multiplayer-panel";

type ArenaModeView = "dashboard" | "duel" | "history" | "multiplayer";
type ArenaMatchType = "quiz" | "flag";

type ArenaConversation = {
  session_id: string;
  conversation_id: string;
  title: string;
  status: "config" | "starting" | "active" | "completed";
  match_type: ArenaMatchType;
  updated_at: string;
};

type ArenaHistoryItem = {
  id: string;
  conversation_id: string;
  topic: string;
  match_type: ArenaMatchType;
  score_user: number;
  score_echo: number;
  accuracy: number;
  created_at: string | null;
  result_badge: "dominated_echo" | "balanced_match" | "echo_crushed_you";
};

type ArenaHistoryResponse = {
  items?: ArenaHistoryItem[];
  match_type?: "all" | ArenaMatchType;
  error?: string;
};

type ArenaCreateResponse = {
  conversation?: {
    id?: string;
  } | null;
  code?: string;
  access?: ArenaAccessState;
  error?: string;
};

type ArenaSessionDeleteResponse = {
  success?: boolean;
  deleted_session_id?: string;
  deleted_conversation_id?: string;
  error?: string;
};

type ArenaAccessState = {
  code?: string;
  subscription_tier?: "free" | "regular_plus";
  active_plan_id?: string | null;
  active_plan_name?: string | null;
  free_limit?: number;
  completed_matches?: number;
  remaining_matches?: number | null;
  unlimited_access?: boolean;
  locked?: boolean;
  upgrade_url?: string;
};

type ArenaAccessResponse = {
  access?: ArenaAccessState;
  error?: string;
};

const LAST_CHAT_CONVERSATION_STORAGE_KEY = "echo4_last_chat_conversation_id";

const formatTimestamp = (value: string | null | undefined) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
};

const normalizeArenaAccess = (value: unknown): ArenaAccessState | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const candidate = value as ArenaAccessState;
  return {
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    subscription_tier:
      candidate.subscription_tier === "regular_plus" ? "regular_plus" : "free",
    active_plan_id:
      typeof candidate.active_plan_id === "string" ? candidate.active_plan_id : null,
    active_plan_name:
      typeof candidate.active_plan_name === "string" ? candidate.active_plan_name : null,
    free_limit:
      typeof candidate.free_limit === "number" && Number.isFinite(candidate.free_limit)
        ? candidate.free_limit
        : 1,
    completed_matches:
      typeof candidate.completed_matches === "number" &&
      Number.isFinite(candidate.completed_matches)
        ? candidate.completed_matches
        : 0,
    remaining_matches:
      typeof candidate.remaining_matches === "number" &&
      Number.isFinite(candidate.remaining_matches)
        ? candidate.remaining_matches
        : null,
    unlimited_access: Boolean(candidate.unlimited_access),
    locked: Boolean(candidate.locked),
    upgrade_url:
      typeof candidate.upgrade_url === "string" && candidate.upgrade_url.trim().length > 0
        ? candidate.upgrade_url
        : "/chat?open_subscriptions=1",
  };
};

const badgeLabel = (value: ArenaHistoryItem["result_badge"]) => {
  if (value === "dominated_echo") return "Dominated Echo";
  if (value === "echo_crushed_you") return "Echo Crushed You";
  return "Balanced Match";
};

const badgeClass = (value: ArenaHistoryItem["result_badge"]) => {
  if (value === "dominated_echo") {
    return "border-emerald-300/40 bg-emerald-500/15 text-emerald-100";
  }
  if (value === "echo_crushed_you") {
    return "border-red-300/40 bg-red-500/15 text-red-100";
  }
  return "border-amber-300/40 bg-amber-500/15 text-amber-100";
};

const matchTypeLabel = (value: ArenaMatchType) => (value === "flag" ? "Flag" : "Quiz");

export default function ArenaModeShell() {
  const router = useRouter();

  const [checkingSession, setCheckingSession] = useState(true);
  const [activeView, setActiveView] = useState<ArenaModeView>("dashboard");
  const [error, setError] = useState("");

  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);

  const [arenaConversations, setArenaConversations] = useState<ArenaConversation[]>([]);
  const [arenaHistory, setArenaHistory] = useState<ArenaHistoryItem[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [historyMatchType, setHistoryMatchType] = useState<"all" | ArenaMatchType>("all");
  const [deleteTarget, setDeleteTarget] = useState<ArenaConversation | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [openSessionActionsId, setOpenSessionActionsId] = useState<string | null>(null);
  const [arenaAccess, setArenaAccess] = useState<ArenaAccessState | null>(null);
  const [loadingArenaAccess, setLoadingArenaAccess] = useState(false);
  const [multiplayerFocusMode, setMultiplayerFocusMode] = useState(false);
  const [duelFocusMode, setDuelFocusMode] = useState(false);

  const withAuth = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();
    if (sessionError) {
      throw new Error(sessionError.message);
    }
    if (!session?.access_token) {
      throw new Error("Unauthorized.");
    }
    return session.access_token;
  }, []);

  const loadArenaConversations = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) {
        throw new Error(sessionError.message);
      }
      if (!session) {
        setArenaConversations([]);
        setSelectedConversationId(null);
        return;
      }

      let rows: Array<Record<string, unknown>> = [];
      const primaryQuery = await supabase
        .from("arena_sessions")
        .select("id, conversation_id, topic, status, match_type, updated_at")
        .eq("user_id", session.user.id)
        .order("updated_at", { ascending: false });

      if (primaryQuery.error) {
        const message = primaryQuery.error.message.toLowerCase();
        const missingMatchType =
          message.includes("match_type") &&
          (message.includes("does not exist") || message.includes("42703"));
        if (!missingMatchType) {
          throw new Error(primaryQuery.error.message);
        }

        const fallbackQuery = await supabase
          .from("arena_sessions")
          .select("id, conversation_id, topic, status, updated_at")
          .eq("user_id", session.user.id)
          .order("updated_at", { ascending: false });
        if (fallbackQuery.error) {
          throw new Error(fallbackQuery.error.message);
        }
        rows = (fallbackQuery.data as Array<Record<string, unknown>> | null) ?? [];
      } else {
        rows = (primaryQuery.data as Array<Record<string, unknown>> | null) ?? [];
      }

      const next = (rows.map((row) => ({
        session_id: String(row.id ?? ""),
        conversation_id: String(row.conversation_id ?? ""),
        title: typeof row.topic === "string" && row.topic.trim().length > 0 ? row.topic : "Arena duel",
        status:
          row.status === "active" ||
          row.status === "starting" ||
          row.status === "completed"
            ? row.status
            : "config",
        match_type: row.match_type === "flag" ? "flag" : "quiz",
        updated_at:
          typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
      })) as ArenaConversation[]).filter(
        (row) => row.session_id.length > 0 && row.conversation_id.length > 0
      );

      setArenaConversations(next);
      setSelectedConversationId((previous) => {
        if (previous && next.some((item) => item.conversation_id === previous)) {
          return previous;
        }
        return next[0]?.conversation_id ?? null;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load EkoArena sessions.");
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const loadArenaHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const accessToken = await withAuth();
      const params = new URLSearchParams({
        per_page: "50",
      });
      if (historyMatchType !== "all") {
        params.set("match_type", historyMatchType);
      }
      const response = await fetch(`/api/arena/history?${params.toString()}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const payload = (await response.json().catch(() => ({}))) as ArenaHistoryResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load EkoArena history.");
      }
      const nextHistory = (Array.isArray(payload.items) ? payload.items : []).map((item) => {
        const matchType: ArenaMatchType = item.match_type === "flag" ? "flag" : "quiz";
        return {
          ...item,
          match_type: matchType,
        } satisfies ArenaHistoryItem;
      });
      setArenaHistory(nextHistory);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load EkoArena history.");
    } finally {
      setLoadingHistory(false);
    }
  }, [historyMatchType, withAuth]);

  const loadArenaAccess = useCallback(async () => {
    setLoadingArenaAccess(true);
    try {
      const accessToken = await withAuth();
      const response = await fetch("/api/arena/access", {
        method: "GET",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const payload = (await response.json().catch(() => ({}))) as ArenaAccessResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load EkoArena access state.");
      }
      setArenaAccess(normalizeArenaAccess(payload.access));
    } catch (accessError) {
      setError(
        accessError instanceof Error
          ? accessError.message
          : "Failed to load EkoArena access state."
      );
    } finally {
      setLoadingArenaAccess(false);
    }
  }, [withAuth]);

  const refreshArenaData = useCallback(async () => {
    await Promise.all([loadArenaConversations(), loadArenaHistory(), loadArenaAccess()]);
  }, [loadArenaConversations, loadArenaHistory, loadArenaAccess]);

  const createArenaSession = useCallback(async () => {
    if (creatingSession) return;
    setCreatingSession(true);
    setError("");
    try {
      const accessToken = await withAuth();
      const response = await fetch("/api/arena/session", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const payload = (await response.json().catch(() => ({}))) as ArenaCreateResponse;
      if (payload.access) {
        setArenaAccess(normalizeArenaAccess(payload.access));
      }
      if (!response.ok || !payload.conversation?.id) {
        throw new Error(payload.error || "Failed to create EkoArena duel.");
      }
      setActiveView("duel");
      setSelectedConversationId(payload.conversation.id);
      setMobileSidebarOpen(false);
      await refreshArenaData();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Failed to create EkoArena duel.");
    } finally {
      setCreatingSession(false);
    }
  }, [creatingSession, refreshArenaData, withAuth]);

  const deleteArenaSession = useCallback(
    async (target: ArenaConversation) => {
      if (deletingSessionId) return;
      if (target.status === "active" || target.status === "starting") {
        setError("Cannot delete an active EkoArena session.");
        return;
      }

      setDeletingSessionId(target.session_id);
      setError("");

      const previousConversations = arenaConversations;
      const previousHistory = arenaHistory;
      const previousSelectedConversationId = selectedConversationId;

      const nextConversations = arenaConversations.filter(
        (item) => item.session_id !== target.session_id
      );
      setArenaConversations(nextConversations);
      setArenaHistory((previous) =>
        previous.filter(
          (item) =>
            item.id !== target.session_id &&
            item.conversation_id !== target.conversation_id
        )
      );
      setSelectedConversationId((current) => {
        if (current !== target.conversation_id) return current;
        return nextConversations[0]?.conversation_id ?? null;
      });

      try {
        const accessToken = await withAuth();
        const response = await fetch(
          `/api/arena/history/${encodeURIComponent(target.session_id)}`,
          {
            method: "DELETE",
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        );
        const payload = (await response.json().catch(() => ({}))) as ArenaSessionDeleteResponse;
        if (!response.ok || payload.success !== true) {
          throw new Error(payload.error || "Failed to delete EkoArena session.");
        }
        setDeleteTarget(null);
        if (activeView === "duel" && target.conversation_id === previousSelectedConversationId) {
          setActiveView("dashboard");
        }
      } catch (deleteError) {
        setArenaConversations(previousConversations);
        setArenaHistory(previousHistory);
        setSelectedConversationId(previousSelectedConversationId);
        setError(
          deleteError instanceof Error
            ? deleteError.message
            : "Failed to delete EkoArena session."
        );
      } finally {
        setDeletingSessionId(null);
      }
    },
    [
      activeView,
      arenaConversations,
      arenaHistory,
      deletingSessionId,
      selectedConversationId,
      withAuth,
    ]
  );

  const handleBackToChat = useCallback(() => {
    setMobileSidebarOpen(false);
    try {
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(LAST_CHAT_CONVERSATION_STORAGE_KEY);
        if (raw && raw.trim().length > 0) {
          router.push("/chat");
          return;
        }
      }
    } catch {
      // ignore
    }
    router.push("/chat");
  }, [router]);

  useEffect(() => {
    void (async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        if (sessionError) {
          throw new Error(sessionError.message);
        }
        if (!session) {
          router.push("/login");
          return;
        }
        await refreshArenaData();
      } catch (sessionError) {
        setError(
          sessionError instanceof Error
            ? sessionError.message
            : "Failed to initialize arena mode."
        );
      } finally {
        setCheckingSession(false);
      }
    })();
  }, [refreshArenaData, router]);

  useEffect(() => {
    if (checkingSession) return;
    void loadArenaHistory();
  }, [checkingSession, historyMatchType, loadArenaHistory]);

  useEffect(() => {
    if (typeof window === "undefined" || checkingSession) {
      return;
    }

    const onFocus = () => {
      void loadArenaAccess();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadArenaAccess();
      }
    };

    const intervalId = window.setInterval(() => {
      void loadArenaAccess();
    }, 15_000);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [checkingSession, loadArenaAccess]);

  useEffect(() => {
    if (activeView !== "multiplayer" && multiplayerFocusMode) {
      setMultiplayerFocusMode(false);
    }
    if (activeView !== "duel" && duelFocusMode) {
      setDuelFocusMode(false);
    }
  }, [activeView, duelFocusMode, multiplayerFocusMode]);

  useEffect(() => {
    if (!openSessionActionsId) return;
    if (arenaConversations.some((row) => row.session_id === openSessionActionsId)) return;
    setOpenSessionActionsId(null);
  }, [arenaConversations, openSessionActionsId]);

  const dashboardStats = useMemo(() => {
    const matches = arenaHistory.length;
    const wins = arenaHistory.filter((item) => item.score_user > item.score_echo).length;
    const quizRows = arenaHistory.filter((item) => item.match_type === "quiz");
    const flagRows = arenaHistory.filter((item) => item.match_type === "flag");
    const quizMatches = quizRows.length;
    const flagMatches = flagRows.length;
    const quizWins = quizRows.filter((item) => item.score_user > item.score_echo).length;
    const flagWins = flagRows.filter((item) => item.score_user > item.score_echo).length;
    const quizAvgAccuracy =
      quizMatches > 0
        ? Number(
            (
              quizRows.reduce((sum, item) => sum + (Number.isFinite(item.accuracy) ? item.accuracy : 0), 0) /
              quizMatches
            ).toFixed(2)
          )
        : 0;
    const flagAvgAccuracy =
      flagMatches > 0
        ? Number(
            (
              flagRows.reduce((sum, item) => sum + (Number.isFinite(item.accuracy) ? item.accuracy : 0), 0) /
              flagMatches
            ).toFixed(2)
          )
        : 0;
    const avgAccuracy =
      matches > 0
        ? Number(
            (
              arenaHistory.reduce((sum, item) => sum + (Number.isFinite(item.accuracy) ? item.accuracy : 0), 0) /
              matches
            ).toFixed(2)
          )
        : 0;
    return {
      matches,
      wins,
      quizMatches,
      flagMatches,
      quizWinRate: quizMatches > 0 ? Number(((quizWins / quizMatches) * 100).toFixed(1)) : 0,
      flagWinRate: flagMatches > 0 ? Number(((flagWins / flagMatches) * 100).toFixed(1)) : 0,
      quizAvgAccuracy,
      flagAvgAccuracy,
      winRate: matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : 0,
      avgAccuracy,
    };
  }, [arenaHistory]);

  const arenaFocusMode =
    (activeView === "multiplayer" && multiplayerFocusMode) ||
    (activeView === "duel" && duelFocusMode);
  const arenaLocked = Boolean(arenaAccess?.locked);
  const arenaUpgradeUrl =
    typeof arenaAccess?.upgrade_url === "string" && arenaAccess.upgrade_url.length > 0
      ? arenaAccess.upgrade_url
      : "/chat?open_subscriptions=1";

  if (checkingSession) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-950 text-slate-200">
        <p className="text-sm text-slate-400">Loading EkoArena...</p>
      </main>
    );
  }

  return (
    <main className="relative h-[100dvh] overflow-hidden bg-slate-950 text-slate-100">
      <div
        className={`pointer-events-none absolute inset-0 transition-all duration-500 ${
          activeView === "multiplayer"
            ? "bg-[radial-gradient(circle_at_78%_14%,rgba(139,92,246,0.18),transparent_40%),radial-gradient(circle_at_12%_88%,rgba(34,211,238,0.13),transparent_35%)]"
            : "bg-[radial-gradient(circle_at_78%_14%,rgba(139,92,246,0.12),transparent_40%),radial-gradient(circle_at_12%_88%,rgba(34,211,238,0.1),transparent_35%)]"
        }`}
      />

      <section className="relative flex h-[100dvh] overflow-hidden">
        <div
          className={`fixed inset-0 z-20 bg-black/60 transition lg:hidden ${
            mobileSidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setMobileSidebarOpen(false)}
        />

        <aside
          className={`absolute left-0 top-0 z-30 flex h-full flex-col border-r border-violet-400/25 bg-slate-950/95 backdrop-blur-xl transition lg:relative lg:z-0 ${
            mobileSidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          } ${arenaFocusMode ? "w-20 lg:w-24" : "w-80"}`}
        >
          <div className={`border-b border-violet-400/20 ${arenaFocusMode ? "px-2 py-3" : "px-4 py-4"}`}>
            {arenaFocusMode ? (
              <div className="flex items-center justify-center">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-violet-300/35 bg-violet-500/15 text-lg">
                  E
                </span>
              </div>
            ) : (
              <>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-200/80">
                  EkoArena Mode
                </p>
                <h1 className="mt-1 text-lg font-semibold text-slate-100">EkoArena</h1>
                <p className="mt-1 text-xs text-slate-400">Competitive duel workspace</p>
              </>
            )}
          </div>

          <div className={`flex-1 ${arenaFocusMode ? "overflow-hidden p-2" : "overflow-y-auto p-3"}`}>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setActiveView("dashboard");
                  setMobileSidebarOpen(false);
                }}
                className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition ${
                  activeView === "dashboard"
                    ? "border-violet-300/45 bg-violet-500/20 text-violet-100"
                    : "border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-violet-300/35"
                }`}
                title="EkoArena Dashboard"
              >
                {arenaFocusMode ? "S" : "Arena Dashboard"}
              </button>
              <button
                type="button"
                onClick={() => {
                  void createArenaSession();
                }}
                disabled={creatingSession || loadingArenaAccess || arenaLocked}
                className="w-full rounded-xl border border-violet-300/45 bg-violet-500/20 px-3 py-2 text-left text-sm font-medium text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-60"
                title={
                  arenaLocked
                    ? "EkoArena locked for free tier"
                    : creatingSession
                      ? "Starting..."
                      : "Start EkoArena"
                }
              >
                {arenaFocusMode
                  ? "S"
                  : arenaLocked
                    ? "Locked"
                    : creatingSession
                      ? "Starting..."
                      : "Start EkoArena"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView("history");
                  setMobileSidebarOpen(false);
                }}
                className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition ${
                  activeView === "history"
                    ? "border-violet-300/45 bg-violet-500/20 text-violet-100"
                    : "border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-violet-300/35"
                }`}
                title="History"
              >
                {arenaFocusMode ? "H" : "History"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView("multiplayer");
                  setMobileSidebarOpen(false);
                }}
                className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition ${
                  activeView === "multiplayer"
                    ? "border-violet-300/45 bg-violet-500/20 text-violet-100"
                    : "border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-violet-300/35"
                }`}
                title="Multiplayer"
              >
                {arenaFocusMode ? "S" : "Multiplayer"}
              </button>
            </div>

            {!arenaFocusMode ? (
            <div className="mt-5 border-t border-slate-800 pt-4">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                EkoArena Sessions
              </p>
              {loadingConversations ? (
                <p className="px-1 py-2 text-xs text-slate-500">Loading sessions...</p>
              ) : arenaConversations.length === 0 ? (
                <p className="px-1 py-2 text-xs text-slate-500">No duel yet.</p>
              ) : (
                <div className="mt-2 space-y-1">
                  {arenaConversations.map((conversation) => (
                    <div
                      key={conversation.session_id}
                      className={`relative rounded-xl border px-3 py-2 transition ${
                        selectedConversationId === conversation.conversation_id &&
                        activeView === "duel"
                          ? "border-violet-300/45 bg-violet-500/20 text-violet-100"
                          : "border-slate-700/70 bg-slate-900/65 text-slate-200 hover:border-violet-300/35"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedConversationId(conversation.conversation_id);
                          setActiveView("duel");
                          setMobileSidebarOpen(false);
                        }}
                        className="w-full text-left"
                      >
                        <p className="truncate text-sm font-medium">{conversation.title}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {matchTypeLabel(conversation.match_type)} • {formatTimestamp(conversation.updated_at)}
                        </p>
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                          {conversation.status}
                        </span>
                        <div className="relative">
                          <button
                            type="button"
                            aria-label="Session actions"
                            aria-expanded={openSessionActionsId === conversation.session_id}
                            onClick={() =>
                              setOpenSessionActionsId((previous) =>
                                previous === conversation.session_id ? null : conversation.session_id
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-950/70 text-sm text-slate-300 transition hover:border-violet-300/40 hover:text-violet-100"
                          >
                            ...
                          </button>
                          {openSessionActionsId === conversation.session_id ? (
                            <>
                              <button
                                type="button"
                                aria-label="Close session actions"
                                onClick={() => setOpenSessionActionsId(null)}
                                className="fixed inset-0 z-[10065] cursor-default"
                              />
                              <div className="absolute right-0 top-9 z-[10066] w-44 rounded-xl border border-slate-700/80 bg-slate-950/95 p-1 shadow-[0_16px_40px_rgba(2,6,23,0.55)] backdrop-blur">
                                <button
                                  type="button"
                                  disabled={
                                    deletingSessionId === conversation.session_id ||
                                    conversation.status === "active" ||
                                    conversation.status === "starting"
                                  }
                                  onClick={() => {
                                    setOpenSessionActionsId(null);
                                    setDeleteTarget(conversation);
                                  }}
                                  className="w-full rounded-lg border border-red-300/35 bg-red-500/10 px-2 py-1.5 text-left text-xs font-semibold text-red-100 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Delete session
                                </button>
                                {conversation.status === "active" || conversation.status === "starting" ? (
                                  <p className="mt-1 px-1 text-[10px] text-slate-500">
                                    Active sessions cannot be deleted.
                                  </p>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            ) : null}
          </div>

          <div className={`border-t border-violet-400/20 ${arenaFocusMode ? "p-2" : "p-3"}`}>
            <button
              type="button"
              onClick={handleBackToChat}
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm text-slate-200 transition hover:border-violet-300/35"
              title="Back to Chat"
            >
              {arenaFocusMode ? "<" : "< Back to Chat"}
            </button>
          </div>
        </aside>

        <div
          className={`relative z-10 flex-1 ${
            arenaFocusMode
              ? "overflow-hidden px-2 pb-2 pt-2 sm:px-3"
              : "overflow-y-auto px-4 pb-8 pt-6 sm:px-8"
          }`}
        >
          {error ? (
            <p className="mb-3 rounded-xl border border-red-300/35 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {error}
            </p>
          ) : null}

          {arenaLocked && activeView !== "multiplayer" ? (
            <div className="mb-3 rounded-2xl border border-amber-300/45 bg-amber-500/10 px-4 py-3">
              <p className="text-sm font-semibold text-amber-100">
                Unlock Unlimited EkoArena Battles
              </p>
              <p className="mt-1 text-sm text-slate-200">
                Free users can play 1 EkoArena match. Upgrade to Regular for unlimited
                competitive play.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => router.push(arenaUpgradeUrl)}
                  className="rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-3 py-1.5 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  Upgrade now
                </button>
                <span className="text-xs text-slate-300">
                  Matches completed: {arenaAccess?.completed_matches ?? 0} /{" "}
                  {arenaAccess?.free_limit ?? 1}
                </span>
              </div>
            </div>
          ) : null}

          {activeView === "dashboard" ? (
            <div className="mx-auto w-full max-w-5xl space-y-4">
              <div className="rounded-2xl border border-violet-400/30 bg-slate-900/75 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-200/80">
                  EkoArena Dashboard
                </p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-100">Competitive Overview</h2>
                <p className="mt-2 text-sm text-slate-300">
                  EkoArena runs on an isolated game context with dedicated session history.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-8">
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Matches</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.matches}</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Wins</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.wins}</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Win Rate</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.winRate}%</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Avg Accuracy</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.avgAccuracy}%</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Quiz Matches</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.quizMatches}</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Flag Matches</p>
                  <p className="mt-1 text-2xl font-semibold">{dashboardStats.flagMatches}</p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Quiz Win / Acc</p>
                  <p className="mt-1 text-lg font-semibold">
                    {dashboardStats.quizWinRate}% / {dashboardStats.quizAvgAccuracy}%
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Flag Win / Acc</p>
                  <p className="mt-1 text-lg font-semibold">
                    {dashboardStats.flagWinRate}% / {dashboardStats.flagAvgAccuracy}%
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {activeView === "history" ? (
            <div className="mx-auto w-full max-w-5xl rounded-2xl border border-violet-400/25 bg-slate-900/75 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold text-slate-100">EkoArena History</h2>
                <div className="flex flex-wrap items-center gap-2">
                  {(["all", "quiz", "flag"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setHistoryMatchType(value);
                      }}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition ${
                        historyMatchType === value
                          ? "border-violet-300/45 bg-violet-500/20 text-violet-100"
                          : "border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-violet-300/35"
                      }`}
                    >
                      {value === "all" ? "All" : matchTypeLabel(value)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      void loadArenaHistory();
                    }}
                    disabled={loadingHistory}
                    className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-sm text-slate-200 transition hover:border-violet-300/35 disabled:opacity-60"
                  >
                    {loadingHistory ? "Refreshing..." : "Refresh"}
                  </button>
                </div>
              </div>

              {loadingHistory ? (
                <p className="mt-4 text-sm text-slate-400">Loading history...</p>
              ) : arenaHistory.length === 0 ? (
                <p className="mt-4 text-sm text-slate-400">No EkoArena history yet.</p>
              ) : (
                <div className="mt-4 space-y-2">
                  {arenaHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedConversationId(item.conversation_id);
                        setActiveView("duel");
                        setMobileSidebarOpen(false);
                      }}
                      className="w-full rounded-xl border border-slate-700/70 bg-slate-900/65 px-3 py-3 text-left transition hover:border-violet-300/35"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-100">{item.topic}</p>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${badgeClass(
                            item.result_badge
                          )}`}
                        >
                          {badgeLabel(item.result_badge)}
                        </span>
                      </div>
                        <p className="mt-1 text-xs text-slate-300">
                          You {item.score_user} - {item.score_echo} Echo
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {matchTypeLabel(item.match_type)} | {formatTimestamp(item.created_at)} | Accuracy{" "}
                          {item.accuracy.toFixed(2)}%
                        </p>
                      </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {activeView === "multiplayer" ? (
            <div className={`mx-auto w-full ${arenaFocusMode ? "h-full max-w-[min(1280px,100%)]" : "max-w-5xl"}`}>
              <ArenaMultiplayerPanel
                onBack={() => {
                  setActiveView("dashboard");
                }}
                onFocusModeChange={(active) => {
                  setMultiplayerFocusMode(active);
                }}
              />
            </div>
          ) : null}

          {activeView === "duel" ? (
            <div className="mx-auto w-full max-w-5xl">
              {selectedConversationId ? (
                <ArenaPanel
                  conversationId={selectedConversationId}
                  onBackToChat={handleBackToChat}
                  arenaLocked={arenaLocked}
                  onFocusModeChange={(active) => {
                    setDuelFocusMode(active);
                  }}
                  onArenaUpdated={() => {
                    void refreshArenaData();
                  }}
                />
              ) : (
                <div className="rounded-2xl border border-slate-700/80 bg-slate-900/70 p-6 text-center">
                  <p className="text-sm text-slate-300">Start a duel to enter EkoArena gameplay.</p>
                  <button
                    type="button"
                    onClick={() => {
                      void createArenaSession();
                    }}
                    disabled={creatingSession || loadingArenaAccess || arenaLocked}
                    className="mt-4 rounded-xl border border-violet-300/45 bg-violet-500/20 px-4 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/30"
                  >
                    {arenaLocked ? "Locked" : "Start EkoArena"}
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </section>

      {deleteTarget ? (
        <div className="fixed inset-0 z-[10070] flex items-center justify-center bg-black/70 px-4">
          <div className="w-full max-w-md rounded-2xl border border-red-300/35 bg-slate-950 p-5">
            <p className="text-sm font-semibold text-slate-100">Delete EkoArena session</p>
            <p className="mt-2 text-sm text-slate-300">
              This removes the selected session and its EkoArena conversation data permanently.
            </p>
            <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">
              <p className="truncate font-medium">{deleteTarget.title || "EkoArena duel"}</p>
              <p className="mt-1 text-xs text-slate-400">
                {matchTypeLabel(deleteTarget.match_type)} • {deleteTarget.status}
              </p>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={Boolean(deletingSessionId)}
                className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-sm text-slate-200 transition hover:border-violet-300/35 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void deleteArenaSession(deleteTarget)}
                disabled={Boolean(deletingSessionId)}
                className="rounded-xl border border-red-300/45 bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-100 transition hover:bg-red-500/25 disabled:opacity-60"
              >
                {deletingSessionId ? "Deleting..." : "Delete session"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setMobileSidebarOpen(true)}
        className="fixed left-4 top-4 z-[10064] inline-flex h-10 w-10 items-center justify-center rounded-xl border border-violet-300/40 bg-slate-950/85 text-violet-100 transition hover:border-violet-300/70 lg:hidden"
        title="Open EkoArena sidebar"
        aria-label="Open EkoArena sidebar"
      >
        +
      </button>
    </main>
  );
}

