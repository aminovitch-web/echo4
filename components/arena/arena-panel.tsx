"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Verdict = "correct" | "partial" | "wrong";
type ResultBadge = "dominated_echo" | "balanced_match" | "echo_crushed_you";
type SessionStatus = "config" | "starting" | "active" | "completed";
type AnswerMode = "mcq" | "text";
type ArenaDifficultyTier = "warmup" | "competitive" | "advanced" | "brutal";
type RoundState = "question_active" | "evaluating" | "result_display" | "transitioning" | "finished";

type ArenaQuestion = {
  question: string;
  options: string[];
  answer_mode: AnswerMode;
  difficulty: number;
  flag_emoji?: string;
  flag_iso2?: string;
  flag_image_url?: string;
};

type ArenaRound = {
  index: number;
  question: string;
  user_answer: string;
  verdict_user: Verdict;
  verdict_echo: Verdict;
  points_user: number;
  points_echo: number;
  echo_answer: string;
  timed_out: boolean;
  answered_at: string;
};

type ArenaResolution = {
  index: number;
  userAnswer: string;
  timedOut: boolean;
  verdictUser: Verdict;
  verdictEcho: Verdict;
  pointsUser: number;
  pointsEcho: number;
  explanation: string;
  echoAnswer: string;
  echoTaunt: string;
  scoreUser: number;
  scoreEcho: number;
  nextDifficulty: number;
  difficultyIncreased: boolean;
};

type ArenaSession = {
  id: string;
  topic: string;
  match_type: "quiz" | "flag";
  difficulty_start: number;
  difficulty_tier?: ArenaDifficultyTier;
  difficulty_max: number;
  total_questions: number;
  score_user: number;
  score_echo: number;
  accuracy: number;
  avg_time_ms: number;
  status: SessionStatus;
  current_question_index: number;
  timer_seconds: 15 | 30 | 45;
  rounds: ArenaRound[];
  question: ArenaQuestion | null;
  suggested_topics: string[];
  result_badge: ResultBadge;
};

type Props = {
  conversationId: string;
  onBackToChat: () => void;
  onFocusModeChange?: (active: boolean) => void;
  onArenaUpdated?: () => void;
  arenaLocked?: boolean;
  upgradeUrl?: string;
};

const COUNT_OPTIONS: Array<5 | 10 | 15> = [5, 10, 15];
const TIMER_OPTIONS: Array<{ label: string; seconds: 15 | 30 | 45 }> = [
  { label: "Slow - 45s", seconds: 45 },
  { label: "Standard - 30s", seconds: 30 },
  { label: "Brutal - 15s", seconds: 15 },
];
const DIFFICULTY_TIERS: Array<{ tier: ArenaDifficultyTier; label: string; level: number; desc: string }> = [
  { tier: "warmup", label: "Warm-up", level: 2, desc: "Fast confidence booster." },
  { tier: "competitive", label: "Competitive", level: 5, desc: "Balanced duel pace." },
  { tier: "advanced", label: "Advanced", level: 7, desc: "Sharper precision required." },
  { tier: "brutal", label: "Brutal", level: 9, desc: "High pressure and high variance." },
];
const INTRO_LINES = ["Initializing Echo Arena...", "Setting difficulty...", "Echo is entering the arena..."];
const FINAL_SUMMARY_DELAY_MS = 750;
const ROUND_EVALUATION_DELAY_MS = 500;
const ROUND_EXPLANATION_DELAY_MS = 350;
const ROUND_TAUNT_DELAY_MS = 400;
const ROUND_NEXT_DELAY_MS = 1200;
const ROUND_TRANSITION_OUT_MS = 350;

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const tierFromDifficulty = (difficulty: number): ArenaDifficultyTier => {
  if (difficulty <= 3) return "warmup";
  if (difficulty <= 6) return "competitive";
  if (difficulty <= 8) return "advanced";
  return "brutal";
};

const verdictLabel = (value: Verdict) =>
  value === "correct" ? "Correct" : value === "partial" ? "Partial" : "Wrong";

const badgeLabel = (value: ResultBadge) =>
  value === "dominated_echo" ? "Dominated Echo" : value === "echo_crushed_you" ? "Echo Crushed You" : "Balanced Match";

const timerToneClass = (seconds: number) => {
  if (seconds <= 5) return "border-red-300/55 bg-red-500/20 text-red-100 animate-pulse";
  if (seconds <= 10) return "border-amber-300/45 bg-amber-500/20 text-amber-100";
  return "border-emerald-300/45 bg-emerald-500/20 text-emerald-100";
};

const randomTopic = (topics: string[]) => topics[Math.floor(Math.random() * topics.length)] ?? "General Knowledge";

export default function ArenaPanel({
  conversationId,
  onBackToChat,
  onFocusModeChange,
  onArenaUpdated,
  arenaLocked = false,
  upgradeUrl = "/chat?open_subscriptions=1",
}: Props) {
  const [session, setSession] = useState<ArenaSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [welcomeText, setWelcomeText] = useState("");
  const [topicInput, setTopicInput] = useState("");
  const [pickedTopic, setPickedTopic] = useState("");
  const [difficultyTier, setDifficultyTier] = useState<ArenaDifficultyTier>("competitive");
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [timerSeconds, setTimerSeconds] = useState<15 | 30 | 45>(30);

  const [configFadingOut, setConfigFadingOut] = useState(false);
  const [starting, setStarting] = useState(false);
  const [introLine, setIntroLine] = useState(INTRO_LINES[0]);

  const [roundState, setRoundState] = useState<RoundState>("question_active");
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [choice, setChoice] = useState("");
  const [textAnswer, setTextAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [resolution, setResolution] = useState<ArenaResolution | null>(null);
  const [resultStage, setResultStage] = useState<"hidden" | "verdict" | "explanation" | "taunt">(
    "hidden"
  );
  const [questionEntering, setQuestionEntering] = useState(false);
  const [progressGlow, setProgressGlow] = useState(false);
  const [summaryBadgeVisible, setSummaryBadgeVisible] = useState(false);

  const [scoreUser, setScoreUser] = useState(0);
  const [scoreEcho, setScoreEcho] = useState(0);
  const [scoreUserGlow, setScoreUserGlow] = useState(false);
  const [scoreEchoGlow, setScoreEchoGlow] = useState(false);
  const [scoreUserImpact, setScoreUserImpact] = useState(false);
  const [scoreEchoImpact, setScoreEchoImpact] = useState(false);

  const questionStartRef = useRef(0);
  const timeoutSubmitRef = useRef(false);
  const introAnimationRef = useRef<number | null>(null);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    if (!data.session?.access_token) throw new Error("Unauthorized. Please log in again.");

    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${data.session.access_token}`);
    if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    const res = await fetch(url, { ...init, headers });
    const payload = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Arena request failed.");
    return payload;
  }, []);

  const animateScore = useCallback((target: "user" | "echo", from: number, to: number) => {
    const setValue = target === "user" ? setScoreUser : setScoreEcho;
    const setGlow = target === "user" ? setScoreUserGlow : setScoreEchoGlow;
    const setImpact = target === "user" ? setScoreUserImpact : setScoreEchoImpact;
    setValue(from);
    if (from === to) return;
    setGlow(true);
    setImpact(true);
    window.setTimeout(() => setImpact(false), 150);
    let current = from;
    const step = from < to ? 1 : -1;
    const id = window.setInterval(() => {
      current += step;
      setValue(current);
      if (current === to) {
        window.clearInterval(id);
        window.setTimeout(() => setGlow(false), 280);
      }
    }, 85);
  }, []);

  const hydrate = useCallback((nextSession: ArenaSession) => {
    setSession(nextSession);
    setDifficultyTier(nextSession.difficulty_tier ?? tierFromDifficulty(nextSession.difficulty_start ?? 5));
    setQuestionCount(nextSession.total_questions === 5 || nextSession.total_questions === 15 ? nextSession.total_questions : 10);
    setTimerSeconds(nextSession.timer_seconds === 15 || nextSession.timer_seconds === 45 ? nextSession.timer_seconds : 30);
    setPickedTopic(nextSession.topic ?? "");
    setScoreUser(nextSession.score_user ?? 0);
    setScoreEcho(nextSession.score_echo ?? 0);
    if (nextSession.status === "completed") {
      setRoundState("finished");
      setSummaryBadgeVisible(false);
      window.setTimeout(() => setSummaryBadgeVisible(true), 20);
    } else if (nextSession.status === "active" && nextSession.question) {
      setRoundState("question_active");
    }
  }, []);

  const triggerQuestionEnter = useCallback(() => {
    setQuestionEntering(true);
    window.setTimeout(() => setQuestionEntering(false), 16);
    setProgressGlow(true);
    window.setTimeout(() => setProgressGlow(false), 480);
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await authedFetch(`/api/arena/session?conversation_id=${encodeURIComponent(conversationId)}`);
      const nextSession = payload.session as ArenaSession | undefined;
      if (!nextSession?.id) throw new Error("Arena session payload is invalid.");
      hydrate(nextSession);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load Arena session.");
    } finally {
      setLoading(false);
    }
  }, [authedFetch, conversationId, hydrate]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const fullText = "Welcome to Echo Arena. Choose your battlefield.";
    setWelcomeText("");
    let pointer = 0;
    const id = window.setInterval(() => {
      pointer += 1;
      setWelcomeText(fullText.slice(0, pointer));
      if (pointer >= fullText.length) window.clearInterval(id);
    }, 18);
    return () => window.clearInterval(id);
  }, [conversationId]);

  const submitAnswer = useCallback(async (timedOut = false) => {
    if (!session?.id || !session.question || submitting || roundState !== "question_active") return;

    const answer = timedOut ? "" : session.question.answer_mode === "mcq" ? choice : textAnswer.trim();
    if (!timedOut && answer.length === 0) {
      setError(session.question.answer_mode === "mcq" ? "Select one option before submitting." : "Enter an answer before submitting.");
      return;
    }

    setSubmitting(true);
    setError("");
    setRoundState("evaluating");
    setResultStage("hidden");

    try {
      const elapsed = Math.max(0, Date.now() - questionStartRef.current);
      const payload = await authedFetch("/api/arena/session/answer", {
        method: "POST",
        body: JSON.stringify({
          session_id: session.id,
          answer,
          timed_out: timedOut,
          response_time_ms: timedOut ? session.timer_seconds * 1000 : elapsed,
        }),
      });

      const nextSession = payload.session as ArenaSession | undefined;
      const nextResolution = payload.result as ArenaResolution | undefined;
      if (!nextSession?.id || !nextResolution) throw new Error("Invalid Arena answer response.");

      setResolution(nextResolution);
      onArenaUpdated?.();
      await sleep(ROUND_EVALUATION_DELAY_MS);
      setRoundState("result_display");
      setResultStage("verdict");
      animateScore("user", session.score_user ?? 0, nextResolution.scoreUser);
      animateScore("echo", session.score_echo ?? 0, nextResolution.scoreEcho);
      await sleep(ROUND_EXPLANATION_DELAY_MS);
      setResultStage("explanation");
      await sleep(ROUND_TAUNT_DELAY_MS);
      setResultStage("taunt");

      if (payload.completed === true || nextSession.status === "completed") {
        await sleep(ROUND_NEXT_DELAY_MS);
        await sleep(FINAL_SUMMARY_DELAY_MS);
        setSession(nextSession);
        setRoundState("finished");
        setResultStage("hidden");
        setSummaryBadgeVisible(false);
        window.setTimeout(() => setSummaryBadgeVisible(true), 20);
      } else {
        await sleep(ROUND_NEXT_DELAY_MS);
        setRoundState("transitioning");
        await sleep(ROUND_TRANSITION_OUT_MS);
        setSession(nextSession);
        setResolution(null);
        setResultStage("hidden");
        setChoice("");
        setTextAnswer("");
        triggerQuestionEnter();
        setRoundState("question_active");
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Failed to submit answer.");
      setRoundState("question_active");
      setResultStage("hidden");
    } finally {
      setSubmitting(false);
    }
  }, [animateScore, authedFetch, choice, onArenaUpdated, roundState, session, submitting, textAnswer, triggerQuestionEnter]);

  useEffect(() => {
    if (session?.status !== "active" || !session.question || roundState !== "question_active") return;
    timeoutSubmitRef.current = false;
    questionStartRef.current = Date.now();
    setSecondsLeft(session.timer_seconds);
  }, [roundState, session?.current_question_index, session?.id, session?.question, session?.status, session?.timer_seconds]);

  useEffect(() => {
    if (session?.status !== "active" || !session.question || roundState !== "question_active") return;

    const tick = () => {
      const elapsed = Date.now() - questionStartRef.current;
      const remaining = Math.max(0, Math.ceil((session.timer_seconds * 1000 - elapsed) / 1000));
      setSecondsLeft((prev) => (prev === remaining ? prev : remaining));
      if (remaining <= 0 && !timeoutSubmitRef.current) {
        timeoutSubmitRef.current = true;
        void submitAnswer(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [roundState, session?.question, session?.status, session?.timer_seconds, submitAnswer]);

  const startDuel = useCallback(async (overrideTopic?: string) => {
    if (!session?.id || starting) return;

    setError("");
    setResolution(null);
    setConfigFadingOut(true);
    await sleep(250);
    setStarting(true);

    setIntroLine(INTRO_LINES[0]);
    let idx = 0;
    introAnimationRef.current = window.setInterval(() => {
      idx = (idx + 1) % INTRO_LINES.length;
      setIntroLine(INTRO_LINES[idx]);
    }, 650);

    try {
      const topic = overrideTopic?.trim() || topicInput.trim() || pickedTopic.trim() || randomTopic(session.suggested_topics ?? []);
      const payload = await authedFetch("/api/arena/session/start", {
        method: "POST",
        body: JSON.stringify({
          session_id: session.id,
          topic,
          difficulty_tier: difficultyTier,
          total_questions: questionCount,
          timer_seconds: timerSeconds,
        }),
      });
      const nextSession = payload.session as ArenaSession | undefined;
      if (!nextSession?.id) throw new Error("Failed to initialize Arena duel.");
      setPickedTopic(topic);
      setTopicInput("");
      hydrate(nextSession);
      triggerQuestionEnter();
      onArenaUpdated?.();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : "Failed to start duel.");
    } finally {
      if (introAnimationRef.current !== null) window.clearInterval(introAnimationRef.current);
      introAnimationRef.current = null;
      setStarting(false);
      setConfigFadingOut(false);
    }
  }, [authedFetch, difficultyTier, hydrate, onArenaUpdated, pickedTopic, questionCount, session, starting, timerSeconds, topicInput, triggerQuestionEnter]);

  const resetSession = useCallback(async () => {
    if (!session?.id || resetting) return;
    setResetting(true);
    setError("");
    setResolution(null);
    try {
      const payload = await authedFetch("/api/arena/session/reset", {
        method: "POST",
        body: JSON.stringify({ session_id: session.id }),
      });
      const nextSession = payload.session as ArenaSession | undefined;
      if (!nextSession?.id) throw new Error("Failed to reset Arena session.");
      hydrate(nextSession);
      setTopicInput("");
      setPickedTopic("");
      setChoice("");
      setTextAnswer("");
      onArenaUpdated?.();
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Failed to reset Arena session.");
    } finally {
      setResetting(false);
    }
  }, [authedFetch, hydrate, onArenaUpdated, resetting, session?.id]);

  const leaveSession = useCallback(async () => {
    if (!session?.id || leaving) return;
    setLeaving(true);
    setError("");
    try {
      await resetSession();
    } finally {
      setLeaving(false);
    }
  }, [leaving, resetSession, session?.id]);

  useEffect(() => {
    return () => {
      if (introAnimationRef.current !== null) window.clearInterval(introAnimationRef.current);
    };
  }, []);

  const activeQuestion = session?.question ?? null;
  const isConfig = session?.status === "config" || session?.status === "starting";
  const isActive = session?.status === "active" && Boolean(activeQuestion);
  const isCompleted = session?.status === "completed" || roundState === "finished";
  const isSoloFocusMode =
    session?.status === "active" &&
    (roundState === "question_active" ||
      roundState === "evaluating" ||
      roundState === "result_display" ||
      roundState === "transitioning");

  useEffect(() => {
    onFocusModeChange?.(Boolean(isSoloFocusMode));
    return () => {
      onFocusModeChange?.(false);
    };
  }, [isSoloFocusMode, onFocusModeChange]);

  const canSubmit = Boolean(activeQuestion) && !submitting && (activeQuestion?.answer_mode === "mcq" ? choice.trim().length > 0 : textAnswer.trim().length > 0);

  const timerClass = useMemo(() => timerToneClass(secondsLeft), [secondsLeft]);
  const tier = session?.difficulty_tier ?? tierFromDifficulty(session?.difficulty_start ?? 5);
  const progressPercent = session
    ? Math.max(
        0,
        Math.min(
          100,
          (Math.max(session.current_question_index, isCompleted ? session.total_questions : 0) /
            Math.max(session.total_questions, 1)) *
            100
        )
      )
    : 0;
  const showVerdictStage = resultStage === "verdict" || resultStage === "explanation" || resultStage === "taunt";
  const showExplanationStage = resultStage === "explanation" || resultStage === "taunt";
  const showTauntStage = resultStage === "taunt";

  if (loading) {
    return <div className="mx-auto w-full max-w-[980px] rounded-2xl border border-emerald-300/25 bg-slate-950/70 p-6 text-sm text-slate-200">Loading Echo Arena...</div>;
  }

  if (!session) {
    return <div className="mx-auto w-full max-w-[980px] rounded-2xl border border-red-300/35 bg-red-500/10 p-6 text-sm text-red-100">{error || "Arena session is unavailable."}</div>;
  }

  return (
    <div
      className={`mx-auto w-full ${
        isSoloFocusMode
          ? "flex h-full max-w-[min(1220px,100%)] flex-col gap-2"
          : "max-w-[980px] space-y-4"
      }`}
    >
      {error ? <p className="rounded-xl border border-red-300/35 bg-red-500/10 px-3 py-2 text-sm text-red-100">{error}</p> : null}

      {isSoloFocusMode && session ? (
        <div className="rounded-2xl border border-emerald-300/25 bg-slate-950/78 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-emerald-300/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-100">
                {session.match_type === "flag" ? "Flag Duel" : "Echo Duel"}
              </span>
              <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                Q {session.current_question_index}/{session.total_questions}
              </span>
              <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                Difficulty {DIFFICULTY_TIERS.find((d) => d.tier === tier)?.label ?? "Competitive"}
              </span>
              <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200">
                Topic: {session.topic || "Random"}
              </span>
            </div>
            <span className="rounded-full border border-slate-700/80 bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
              🤖 Echo
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-300/25 bg-slate-950/70 p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Games</p>
          <p className="mt-2 text-lg font-semibold text-slate-100">
            {isConfig || starting ? "🎮 " : ""}
            {isConfig || starting ? welcomeText || "Welcome." : "Echo Arena"}
          </p>
        </div>
      )}

      {(isConfig || starting) && (
        <div className="relative min-h-[390px] overflow-hidden rounded-2xl border border-emerald-300/25 bg-slate-950/75">
          <div className={`space-y-5 p-5 transition-all duration-250 ${configFadingOut || starting ? "pointer-events-none translate-y-1 opacity-0" : "translate-y-0 opacity-100"}`}>
            <section className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Section A - Topic</p>
              <div className="flex flex-wrap gap-2">
                {(session.suggested_topics ?? []).slice(0, 5).map((topic) => (
                  <button key={topic} type="button" disabled={starting} onClick={() => setPickedTopic(topic)} className={`rounded-xl border px-3 py-1.5 text-sm transition ${pickedTopic === topic ? "border-emerald-300/50 bg-emerald-500/20 text-emerald-100" : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-300/35"}`}>{topic}</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={starting} onClick={() => setPickedTopic(randomTopic(session.suggested_topics ?? []))} className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-sm text-slate-200 transition hover:border-emerald-300/35">🎲 Generate Random Topic</button>
                <input value={topicInput} disabled={starting} onChange={(event) => setTopicInput(event.target.value.slice(0, 120))} placeholder="Or enter your own topic..." className="min-w-[240px] flex-1 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-300/50 focus:outline-none" />
              </div>
            </section>

            <section className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Section B - Difficulty</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {DIFFICULTY_TIERS.map((entry) => {
                  const selected = difficultyTier === entry.tier;
                  return (
                    <div key={entry.tier} role="button" tabIndex={0} onClick={() => setDifficultyTier(entry.tier)} onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setDifficultyTier(entry.tier);
                      }
                    }} className={`cursor-pointer rounded-xl border p-3 transition-all duration-200 ${selected ? "border-emerald-300/55 bg-emerald-500/15 text-emerald-100 shadow-[0_0_24px_rgba(16,185,129,0.22)]" : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-300/35"}`}>
                      <p className="text-sm font-semibold">{entry.label}</p>
                      <p className="mt-1 text-xs text-slate-300">Difficulty {entry.level}</p>
                      <p className="mt-2 text-xs text-slate-400">{entry.desc}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Section C - Number of Questions</p>
              <div className="flex flex-wrap gap-2">
                {COUNT_OPTIONS.map((count) => (
                  <button key={count} type="button" disabled={starting} onClick={() => setQuestionCount(count)} className={`rounded-xl border px-3 py-1.5 text-sm transition ${questionCount === count ? "border-emerald-300/50 bg-emerald-500/20 text-emerald-100" : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-300/35"}`}>{count}</button>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Section D - Timer Speed (Always Active)</p>
              <div className="flex flex-wrap gap-2">
                {TIMER_OPTIONS.map((timer) => (
                  <button key={timer.seconds} type="button" disabled={starting} onClick={() => setTimerSeconds(timer.seconds)} className={`rounded-xl border px-3 py-1.5 text-sm transition ${timerSeconds === timer.seconds ? "border-emerald-300/50 bg-emerald-500/20 text-emerald-100" : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-300/35"}`}>{timer.label}</button>
                ))}
              </div>
            </section>

            {arenaLocked ? (
              <div className="rounded-xl border border-amber-300/45 bg-amber-500/10 p-3">
                <p className="text-sm font-semibold text-amber-100">Unlock Unlimited Arena Battles</p>
                <p className="mt-1 text-xs text-slate-200">
                  Free users can play 1 Arena match. Upgrade to Regular for unlimited competitive play.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = upgradeUrl;
                  }}
                  className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  Upgrade now
                </button>
              </div>
            ) : null}

            <button type="button" disabled={starting || arenaLocked} onClick={() => { void startDuel(); }} className="inline-flex items-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-60">🚀 Start the Duel</button>
          </div>

          {starting ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-950/95 transition-opacity duration-300">
              <div className="h-12 w-12 animate-spin rounded-full border-2 border-slate-700 border-t-emerald-300" />
              <p className="text-sm font-semibold text-emerald-100">Initializing Echo Arena...</p>
              <p className="text-xs text-slate-300">{introLine}</p>
            </div>
          ) : null}
        </div>
      )}

      {isActive && activeQuestion ? (
        <div
          className={`rounded-2xl border border-emerald-300/25 bg-slate-950/78 transition-all duration-300 ${
            isSoloFocusMode ? "flex h-full min-h-0 flex-col justify-center gap-2 p-3" : "space-y-4 p-5"
          } ${roundState === "transitioning" || questionEntering ? "translate-y-2 opacity-0" : "translate-y-0 opacity-100"}`}
        >
          <div className="mb-1 flex justify-end">
            <button
              type="button"
              onClick={() => {
                void leaveSession();
              }}
              disabled={leaving || submitting}
              className={`rounded-xl border border-red-300/45 bg-red-500/15 text-red-100 transition hover:bg-red-500/25 disabled:opacity-60 ${
                isSoloFocusMode ? "h-8 w-8 text-base font-bold leading-none" : "px-3 py-1.5 text-xs font-semibold"
              }`}
              title="Leave session"
            >
              {leaving ? "…" : isSoloFocusMode ? "×" : "Leave session"}
            </button>
          </div>

          <div className="h-2 overflow-hidden rounded-full border border-emerald-300/25 bg-slate-900/70">
            <div
              className={`h-full bg-emerald-400/85 transition-all duration-600 ease-in-out ${
                progressGlow ? "shadow-[0_0_14px_rgba(16,185,129,0.55)]" : ""
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-semibold text-slate-100">Echo Arena | Q {session.current_question_index}/{session.total_questions} | Difficulty: {DIFFICULTY_TIERS.find((d) => d.tier === tier)?.label ?? "Competitive"}</p>
            <span className={`inline-flex items-center rounded-xl border px-3 py-1.5 text-sm font-semibold ${timerClass}`}>⏱ {secondsLeft}s</span>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className={`rounded-xl border px-3 py-2 text-sm transition-all duration-300 ${scoreEchoGlow ? "border-red-300/70 bg-red-500/25 text-red-100 shadow-[0_0_22px_rgba(248,113,113,0.35)]" : "border-slate-700/80 bg-slate-900/70 text-slate-200"} ${scoreEchoImpact ? "translate-x-[1px] scale-[1.05]" : "translate-x-0 scale-100"}`}>🤖 Echo: <span className="font-semibold text-slate-100">{scoreEcho}</span></div>
            <div className={`rounded-xl border px-3 py-2 text-sm transition-all duration-300 ${scoreUserGlow ? "border-emerald-300/70 bg-emerald-500/25 text-emerald-100 shadow-[0_0_22px_rgba(16,185,129,0.35)]" : "border-emerald-300/35 bg-emerald-500/15 text-emerald-100"} ${scoreUserImpact ? "-translate-x-[1px] scale-[1.05]" : "translate-x-0 scale-100"}`}>🔥 You: <span className="font-semibold">{scoreUser}</span></div>
          </div>

          <div className={`rounded-xl border border-slate-700/80 bg-slate-900/75 ${isSoloFocusMode ? "p-3" : "p-4"}`}>
            {session.match_type === "flag" &&
            (activeQuestion.flag_image_url || activeQuestion.flag_emoji) ? (
              <div className="mb-3 flex flex-col items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-950/70 p-3">
                {activeQuestion.flag_image_url ? (
                  <img
                    src={activeQuestion.flag_image_url}
                    alt="Flag challenge"
                    className={`h-auto transform-gpu rounded-xl border border-slate-700/80 object-contain shadow-[0_18px_48px_rgba(2,132,199,0.35)] ${
                      isSoloFocusMode ? "max-h-[24vh] w-[min(74vw,860px)]" : "max-h-[38vh] w-full max-w-[900px]"
                    }`}
                    style={{ aspectRatio: "5 / 3" }}
                    loading="lazy"
                  />
                ) : activeQuestion.flag_emoji ? (
                  <div className="text-7xl leading-none sm:text-8xl">{activeQuestion.flag_emoji}</div>
                ) : null}
              </div>
            ) : null}
            <p className={`text-slate-100 ${isSoloFocusMode ? "text-lg leading-7 font-semibold" : "text-[15px] leading-7"}`}>
              {activeQuestion.question}
            </p>
          </div>

          {activeQuestion.answer_mode === "mcq" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {activeQuestion.options.map((option, index) => (
                <button key={`${option}-${index}`} type="button" disabled={submitting || roundState !== "question_active"} onClick={() => setChoice(option)} className={`rounded-xl border px-3 py-2 text-left text-sm transition ${choice === option ? "border-emerald-300/50 bg-emerald-500/20 text-emerald-100" : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-300/35"}`}><span className="mr-2 text-xs text-slate-400">{String.fromCharCode(65 + index)}.</span>{option}</button>
              ))}
            </div>
          ) : (
            <textarea value={textAnswer} maxLength={200} disabled={submitting || roundState !== "question_active"} onChange={(event) => setTextAnswer(event.target.value.slice(0, 200))} placeholder="Your answer (max 200 chars)" rows={3} className="w-full resize-none rounded-xl border border-slate-700/80 bg-slate-900/75 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-300/50 focus:outline-none" />
          )}

          <button type="button" disabled={!canSubmit || submitting || roundState !== "question_active"} onClick={() => { void submitAnswer(false); }} className={`inline-flex items-center rounded-xl border border-emerald-300/45 px-4 py-2 text-sm font-semibold text-emerald-100 transition disabled:opacity-60 ${roundState === "evaluating" || submitting ? "animate-pulse bg-emerald-500/25" : "bg-emerald-500/20 hover:bg-emerald-500/30"}`}>{roundState === "evaluating" || submitting ? "🤖 Echo is analyzing..." : "Submit Answer"}</button>

          {roundState === "evaluating" ? (
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-center text-sm text-slate-200">
              <p className="font-semibold text-slate-100">Evaluating...</p>
            </div>
          ) : null}

          {resolution && roundState !== "evaluating" ? (
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/75 p-4 text-sm text-slate-200 space-y-1">
              <p><span className="text-slate-400">Your answer:</span> <span className="text-slate-100">{resolution.userAnswer || (resolution.timedOut ? "⛔ Time's up." : "-")}</span></p>
              {showVerdictStage ? (
                <>
                  <p><span className="text-slate-400">Verdict (You):</span> <span className="font-semibold text-slate-100">{verdictLabel(resolution.verdictUser)}</span></p>
                  <p><span className="text-slate-400">Verdict (Echo):</span> <span className="font-semibold text-slate-100">{verdictLabel(resolution.verdictEcho)}</span></p>
                  <p><span className="text-slate-400">Points:</span> You +{resolution.pointsUser} | Echo +{resolution.pointsEcho}</p>
                </>
              ) : null}
              {showExplanationStage ? (
                <div className="translate-y-0 opacity-100 transition-all duration-300">
                  <p><span className="text-slate-400">Explanation:</span> {resolution.explanation}</p>
                </div>
              ) : null}
              {showTauntStage ? (
                <div className="translate-y-0 opacity-100 transition-all duration-300">
                  <p><span className="text-slate-400">Echo:</span> {resolution.echoAnswer}</p>
                  <p className="text-emerald-100/90">{resolution.echoTaunt}</p>
                </div>
              ) : null}
              {showTauntStage && resolution.difficultyIncreased ? <p className="text-xs font-semibold text-amber-200">Difficulty increased to {resolution.nextDifficulty}.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {isCompleted ? (
        <div className="space-y-4 rounded-2xl border border-emerald-300/25 bg-slate-950/78 p-5">
          <div className="rounded-xl border border-emerald-300/35 bg-emerald-500/12 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100/80">Arena Summary</p>
            <p className="mt-2 text-lg font-semibold text-slate-100">{scoreUser} - {scoreEcho}</p>
            <p className={`mt-1 inline-flex rounded-full border px-3 py-1 text-xs font-semibold transition-all duration-300 ${summaryBadgeVisible ? "translate-y-0 border-emerald-300/45 bg-emerald-500/20 text-emerald-100 opacity-100" : "translate-y-2 border-transparent bg-transparent text-transparent opacity-0"}`}>{badgeLabel(session.result_badge)}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200">Accuracy: <span className="font-semibold text-slate-100">{session.accuracy.toFixed(2)}%</span></div>
              <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200">Highest difficulty: <span className="font-semibold text-slate-100">{session.difficulty_max}</span></div>
              <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200">Avg response: <span className="font-semibold text-slate-100">{(session.avg_time_ms / 1000).toFixed(1)}s</span></div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={starting || resetting || arenaLocked} onClick={() => { void startDuel(session.topic); }} className="inline-flex items-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-3 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-60">Replay</button>
            <button type="button" disabled={starting || resetting} onClick={() => { void resetSession(); }} className="inline-flex items-center rounded-xl border border-slate-700/80 bg-slate-900/75 px-3 py-2 text-sm text-slate-200 transition hover:border-emerald-300/35 disabled:opacity-60">Change Settings</button>
            <button type="button" onClick={onBackToChat} className="inline-flex items-center rounded-xl border border-slate-700/80 bg-slate-900/75 px-3 py-2 text-sm text-slate-200 transition hover:border-emerald-300/35">Back to Chat</button>
          </div>

          {arenaLocked ? (
            <div className="rounded-xl border border-amber-300/45 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
              Free match limit reached. Upgrade to Regular to launch a new Arena duel.
            </div>
          ) : null}

          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Match Detail</p>
            {session.rounds.length === 0 ? <p className="text-sm text-slate-400">No rounds found for this duel.</p> : session.rounds.map((round) => (
              <div key={`round-${round.index}-${round.answered_at}`} className="rounded-lg border border-slate-700/70 bg-slate-950/60 p-3 text-sm text-slate-200">
                <p className="font-semibold text-slate-100">Q{round.index}: {round.question}</p>
                <p className="text-xs text-slate-300">Your answer: {round.user_answer || (round.timed_out ? "⛔ Time's up." : "-")}</p>
                <p className="text-xs text-slate-300">Echo answer: {round.echo_answer}</p>
                <p className="text-xs text-slate-400">Verdicts: You {verdictLabel(round.verdict_user)} | Echo {verdictLabel(round.verdict_echo)}</p>
                <p className="text-xs text-slate-400">Points: You +{round.points_user} | Echo +{round.points_echo}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
