"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { supabase } from "@/lib/supabase";

type Status = "waiting" | "matched" | "active" | "revealing" | "finished" | "abandoned";
type AnswerMode = "mcq" | "text";
type Verdict = "correct" | "partial" | "wrong";
type Phase =
  | "lobby"
  | "searching"
  | "voting"
  | "found"
  | "countdown"
  | "topic_intro"
  | "duel"
  | "revealing"
  | "finished"
  | "offline_setup"
  | "offline_duel"
  | "offline_revealing"
  | "offline_finished";

type Player = { user_id: string; pseudo: string; score: number; streak: number; answered: boolean };
type RevealPlayer = { answer: string; verdict: Verdict; points: number; response_time_ms: number; timed_out: boolean };
type RevealEvaluation = {
  started_at: string;
  min_duration_ms: number;
  remaining_ms: number;
  ready_you: boolean;
  ready_opponent: boolean;
  both_ready: boolean;
};
type RoundResultStructured = {
  question: string;
  correct_answer: string;
  explanation: string;
  player1_answer: string;
  player2_answer: string;
  player1_time: number;
  player2_time: number;
  winner: "player_one" | "player_two" | "draw";
};
type HistoryRow = {
  round_index: number;
  topic: string;
  subtopic: string | null;
  question: string;
  correct_answer: string;
  explanation: string;
  answer_mode: AnswerMode;
  winner: "you" | "opponent" | "draw";
  round_result: RoundResultStructured;
  you: RevealPlayer;
  opponent: RevealPlayer;
};
type Room = {
  id: string;
  game_mode: "quiz" | "flag";
  answer_input_mode: "mcq";
  status: Status;
  topic: string;
  topic_display: { topic: string; subtopic: string | null };
  you_role: "player_one" | "player_two";
  difficulty: number;
  total_questions: number;
  timer_seconds: number;
  current_question_index: number;
  current_question: {
    question: string;
    options: string[];
    answer_mode: AnswerMode;
    difficulty: number;
    flag_emoji?: string;
    flag_iso2?: string;
    flag_image_url?: string;
  } | null;
  round_started_at: string | null;
  waiting_for_opponent: boolean;
  topic_vote: {
    options: Array<{
      id: string;
      topic: string;
      subtopic: string | null;
      category: string;
      difficulty: "easy" | "medium" | "hard";
      votes: number;
    }>;
    voted_option_id: string | null;
    selected_option_id: string | null;
    deadline_at: string | null;
    seconds_left: number;
    locked: boolean;
  } | null;
  matchmaking: {
    players_searching: number;
    estimated_wait_seconds: number;
    search_window_seconds?: number;
    search_expires_at?: string | null;
    short_window?: boolean;
  };
  lifecycle_event?: string | null;
  presence: {
    you_online: boolean;
    opponent_online: boolean;
    you_seen_at: string | null;
    opponent_seen_at: string | null;
  };
  you: Player;
  opponent: Player | null;
  history: HistoryRow[];
  reveal: {
    round_index: number;
    topic: string;
    subtopic: string | null;
    question: string;
    correct_answer: string;
    explanation: string;
    answer_mode: AnswerMode;
    banner: string;
    winner: "you" | "opponent" | "draw";
    round_result: RoundResultStructured;
    evaluation: RevealEvaluation;
    you: RevealPlayer;
    opponent: RevealPlayer;
  } | null;
  summary: {
    winner: "you" | "opponent" | "draw" | null;
    accuracy_you: number;
    accuracy_opponent: number;
    avg_response_time_you: number;
    avg_response_time_opponent: number;
    correct_answers_you: number;
    correct_answers_opponent: number;
  } | null;
};

type LeaderboardPeriod = "today" | "7d" | "30d" | "all";
type LeaderboardEntry = {
  position: number;
  user_id: string;
  pseudo: string;
  mmr: number;
  wins: number;
  losses: number;
  draws: number;
  win_rate: number;
  rank_tier: "bronze" | "silver" | "gold" | "platinum" | "diamond" | "legend" | null;
  rank_icon: string | null;
  last_active: string | null;
};
type LeaderboardPayload = {
  mode: "quiz" | "flag";
  period: LeaderboardPeriod;
  active_ranked_players_7d: number;
  visibility: "beta" | "public";
  entries: LeaderboardEntry[];
};

type OfflineDifficulty = "easy" | "normal" | "hard" | "expert";
type OfflineRegion = "world" | "europe" | "americas" | "asia" | "africa";
type OfflineQuestion = {
  question: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  flag_emoji?: string;
  region?: OfflineRegion;
};
type OfflineRoundResult = {
  you_answer: string;
  bot_answer: string;
  correct_answer: string;
  you_correct: boolean;
  bot_correct: boolean;
  banner: string;
};
type Profile = {
  mode?: "quiz" | "flag";
  pseudo: string;
  total_duels: number;
  wins: number;
  losses: number;
  draws: number;
  best_streak: number;
  current_streak: number;
  win_streak: number;
  avg_accuracy: number;
  elo_rating: number;
  division: "bronze" | "silver" | "gold" | "platinum" | "diamond" | "legend";
  division_progress: number;
  by_mode?: {
    quiz: {
      total_duels: number;
      wins: number;
      losses: number;
      draws: number;
      avg_accuracy: number;
      elo_rating: number;
    };
    flag: {
      total_duels: number;
      wins: number;
      losses: number;
      draws: number;
      avg_accuracy: number;
      elo_rating: number;
    };
  };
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

type ArenaApiError = Error & {
  code?: string;
  access?: ArenaAccessState;
};

type Props = {
  onBack: () => void;
  onFocusModeChange?: (active: boolean) => void;
};

const SEARCH_LINES = ["Scanning battlefield...", "Looking for opponent...", "Calibrating difficulty..."];
const FLAG_SEARCH_LINES = ["Scanning global flags...", "Looking for opponent...", "Loading country pool..."];
const OFFLINE_DIFFICULTY_SUCCESS: Record<OfflineDifficulty, number> = {
  easy: 0.4,
  normal: 0.6,
  hard: 0.75,
  expert: 0.9,
};
const OFFLINE_QUESTION_COUNTS = [5, 10, 15, 20] as const;
const OFFLINE_TIMER_OPTIONS = [5, 8, 12, 20] as const;
const OFFLINE_REGION_OPTIONS: Array<{ value: OfflineRegion; label: string }> = [
  { value: "world", label: "World" },
  { value: "europe", label: "Europe" },
  { value: "americas", label: "Americas" },
  { value: "asia", label: "Asia" },
  { value: "africa", label: "Africa" },
];

const FLAG_COUNTRIES: Array<{
  country: string;
  flag: string;
  region: OfflineRegion;
}> = [
  { country: "France", flag: "🇫🇷", region: "europe" },
  { country: "Germany", flag: "🇩🇪", region: "europe" },
  { country: "Italy", flag: "🇮🇹", region: "europe" },
  { country: "Spain", flag: "🇪🇸", region: "europe" },
  { country: "Norway", flag: "🇳🇴", region: "europe" },
  { country: "Romania", flag: "🇷🇴", region: "europe" },
  { country: "United States", flag: "🇺🇸", region: "americas" },
  { country: "Brazil", flag: "🇧🇷", region: "americas" },
  { country: "Canada", flag: "🇨🇦", region: "americas" },
  { country: "Chile", flag: "🇨🇱", region: "americas" },
  { country: "Mexico", flag: "🇲🇽", region: "americas" },
  { country: "Japan", flag: "🇯🇵", region: "asia" },
  { country: "Thailand", flag: "🇹🇭", region: "asia" },
  { country: "India", flag: "🇮🇳", region: "asia" },
  { country: "South Korea", flag: "🇰🇷", region: "asia" },
  { country: "Indonesia", flag: "🇮🇩", region: "asia" },
  { country: "Nigeria", flag: "🇳🇬", region: "africa" },
  { country: "Morocco", flag: "🇲🇦", region: "africa" },
  { country: "Egypt", flag: "🇪🇬", region: "africa" },
  { country: "Kenya", flag: "🇰🇪", region: "africa" },
  { country: "South Africa", flag: "🇿🇦", region: "africa" },
  { country: "Australia", flag: "🇦🇺", region: "world" },
  { country: "New Zealand", flag: "🇳🇿", region: "world" },
  { country: "Papua New Guinea", flag: "🇵🇬", region: "world" },
];

const QUIZ_PRACTICE_BANK: OfflineQuestion[] = [
  {
    question: "Which protocol secures modern HTTPS traffic?",
    options: ["FTP", "SMTP", "TLS", "DHCP"],
    correct_answer: "TLS",
    explanation: "TLS is the cryptographic layer used by HTTPS.",
  },
  {
    question: "In databases, what does ACID mainly guarantee?",
    options: ["Fast indexing", "Reliable transactions", "Unlimited scaling", "Schema-less writes"],
    correct_answer: "Reliable transactions",
    explanation: "ACID properties ensure transaction reliability and consistency.",
  },
  {
    question: "What is the time complexity of binary search on sorted data?",
    options: ["O(n)", "O(log n)", "O(n log n)", "O(1)"],
    correct_answer: "O(log n)",
    explanation: "Binary search divides the search interval in half at every step.",
  },
  {
    question: "Which HTTP status code means Unauthorized?",
    options: ["200", "301", "401", "500"],
    correct_answer: "401",
    explanation: "401 indicates authentication is required or invalid.",
  },
  {
    question: "What does GPU acceleration mainly improve for UI animations?",
    options: ["Network latency", "Paint and transform performance", "Database throughput", "DNS lookup speed"],
    correct_answer: "Paint and transform performance",
    explanation: "GPU-friendly properties like transform and opacity render more smoothly.",
  },
  {
    question: "Which data structure is FIFO?",
    options: ["Stack", "Queue", "Tree", "Heap"],
    correct_answer: "Queue",
    explanation: "Queue means First In, First Out.",
  },
  {
    question: "What is the main purpose of a webhook?",
    options: ["Store sessions", "Push event notifications", "Compress images", "Render templates"],
    correct_answer: "Push event notifications",
    explanation: "Webhooks allow a service to push event updates to another system.",
  },
  {
    question: "Which SQL clause is used to aggregate rows by category?",
    options: ["ORDER BY", "LIMIT", "GROUP BY", "HAVING ONLY"],
    correct_answer: "GROUP BY",
    explanation: "GROUP BY collects rows into aggregated groups.",
  },
];

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const normalizePseudo = (value: string) => value.trim().replace(/\s+/g, " ").slice(0, 24);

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

const verdictClass = (verdict: Verdict) => {
  if (verdict === "correct") return "border-emerald-300/45 bg-emerald-500/20 text-emerald-100";
  if (verdict === "partial") return "border-amber-300/45 bg-amber-500/20 text-amber-100";
  return "border-red-300/45 bg-red-500/20 text-red-100";
};
const verdictLabel = (verdict: Verdict) => (verdict === "correct" ? "Correct" : verdict === "partial" ? "Partial" : "Wrong");
const verdictMarker = (verdict: Verdict) =>
  verdict === "correct" ? "✓" : verdict === "wrong" ? "✗" : "•";
const resultBadge = (winner: "you" | "opponent" | "draw" | null) =>
  winner === "you"
    ? { label: "Victory", className: "border-emerald-300/45 bg-emerald-500/20 text-emerald-100" }
    : winner === "opponent"
      ? { label: "Defeat", className: "border-red-300/45 bg-red-500/20 text-red-100" }
      : { label: "Draw", className: "border-amber-300/45 bg-amber-500/20 text-amber-100" };
const winnerLabel = (winner: "player_one" | "player_two" | "draw") =>
  winner === "player_one"
    ? "Point awarded: Player 1"
    : winner === "player_two"
      ? "Point awarded: Player 2"
      : "No point awarded this round";
const formatResponseTime = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
const divisionLabel = (value: Profile["division"]) =>
  value === "bronze"
    ? "Bronze"
    : value === "silver"
      ? "Silver"
      : value === "gold"
        ? "Gold"
        : value === "platinum"
          ? "Platinum"
          : value === "diamond"
            ? "Diamond"
            : "Legend";

const divisionIcon = (value: Profile["division"]) =>
  value === "bronze"
    ? "🥉"
    : value === "silver"
      ? "🥈"
      : value === "gold"
        ? "🥇"
        : value === "platinum"
          ? "💎"
          : value === "diamond"
            ? "👑"
            : "🏆";

const pickRandomWithoutReplacement = <T,>(items: T[], count: number): T[] => {
  const pool = [...items];
  const out: T[] = [];
  while (pool.length > 0 && out.length < count) {
    const idx = Math.floor(Math.random() * pool.length);
    const [picked] = pool.splice(idx, 1);
    if (picked) {
      out.push(picked);
    }
  }
  return out;
};

const buildFlagPracticeQuestions = (
  totalQuestions: number,
  region: OfflineRegion
): OfflineQuestion[] => {
  const source =
    region === "world"
      ? FLAG_COUNTRIES
      : FLAG_COUNTRIES.filter((entry) => entry.region === region || entry.region === "world");
  const uniquePool = source.length >= totalQuestions ? source : FLAG_COUNTRIES;
  const selected = pickRandomWithoutReplacement(uniquePool, totalQuestions);
  return selected.map((entry) => {
    const distractors = pickRandomWithoutReplacement(
      FLAG_COUNTRIES.filter((candidate) => candidate.country !== entry.country),
      3
    ).map((item) => item.country);
    const options = pickRandomWithoutReplacement(
      [entry.country, ...distractors],
      Math.min(4, 1 + distractors.length)
    );
    return {
      question: "Flag Duel: Which country matches this flag?",
      options,
      correct_answer: entry.country,
      explanation: `${entry.flag} is the flag of ${entry.country}.`,
      flag_emoji: entry.flag,
      region: entry.region,
    };
  });
};

const buildQuizPracticeQuestions = (totalQuestions: number): OfflineQuestion[] => {
  const selected = pickRandomWithoutReplacement(QUIZ_PRACTICE_BANK, totalQuestions);
  if (selected.length >= totalQuestions) {
    return selected;
  }
  const fallback = [...selected];
  while (fallback.length < totalQuestions) {
    fallback.push(QUIZ_PRACTICE_BANK[fallback.length % QUIZ_PRACTICE_BANK.length]);
  }
  return fallback;
};

export default function ArenaMultiplayerPanel({ onBack, onFocusModeChange }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingPseudo, setSavingPseudo] = useState(false);
  const [pseudoInput, setPseudoInput] = useState("");
  const [selectedGameMode, setSelectedGameMode] = useState<"quiz" | "flag">("quiz");
  const [room, setRoom] = useState<Room | null>(null);
  const [arenaAccess, setArenaAccess] = useState<ArenaAccessState | null>(null);
  const [loadingArenaAccess, setLoadingArenaAccess] = useState(true);
  const [phase, setPhase] = useState<Phase>("lobby");
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [searchLine, setSearchLine] = useState(0);
  const [searchSecondsLeft, setSearchSecondsLeft] = useState<number | null>(null);
  const [queueSnapshot, setQueueSnapshot] = useState<{
    players_searching: number;
    estimated_wait_seconds: number;
    search_window_seconds?: number;
  } | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardPayload | null>(null);
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<LeaderboardPeriod>("7d");
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);
  const [showOfflineFallback, setShowOfflineFallback] = useState(false);
  const [offlineDifficulty, setOfflineDifficulty] = useState<OfflineDifficulty>("normal");
  const [offlineTimerSeconds, setOfflineTimerSeconds] = useState<number>(8);
  const [offlineTotalQuestions, setOfflineTotalQuestions] = useState<number>(10);
  const [offlineRegion, setOfflineRegion] = useState<OfflineRegion>("world");
  const [offlineQuestions, setOfflineQuestions] = useState<OfflineQuestion[]>([]);
  const [offlineRoundIndex, setOfflineRoundIndex] = useState(0);
  const [offlineSecondsLeft, setOfflineSecondsLeft] = useState(0);
  const [offlineYouScore, setOfflineYouScore] = useState(0);
  const [offlineBotScore, setOfflineBotScore] = useState(0);
  const [offlineSelectedChoice, setOfflineSelectedChoice] = useState("");
  const [offlineRoundResult, setOfflineRoundResult] = useState<OfflineRoundResult | null>(null);
  const [offlineLocked, setOfflineLocked] = useState(false);
  const [countdown, setCountdown] = useState(3);
  const [selectedChoice, setSelectedChoice] = useState("");
  const [textAnswer, setTextAnswer] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [evaluationSecondsLeft, setEvaluationSecondsLeft] = useState(25);
  const [voteSecondsLeft, setVoteSecondsLeft] = useState(0);
  const [voteSubmitting, setVoteSubmitting] = useState(false);
  const [localStartMs, setLocalStartMs] = useState(0);
  const [questionEntering, setQuestionEntering] = useState(false);
  const [displayYouScore, setDisplayYouScore] = useState(0);
  const [displayOppScore, setDisplayOppScore] = useState(0);
  const [pulseYou, setPulseYou] = useState(false);
  const [pulseOpp, setPulseOpp] = useState(false);
  const [topicPulse, setTopicPulse] = useState(false);
  const [victoryFlash, setVictoryFlash] = useState(false);
  const [heroFeedbackFlash, setHeroFeedbackFlash] = useState<"none" | "correct" | "wrong">("none");
  const [floatingPoints, setFloatingPoints] = useState<{
    id: number;
    points: number;
    kind: "correct" | "wrong";
  } | null>(null);
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );

  const topicKeyRef = useRef("");
  const refreshInFlightRef = useRef(false);
  const lastRoomRefreshAtRef = useRef(0);
  const scoreRef = useRef<{ roomId: string | null; you: number; opp: number }>({
    roomId: null,
    you: 0,
    opp: 0,
  });
  const pulseYouTimeoutRef = useRef<number | null>(null);
  const pulseOppTimeoutRef = useRef<number | null>(null);
  const reviewRef = useRef<HTMLDivElement | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const tickingRef = useRef(false);
  const submittingRef = useRef(false);
  const advancingRef = useRef(false);
  const offlineTimeoutRef = useRef<number | null>(null);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    if (!data.session?.access_token) throw new Error("Unauthorized. Please log in again.");

    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${data.session.access_token}`);
    if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    const res = await fetch(url, { ...init, headers });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = new Error(
        typeof payload.error === "string" ? payload.error : "Multiplayer request failed."
      ) as ArenaApiError;
      if (typeof payload.code === "string") {
        err.code = payload.code;
      }
      const access = normalizeArenaAccess(payload.access);
      if (access) {
        err.access = access;
      }
      throw err;
    }
    return payload;
  }, []);

  const applyRoomState = useCallback(
    (nextRoom: Room) => {
      setSelectedGameMode(nextRoom.game_mode === "flag" ? "flag" : "quiz");
      const nextYou = nextRoom.you.score;
      const nextOpp = nextRoom.opponent?.score ?? 0;
      const prev = scoreRef.current;
      const roomChanged = prev.roomId !== nextRoom.id;
      const youChanged = roomChanged || prev.you !== nextYou;
      const oppChanged = roomChanged || prev.opp !== nextOpp;

      if (youChanged) {
        setPulseYou(true);
        if (pulseYouTimeoutRef.current !== null) {
          window.clearTimeout(pulseYouTimeoutRef.current);
        }
        pulseYouTimeoutRef.current = window.setTimeout(() => setPulseYou(false), 260);
      }
      if (oppChanged) {
        setPulseOpp(true);
        if (pulseOppTimeoutRef.current !== null) {
          window.clearTimeout(pulseOppTimeoutRef.current);
        }
        pulseOppTimeoutRef.current = window.setTimeout(() => setPulseOpp(false), 260);
      }

      setDisplayYouScore(nextYou);
      setDisplayOppScore(nextOpp);
      scoreRef.current = {
        roomId: nextRoom.id,
        you: nextYou,
        opp: nextOpp,
      };
      if (process.env.NODE_ENV !== "production" && (youChanged || oppChanged)) {
        console.debug("[arena-mp][score-update]", {
          roomId: nextRoom.id,
          previous: { you: prev.you, opp: prev.opp },
          next: { you: nextYou, opp: nextOpp },
          source: "room_state",
        });
      }
      setRoom(nextRoom);
      setError("");
    },
    []
  );

  const refreshRoom = useCallback(
    async (roomId: string, options?: { force?: boolean }) => {
      if (!roomId) {
        return;
      }

      const now = Date.now();
      const minGapMs = isPageVisible ? 850 : 2_400;
      if (!options?.force && now - lastRoomRefreshAtRef.current < minGapMs) {
        return;
      }
      if (refreshInFlightRef.current) {
        return;
      }

      refreshInFlightRef.current = true;
      try {
        const payload = await authedFetch(
          `/api/arena/multiplayer/room/${encodeURIComponent(roomId)}`
        );
        const nextRoom = (payload.room ?? null) as Room | null;
        if (nextRoom) {
          applyRoomState(nextRoom);
        }
      } finally {
        refreshInFlightRef.current = false;
        lastRoomRefreshAtRef.current = Date.now();
      }
    },
    [applyRoomState, authedFetch, isPageVisible]
  );

  const subscribe = useCallback((roomId: string) => {
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    const channel = supabase
      .channel(`arena-mp-${roomId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "arena_multiplayer_rooms", filter: `id=eq.${roomId}` },
        (payload) => {
          if (process.env.NODE_ENV !== "production") {
            console.debug("[arena-mp][realtime-room]", {
              roomId,
              eventType: payload.eventType,
              commitTs: payload.commit_timestamp,
            });
          }
          void refreshRoom(roomId, { force: true });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "arena_multiplayer_answers", filter: `room_id=eq.${roomId}` },
        (payload) => {
          if (process.env.NODE_ENV !== "production") {
            console.debug("[arena-mp][realtime-answer]", {
              roomId,
              eventType: payload.eventType,
              commitTs: payload.commit_timestamp,
            });
          }
          void refreshRoom(roomId, { force: true });
        }
      )
      .subscribe();
    channelRef.current = channel;
  }, [refreshRoom]);

  const loadProfile = useCallback(async (mode: "quiz" | "flag" = selectedGameMode) => {
    setLoadingProfile(true);
    try {
      const payload = await authedFetch(`/api/arena/multiplayer/profile?mode=${mode}`);
      const p = (payload.profile ?? null) as Profile | null;
      setProfile(p);
      setPseudoInput(p?.pseudo ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load profile.");
    } finally {
      setLoadingProfile(false);
    }
  }, [authedFetch, selectedGameMode]);

  const loadArenaAccess = useCallback(async () => {
    setLoadingArenaAccess(true);
    try {
      const payload = await authedFetch("/api/arena/access", {
        cache: "no-store",
      });
      const nextAccess = normalizeArenaAccess(payload.access);
      setArenaAccess(nextAccess);
      return nextAccess;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to load Arena access state.";
      setError(message);
      return null;
    } finally {
      setLoadingArenaAccess(false);
    }
  }, [authedFetch]);

  const savePseudo = useCallback(async () => {
    const pseudo = normalizePseudo(pseudoInput);
    if (pseudo.length < 3) {
      setError("Pseudo must be at least 3 characters.");
      return false;
    }
    setSavingPseudo(true);
    try {
      const payload = await authedFetch("/api/arena/multiplayer/profile", {
        method: "PUT",
        body: JSON.stringify({ pseudo, mode: selectedGameMode }),
      });
      const p = (payload.profile ?? null) as Profile | null;
      if (!p) throw new Error("Invalid profile payload.");
      setProfile(p);
      setPseudoInput(p.pseudo);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save pseudo.");
      return false;
    } finally {
      setSavingPseudo(false);
    }
  }, [authedFetch, pseudoInput, selectedGameMode]);

  const loadQueueSnapshot = useCallback(async () => {
    try {
      const payload = await authedFetch(
        `/api/arena/multiplayer/matchmaking?game_mode=${selectedGameMode}`,
        { cache: "no-store" }
      );
      const snapshot = (payload.matchmaking ?? null) as
        | {
            players_searching?: unknown;
            estimated_wait_seconds?: unknown;
            search_window_seconds?: unknown;
          }
        | null;
      if (!snapshot) {
        setQueueSnapshot(null);
        return;
      }
      setQueueSnapshot({
        players_searching: Number.isFinite(Number(snapshot.players_searching))
          ? Math.max(0, Number(snapshot.players_searching))
          : 0,
        estimated_wait_seconds: Number.isFinite(Number(snapshot.estimated_wait_seconds))
          ? Math.max(1, Number(snapshot.estimated_wait_seconds))
          : 8,
        search_window_seconds: Number.isFinite(Number(snapshot.search_window_seconds))
          ? Math.max(1, Number(snapshot.search_window_seconds))
          : undefined,
      });
    } catch {
      // Keep queue snapshot silent to avoid noisy lobby errors.
    }
  }, [authedFetch, selectedGameMode]);

  const loadLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      const payload = await authedFetch(
        `/api/arena/multiplayer/leaderboard?mode=${selectedGameMode}&period=${leaderboardPeriod}`,
        { cache: "no-store" }
      );
      const nextLeaderboard = (payload.leaderboard ?? null) as LeaderboardPayload | null;
      setLeaderboard(nextLeaderboard);
    } catch {
      setLeaderboard(null);
    } finally {
      setLoadingLeaderboard(false);
    }
  }, [authedFetch, leaderboardPeriod, selectedGameMode]);

  const openOfflineSetup = useCallback(() => {
    setShowOfflineFallback(false);
    setOfflineRoundResult(null);
    setOfflineQuestions([]);
    setOfflineRoundIndex(0);
    setOfflineYouScore(0);
    setOfflineBotScore(0);
    setOfflineSelectedChoice("");
    setOfflineLocked(false);
    setPhase("offline_setup");
  }, []);

  const startOfflineMatch = useCallback(() => {
    const pool =
      selectedGameMode === "flag"
        ? buildFlagPracticeQuestions(offlineTotalQuestions, offlineRegion)
        : buildQuizPracticeQuestions(offlineTotalQuestions);
    setOfflineQuestions(pool);
    setOfflineRoundIndex(0);
    setOfflineYouScore(0);
    setOfflineBotScore(0);
    setOfflineSelectedChoice("");
    setOfflineRoundResult(null);
    setOfflineLocked(false);
    setOfflineSecondsLeft(offlineTimerSeconds);
    setPhase("offline_duel");
  }, [offlineRegion, offlineTimerSeconds, offlineTotalQuestions, selectedGameMode]);

  const submitOfflineAnswer = useCallback(
    (timedOut = false) => {
      if (phase !== "offline_duel" || offlineLocked || offlineQuestions.length === 0) {
        return;
      }
      const current = offlineQuestions[offlineRoundIndex];
      if (!current) return;
      const picked = timedOut ? "" : offlineSelectedChoice.trim();
      if (!timedOut && picked.length === 0) {
        setError("Choose one option before locking answer.");
        return;
      }
      const successChance = OFFLINE_DIFFICULTY_SUCCESS[offlineDifficulty];
      const distractors = current.options.filter((option) => option !== current.correct_answer);
      const botCorrect = Math.random() <= successChance;
      const botAnswer = botCorrect
        ? current.correct_answer
        : distractors[Math.floor(Math.random() * Math.max(distractors.length, 1))] ??
          current.options[0] ??
          "";
      const youCorrect = picked.length > 0 && picked === current.correct_answer;
      setOfflineLocked(true);
      if (youCorrect) {
        setOfflineYouScore((prev) => prev + 1);
      }
      if (botCorrect) {
        setOfflineBotScore((prev) => prev + 1);
      }
      setOfflineRoundResult({
        you_answer: picked || "Time's up",
        bot_answer: botAnswer || "No answer",
        correct_answer: current.correct_answer,
        you_correct: youCorrect,
        bot_correct: botCorrect,
        banner: youCorrect === botCorrect ? "Balanced clash" : youCorrect ? "You take the round" : "EkoBot strikes back",
      });
      setPhase("offline_revealing");
    },
    [
      offlineDifficulty,
      offlineLocked,
      offlineQuestions,
      offlineRoundIndex,
      offlineSelectedChoice,
      phase,
    ]
  );

  const startMatchmaking = useCallback(async () => {
    if (loading) return;
    if (arenaAccess?.locked) {
      const refreshedAccess = await loadArenaAccess();
      if (refreshedAccess?.locked) {
        setError("Free users can play 1 Arena match. Upgrade to Regular for unlimited competitive play.");
        return;
      }
    }
    const ok = await savePseudo();
    if (!ok) return;
    setLoading(true);
    setError("");
    setShowOfflineFallback(false);
    setPhase("searching");
    setRoom(null);
    try {
      const payload = await authedFetch("/api/arena/multiplayer/matchmaking", {
        method: "POST",
        body: JSON.stringify({
          pseudo: normalizePseudo(pseudoInput),
          game_mode: selectedGameMode,
        }),
      });
      const nextRoom = (payload.room ?? null) as Room | null;
      if (!nextRoom) throw new Error("Invalid matchmaking payload.");
      applyRoomState(nextRoom);
      subscribe(nextRoom.id);
    } catch (e) {
      const apiError = e as ArenaApiError;
      if (apiError.access) {
        setArenaAccess(apiError.access);
      }
      setError(apiError instanceof Error ? apiError.message : "Failed to join matchmaking.");
      setPhase("lobby");
    } finally {
      setLoading(false);
    }
  }, [
    applyRoomState,
    arenaAccess?.locked,
    authedFetch,
    loadArenaAccess,
    loading,
    pseudoInput,
    savePseudo,
    selectedGameMode,
    subscribe,
  ]);

  const submitAnswer = useCallback(async (timedOut = false) => {
    if (!room || room.status !== "active" || !room.current_question || room.you.answered || submittingRef.current) return;
    const answer = room.current_question.answer_mode === "mcq" ? selectedChoice : textAnswer.trim();
    if (!timedOut && answer.length === 0) {
      setError(room.current_question.answer_mode === "mcq" ? "Choose one option before submitting." : "Enter your answer before submitting.");
      return;
    }
    const responseTime = timedOut ? room.timer_seconds * 1000 : Math.max(0, Date.now() - localStartMs);
    submittingRef.current = true;
    try {
      const payload = await authedFetch(`/api/arena/multiplayer/room/${encodeURIComponent(room.id)}/answer`, { method: "POST", body: JSON.stringify({ answer: timedOut ? "" : answer, timed_out: timedOut, response_time_ms: responseTime }) });
      const nextRoom = (payload.room ?? null) as Room | null;
      if (nextRoom) {
        applyRoomState(nextRoom);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to submit answer.";
      if (message.toLowerCase().includes("already submitted")) {
        setError("");
        await refreshRoom(room.id, { force: true });
      } else {
        setError(message);
      }
    } finally {
      submittingRef.current = false;
    }
  }, [applyRoomState, authedFetch, localStartMs, refreshRoom, room, selectedChoice, textAnswer]);

  const tick = useCallback(async () => {
    if (!room || tickingRef.current) return;
    tickingRef.current = true;
    try {
      const payload = await authedFetch(`/api/arena/multiplayer/room/${encodeURIComponent(room.id)}/tick`, { method: "POST" });
      const nextRoom = (payload.room ?? null) as Room | null;
      if (nextRoom) {
        applyRoomState(nextRoom);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to sync room.");
    } finally {
      tickingRef.current = false;
    }
  }, [applyRoomState, authedFetch, room]);

  const advance = useCallback(async () => {
    if (!room || advancingRef.current) return;
    advancingRef.current = true;
    try {
      const payload = await authedFetch(`/api/arena/multiplayer/room/${encodeURIComponent(room.id)}/advance`, { method: "POST" });
      const nextRoom = (payload.room ?? null) as Room | null;
      if (nextRoom) {
        applyRoomState(nextRoom);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to advance round.");
    } finally {
      advancingRef.current = false;
    }
  }, [applyRoomState, authedFetch, room]);

  const heartbeat = useCallback(async () => {
    if (!room?.id) return;
    try {
      const payload = await authedFetch(
        `/api/arena/multiplayer/room/${encodeURIComponent(room.id)}/heartbeat`,
        { method: "POST" }
      );
      const nextRoom = (payload.room ?? null) as Room | null;
      if (nextRoom) {
        applyRoomState(nextRoom);
      }
    } catch {
      // Keep heartbeat silent; room polling still handles eventual consistency.
    }
  }, [applyRoomState, authedFetch, room?.id]);

  const submitTopicVote = useCallback(async (optionId: string) => {
    if (!room?.id || voteSubmitting) return;
    if (room.game_mode === "flag") {
      return;
    }
    setVoteSubmitting(true);
    try {
      const payload = await authedFetch(
        `/api/arena/multiplayer/room/${encodeURIComponent(room.id)}/vote`,
        {
          method: "POST",
          body: JSON.stringify({ option_id: optionId }),
        }
      );
      const nextRoom = (payload.room ?? null) as Room | null;
      if (nextRoom) {
        applyRoomState(nextRoom);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to submit topic vote.");
    } finally {
      setVoteSubmitting(false);
    }
  }, [applyRoomState, authedFetch, room?.game_mode, room?.id, voteSubmitting]);

  const leaveCurrentSession = useCallback(async () => {
    if (!room?.id || leaving) return;
    setLeaving(true);
    setError("");
    try {
      await authedFetch(`/api/arena/multiplayer/room/${encodeURIComponent(room.id)}`, {
        method: "DELETE",
      });
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      setRoom(null);
      setPhase("lobby");
      setSelectedChoice("");
      setTextAnswer("");
      setSecondsLeft(0);
      setEvaluationSecondsLeft(25);
      setVoteSecondsLeft(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to leave current session.");
    } finally {
      setLeaving(false);
    }
  }, [authedFetch, leaving, room?.id]);

  useEffect(() => {
    void Promise.all([loadProfile(), loadArenaAccess()]);
    return () => {
      if (channelRef.current) void supabase.removeChannel(channelRef.current);
      if (pulseYouTimeoutRef.current !== null) {
        window.clearTimeout(pulseYouTimeoutRef.current);
      }
      if (pulseOppTimeoutRef.current !== null) {
        window.clearTimeout(pulseOppTimeoutRef.current);
      }
      if (offlineTimeoutRef.current !== null) {
        window.clearTimeout(offlineTimeoutRef.current);
      }
    };
  }, [loadArenaAccess, loadProfile]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const onVisibilityChange = () => {
      setIsPageVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (phase === "finished") {
      void loadArenaAccess();
    }
  }, [loadArenaAccess, phase]);

  useEffect(() => {
    if (typeof window === "undefined") {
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
      if (!room?.id) {
        void loadArenaAccess();
      }
    }, 15_000);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadArenaAccess, room?.id]);

  useEffect(() => {
    if (phase !== "lobby" && phase !== "searching") {
      return;
    }
    void loadQueueSnapshot();
    const id = window.setInterval(() => {
      void loadQueueSnapshot();
    }, 6_000);
    return () => window.clearInterval(id);
  }, [loadQueueSnapshot, phase]);

  useEffect(() => {
    const focusPhases: Phase[] = ["duel", "revealing", "offline_duel", "offline_revealing"];
    if (focusPhases.includes(phase)) {
      return;
    }
    void loadLeaderboard();
  }, [loadLeaderboard, phase]);

  useEffect(() => {
    if (phase !== "searching") return;
    const linesLength = selectedGameMode === "flag" ? FLAG_SEARCH_LINES.length : SEARCH_LINES.length;
    const id = window.setInterval(() => {
      setSearchLine((prev) => (prev + 1) % linesLength);
    }, 1500);
    return () => window.clearInterval(id);
  }, [phase, selectedGameMode]);

  useEffect(() => {
    if (
      phase !== "searching" ||
      !room?.matchmaking?.search_expires_at ||
      room.status !== "waiting"
    ) {
      setSearchSecondsLeft(null);
      return;
    }
    let refreshRequested = false;
    const update = () => {
      const deadline = Date.parse(room.matchmaking.search_expires_at ?? "");
      if (!Number.isFinite(deadline)) {
        setSearchSecondsLeft(null);
        return;
      }
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSearchSecondsLeft(remaining);
      if (remaining <= 0 && !refreshRequested) {
        refreshRequested = true;
        void refreshRoom(room.id, { force: true });
      }
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [phase, refreshRoom, room?.id, room?.matchmaking?.search_expires_at, room?.status]);

  useEffect(() => {
    if (!room?.id || phase === "lobby" || phase === "finished") return;
    const intervalMs =
      phase === "duel" || phase === "revealing"
        ? isPageVisible
          ? 2_200
          : 4_800
        : isPageVisible
          ? 3_000
          : 7_000;
    const id = window.setInterval(() => void refreshRoom(room.id), intervalMs);
    return () => window.clearInterval(id);
  }, [isPageVisible, phase, refreshRoom, room?.id]);

  useEffect(() => {
    if (!room) return;
    if (room.status === "abandoned") {
      if (phase.startsWith("offline_")) {
        setRoom(null);
        return;
      }

      const lifecycleEvent = (room.lifecycle_event ?? "").toLowerCase();
      const shouldAutoOfflineFallback =
        lifecycleEvent.includes("no_players_available") ||
        lifecycleEvent.includes("waiting_timeout");
      const likelySearchContext =
        !room.opponent &&
        (phase === "searching" ||
          phase === "lobby" ||
          phase === "found" ||
          phase === "voting" ||
          phase === "countdown" ||
          phase === "topic_intro");

      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }

      if (shouldAutoOfflineFallback || likelySearchContext) {
        setError("");
        setShowOfflineFallback(false);
        setRoom(null);
        openOfflineSetup();
        return;
      }

      setError("Matchmaking session expired or disconnected. Start a new duel.");
      setRoom(null);
      setPhase("lobby");
      return;
    }
    if (room.status === "finished") {
      const id = window.setTimeout(() => setPhase("finished"), 700);
      setVictoryFlash(true);
      setShowOfflineFallback(false);
      const clear = window.setTimeout(() => setVictoryFlash(false), 950);
      return () => {
        window.clearTimeout(id);
        window.clearTimeout(clear);
      };
    }
    if (room.status === "waiting") {
      setShowOfflineFallback(false);
      setPhase("searching");
      return;
    }
    if (room.status === "matched") {
      setShowOfflineFallback(false);
      if (room.game_mode === "flag") {
        return setPhase("searching");
      }
      return setPhase("voting");
    }
    if (room.status === "revealing") return setPhase("revealing");
    if (room.status === "active" && room.opponent && !room.waiting_for_opponent) {
      setShowOfflineFallback(false);
      if (phase === "searching" || phase === "lobby" || phase === "found") setPhase("found");
      else if (phase === "voting") setPhase("found");
      else if (phase === "revealing") setPhase(room.current_question_index === 1 ? "topic_intro" : "duel");
      else if (phase !== "countdown" && phase !== "topic_intro") setPhase("duel");
      return;
    }
    setPhase("searching");
  }, [openOfflineSetup, phase, room]);

  useEffect(() => {
    if (phase !== "offline_duel") {
      return;
    }
    if (offlineQuestions.length === 0) {
      setPhase("offline_setup");
      return;
    }
    setOfflineSecondsLeft(offlineTimerSeconds);
    const id = window.setInterval(() => {
      setOfflineSecondsLeft((prev) => {
        if (prev <= 1) {
          window.setTimeout(() => submitOfflineAnswer(true), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [offlineQuestions.length, offlineTimerSeconds, phase, submitOfflineAnswer]);

  useEffect(() => {
    if (phase !== "offline_revealing") {
      if (offlineTimeoutRef.current !== null) {
        window.clearTimeout(offlineTimeoutRef.current);
        offlineTimeoutRef.current = null;
      }
      return;
    }
    offlineTimeoutRef.current = window.setTimeout(() => {
      const nextIndex = offlineRoundIndex + 1;
      if (nextIndex >= offlineQuestions.length) {
        setPhase("offline_finished");
        return;
      }
      setOfflineRoundIndex(nextIndex);
      setOfflineSelectedChoice("");
      setOfflineRoundResult(null);
      setOfflineLocked(false);
      setOfflineSecondsLeft(offlineTimerSeconds);
      setPhase("offline_duel");
    }, 1200);
    return () => {
      if (offlineTimeoutRef.current !== null) {
        window.clearTimeout(offlineTimeoutRef.current);
        offlineTimeoutRef.current = null;
      }
    };
  }, [offlineQuestions.length, offlineRoundIndex, offlineTimerSeconds, phase]);

  useEffect(() => {
    if (!room) return;
    const key = `${room.topic_display?.topic ?? room.topic}|${room.topic_display?.subtopic ?? ""}`;
    if (topicKeyRef.current.length > 0 && topicKeyRef.current !== key) {
      setTopicPulse(true);
      const id = window.setTimeout(() => setTopicPulse(false), 550);
      topicKeyRef.current = key;
      return () => window.clearTimeout(id);
    }
    topicKeyRef.current = key;
  }, [room]);

  useEffect(() => {
    if (phase !== "found" || !room?.opponent) return;
    let cancelled = false;
    void (async () => {
      await sleep(800);
      if (cancelled) return;
      setPhase("countdown");
      setCountdown(3);
    })();
    return () => { cancelled = true; };
  }, [phase, room?.opponent]);

  useEffect(() => {
    if (phase !== "countdown") return;
    if (countdown <= 0) {
      setPhase(room?.current_question_index === 1 ? "topic_intro" : "duel");
      return;
    }
    const id = window.setTimeout(() => setCountdown((prev) => prev - 1), 900);
    return () => window.clearTimeout(id);
  }, [countdown, phase, room?.current_question_index]);

  useEffect(() => {
    if (phase !== "topic_intro") return;
    const id = window.setTimeout(() => setPhase("duel"), 1500);
    return () => window.clearTimeout(id);
  }, [phase]);

  useEffect(() => {
    if (!room?.id) return;
    if (
      room.status !== "waiting" &&
      room.status !== "matched" &&
      room.status !== "active" &&
      room.status !== "revealing"
    ) {
      return;
    }
    const heartbeatIntervalMs =
      room.status === "active" || room.status === "revealing"
        ? 5_000
        : isPageVisible
          ? 6_500
          : 9_000;
    const id = window.setInterval(() => {
      void heartbeat();
    }, heartbeatIntervalMs);
    return () => window.clearInterval(id);
  }, [heartbeat, isPageVisible, room?.id, room?.status]);

  useEffect(() => {
    if (phase !== "voting" || !room?.topic_vote) return;
    setVoteSecondsLeft(room.topic_vote.seconds_left);
    const id = window.setInterval(() => {
      const deadline = room.topic_vote?.deadline_at ? Date.parse(room.topic_vote.deadline_at) : NaN;
      if (!Number.isFinite(deadline)) {
        setVoteSecondsLeft(0);
        return;
      }
      setVoteSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, room?.topic_vote, room?.topic_vote?.deadline_at, room?.topic_vote?.seconds_left]);

  useEffect(() => {
    if (phase !== "duel" || room?.status !== "active" || !room?.id) return;
    setSelectedChoice("");
    setTextAnswer("");
    setSecondsLeft(room.timer_seconds);
    setQuestionEntering(true);
    const id = window.setTimeout(() => setQuestionEntering(false), 20);
    setLocalStartMs(room.round_started_at ? new Date(room.round_started_at).getTime() : Date.now());
    return () => window.clearTimeout(id);
  }, [phase, room?.id, room?.status, room?.current_question_index, room?.timer_seconds, room?.round_started_at]);

  useEffect(() => {
    if (phase !== "duel" || !room || room.status !== "active") return;
    const id = window.setInterval(() => {
      const startMs = room.round_started_at ? new Date(room.round_started_at).getTime() : localStartMs;
      const remaining = Math.max(0, Math.ceil((room.timer_seconds * 1000 - (Date.now() - startMs)) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        if (!room.you.answered) void submitAnswer(true);
        else void tick();
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [localStartMs, phase, room, submitAnswer, tick]);

  useEffect(() => {
    if (phase === "duel" && room?.status === "active" && room.you.answered && room.opponent?.answered) {
      void tick();
    }
  }, [phase, room, tick]);

  useEffect(() => {
    if (!room || phase !== "revealing" || room.status !== "revealing" || !room.reveal) return;
    let requestedRefresh = false;
    const updateCountdown = () => {
      const startedAt = new Date(room.reveal!.evaluation.started_at).getTime();
      const elapsed = Number.isFinite(startedAt) ? Date.now() - startedAt : 0;
      const remainingMs = Math.max(0, room.reveal!.evaluation.min_duration_ms - elapsed);
      setEvaluationSecondsLeft(Math.ceil(remainingMs / 1000));
      if (remainingMs <= 0 && !requestedRefresh) {
        requestedRefresh = true;
        void refreshRoom(room.id);
      }
    };
    updateCountdown();
    const id = window.setInterval(updateCountdown, 200);
    return () => window.clearInterval(id);
  }, [phase, refreshRoom, room]);

  const progress = useMemo(() => (!room || room.total_questions <= 0 ? 0 : Math.max(0, Math.min(100, (room.current_question_index / room.total_questions) * 100))), [room]);
  const timerStroke = useMemo(() => (!room ? "#34d399" : secondsLeft <= 5 ? "#f87171" : secondsLeft <= 10 ? "#f59e0b" : "#34d399"), [room, secondsLeft]);
  const timerFraction = useMemo(() => (!room || room.timer_seconds <= 0 ? 0 : Math.max(0, Math.min(1, secondsLeft / room.timer_seconds))), [room, secondsLeft]);

  const showPseudoModal = !loadingProfile && (!profile || profile.pseudo.trim().length < 3);
  const pseudoValid = normalizePseudo(pseudoInput).length >= 3;

  const topicLabel = room?.topic_display?.topic ?? room?.topic ?? "Random Challenge";
  const subtopicLabel = room?.topic_display?.subtopic ?? null;
  const p1Label = room?.you_role === "player_one" ? "Player 1 (You)" : "Player 1";
  const p2Label = room?.you_role === "player_two" ? "Player 2 (You)" : "Player 2";
  const activeGameMode = room?.game_mode ?? selectedGameMode;
  const isFlagMode = activeGameMode === "flag";
  const isDuelPhase = phase === "duel" && room?.status === "active";
  const isRevealPhase = phase === "revealing" && Boolean(room?.reveal);
  const isOfflineFocus = phase === "offline_duel" || phase === "offline_revealing";
  const isFocusMode = Boolean(isDuelPhase || isRevealPhase || isOfflineFocus);
  const isHeroFlagRound = isFlagMode && isFocusMode;
  const timerWarning = isHeroFlagRound && secondsLeft <= 5;
  const timerCritical = isHeroFlagRound && secondsLeft <= 3;
  const timerFinalSecond = isHeroFlagRound && secondsLeft <= 1;
  const accentBorderClass = isFlagMode ? "border-sky-300/30" : "border-violet-300/30";
  const accentTextClass = isFlagMode ? "text-sky-200/85" : "text-violet-200/80";
  const accentBgClass = isFlagMode ? "bg-sky-500/18" : "bg-violet-500/20";
  const headerLabel = isFlagMode ? "Multiplayer Flag Arena" : "Multiplayer Arena";
  const duelTitle = isFlagMode ? "Flag Duel" : "Duel";
  const answerInputModeLabel = "MCQ";
  const canSwitchMode = !room || room.status === "finished" || room.status === "abandoned";
  const searchLines = selectedGameMode === "flag" ? FLAG_SEARCH_LINES : SEARCH_LINES;
  const offlineCurrentQuestion = offlineQuestions[offlineRoundIndex] ?? null;
  const offlineProgress =
    offlineQuestions.length > 0
      ? Math.max(0, Math.min(100, ((offlineRoundIndex + 1) / offlineQuestions.length) * 100))
      : 0;
  const offlineBotName = `EkoBot (${offlineDifficulty})`;
  const resultGain = useMemo(() => {
    if (!room || phase !== "finished") return 0;
    const winner = room.summary?.winner;
    if (winner === "you") return 25;
    if (winner === "opponent") return -20;
    return 5;
  }, [phase, room]);
  const arenaLocked = Boolean(arenaAccess?.locked);

  useEffect(() => {
    if (phase !== "finished") return;
    void loadProfile(activeGameMode);
  }, [activeGameMode, loadProfile, phase]);

  useEffect(() => {
    onFocusModeChange?.(isFocusMode);
    return () => {
      onFocusModeChange?.(false);
    };
  }, [isFocusMode, onFocusModeChange]);

  useEffect(() => {
    if (phase !== "revealing" || !room?.reveal) return;
    const verdict = room.reveal.you.verdict;
    if (verdict === "correct") {
      setHeroFeedbackFlash("correct");
      setFloatingPoints({
        id: Date.now(),
        points: Math.max(1, room.reveal.you.points),
        kind: "correct",
      });
      const flashId = window.setTimeout(() => setHeroFeedbackFlash("none"), 150);
      const floatId = window.setTimeout(() => setFloatingPoints(null), 900);
      return () => {
        window.clearTimeout(flashId);
        window.clearTimeout(floatId);
      };
    }
    if (verdict === "wrong") {
      setHeroFeedbackFlash("wrong");
      const flashId = window.setTimeout(() => setHeroFeedbackFlash("none"), 100);
      return () => {
        window.clearTimeout(flashId);
        setFloatingPoints(null);
      };
    }
    setHeroFeedbackFlash("none");
    setFloatingPoints(null);
  }, [phase, room?.reveal]);

  return (
    <div
      className={`relative mx-auto w-full ${isFocusMode ? "flex h-full max-w-[min(1220px,100%)] flex-col gap-1.5" : "max-w-5xl space-y-4"}`}
    >

      {error ? (
        <p className="rounded-xl border border-red-300/35 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </p>
      ) : null}

      <div
        className={`rounded-2xl border ${accentBorderClass} bg-slate-950/78 ${isFocusMode ? "p-2.5" : "p-5"} transition-all duration-200`}
      >
        <p className={`text-xs font-semibold uppercase tracking-[0.14em] ${accentTextClass}`}>{headerLabel}</p>
        {!isFocusMode ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-semibold text-slate-100">{duelTitle}</h2>
            {profile ? (
              <div className="min-w-[220px] rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Rank</p>
                <p className={`text-sm font-semibold ${isFlagMode ? "text-sky-100" : "text-violet-100"}`}>
                  {divisionIcon(profile.division)} {divisionLabel(profile.division)} • {profile.elo_rating} pts
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Mode: {selectedGameMode === "flag" ? "Flag Duel" : "Quiz Duel"}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all duration-500 ${isFlagMode ? "bg-sky-400/85" : "bg-violet-400/85"}`}
                    style={{ width: `${profile.division_progress ?? 0}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">Win streak: {profile.win_streak ?? profile.current_streak}</p>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${accentBorderClass} ${accentBgClass} text-slate-100`}>
                {isFlagMode ? "Flag Duel" : "Quiz Duel"}
              </span>
              {room ? (
                <>
                  <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                    Topic: {topicLabel}
                  </span>
                  <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                    {answerInputModeLabel}
                  </span>
                  <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                    Difficulty {room.difficulty}
                  </span>
                  <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                    Q {room.current_question_index}/{room.total_questions}
                  </span>
                </>
              ) : null}
            </div>
            {profile ? (
              <button
                type="button"
                className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-slate-200"
                title="Current rank"
              >
                {divisionIcon(profile.division)} {divisionLabel(profile.division)} • {profile.elo_rating} pts
              </button>
            ) : null}
          </div>
        )}
      </div>

      {!isFocusMode ? (
      <div
        className={`rounded-2xl border ${accentBorderClass} bg-slate-950/70 p-4 transition-all duration-200`}
      >
        <p className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${accentTextClass}`}>
          Game mode
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(["quiz", "flag"] as const).map((mode) => {
            const selected = selectedGameMode === mode;
            return (
              <button
                key={mode}
                type="button"
                disabled={!canSwitchMode}
                onClick={() => {
                  setSelectedGameMode(mode);
                  setError("");
                  if (mode === "flag") {
                    setSearchLine(0);
                  }
                }}
                className={`rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${
                  selected
                    ? mode === "flag"
                      ? "border-sky-300/55 bg-sky-500/20 text-sky-100"
                      : "border-violet-300/55 bg-violet-500/20 text-violet-100"
                    : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-slate-500/80"
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {mode === "flag" ? "Flag Duel" : "Quiz Duel"}
              </button>
            );
          })}
        </div>
        {!canSwitchMode ? (
          <p className="mt-2 text-xs text-slate-400">
            Finish the current room before switching mode.
          </p>
        ) : null}
      </div>
      ) : null}

      {room && !isFocusMode ? (
        <div
          className={`rounded-2xl border ${isFlagMode ? "border-sky-300/25" : "border-violet-300/25"} bg-slate-950/78 p-4 transition-all duration-500 ${
            topicPulse
              ? isFlagMode
                ? "translate-y-[-2px] shadow-[0_0_22px_rgba(56,189,248,0.35)]"
                : "translate-y-[-2px] shadow-[0_0_22px_rgba(167,139,250,0.35)]"
              : ""
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">TOPIC</p>
          <p className="mt-1 text-base font-semibold text-slate-100">{topicLabel}</p>
          {subtopicLabel ? <p className="mt-1 text-sm text-slate-300">SUBTOPIC: {subtopicLabel}</p> : null}
          <p className="mt-2 text-[11px] text-slate-400">
            You: {room.presence?.you_online ? "online" : "offline"} • Opponent:{" "}
            {room.presence?.opponent_online ? "online" : "offline"}
          </p>
        </div>
      ) : null}

      <div
        className={`rounded-2xl border ${isFlagMode ? "border-sky-300/25" : "border-violet-300/25"} bg-slate-950/78 transition-all duration-300 ${
          isFocusMode ? "h-full min-h-0 p-2.5 sm:p-3" : "p-5"
        }`}
      >
        {room && room.status !== "finished" && room.status !== "abandoned" ? (
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              onClick={() => void leaveCurrentSession()}
              disabled={leaving}
              className={`rounded-xl border border-red-300/45 bg-red-500/15 text-red-100 transition hover:bg-red-500/25 disabled:opacity-60 ${
                isFocusMode ? "h-8 w-8 text-base font-bold leading-none" : "px-3 py-1.5 text-xs font-semibold"
              }`}
              title="Leave session"
            >
              {leaving ? "…" : isFocusMode ? "×" : "Leave session"}
            </button>
          </div>
        ) : null}

        {phase === "lobby" ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-300">Enter matchmaking to challenge a real opponent.</p>
            <div className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
              <span className="font-semibold text-slate-100">Players searching now:</span>
              <span>{queueSnapshot?.players_searching ?? 0}</span>
            </div>
              <button
                type="button"
                onClick={() => void startMatchmaking()}
                disabled={loading || loadingProfile || loadingArenaAccess || arenaLocked}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition disabled:opacity-60 ${
                  isFlagMode
                    ? "border-sky-300/45 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                    : "border-violet-300/45 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
                }`}
              >
                {arenaLocked
                  ? "Arena locked"
                  : loading
                  ? "Connecting..."
                  : selectedGameMode === "flag"
                    ? "Join Random Flag Duel"
                    : "Join Random Duel"}
              </button>
            {showOfflineFallback ? (
              <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                <p className="text-sm font-semibold text-slate-100">No players available right now.</p>
                <p className="mt-1 text-xs text-slate-400">
                  You can start an offline practice session immediately.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={openOfflineSetup}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      isFlagMode
                        ? "border-sky-300/45 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                        : "border-violet-300/45 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
                    }`}
                  >
                    Play vs EkoBot
                  </button>
                  <button
                    type="button"
                    onClick={openOfflineSetup}
                    className="rounded-xl border border-slate-700/80 bg-slate-950/60 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500/80"
                  >
                    Practice solo
                  </button>
                  <button
                    type="button"
                    onClick={() => void startMatchmaking()}
                    disabled={loading}
                    className="rounded-xl border border-slate-700/80 bg-slate-950/60 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500/80 disabled:opacity-60"
                  >
                    Try again
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === "searching" ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-violet-100">Searching for opponent</p>
            {searchSecondsLeft !== null ? (
              <p className="text-xs text-slate-300">
                Search window: {searchSecondsLeft}s
              </p>
            ) : null}
            <div className="grid gap-4 md:grid-cols-[180px_1fr]">
              <div className="relative mx-auto h-40 w-40">
                <div className="absolute inset-0 rounded-full border border-violet-300/35" />
                <div className="absolute inset-3 animate-ping rounded-full border border-cyan-300/30" />
                <div className="absolute inset-7 animate-pulse rounded-full border border-violet-300/35" />
                <div className="absolute inset-[38%] rounded-full bg-violet-400/75 shadow-[0_0_22px_rgba(139,92,246,0.65)]" />
              </div>
              <div className="space-y-3">
                <p className="text-sm text-slate-200">{searchLines[searchLine]}</p>
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 animate-pulse rounded-full border border-violet-300/40 bg-violet-500/20" />
                  <div className="h-10 w-10 animate-pulse rounded-full border border-cyan-300/40 bg-cyan-500/20 [animation-delay:160ms]" />
                  <div className="h-10 w-10 animate-pulse rounded-full border border-violet-300/40 bg-violet-500/20 [animation-delay:320ms]" />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Players searching</p>
                    <p className="text-base font-semibold text-slate-100">
                      {room?.matchmaking?.players_searching ?? queueSnapshot?.players_searching ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Estimated wait</p>
                    <p className="text-base font-semibold text-slate-100">
                      ~{room?.matchmaking?.estimated_wait_seconds ?? queueSnapshot?.estimated_wait_seconds ?? 8}s
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {phase === "voting" && room?.topic_vote && !isFlagMode ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-300/30 bg-violet-500/10 px-3 py-2">
              <div>
                <p className="text-xs uppercase tracking-[0.12em] text-violet-200/85">Topic vote</p>
                <p className="text-sm text-slate-200">Vote for the battlefield. Most-voted topic wins.</p>
              </div>
              <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-2 py-1 text-xs text-slate-200">
                {voteSecondsLeft}s
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {room.topic_vote.options.map((option) => {
                const selected = room.topic_vote?.voted_option_id === option.id;
                const lockedWinner =
                  room.topic_vote?.locked && room.topic_vote?.selected_option_id === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={voteSubmitting || room.topic_vote?.locked}
                    onClick={() => void submitTopicVote(option.id)}
                    className={`rounded-xl border px-3 py-3 text-left transition ${
                      lockedWinner
                        ? "border-emerald-300/55 bg-emerald-500/20 text-emerald-100"
                        : selected
                          ? "border-violet-300/55 bg-violet-500/20 text-violet-100"
                          : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-violet-300/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{option.topic}</p>
                        {option.subtopic ? (
                          <p className="mt-1 text-xs text-slate-300">{option.subtopic}</p>
                        ) : null}
                      </div>
                      <span className="rounded-md border border-slate-700/80 bg-slate-950/70 px-2 py-0.5 text-xs">
                        {option.votes} vote{option.votes > 1 ? "s" : ""}
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-400">
                      {option.category} • {option.difficulty}
                    </p>
                  </button>
                );
              })}
            </div>
            {room.topic_vote.locked ? (
              <p className="text-sm text-emerald-100">
                Topic selected:{" "}
                {
                  room.topic_vote.options.find(
                    (item) => item.id === room.topic_vote?.selected_option_id
                  )?.topic
                }
              </p>
            ) : (
              <p className="text-xs text-slate-400">
                Match starts automatically when both players vote or timer reaches zero.
              </p>
            )}
          </div>
        ) : null}

        {phase === "found" && room?.opponent ? (
          <p className="text-sm text-violet-100">Opponent found: {room.opponent.pseudo}</p>
        ) : null}
        {phase === "countdown" && room?.opponent ? (
          <p className="text-center text-5xl font-bold text-slate-100">{countdown > 0 ? countdown : "Go"}</p>
        ) : null}

        {phase === "topic_intro" && room ? (
          <div className="space-y-2 rounded-xl border border-violet-300/35 bg-violet-500/10 p-4 transition-all duration-300">
            <p className="text-xs uppercase tracking-[0.12em] text-violet-200/85">Arena Topic</p>
            <p className="text-lg font-semibold text-slate-100">{topicLabel}</p>
            {subtopicLabel ? <p className="text-sm text-slate-300">Subtopic: {subtopicLabel}</p> : null}
            <p className="text-sm text-slate-300">Prepare for round 1.</p>
          </div>
        ) : null}

        {phase === "offline_setup" ? (
          <div className="space-y-4 rounded-xl border border-slate-700/80 bg-slate-900/70 p-4">
            <div>
              <p className="text-sm font-semibold text-slate-100">Offline Practice vs EkoBot</p>
              <p className="mt-1 text-xs text-slate-400">
                Practice mode only. This does not affect ranked MMR or leaderboard.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs uppercase tracking-[0.12em] text-slate-400">Difficulty</span>
                <select
                  value={offlineDifficulty}
                  onChange={(event) => setOfflineDifficulty(event.target.value as OfflineDifficulty)}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 focus:border-violet-300/50 focus:outline-none"
                >
                  <option value="easy">Easy</option>
                  <option value="normal">Normal</option>
                  <option value="hard">Hard</option>
                  <option value="expert">Expert</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs uppercase tracking-[0.12em] text-slate-400">Time per question</span>
                <select
                  value={offlineTimerSeconds}
                  onChange={(event) => setOfflineTimerSeconds(Number(event.target.value))}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 focus:border-violet-300/50 focus:outline-none"
                >
                  {OFFLINE_TIMER_OPTIONS.map((seconds) => (
                    <option key={`offline-timer-${seconds}`} value={seconds}>
                      {seconds}s
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs uppercase tracking-[0.12em] text-slate-400">Questions</span>
                <select
                  value={offlineTotalQuestions}
                  onChange={(event) => setOfflineTotalQuestions(Number(event.target.value))}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 focus:border-violet-300/50 focus:outline-none"
                >
                  {OFFLINE_QUESTION_COUNTS.map((count) => (
                    <option key={`offline-count-${count}`} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs uppercase tracking-[0.12em] text-slate-400">Region pack</span>
                <select
                  value={offlineRegion}
                  onChange={(event) => setOfflineRegion(event.target.value as OfflineRegion)}
                  disabled={selectedGameMode !== "flag"}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 focus:border-violet-300/50 focus:outline-none disabled:opacity-60"
                >
                  {OFFLINE_REGION_OPTIONS.map((region) => (
                    <option key={`offline-region-${region.value}`} value={region.value}>
                      {region.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={startOfflineMatch}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                  isFlagMode
                    ? "border-sky-300/45 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                    : "border-violet-300/45 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
                }`}
              >
                Start practice match
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowOfflineFallback(false);
                  setPhase("lobby");
                }}
                className="rounded-xl border border-slate-700/80 bg-slate-950/60 px-4 py-2 text-sm text-slate-200 transition hover:border-slate-500/80"
              >
                Back
              </button>
            </div>
          </div>
        ) : null}

        {(phase === "offline_duel" || phase === "offline_revealing") && offlineCurrentQuestion ? (
          <div className="space-y-4">
            <div className={`h-2 overflow-hidden rounded-full border bg-slate-900/70 ${isFlagMode ? "border-sky-300/30" : "border-violet-300/30"}`}>
              <div
                className={`h-full transition-all duration-500 ease-in-out ${
                  isFlagMode ? "bg-sky-400/80" : "bg-violet-400/80"
                }`}
                style={{ width: `${offlineProgress}%` }}
              />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-slate-100">
                Practice Q {offlineRoundIndex + 1}/{offlineQuestions.length} | {offlineDifficulty}
              </p>
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-sm font-semibold text-slate-100">
                {offlineSecondsLeft}s
              </span>
            </div>
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/72 p-3 text-center">
              <p className="text-4xl font-extrabold tracking-tight text-slate-100">
                {offlineYouScore} - {offlineBotScore}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-300/35 bg-emerald-500/12 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100/80">You</p>
                  <p className="text-sm font-semibold text-slate-100">{profile?.pseudo || "You"}</p>
                </div>
                <div className="rounded-lg border border-slate-700/80 bg-slate-950/65 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Opponent</p>
                  <p className="text-sm font-semibold text-slate-100">{offlineBotName}</p>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/75 p-3">
              {offlineCurrentQuestion.flag_emoji ? (
                <div className="mb-3 flex flex-col items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-950/70 p-4">
                  <div className="text-7xl leading-none sm:text-8xl">{offlineCurrentQuestion.flag_emoji}</div>
                  <p className="text-sm text-slate-200">Select the country that matches this flag.</p>
                </div>
              ) : null}
              <p className="text-lg font-semibold leading-7 text-slate-100">{offlineCurrentQuestion.question}</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {offlineCurrentQuestion.options.map((option, index) => (
                <button
                  key={`offline-option-${offlineRoundIndex}-${option}-${index}`}
                  type="button"
                  disabled={offlineLocked}
                  onClick={() => setOfflineSelectedChoice(option)}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition-all duration-200 ${
                    offlineSelectedChoice === option
                      ? "border-violet-300/55 bg-violet-500/20 text-violet-100"
                      : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-violet-300/35"
                  } disabled:opacity-70`}
                >
                  <span className="mr-2 text-xs text-slate-400">{String.fromCharCode(65 + index)}.</span>
                  {option}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => submitOfflineAnswer(false)}
                disabled={offlineLocked || offlineSelectedChoice.trim().length === 0}
                className="rounded-xl border border-violet-300/45 bg-violet-500/20 px-4 py-2 text-sm font-semibold text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-60"
              >
                Lock Answer
              </button>
              {phase === "offline_revealing" && offlineRoundResult ? (
                <p className="text-sm text-slate-200">{offlineRoundResult.banner}</p>
              ) : null}
            </div>
            {phase === "offline_revealing" && offlineRoundResult ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">You</p>
                  <p className="mt-1 text-sm text-slate-100">{offlineRoundResult.you_answer}</p>
                  <p className={`mt-2 text-xs font-semibold ${offlineRoundResult.you_correct ? "text-emerald-100" : "text-red-100"}`}>
                    {offlineRoundResult.you_correct ? "Correct" : "Wrong"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">{offlineBotName}</p>
                  <p className="mt-1 text-sm text-slate-100">{offlineRoundResult.bot_answer}</p>
                  <p className={`mt-2 text-xs font-semibold ${offlineRoundResult.bot_correct ? "text-emerald-100" : "text-red-100"}`}>
                    {offlineRoundResult.bot_correct ? "Correct" : "Wrong"}
                  </p>
                </div>
                <div className="sm:col-span-2 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Correct answer</p>
                  <p className="mt-1 text-sm font-semibold text-emerald-100">{offlineRoundResult.correct_answer}</p>
                  <p className="mt-2 text-xs text-slate-300">{offlineCurrentQuestion.explanation}</p>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === "offline_finished" ? (
          <div className="space-y-4 rounded-xl border border-violet-300/35 bg-violet-500/12 p-4">
            <p className="text-2xl font-bold text-slate-100">
              {offlineYouScore === offlineBotScore
                ? "Practice draw"
                : offlineYouScore > offlineBotScore
                  ? "Practice victory"
                  : "Practice defeat"}
            </p>
            <p className="text-sm text-slate-200">
              Final score: {offlineYouScore} - {offlineBotScore}
            </p>
            <p className="text-xs text-slate-400">
              Practice matches are offline and do not affect ranked MMR.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openOfflineSetup}
                className="rounded-xl border border-violet-300/45 bg-violet-500/20 px-4 py-2 text-sm font-semibold text-violet-100 transition hover:bg-violet-500/30"
              >
                New practice
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowOfflineFallback(false);
                  setPhase("lobby");
                }}
                className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-sm text-slate-200 transition hover:border-violet-300/35"
              >
                Back to Arena
              </button>
            </div>
          </div>
        ) : null}

        {phase === "duel" && room?.current_question ? (
          <div
            className={`space-y-4 transform-gpu transition-all duration-200 ease-out ${
              questionEntering ? "opacity-0" : "opacity-100"
            } ${isHeroFlagRound ? "rounded-xl border border-sky-300/20 bg-slate-950/55 p-4 shadow-[inset_0_0_120px_rgba(2,6,23,0.42)]" : ""} ${
              isFocusMode ? "flex h-full min-h-0 flex-col justify-center gap-2" : ""
            }`}
          >
            <div className={`h-2 overflow-hidden rounded-full border bg-slate-900/70 ${isFlagMode ? "border-sky-300/30" : "border-violet-300/30"}`}>
              <div
                className={`h-full transition-all duration-500 ease-in-out ${
                  isFlagMode
                    ? "bg-sky-400/80 shadow-[0_0_14px_rgba(56,189,248,0.55)]"
                    : "bg-violet-400/80 shadow-[0_0_14px_rgba(167,139,250,0.55)]"
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-slate-100">
                Q {room.current_question_index}/{room.total_questions} | Difficulty {room.difficulty}
              </p>
              <div
                className={`inline-flex transform-gpu items-center gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 transition-all duration-200 ${
                  timerWarning ? "shadow-[0_0_18px_rgba(248,113,113,0.42)]" : ""
                } ${
                  timerWarning && !timerCritical ? "animate-[pulse_1.1s_ease-in-out_infinite]" : ""
                } ${timerFinalSecond ? "animate-[pulse_300ms_ease-in-out_infinite]" : ""}`}
                style={timerFinalSecond ? { animation: "heroMicroShake 180ms ease-in-out infinite" } : undefined}
              >
                <svg width="34" height="34" viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(100,116,139,0.35)" strokeWidth="3" />
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    stroke={timerStroke}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={97.4}
                    strokeDashoffset={97.4 - 97.4 * timerFraction}
                    transform="rotate(-90 18 18)"
                    style={{ transition: "stroke-dashoffset 120ms linear, stroke 120ms linear" }}
                  />
                </svg>
                <span className={`text-sm font-semibold ${timerCritical ? "text-red-100" : "text-slate-100"}`}>{secondsLeft}s</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/80 bg-slate-900/72 p-3 text-center">
              <p
                className={`text-4xl font-extrabold tracking-tight text-slate-100 transition-all duration-200 ${
                  pulseYou || pulseOpp ? "scale-[1.05]" : "scale-100"
                }`}
                style={pulseYou || pulseOpp ? { animation: "scorePop 260ms ease-out" } : undefined}
              >
                {displayYouScore} - {displayOppScore}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-300/35 bg-emerald-500/12 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100/80">You</p>
                  <p className="text-sm font-semibold text-slate-100">{room.you.pseudo}</p>
                  {room.you.answered ? (
                    <span className="mt-1 inline-flex rounded-full border border-emerald-300/45 bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-100">
                      Answer locked
                    </span>
                  ) : null}
                </div>
                <div className="rounded-lg border border-slate-700/80 bg-slate-950/65 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Opponent</p>
                  <p className="text-sm font-semibold text-slate-100">{room.opponent?.pseudo ?? "Opponent"}</p>
                  {room.opponent?.answered ? (
                    <span className="mt-1 inline-flex animate-pulse rounded-full border border-violet-300/45 bg-violet-500/20 px-2 py-0.5 text-[11px] text-violet-100">
                      Opponent answered
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div
                  className={`relative transform-gpu overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/75 p-3 transition-all duration-200 ${
                questionEntering ? "translate-y-2 opacity-0" : "translate-y-0 opacity-100"
              } ${heroFeedbackFlash === "wrong" ? "animate-[pulse_140ms_ease-out_1]" : ""}`}
            >
              {isHeroFlagRound ? <div className="pointer-events-none absolute inset-0 bg-black/35" /> : null}
              {heroFeedbackFlash === "correct" ? (
                <div className="pointer-events-none absolute inset-0 bg-emerald-400/20" />
              ) : null}
              {heroFeedbackFlash === "wrong" ? (
                <div className="pointer-events-none absolute inset-0 bg-red-400/20" />
              ) : null}
              {isFlagMode &&
              (room.current_question.flag_image_url || room.current_question.flag_emoji) ? (
                <div className="relative z-10 mb-3 flex flex-col items-center gap-3 rounded-xl border border-slate-700/70 bg-slate-950/70 p-4 sm:p-5">
                  {room.current_question.flag_image_url ? (
                    <Image
                      src={room.current_question.flag_image_url}
                      alt="Flag challenge"
                      width={960}
                      height={576}
                      unoptimized
                      className={`h-auto transform-gpu rounded-xl border border-slate-700/80 object-contain shadow-[0_18px_48px_rgba(2,132,199,0.35)] transition-all duration-200 ${
                        isFocusMode
                          ? "max-h-[24vh] w-[min(74vw,860px)]"
                          : "min-h-[190px] w-full max-w-[920px] sm:min-w-[60%] sm:w-[68%]"
                      } ${
                        timerFinalSecond ? "opacity-95" : ""
                      }`}
                      style={{
                        aspectRatio: "5 / 3",
                        animation:
                          heroFeedbackFlash === "wrong"
                            ? "heroFlagWrong 260ms ease-in-out 2"
                            : timerFinalSecond
                              ? "heroMicroShake 180ms ease-in-out infinite"
                              : "heroFlagFloat 4200ms ease-in-out infinite",
                      }}
                      loading="lazy"
                    />
                  ) : room.current_question.flag_emoji ? (
                    <div
                      className="text-7xl leading-none sm:text-8xl"
                      style={{
                        animation:
                          heroFeedbackFlash === "wrong"
                            ? "heroFlagWrong 260ms ease-in-out 2"
                            : "heroFlagFloat 4200ms ease-in-out infinite",
                      }}
                    >
                      {room.current_question.flag_emoji}
                    </div>
                  ) : null}
                  <p className="text-base font-medium text-slate-100">
                    {room.current_question.answer_mode === "mcq"
                      ? "Select the country that matches this flag."
                      : "Identify this flag by typing the country name."}
                  </p>
                </div>
              ) : null}
              <p className={`relative z-10 leading-7 text-slate-100 ${isHeroFlagRound ? "text-lg sm:text-xl font-semibold" : "text-[15px]"}`}>
                {room.current_question.question}
              </p>
            </div>

            {room.current_question.answer_mode === "mcq" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {room.current_question.options.map((option, index) => (
                  <button
                    key={`${option}-${index}`}
                    type="button"
                    disabled={room.you.answered}
                    onClick={() => setSelectedChoice(option)}
                    className={`rounded-xl border px-3 py-2 text-left text-sm transition-all duration-200 ${
                      questionEntering ? "translate-y-2 opacity-0" : "translate-y-0 opacity-100"
                    } ${
                      selectedChoice === option
                        ? "border-violet-300/55 bg-violet-500/20 text-violet-100"
                        : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-violet-300/35"
                    } ${room.you.answered ? "cursor-not-allowed opacity-75" : ""}`}
                    style={{ transitionDelay: `${index * 100}ms` }}
                  >
                    <span className="mr-2 text-xs text-slate-400">{String.fromCharCode(65 + index)}.</span>
                    {option}
                  </button>
                ))}
              </div>
            ) : (
              <textarea
                value={textAnswer}
                onChange={(event) => setTextAnswer(event.target.value.slice(0, 200))}
                maxLength={200}
                disabled={room.you.answered}
                rows={3}
                placeholder="Type your answer (max 200 chars)"
                className={`w-full resize-none rounded-xl border border-slate-700/80 bg-slate-900/75 px-4 py-2.5 text-slate-100 placeholder:text-slate-500 focus:border-violet-300/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-75 ${
                  isHeroFlagRound ? "min-h-[94px] text-xl leading-7" : "text-sm"
                }`}
              />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void submitAnswer(false)}
                disabled={
                  room.you.answered ||
                  (room.current_question.answer_mode === "mcq"
                    ? selectedChoice.trim().length === 0
                    : textAnswer.trim().length === 0)
                }
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition disabled:opacity-60 ${
                  isFlagMode
                    ? "border-sky-300/45 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                    : "border-violet-300/45 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
                }`}
              >
                Lock Answer
              </button>
              {room.you.answered ? <p className="text-xs text-slate-300">Waiting for opponent...</p> : null}
              {room.opponent?.answered ? (
                <p className="text-xs text-violet-100 animate-pulse">Opponent locked answer.</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {phase === "revealing" && room?.reveal ? (
          <div
            className={`space-y-3 transform-gpu transition-all duration-200 ease-out ${
              isFocusMode ? "flex h-full min-h-0 flex-col justify-center gap-2" : ""
            }`}
          >
            {floatingPoints && floatingPoints.kind === "correct" ? (
              <div
                key={floatingPoints.id}
                className="pointer-events-none fixed left-1/2 top-[24%] z-[60] -translate-x-1/2 text-3xl font-extrabold text-emerald-300"
                style={{ animation: "pointsFloat 900ms ease-out 1" }}
              >
                {`+${floatingPoints.points}`}
              </div>
            ) : null}

            <div className={`h-2 overflow-hidden rounded-full border bg-slate-900/70 ${isFlagMode ? "border-sky-300/30" : "border-violet-300/30"}`}>
              <div
                className={`h-full transition-all duration-500 ease-in-out ${
                  isFlagMode
                    ? "bg-sky-400/80 shadow-[0_0_14px_rgba(56,189,248,0.55)]"
                    : "bg-violet-400/80 shadow-[0_0_14px_rgba(167,139,250,0.55)]"
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-slate-100">
                Q {room.reveal.round_index}/{room.total_questions} | Difficulty {room.difficulty}
              </p>
              <div className="flex items-center gap-2">
                <span className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-2 py-1 text-xs text-slate-200">
                  {evaluationSecondsLeft}s
                </span>
                <button
                  type="button"
                  onClick={() => void advance()}
                  disabled={room.reveal.evaluation.ready_you || room.reveal.evaluation.both_ready}
                  className="rounded-lg border border-violet-300/45 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {room.reveal.evaluation.ready_you ? "Waiting for opponent..." : "Next"}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/80 bg-slate-900/72 p-3 text-center">
              <p className="text-4xl font-extrabold tracking-tight text-slate-100">
                {displayYouScore} - {displayOppScore}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-300/35 bg-emerald-500/12 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100/80">You</p>
                  <p className="text-sm font-semibold text-slate-100">{room.you.pseudo}</p>
                </div>
                <div className="rounded-lg border border-slate-700/80 bg-slate-950/65 px-3 py-2 text-left">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Opponent</p>
                  <p className="text-sm font-semibold text-slate-100">{room.opponent?.pseudo ?? "Opponent"}</p>
                </div>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/75 p-3">
              {isFlagMode && (room.current_question?.flag_image_url || room.current_question?.flag_emoji) ? (
                <div className="mb-3 flex flex-col items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-950/70 p-3">
                  {room.current_question?.flag_image_url ? (
                    <Image
                      src={room.current_question.flag_image_url}
                      alt="Flag challenge"
                      width={960}
                      height={576}
                      unoptimized
                      className="h-auto max-h-[22vh] w-[min(72vw,820px)] transform-gpu rounded-xl border border-slate-700/80 object-contain shadow-[0_18px_48px_rgba(2,132,199,0.35)]"
                      style={{ aspectRatio: "5 / 3" }}
                      loading="lazy"
                    />
                  ) : room.current_question?.flag_emoji ? (
                    <div className="text-7xl leading-none sm:text-8xl">{room.current_question.flag_emoji}</div>
                  ) : null}
                </div>
              ) : null}
              <p className="text-lg font-semibold leading-7 text-slate-100">{room.reveal.question}</p>
            </div>

            <div className="grid min-h-0 gap-3 lg:grid-cols-[1.1fr_1fr]">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  {
                    label: p1Label,
                    value: room.you_role === "player_one" ? room.reveal.you : room.reveal.opponent,
                  },
                  {
                    label: p2Label,
                    value: room.you_role === "player_two" ? room.reveal.you : room.reveal.opponent,
                  },
                ].map((entry) => (
                  <div key={entry.label} className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">{entry.label}</p>
                    <p className="mt-1 text-sm text-slate-200">{entry.value.answer || (entry.value.timed_out ? "Time's up." : "-")}</p>
                    <p className="mt-2 text-xs text-slate-400">Response time: {formatResponseTime(entry.value.response_time_ms)}</p>
                    <span className={`mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${verdictClass(entry.value.verdict)}`}>
                      <span>{verdictMarker(entry.value.verdict)}</span>
                      <span>{verdictLabel(entry.value.verdict)} (+{entry.value.points})</span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
                <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Round Evaluation</p>
                <p className="mt-1 text-sm font-semibold text-violet-100">
                  Round {room.reveal.round_index} - {room.reveal.banner}
                </p>
                <p className="mt-3 text-xs uppercase tracking-[0.12em] text-slate-400">Correct answer</p>
                <p className="mt-1 text-sm font-semibold text-emerald-100">{room.reveal.correct_answer}</p>
                <p className="mt-3 text-xs uppercase tracking-[0.12em] text-slate-400">Explanation</p>
                <p className="mt-1 text-sm text-slate-200">{room.reveal.explanation || "No explanation available."}</p>
                <p className="mt-3 text-sm text-slate-200">{winnerLabel(room.reveal.round_result.winner)}</p>
              </div>
            </div>
          </div>
        ) : null}

        {phase === "finished" && room ? (
          <div className="space-y-4">
            <div
              className={`rounded-xl border border-violet-300/35 bg-violet-500/12 p-6 text-center transition-all duration-500 ${
                victoryFlash ? "scale-[1.02] shadow-[0_0_28px_rgba(139,92,246,0.45)]" : ""
              }`}
            >
              <p className="text-4xl font-extrabold tracking-tight text-slate-100">
                {resultBadge(room.summary?.winner ?? null).label}
              </p>
              <p className="mt-2 text-2xl font-semibold text-slate-100">{room.you.score} - {room.opponent?.score ?? 0}</p>
              <span className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] ${resultBadge(room.summary?.winner ?? null).className}`}>{resultBadge(room.summary?.winner ?? null).label}</span>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all duration-700 ${
                    isFlagMode ? "bg-sky-400/90" : "bg-violet-400/90"
                  }`}
                  style={{ width: `${profile?.division_progress ?? 0}%` }}
                />
              </div>
              <div className="mt-4 grid gap-2 text-left sm:grid-cols-3">
                <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Points gained</p>
                  <p className={`text-sm font-semibold ${resultGain >= 0 ? "text-emerald-100" : "text-red-100"}`}>
                    {resultGain >= 0 ? `+${resultGain}` : resultGain}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Win streak</p>
                  <p className="text-sm font-semibold text-slate-100">{profile?.win_streak ?? profile?.current_streak ?? 0}</p>
                </div>
                <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Accuracy</p>
                  <p className="text-sm font-semibold text-slate-100">
                    {typeof room.summary?.accuracy_you === "number" ? `${room.summary.accuracy_you.toFixed(1)}%` : "-"}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setRoom(null); setPhase("lobby"); }} className="rounded-xl border border-violet-300/45 bg-violet-500/20 px-4 py-2 text-sm font-semibold text-violet-100 shadow-[0_0_18px_rgba(139,92,246,0.35)] transition hover:bg-violet-500/30">Rematch</button>
              <button type="button" onClick={onBack} className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-sm text-slate-200 transition hover:border-violet-300/35">Exit</button>
              <button type="button" onClick={() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-sm text-slate-200 transition hover:border-violet-300/35">Review again</button>
            </div>

            <div ref={reviewRef} className="space-y-3 rounded-xl border border-violet-300/25 bg-slate-900/60 p-4">
              <p className="text-sm font-semibold text-slate-100">Match review</p>
              <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-1">
                {room.history.length === 0 ? <p className="text-sm text-slate-400">No round history available.</p> : room.history.map((round) => (
                  <div key={`round-${round.round_index}`} className="rounded-xl border border-slate-700/80 bg-slate-950/70 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Round {round.round_index}</p>
                    <p className="mt-1 text-sm font-semibold text-slate-100">{round.topic}</p>
                    {round.subtopic ? <p className="text-xs text-slate-500">Subtopic: {round.subtopic}</p> : null}
                    <p className="mt-2 text-sm text-slate-100">{round.question}</p>
                    <p className="mt-2 text-xs uppercase tracking-[0.12em] text-slate-400">Correct answer</p>
                    <p className="text-sm font-semibold text-emerald-100">{round.correct_answer}</p>
                    <p className="mt-2 text-xs uppercase tracking-[0.12em] text-slate-400">Explanation</p>
                    <p className="text-sm text-slate-200">{round.explanation || "No explanation available."}</p>
                    <p className="mt-2 text-xs text-slate-300">{winnerLabel(round.round_result.winner)}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {[
                        {
                          label: p1Label,
                          value: room.you_role === "player_one" ? round.you : round.opponent,
                        },
                        {
                          label: p2Label,
                          value: room.you_role === "player_two" ? round.you : round.opponent,
                        },
                      ].map((entry) => (
                        <div key={entry.label} className="rounded-lg border border-slate-700/80 bg-slate-900/75 p-2">
                          <p className="text-xs text-slate-400">{entry.label}</p>
                          <p className="mt-1 text-sm text-slate-100">{entry.value.answer || (entry.value.timed_out ? "Time's up." : "-")}</p>
                          <p className="mt-1 text-xs text-slate-400">Time: {formatResponseTime(entry.value.response_time_ms)}</p>
                          <span className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${verdictClass(entry.value.verdict)}`}>
                            <span>{verdictMarker(entry.value.verdict)}</span>
                            <span>{verdictLabel(entry.value.verdict)}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {!isFocusMode ? (
        <div className="rounded-2xl border border-slate-700/80 bg-slate-950/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Leaderboard</p>
              <p className="text-sm font-semibold text-slate-100">
                {selectedGameMode === "flag" ? "Flag Duel rankings" : "Quiz Duel rankings"}
              </p>
              {leaderboard?.visibility === "beta" ? (
                <p className="mt-1 text-xs text-amber-200">
                  Beta ranking: full tiers unlock at 20 active ranked players.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(["today", "7d", "30d", "all"] as const).map((period) => (
                <button
                  key={`leaderboard-period-${period}`}
                  type="button"
                  onClick={() => setLeaderboardPeriod(period)}
                  className={`rounded-lg border px-2 py-1 text-xs transition ${
                    leaderboardPeriod === period
                      ? "border-violet-300/55 bg-violet-500/20 text-violet-100"
                      : "border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500/80"
                  }`}
                >
                  {period === "today" ? "Today" : period === "7d" ? "7 days" : period === "30d" ? "30 days" : "All"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-slate-700/70">
            {loadingLeaderboard ? (
              <p className="px-3 py-3 text-sm text-slate-400">Loading leaderboard...</p>
            ) : !leaderboard || leaderboard.entries.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-400">No ranked activity yet.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                {leaderboard.entries.map((entry) => (
                  <div
                    key={`leaderboard-entry-${entry.user_id}-${entry.position}`}
                    className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 border-b border-slate-800/80 bg-slate-900/60 px-3 py-2 last:border-b-0"
                  >
                    <span className="text-xs font-semibold text-slate-300">#{entry.position}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-100">
                        {entry.rank_icon ? `${entry.rank_icon} ` : ""}
                        {entry.pseudo}
                      </p>
                      <p className="text-xs text-slate-400">
                        {entry.wins}W {entry.losses}L {entry.draws}D | {entry.win_rate.toFixed(1)}%
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-slate-100">{entry.mmr}</span>
                    <span className="text-xs text-slate-400">
                      {entry.rank_tier ? entry.rank_tier : "Beta"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {showPseudoModal ? (
        <div className="fixed inset-0 z-[10080] flex items-center justify-center bg-slate-950/75 px-4">
          <div className="w-full max-w-md rounded-2xl border border-violet-300/35 bg-slate-950 p-5">
            <p className="text-sm font-semibold text-slate-100">Choose your Arena pseudo</p>
            <input value={pseudoInput} onChange={(event) => setPseudoInput(event.target.value)} maxLength={24} placeholder="Your pseudo" className={`mt-4 w-full rounded-xl border bg-slate-900/75 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none ${pseudoValid ? "border-emerald-300/45 shadow-[0_0_0_1px_rgba(16,185,129,0.25)]" : "border-slate-700/80"}`} />
            <button type="button" onClick={() => void savePseudo()} disabled={!pseudoValid || savingPseudo} className="mt-4 w-full rounded-xl border border-violet-300/45 bg-violet-500/20 px-4 py-2 text-sm font-semibold text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-60">{savingPseudo ? "Saving..." : "Continue"}</button>
          </div>
        </div>
      ) : null}
      <style jsx global>{`
        @keyframes heroFlagFloat {
          0% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, -8px, 0); }
          100% { transform: translate3d(0, 0, 0); }
        }
        @keyframes heroFlagWrong {
          0%, 100% { transform: translate3d(0, 0, 0); }
          20% { transform: translate3d(-6px, 0, 0); }
          40% { transform: translate3d(5px, 0, 0); }
          60% { transform: translate3d(-4px, 0, 0); }
          80% { transform: translate3d(3px, 0, 0); }
        }
        @keyframes heroMicroShake {
          0%, 100% { transform: translate3d(0, 0, 0); }
          25% { transform: translate3d(-1.2px, 0, 0); }
          75% { transform: translate3d(1.2px, 0, 0); }
        }
        @keyframes heroScreenPulse {
          0% { opacity: 0; }
          50% { opacity: 0.22; }
          100% { opacity: 0; }
        }
        @keyframes scorePop {
          0% { transform: scale(1); }
          40% { transform: scale(1.08); }
          100% { transform: scale(1); }
        }
        @keyframes pointsFloat {
          0% { opacity: 0; transform: translate3d(-50%, 8px, 0) scale(0.9); }
          20% { opacity: 1; }
          100% { opacity: 0; transform: translate3d(-50%, -28px, 0) scale(1.05); }
        }
      `}</style>
    </div>
  );
}

