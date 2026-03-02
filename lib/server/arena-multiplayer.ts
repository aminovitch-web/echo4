import {
  evaluateArenaAnswer,
  generateFlagQuestionBatch,
  generateArenaQuestion,
  getArenaMatchTopicProfile,
  toPublicArenaQuestion,
  type ArenaGenerationMode,
  type ArenaMultiplayerGameMode,
  type ArenaQuestionInternal,
  type ArenaQuestionPublic,
  type ArenaVerdict,
} from "@/lib/server/arena";
import { recordArenaMatchCompletion } from "@/lib/server/arena-access";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export type ArenaMultiplayerRoomStatus =
  | "waiting"
  | "matched"
  | "active"
  | "revealing"
  | "finished"
  | "abandoned";
export type ArenaMultiplayerRole = "player_one" | "player_two";
export type ArenaMultiplayerAnswerMode = "mcq" | "text";
export type ArenaFlagAnswerInputMode = "mcq";

type ArenaMultiplayerRoomRow = {
  id: string;
  game_mode: ArenaMultiplayerGameMode;
  topic: string;
  difficulty: number;
  total_questions: number;
  timer_seconds: number;
  status: ArenaMultiplayerRoomStatus;
  player_one_id: string;
  player_two_id: string | null;
  player_one_pseudo: string;
  player_two_pseudo: string | null;
  player_one_answered: boolean;
  player_two_answered: boolean;
  current_question_index: number;
  current_question: unknown;
  round_started_at: string | null;
  reveal_payload: unknown;
  score_player_one: number;
  score_player_two: number;
  streak_player_one: number;
  streak_player_two: number;
  metadata: unknown;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

type ArenaMultiplayerAnswerRow = {
  id: string;
  room_id: string;
  round_index: number;
  user_id: string;
  answer: string;
  timed_out: boolean;
  response_time_ms: number;
  verdict: ArenaVerdict | null;
  points: number;
  locked_at: string;
  created_at: string;
};

type ArenaRoundSecretRow = {
  room_id: string;
  round_index: number;
  answer_mode: ArenaMultiplayerAnswerMode;
  correct_answer: string;
  accepted_answers: unknown;
  explanation: string | null;
};

type ArenaPlayerProfileRow = {
  user_id: string;
  pseudo: string;
  total_duels: number;
  wins: number;
  losses: number;
  draws: number;
  best_streak: number;
  current_streak: number;
  avg_accuracy: number;
  elo_rating: number;
};

type ArenaModeStatRow = {
  user_id: string;
  mode: ArenaMultiplayerGameMode;
  pseudo: string;
  total_matches: number;
  wins: number;
  losses: number;
  draws: number;
  best_streak: number;
  current_streak: number;
  avg_accuracy: number;
  elo_points: number;
};

type ArenaTopicProfilePublic = {
  topic: string;
  subtopic: string | null;
  difficulty?: string;
};

type ArenaDifficultyLabel = "easy" | "medium" | "hard";

type ArenaTopicVoteOption = {
  id: string;
  topic: string;
  subtopic: string | null;
  category: string;
  difficulty: ArenaDifficultyLabel;
};

type ArenaTopicVoteState = {
  options: ArenaTopicVoteOption[];
  votes: Record<string, string>;
  counts: Record<string, number>;
  deadline_at: string;
  locked: boolean;
  selected_option_id: string | null;
};

type ArenaPresenceState = {
  player_one_seen_at: string | null;
  player_two_seen_at: string | null;
  heartbeat_every_ms: number;
};

type ArenaMatchmakingStats = {
  players_searching: number;
  estimated_wait_seconds: number;
  search_window_seconds?: number;
  search_expires_at?: string | null;
  short_window?: boolean;
};

type ArenaRoundWinner = "player_one" | "player_two" | "draw";

type ArenaRoundResultStructured = {
  question: string;
  correct_answer: string;
  explanation: string;
  player1_answer: string;
  player2_answer: string;
  player1_time: number;
  player2_time: number;
  winner: ArenaRoundWinner;
};

type ArenaRevealPlayerPayload = {
  user_id: string;
  pseudo: string;
  answer: string;
  verdict: ArenaVerdict;
  points: number;
  response_time_ms: number;
  timed_out: boolean;
};

type ArenaRevealState = {
  round_index: number;
  started_at: string;
  min_duration_ms: number;
  ready_player_one: boolean;
  ready_player_two: boolean;
};

type ArenaRevealPayload = {
  round_index: number;
  topic: string;
  subtopic: string | null;
  question: string;
  answer_mode: ArenaMultiplayerAnswerMode;
  correct_answer: string;
  explanation: string;
  winner: ArenaRoundWinner;
  banner_key: "player_one_dominates" | "player_two_dominates" | "balanced";
  player_one: ArenaRevealPlayerPayload;
  player_two: ArenaRevealPlayerPayload;
  round_result: ArenaRoundResultStructured;
};

type ArenaRoundHistoryRow = {
  round_index: number;
  topic: string;
  subtopic: string | null;
  question: string;
  correct_answer: string;
  explanation: string;
  answer_mode: ArenaMultiplayerAnswerMode;
  winner: ArenaRoundWinner;
  player_one: ArenaRevealPlayerPayload;
  player_two: ArenaRevealPlayerPayload;
  round_result: ArenaRoundResultStructured;
};

type ArenaMetadata = {
  round_history?: ArenaRoundHistoryRow[];
  show_explanation?: boolean;
  topic_profile?: ArenaTopicProfilePublic;
  reveal_state?: ArenaRevealState;
  topic_vote?: ArenaTopicVoteState;
  presence?: ArenaPresenceState;
  matchmaking?: ArenaMatchmakingStats;
  answer_input_mode?: ArenaFlagAnswerInputMode;
  room_capacity?: number;
  lifecycle_event?: string;
  question_plan_public?: Array<{
    round_index: number;
    question: string;
    options: string[];
    answer_mode: ArenaMultiplayerAnswerMode;
    echo_taunt: string;
    difficulty: number;
    flag_emoji?: string;
    flag_iso2?: string;
    flag_image_url?: string;
  }>;
};

type ArenaMultiplayerClientPlayer = {
  user_id: string;
  pseudo: string;
  score: number;
  streak: number;
  answered: boolean;
};

export type ArenaMultiplayerClientRoom = {
  id: string;
  game_mode: ArenaMultiplayerGameMode;
  answer_input_mode: ArenaFlagAnswerInputMode;
  status: ArenaMultiplayerRoomStatus;
  topic: string;
  difficulty: number;
  total_questions: number;
  timer_seconds: number;
  current_question_index: number;
  current_question: ArenaQuestionPublic | null;
  round_started_at: string | null;
  waiting_for_opponent: boolean;
  you_role: ArenaMultiplayerRole;
  you: ArenaMultiplayerClientPlayer;
  opponent: ArenaMultiplayerClientPlayer | null;
  reveal: {
    round_index: number;
    topic: string;
    subtopic: string | null;
    question: string;
    correct_answer: string;
    explanation: string;
    answer_mode: ArenaMultiplayerAnswerMode;
    banner: string;
    winner: "you" | "opponent" | "draw";
    round_result: ArenaRoundResultStructured;
    evaluation: {
      started_at: string;
      min_duration_ms: number;
      remaining_ms: number;
      ready_you: boolean;
      ready_opponent: boolean;
      both_ready: boolean;
    };
    you: ArenaRevealPlayerPayload;
    opponent: ArenaRevealPlayerPayload;
  } | null;
  topic_display: {
    topic: string;
    subtopic: string | null;
  };
  topic_vote: {
    options: Array<{
      id: string;
      topic: string;
      subtopic: string | null;
      category: string;
      difficulty: ArenaDifficultyLabel;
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
    search_window_seconds: number;
    search_expires_at: string | null;
    short_window: boolean;
  };
  lifecycle_event: string | null;
  presence: {
    you_online: boolean;
    opponent_online: boolean;
    you_seen_at: string | null;
    opponent_seen_at: string | null;
  };
  history: Array<{
    round_index: number;
    topic: string;
    subtopic: string | null;
    question: string;
    correct_answer: string;
    explanation: string;
    answer_mode: ArenaMultiplayerAnswerMode;
    winner: "you" | "opponent" | "draw";
    round_result: ArenaRoundResultStructured;
    you: ArenaRevealPlayerPayload;
    opponent: ArenaRevealPlayerPayload;
  }>;
  summary: {
    winner: "you" | "opponent" | "draw" | null;
    accuracy_you: number;
    accuracy_opponent: number;
    avg_response_time_you: number;
    avg_response_time_opponent: number;
    correct_answers_you: number;
    correct_answers_opponent: number;
  } | null;
  created_at: string;
  updated_at: string;
};

export type ArenaPlayerProfile = {
  user_id: string;
  mode: ArenaMultiplayerGameMode;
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
      division: "bronze" | "silver" | "gold" | "platinum" | "diamond" | "legend";
      division_progress: number;
      best_streak: number;
      current_streak: number;
    };
    flag: {
      total_duels: number;
      wins: number;
      losses: number;
      draws: number;
      avg_accuracy: number;
      elo_rating: number;
      division: "bronze" | "silver" | "gold" | "platinum" | "diamond" | "legend";
      division_progress: number;
      best_streak: number;
      current_streak: number;
    };
  };
};

type JoinRandomInput = {
  userId: string;
  pseudo: string;
  gameMode?: ArenaMultiplayerGameMode;
  flagAnswerMode?: ArenaFlagAnswerInputMode;
  topic?: string;
  difficulty?: number;
  totalQuestions?: 5 | 10 | 15;
  timerSeconds?: 15 | 30 | 45;
};

type SubmitAnswerInput = {
  roomId: string;
  userId: string;
  answer: string;
  timedOut: boolean;
  responseTimeMs: number;
};

const ROOM_SELECT_COLUMNS = `
  id,
  game_mode,
  topic,
  difficulty,
  total_questions,
  timer_seconds,
  status,
  player_one_id,
  player_two_id,
  player_one_pseudo,
  player_two_pseudo,
  player_one_answered,
  player_two_answered,
  current_question_index,
  current_question,
  round_started_at,
  reveal_payload,
  score_player_one,
  score_player_two,
  streak_player_one,
  streak_player_two,
  metadata,
  started_at,
  finished_at,
  created_at,
  updated_at
`;

const REVEAL_MIN_DURATION_MS = 25_000;
const MATCH_HEARTBEAT_MS = 5_000;
const MATCH_PRESENCE_MAX_AGE_MS = 10_000;
const MATCH_WAITING_EXPIRY_MS = 30_000;
const MATCH_SHORT_WAIT_WINDOW_MS = 8_000;
const MATCH_NORMAL_WAIT_WINDOW_MS = 30_000;
const MATCH_QUEUE_ENTRY_TTL_MS = 20_000;
const MATCH_DISCONNECT_GRACE_MS = MATCH_HEARTBEAT_MS * 3;
const ABANDONED_ROOM_RETENTION_MS = 10 * 60 * 1000;
const MATCHMAKING_CLEANUP_THROTTLE_MS = 5_000;
const TOPIC_VOTE_WINDOW_MS = 12_000;
const MATCH_ROOM_CAPACITY = 2;

let matchmakingCleanupInFlight: Promise<void> | null = null;
let lastMatchmakingCleanupAtMs = 0;
const playersSearchingCache: Record<string, { value: number; expiresAtMs: number }> = {};

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

const normalizePseudo = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 24);

const normalizeAnswerText = (value: string) => value.trim().slice(0, 200);

const parseObject = <T extends Record<string, unknown>>(value: unknown): T | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as T;
};

const parseArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const asAnswerMode = (value: unknown): ArenaMultiplayerAnswerMode =>
  value === "text" ? "text" : "mcq";

const asGameMode = (value: unknown): ArenaMultiplayerGameMode =>
  value === "flag" ? "flag" : "quiz";

const asFlagAnswerInputMode = (_value: unknown): ArenaFlagAnswerInputMode => "mcq";

const ensureRole = (room: ArenaMultiplayerRoomRow, userId: string): ArenaMultiplayerRole => {
  if (room.player_one_id === userId) {
    return "player_one";
  }
  if (room.player_two_id === userId) {
    return "player_two";
  }
  throw new Error("You are not a participant in this room.");
};

const bannerForUser = (
  bannerKey: ArenaRevealPayload["banner_key"],
  role: ArenaMultiplayerRole
) => {
  if (bannerKey === "balanced") {
    return "Balanced clash";
  }
  if (bannerKey === "player_one_dominates") {
    return role === "player_one" ? "You dominate this round" : "Opponent strikes back";
  }
  return role === "player_two" ? "You dominate this round" : "Opponent strikes back";
};

const winnerForUser = (winner: ArenaRoundWinner, role: ArenaMultiplayerRole): "you" | "opponent" | "draw" => {
  if (winner === "draw") {
    return "draw";
  }
  if (winner === "player_one") {
    return role === "player_one" ? "you" : "opponent";
  }
  return role === "player_two" ? "you" : "opponent";
};

const toDifficultyLabel = (difficulty: number): ArenaDifficultyLabel => {
  if (difficulty <= 3) return "easy";
  if (difficulty >= 8) return "hard";
  return "medium";
};

const rankDivisionFromElo = (elo: number): {
  division: ArenaPlayerProfile["division"];
  min: number;
  max: number;
} => {
  if (elo >= 1700) return { division: "diamond", min: 1700, max: 2100 };
  if (elo >= 1500) return { division: "platinum", min: 1500, max: 1700 };
  if (elo >= 1300) return { division: "gold", min: 1300, max: 1500 };
  if (elo >= 1100) return { division: "silver", min: 1100, max: 1300 };
  return { division: "bronze", min: 0, max: 1100 };
};

const rankIconForDivision = (division: ArenaPlayerProfile["division"]) => {
  if (division === "diamond" || division === "legend") return "👑";
  if (division === "platinum") return "💎";
  if (division === "gold") return "🥇";
  if (division === "silver") return "🥈";
  return "🥉";
};

const computeDivisionProgress = (elo: number) => {
  const band = rankDivisionFromElo(elo);
  if (band.max <= band.min) return 100;
  return clampInt(((elo - band.min) / (band.max - band.min)) * 100, 0, 100);
};

const expectedEloScore = (selfElo: number, oppElo: number) =>
  1 / (1 + Math.pow(10, (oppElo - selfElo) / 400));

const calculateEloDelta = (
  selfElo: number,
  oppElo: number,
  outcome: 0 | 0.5 | 1,
  kFactor = 24
) => Math.round(kFactor * (outcome - expectedEloScore(selfElo, oppElo)));

const safeIsoString = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

const topicCatalogCore: Array<{ category: string; topic: string; subtopic: string | null }> = [
  { category: "Pop culture", topic: "Pop Culture", subtopic: "Trending franchises" },
  { category: "Sports", topic: "Sports", subtopic: "Championship moments" },
  { category: "Music", topic: "Music", subtopic: "Artists and iconic songs" },
  { category: "Cinema", topic: "Cinema", subtopic: "Legendary scenes and directors" },
  { category: "Geography", topic: "Geography", subtopic: "Countries, landmarks, climates" },
  { category: "Internet culture", topic: "Internet Culture", subtopic: "Memes and viral history" },
  { category: "Startup & tech", topic: "Startup & Tech", subtopic: "Products, founders, disruption" },
  { category: "History accessible", topic: "History", subtopic: "Turning points and timelines" },
  { category: "General knowledge", topic: "General Knowledge", subtopic: "Cross-domain essentials" },
];

const topicCatalogAdvanced: Array<{ category: string; topic: string; subtopic: string | null }> = [
  { category: "Science", topic: "Science", subtopic: "Biology, chemistry, systems" },
  { category: "Physics", topic: "Physics", subtopic: "Mechanics, relativity, energy" },
  { category: "Philosophy", topic: "Philosophy", subtopic: "Schools of thought and ideas" },
  { category: "Advanced tech", topic: "Advanced Tech", subtopic: "AI systems and architecture" },
];

const shuffleArray = <T>(arr: T[]) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = copy[i];
    const b = copy[j];
    if (a !== undefined && b !== undefined) {
      copy[i] = b;
      copy[j] = a;
    }
  }
  return copy;
};

const buildTopicVoteOptions = (difficulty: number): ArenaTopicVoteOption[] => {
  const difficultyLabel = toDifficultyLabel(difficulty);
  const pool =
    difficultyLabel === "hard"
      ? [...topicCatalogCore, ...topicCatalogAdvanced]
      : [...topicCatalogCore];
  const picks = shuffleArray(pool).slice(0, 4);
  return picks.map((item, idx) => ({
    id: `opt_${idx + 1}`,
    topic: item.topic,
    subtopic: item.subtopic,
    category: item.category,
    difficulty: difficultyLabel,
  }));
};

const getTopicDisplay = (room: ArenaMultiplayerRoomRow) => {
  const mode = asGameMode(room.game_mode);
  if (mode === "flag") {
    return {
      topic: "Flag Game",
      subtopic: "Country and flag identification",
    };
  }

  const metadata = getMetadata(room);
  const profile = parseObject<ArenaTopicProfilePublic>(metadata.topic_profile);
  if (profile?.topic && profile.topic.trim().length > 0) {
    return {
      topic: profile.topic.trim(),
      subtopic: profile.subtopic?.trim() || null,
    };
  }

  const rawTopic = (room.topic ?? "").trim();
  if (rawTopic.length === 0) {
    return {
      topic: "Random Challenge",
      subtopic: null,
    };
  }

  const splitIndex = rawTopic.indexOf(" - ");
  if (splitIndex > 0) {
    const topic = rawTopic.slice(0, splitIndex).trim();
    const subtopic = rawTopic.slice(splitIndex + 3).trim();
    return {
      topic: topic.length > 0 ? topic : rawTopic,
      subtopic: subtopic.length > 0 ? subtopic : null,
    };
  }

  return {
    topic: rawTopic,
    subtopic: null,
  };
};

const getRevealState = (room: ArenaMultiplayerRoomRow): ArenaRevealState => {
  const metadata = getMetadata(room);
  const parsed = parseObject<ArenaRevealState>(metadata.reveal_state);
  const fallbackStartedAt = room.updated_at ?? new Date().toISOString();
  const fallbackRound = room.current_question_index > 0 ? room.current_question_index : 1;

  if (
    parsed &&
    Number.isFinite(Number(parsed.round_index)) &&
    typeof parsed.started_at === "string" &&
    parsed.started_at.trim().length > 0
  ) {
    const minDurationRaw = Number(parsed.min_duration_ms);
    const roundIndex = clampInt(Number(parsed.round_index), 1, 9999);
    return {
      round_index: roundIndex,
      started_at: parsed.started_at,
      min_duration_ms: Number.isFinite(minDurationRaw)
        ? clampInt(minDurationRaw, 5_000, 60_000)
        : REVEAL_MIN_DURATION_MS,
      ready_player_one: Boolean(parsed.ready_player_one),
      ready_player_two: Boolean(parsed.ready_player_two),
    };
  }

  return {
    round_index: fallbackRound,
    started_at: fallbackStartedAt,
    min_duration_ms: REVEAL_MIN_DURATION_MS,
    ready_player_one: false,
    ready_player_two: false,
  };
};

const resolveRoundWinner = (
  playerOnePoints: number,
  playerTwoPoints: number
): ArenaRoundWinner => {
  if (playerOnePoints === playerTwoPoints) {
    return "draw";
  }
  return playerOnePoints > playerTwoPoints ? "player_one" : "player_two";
};

const normalizeRevealPlayer = (
  value: unknown,
  fallback: { user_id: string; pseudo: string }
): ArenaRevealPlayerPayload => {
  const parsed = parseObject<Record<string, unknown>>(value);
  const answer = typeof parsed?.answer === "string" ? parsed.answer : "";
  const verdictRaw = parsed?.verdict;
  const verdict: ArenaVerdict =
    verdictRaw === "correct" || verdictRaw === "partial" || verdictRaw === "wrong"
      ? verdictRaw
      : "wrong";
  const pointsRaw = Number(parsed?.points);
  const responseRaw = Number(parsed?.response_time_ms);
  return {
    user_id: typeof parsed?.user_id === "string" ? parsed.user_id : fallback.user_id,
    pseudo: typeof parsed?.pseudo === "string" && parsed.pseudo.trim().length > 0
      ? parsed.pseudo
      : fallback.pseudo,
    answer,
    verdict,
    points: Number.isFinite(pointsRaw) ? clampInt(pointsRaw, 0, 2) : 0,
    response_time_ms: Number.isFinite(responseRaw) ? clampInt(responseRaw, 0, 180_000) : 0,
    timed_out: Boolean(parsed?.timed_out),
  };
};

const getRevealPayload = (room: ArenaMultiplayerRoomRow): ArenaRevealPayload | null => {
  const parsed = parseObject<ArenaRevealPayload>(room.reveal_payload);
  if (!parsed) {
    return null;
  }
  if (
    !parsed.player_one ||
    !parsed.player_two ||
    !parsed.question ||
    !parsed.correct_answer ||
    !parsed.explanation ||
    !parsed.round_result
  ) {
    return null;
  }
  return parsed;
};

const getMetadata = (room: ArenaMultiplayerRoomRow): ArenaMetadata => {
  const parsed = parseObject<ArenaMetadata>(room.metadata);
  return parsed ?? {};
};

const parsePresence = (metadata: ArenaMetadata): ArenaPresenceState => {
  const parsed = parseObject<ArenaPresenceState>(metadata.presence);
  return {
    player_one_seen_at: safeIsoString(parsed?.player_one_seen_at),
    player_two_seen_at: safeIsoString(parsed?.player_two_seen_at),
    heartbeat_every_ms:
      Number.isFinite(Number(parsed?.heartbeat_every_ms))
        ? clampInt(Number(parsed?.heartbeat_every_ms), 1_000, 30_000)
        : MATCH_HEARTBEAT_MS,
  };
};

const parseTopicVote = (metadata: ArenaMetadata): ArenaTopicVoteState | null => {
  const parsed = parseObject<ArenaTopicVoteState>(metadata.topic_vote);
  if (!parsed) return null;
  const options = parseArray<ArenaTopicVoteOption>(parsed.options)
    .map((opt, index) => {
      const item = parseObject<Record<string, unknown>>(opt);
      const id = typeof item?.id === "string" && item.id.trim().length > 0 ? item.id : `opt_${index + 1}`;
      const topic = typeof item?.topic === "string" ? item.topic.trim() : "";
      if (!topic) return null;
      const subtopic =
        typeof item?.subtopic === "string" && item.subtopic.trim().length > 0
          ? item.subtopic.trim()
          : null;
      const category =
        typeof item?.category === "string" && item.category.trim().length > 0
          ? item.category.trim()
          : "General";
      const diffRaw = typeof item?.difficulty === "string" ? item.difficulty : "";
      const difficulty: ArenaDifficultyLabel =
        diffRaw === "easy" || diffRaw === "hard" || diffRaw === "medium" ? diffRaw : "medium";
      return { id, topic, subtopic, category, difficulty };
    })
    .filter((item): item is ArenaTopicVoteOption => Boolean(item))
    .slice(0, 4);

  if (options.length === 0) return null;

  const votesObj = parseObject<Record<string, unknown>>(parsed.votes) ?? {};
  const votes: Record<string, string> = {};
  for (const [key, value] of Object.entries(votesObj)) {
    if (typeof value === "string" && value.trim().length > 0) {
      votes[key] = value.trim();
    }
  }

  const countsObj = parseObject<Record<string, unknown>>(parsed.counts) ?? {};
  const counts: Record<string, number> = {};
  for (const option of options) {
    const raw = Number(countsObj[option.id]);
    counts[option.id] = Number.isFinite(raw) ? clampInt(raw, 0, 99_999) : 0;
  }

  return {
    options,
    votes,
    counts,
    deadline_at: safeIsoString(parsed.deadline_at) ?? new Date(Date.now() + TOPIC_VOTE_WINDOW_MS).toISOString(),
    locked: Boolean(parsed.locked),
    selected_option_id:
      typeof parsed.selected_option_id === "string" && parsed.selected_option_id.trim().length > 0
        ? parsed.selected_option_id.trim()
        : null,
  };
};

const parseFlagAnswerMode = (metadata: ArenaMetadata): ArenaFlagAnswerInputMode =>
  asFlagAnswerInputMode(metadata.answer_input_mode);

const resolveFlagQuestionAnswerMode = (
  _metadata: ArenaMetadata
): ArenaMultiplayerAnswerMode => "mcq";

const isPresenceFresh = (value: string | null, maxAgeMs = MATCH_PRESENCE_MAX_AGE_MS) => {
  if (!value) return false;
  const seenMs = Date.parse(value);
  if (!Number.isFinite(seenMs)) return false;
  return Date.now() - seenMs <= maxAgeMs;
};

const computeTopicVoteCounts = (
  options: ArenaTopicVoteOption[],
  votes: Record<string, string>
) => {
  const counts: Record<string, number> = {};
  for (const option of options) counts[option.id] = 0;
  for (const pickedId of Object.values(votes)) {
    if (pickedId in counts) counts[pickedId] += 1;
  }
  return counts;
};

const pickWinningTopicOption = (voteState: ArenaTopicVoteState): ArenaTopicVoteOption | null => {
  const options = voteState.options;
  if (options.length === 0) return null;
  const counts = computeTopicVoteCounts(options, voteState.votes);
  let top = -1;
  let tied: ArenaTopicVoteOption[] = [];
  for (const option of options) {
    const c = counts[option.id] ?? 0;
    if (c > top) {
      top = c;
      tied = [option];
    } else if (c === top) {
      tied.push(option);
    }
  }
  if (tied.length === 0) return options[0] ?? null;
  const picked = tied[Math.floor(Math.random() * tied.length)] ?? tied[0] ?? null;
  return picked ?? null;
};

const parseMatchmakingStats = (metadata: ArenaMetadata): ArenaMatchmakingStats => {
  const parsed = parseObject<ArenaMatchmakingStats>(metadata.matchmaking);
  const playersSearching = Number.isFinite(Number(parsed?.players_searching))
    ? clampInt(Number(parsed?.players_searching), 0, 9999)
    : 0;
  const estimatedWaitSeconds = Number.isFinite(Number(parsed?.estimated_wait_seconds))
    ? clampInt(Number(parsed?.estimated_wait_seconds), 1, 120)
    : 8;
  const searchWindowSeconds = Number.isFinite(Number(parsed?.search_window_seconds))
    ? clampInt(Number(parsed?.search_window_seconds), 1, 120)
    : Math.round(MATCH_NORMAL_WAIT_WINDOW_MS / 1000);
  const searchExpiresAt =
    typeof parsed?.search_expires_at === "string" ? safeIsoString(parsed.search_expires_at) : null;
  const shortWindow = Boolean(parsed?.short_window);
  return {
    players_searching: playersSearching,
    estimated_wait_seconds: estimatedWaitSeconds,
    search_window_seconds: searchWindowSeconds,
    search_expires_at: searchExpiresAt,
    short_window: shortWindow,
  };
};

export type ArenaLeaderboardPeriod = "today" | "7d" | "30d" | "all";

export type ArenaLeaderboardEntry = {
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

export type ArenaLeaderboard = {
  mode: ArenaMultiplayerGameMode;
  period: ArenaLeaderboardPeriod;
  active_ranked_players_7d: number;
  visibility: "beta" | "public";
  entries: ArenaLeaderboardEntry[];
};

export type ArenaMatchmakingSnapshot = {
  game_mode: ArenaMultiplayerGameMode;
  answer_input_mode: ArenaFlagAnswerInputMode;
  players_searching: number;
  estimated_wait_seconds: number;
  search_window_seconds: number;
  short_window: boolean;
};

const resolveSearchWindowMs = (stats: ArenaMatchmakingStats | null | undefined) => {
  const fromStats = Number.isFinite(Number(stats?.search_window_seconds))
    ? clampInt(Number(stats?.search_window_seconds), 1, 120) * 1000
    : null;
  if (fromStats && fromStats > 0) {
    return fromStats;
  }
  return stats?.short_window ? MATCH_SHORT_WAIT_WINDOW_MS : MATCH_NORMAL_WAIT_WINDOW_MS;
};

const resolveSearchExpiryMs = (room: ArenaMultiplayerRoomRow, metadata: ArenaMetadata) => {
  const stats = parseMatchmakingStats(metadata);
  if (stats.search_expires_at) {
    const parsed = Date.parse(stats.search_expires_at);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  const createdAtMs = Date.parse(room.created_at);
  if (!Number.isFinite(createdAtMs)) {
    return Date.now() + resolveSearchWindowMs(stats);
  }
  return createdAtMs + resolveSearchWindowMs(stats);
};

const isQueueEntryStale = (room: ArenaMultiplayerRoomRow) => {
  const updatedAtMs = Date.parse(room.updated_at ?? room.created_at);
  if (!Number.isFinite(updatedAtMs)) {
    return true;
  }
  return Date.now() - updatedAtMs > MATCH_QUEUE_ENTRY_TTL_MS;
};

const estimatePlayersSearching = async (
  gameMode: ArenaMultiplayerGameMode,
  answerInputMode: ArenaFlagAnswerInputMode = "mcq"
) => {
  const cacheKey = `${gameMode}:${answerInputMode}`;
  const nowMs = Date.now();
  const cached = playersSearchingCache[cacheKey];
  if (cached && cached.expiresAtMs > nowMs) {
    return cached.value;
  }

  const adminClient = getSupabaseAdminClient();
  const sinceIso = new Date(Date.now() - MATCH_QUEUE_ENTRY_TTL_MS).toISOString();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select("id, metadata")
    .eq("status", "waiting")
    .eq("game_mode", gameMode)
    .is("player_two_id", null)
    .gte("created_at", sinceIso);
  if (error) {
    return 0;
  }
  let count = 0;
  for (const row of data ?? []) {
    const metadata = parseObject<ArenaMetadata>((row as { metadata?: unknown }).metadata) ?? {};
    if (
      gameMode === "flag" &&
      parseFlagAnswerMode(metadata) !== answerInputMode
    ) {
      continue;
    }
    const presence = parsePresence(metadata);
    if (isPresenceFresh(presence.player_one_seen_at)) {
      count += 1;
    }
  }
  const resolved = Math.max(0, count);
  playersSearchingCache[cacheKey] = {
    value: resolved,
    expiresAtMs: nowMs + 2_000,
  };
  return resolved;
};

const logOrphanRoomEvent = async (input: {
  roomId: string;
  reason: string;
  status: ArenaMultiplayerRoomStatus;
  playerOneId: string;
  playerTwoId: string | null;
}) => {
  const adminClient = getSupabaseAdminClient();
  const payload = {
    room_id: input.roomId,
    reason: input.reason,
    status: input.status,
    player_one_id: input.playerOneId,
    player_two_id: input.playerTwoId,
    created_at: new Date().toISOString(),
  };
  try {
    await adminClient.from("arena_multiplayer_orphan_logs").insert(payload);
  } catch {
    // Non-blocking logger; keep matchmaking resilient if migration not yet applied.
  }
};

const parseQuestionPlan = (
  metadata: ArenaMetadata
): Array<{
  round_index: number;
  question: string;
  options: string[];
  answer_mode: ArenaMultiplayerAnswerMode;
  echo_taunt: string;
  difficulty: number;
  flag_emoji?: string;
  flag_iso2?: string;
  flag_image_url?: string;
}> => {
  if (!Array.isArray(metadata.question_plan_public)) {
    return [];
  }
  return metadata.question_plan_public
    .map((entry) => {
      const parsed = parseObject<Record<string, unknown>>(entry);
      if (!parsed) return null;
      const roundIndexRaw = Number(parsed.round_index);
      const question = typeof parsed.question === "string" ? parsed.question : "";
      const options = Array.isArray(parsed.options)
        ? parsed.options
            .map((value) => (typeof value === "string" ? value : ""))
            .filter((value) => value.length > 0)
        : [];
      const answerMode = asAnswerMode(parsed.answer_mode);
      const echoTaunt = typeof parsed.echo_taunt === "string" ? parsed.echo_taunt : "";
      const difficultyRaw = Number(parsed.difficulty);
      const flagEmoji = typeof parsed.flag_emoji === "string" ? parsed.flag_emoji : undefined;
      const flagIso2 = typeof parsed.flag_iso2 === "string" ? parsed.flag_iso2 : undefined;
      const flagImageUrl =
        typeof parsed.flag_image_url === "string" ? parsed.flag_image_url : undefined;
      if (!Number.isFinite(roundIndexRaw) || roundIndexRaw <= 0 || question.length === 0) {
        return null;
      }
      return {
        round_index: Math.round(roundIndexRaw),
        question,
        options,
        answer_mode: answerMode,
        echo_taunt: echoTaunt,
        difficulty: Number.isFinite(difficultyRaw) ? clampInt(difficultyRaw, 1, 10) : 5,
        flag_emoji: flagEmoji,
        flag_iso2: flagIso2,
        flag_image_url: flagImageUrl,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .sort((left, right) => left.round_index - right.round_index);
};

const mapRoomToClient = (room: ArenaMultiplayerRoomRow, userId: string): ArenaMultiplayerClientRoom => {
  const gameMode = asGameMode(room.game_mode);
  const role = ensureRole(room, userId);
  const isPlayerOne = role === "player_one";
  const reveal = getRevealPayload(room);
  const metadata = getMetadata(room);
  const answerInputMode = gameMode === "flag" ? parseFlagAnswerMode(metadata) : "mcq";
  const topicDisplay = getTopicDisplay(room);
  const presence = parsePresence(metadata);
  const topicVote = gameMode === "quiz" ? parseTopicVote(metadata) : null;
  const matchmakingStats = parseMatchmakingStats(metadata);
  const playersSearching = matchmakingStats.players_searching;
  const estimatedWaitSeconds = matchmakingStats.estimated_wait_seconds;
  const searchWindowSeconds = Number.isFinite(Number(matchmakingStats.search_window_seconds))
    ? clampInt(Number(matchmakingStats.search_window_seconds), 1, 120)
    : Math.round(resolveSearchWindowMs(matchmakingStats) / 1000);
  const searchExpiresAt = matchmakingStats.search_expires_at ?? null;
  const shortWindow = Boolean(matchmakingStats.short_window);

  const youSeenAt = isPlayerOne ? presence.player_one_seen_at : presence.player_two_seen_at;
  const opponentSeenAt = isPlayerOne ? presence.player_two_seen_at : presence.player_one_seen_at;

  const historyRaw = parseArray<ArenaRoundHistoryRow>(metadata.round_history);
  const history = historyRaw
    .map((row, index) => {
      const rowIndex = Number(row?.round_index);
      const playerOne = normalizeRevealPlayer(row?.player_one, {
        user_id: room.player_one_id,
        pseudo: room.player_one_pseudo,
      });
      const playerTwo = normalizeRevealPlayer(row?.player_two, {
        user_id: room.player_two_id ?? "",
        pseudo: room.player_two_pseudo ?? "Opponent",
      });
      const fallbackWinner = resolveRoundWinner(playerOne.points, playerTwo.points);
      const winner: ArenaRoundWinner =
        row?.winner === "player_one" || row?.winner === "player_two" || row?.winner === "draw"
          ? row.winner
          : fallbackWinner;
      const roundResultRaw = parseObject<ArenaRoundResultStructured>(row?.round_result);
      const roundResult: ArenaRoundResultStructured = roundResultRaw
        ? {
            question:
              typeof roundResultRaw.question === "string" && roundResultRaw.question.trim().length > 0
                ? roundResultRaw.question
                : String(row?.question ?? "Question unavailable"),
            correct_answer:
              typeof roundResultRaw.correct_answer === "string"
                ? roundResultRaw.correct_answer
                : String(row?.correct_answer ?? ""),
            explanation:
              typeof roundResultRaw.explanation === "string"
                ? roundResultRaw.explanation
                : String(row?.explanation ?? ""),
            player1_answer:
              typeof roundResultRaw.player1_answer === "string"
                ? roundResultRaw.player1_answer
                : playerOne.answer,
            player2_answer:
              typeof roundResultRaw.player2_answer === "string"
                ? roundResultRaw.player2_answer
                : playerTwo.answer,
            player1_time: Number.isFinite(Number(roundResultRaw.player1_time))
              ? clampInt(Number(roundResultRaw.player1_time), 0, 180_000)
              : playerOne.response_time_ms,
            player2_time: Number.isFinite(Number(roundResultRaw.player2_time))
              ? clampInt(Number(roundResultRaw.player2_time), 0, 180_000)
              : playerTwo.response_time_ms,
            winner:
              roundResultRaw.winner === "player_one" ||
              roundResultRaw.winner === "player_two" ||
              roundResultRaw.winner === "draw"
                ? roundResultRaw.winner
                : winner,
          }
        : {
            question: String(row?.question ?? "Question unavailable"),
            correct_answer: String(row?.correct_answer ?? ""),
            explanation: String(row?.explanation ?? ""),
            player1_answer: playerOne.answer,
            player2_answer: playerTwo.answer,
            player1_time: playerOne.response_time_ms,
            player2_time: playerTwo.response_time_ms,
            winner,
          };

      const topic = typeof row?.topic === "string" && row.topic.trim().length > 0
        ? row.topic
        : topicDisplay.topic;
      const subtopic = typeof row?.subtopic === "string" && row.subtopic.trim().length > 0
        ? row.subtopic
        : topicDisplay.subtopic;

      return {
        round_index: Number.isFinite(rowIndex) ? clampInt(rowIndex, 1, 9999) : index + 1,
        topic,
        subtopic,
        question: String(row?.question ?? "Question unavailable"),
        correct_answer: String(row?.correct_answer ?? ""),
        explanation: String(row?.explanation ?? ""),
        answer_mode: asAnswerMode(row?.answer_mode),
        winner: winnerForUser(winner, role),
        round_result: roundResult,
        you: isPlayerOne ? playerOne : playerTwo,
        opponent: isPlayerOne ? playerTwo : playerOne,
      };
    })
    .sort((left, right) => left.round_index - right.round_index);

  const currentQuestionObject =
    room.current_question && typeof room.current_question === "object"
      ? (room.current_question as ArenaQuestionInternal)
      : null;

  const summary = (() => {
    if (room.status !== "finished") {
      return null;
    }

    const rounds = history.length;
    if (rounds === 0) {
      return {
        winner: null,
        accuracy_you: 0,
        accuracy_opponent: 0,
        avg_response_time_you: 0,
        avg_response_time_opponent: 0,
        correct_answers_you: 0,
        correct_answers_opponent: 0,
      };
    }

    const youPoints = history.reduce((sum, row) => sum + row.you.points, 0);
    const opponentPoints = history.reduce((sum, row) => sum + row.opponent.points, 0);
    const youCorrect = history.reduce(
      (sum, row) => sum + (row.you.verdict === "correct" ? 1 : 0),
      0
    );
    const opponentCorrect = history.reduce(
      (sum, row) => sum + (row.opponent.verdict === "correct" ? 1 : 0),
      0
    );
    const youResponse = history.reduce((sum, row) => sum + row.you.response_time_ms, 0);
    const opponentResponse = history.reduce((sum, row) => sum + row.opponent.response_time_ms, 0);

    const winner: "you" | "opponent" | "draw" =
      room.score_player_one === room.score_player_two
        ? "draw"
        : (isPlayerOne
              ? room.score_player_one > room.score_player_two
              : room.score_player_two > room.score_player_one)
          ? "you"
          : "opponent";

    return {
      winner,
      accuracy_you: Number(((youPoints / Math.max(rounds * 2, 1)) * 100).toFixed(2)),
      accuracy_opponent: Number(((opponentPoints / Math.max(rounds * 2, 1)) * 100).toFixed(2)),
      avg_response_time_you: Math.round(youResponse / Math.max(rounds, 1)),
      avg_response_time_opponent: Math.round(opponentResponse / Math.max(rounds, 1)),
      correct_answers_you: youCorrect,
      correct_answers_opponent: opponentCorrect,
    };
  })();

  const revealPublic = (() => {
    if (!reveal || !room.player_two_id) {
      return null;
    }
    const revealStateRaw = getRevealState(room);
    const revealState =
      revealStateRaw.round_index === reveal.round_index
        ? revealStateRaw
        : {
            round_index: reveal.round_index,
            started_at: room.updated_at,
            min_duration_ms: REVEAL_MIN_DURATION_MS,
            ready_player_one: false,
            ready_player_two: false,
          };
    const startedAtMs = parseTimestampMs(revealState.started_at);
    const elapsedMs = startedAtMs > 0 ? Date.now() - startedAtMs : 0;
    const remainingMs = Math.max(0, revealState.min_duration_ms - elapsedMs);
    const readyYou = isPlayerOne ? revealState.ready_player_one : revealState.ready_player_two;
    const readyOpponent = isPlayerOne ? revealState.ready_player_two : revealState.ready_player_one;

    const playerOne = normalizeRevealPlayer(reveal.player_one, {
      user_id: room.player_one_id,
      pseudo: room.player_one_pseudo,
    });
    const playerTwo = normalizeRevealPlayer(reveal.player_two, {
      user_id: room.player_two_id,
      pseudo: room.player_two_pseudo ?? "Opponent",
    });
    const winner: ArenaRoundWinner =
      reveal.winner === "player_one" || reveal.winner === "player_two" || reveal.winner === "draw"
        ? reveal.winner
        : resolveRoundWinner(playerOne.points, playerTwo.points);
    const roundResult = parseObject<ArenaRoundResultStructured>(reveal.round_result) ?? {
      question: reveal.question,
      correct_answer: reveal.correct_answer,
      explanation: reveal.explanation,
      player1_answer: playerOne.answer,
      player2_answer: playerTwo.answer,
      player1_time: playerOne.response_time_ms,
      player2_time: playerTwo.response_time_ms,
      winner,
    };

    return {
      round_index: reveal.round_index,
      topic: reveal.topic || topicDisplay.topic,
      subtopic: reveal.subtopic || topicDisplay.subtopic,
      question: reveal.question,
      correct_answer: reveal.correct_answer,
      explanation: reveal.explanation,
      answer_mode: reveal.answer_mode,
      banner: bannerForUser(reveal.banner_key, role),
      winner: winnerForUser(winner, role),
      round_result: roundResult,
      evaluation: {
        started_at: revealState.started_at,
        min_duration_ms: revealState.min_duration_ms,
        remaining_ms: remainingMs,
        ready_you: readyYou,
        ready_opponent: readyOpponent,
        both_ready: revealState.ready_player_one && revealState.ready_player_two,
      },
      you: isPlayerOne ? playerOne : playerTwo,
      opponent: isPlayerOne ? playerTwo : playerOne,
    };
  })();

  const topicVotePublic = (() => {
    if (!topicVote) return null;
    const counts = computeTopicVoteCounts(topicVote.options, topicVote.votes);
    const deadlineMs = Date.parse(topicVote.deadline_at);
    const secondsLeft = Number.isFinite(deadlineMs)
      ? Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
      : 0;
    return {
      options: topicVote.options.map((option) => ({
        id: option.id,
        topic: option.topic,
        subtopic: option.subtopic,
        category: option.category,
        difficulty: option.difficulty,
        votes: counts[option.id] ?? 0,
      })),
      voted_option_id: topicVote.votes[userId] ?? null,
      selected_option_id: topicVote.selected_option_id,
      deadline_at: topicVote.deadline_at,
      seconds_left: secondsLeft,
      locked: topicVote.locked,
    };
  })();

  return {
    id: room.id,
    game_mode: gameMode,
    answer_input_mode: answerInputMode,
    status: room.status,
    topic: topicDisplay.topic,
    difficulty: room.difficulty,
    total_questions: room.total_questions,
    timer_seconds: room.timer_seconds,
    current_question_index: room.current_question_index,
    current_question: toPublicArenaQuestion(currentQuestionObject),
    round_started_at: room.round_started_at,
    waiting_for_opponent: !room.player_two_id,
    you_role: role,
    you: {
      user_id: isPlayerOne ? room.player_one_id : (room.player_two_id ?? ""),
      pseudo: isPlayerOne ? room.player_one_pseudo : (room.player_two_pseudo ?? ""),
      score: isPlayerOne ? room.score_player_one : room.score_player_two,
      streak: isPlayerOne ? room.streak_player_one : room.streak_player_two,
      answered: isPlayerOne ? room.player_one_answered : room.player_two_answered,
    },
    opponent:
      room.player_two_id === null
        ? null
        : {
            user_id: isPlayerOne ? room.player_two_id : room.player_one_id,
            pseudo: isPlayerOne ? (room.player_two_pseudo ?? "Opponent") : room.player_one_pseudo,
            score: isPlayerOne ? room.score_player_two : room.score_player_one,
            streak: isPlayerOne ? room.streak_player_two : room.streak_player_one,
            answered: isPlayerOne ? room.player_two_answered : room.player_one_answered,
          },
    reveal: revealPublic,
    topic_display: topicDisplay,
    topic_vote: topicVotePublic,
    matchmaking: {
      players_searching: playersSearching,
      estimated_wait_seconds: estimatedWaitSeconds,
      search_window_seconds: searchWindowSeconds,
      search_expires_at: searchExpiresAt,
      short_window: shortWindow,
    },
    lifecycle_event:
      typeof metadata.lifecycle_event === "string" && metadata.lifecycle_event.trim().length > 0
        ? metadata.lifecycle_event.trim()
        : null,
    presence: {
      you_online: isPresenceFresh(youSeenAt),
      opponent_online: isPresenceFresh(opponentSeenAt),
      you_seen_at: youSeenAt,
      opponent_seen_at: opponentSeenAt,
    },
    history,
    summary,
    created_at: room.created_at,
    updated_at: room.updated_at,
  };
};

const readRoomById = async (roomId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select(ROOM_SELECT_COLUMNS)
    .eq("id", roomId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data?.id) {
    throw new Error("Multiplayer room not found.");
  }
  return data as ArenaMultiplayerRoomRow;
};

const readRoomByIdForUser = async (roomId: string, userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select(ROOM_SELECT_COLUMNS)
    .eq("id", roomId)
    .or(`player_one_id.eq.${userId},player_two_id.eq.${userId}`)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data?.id) {
    throw new Error("Multiplayer room not found.");
  }
  return data as ArenaMultiplayerRoomRow;
};

const upsertMatchmakingStats = async (room: ArenaMultiplayerRoomRow) => {
  const adminClient = getSupabaseAdminClient();
  const metadata = getMetadata(room);
  const gameMode = asGameMode(room.game_mode);
  const answerInputMode = gameMode === "flag" ? parseFlagAnswerMode(metadata) : "mcq";
  const playersSearching = await estimatePlayersSearching(gameMode, answerInputMode);
  const estimatedWaitSeconds =
    playersSearching <= 0
      ? Math.round(MATCH_SHORT_WAIT_WINDOW_MS / 1000)
      : Math.max(4, Math.min(45, Math.round(4 + playersSearching * 1.8)));
  const currentStats = parseMatchmakingStats(metadata);
  const currentPlayersSearching = Number.isFinite(Number(currentStats.players_searching))
    ? clampInt(Number(currentStats.players_searching), 0, 9999)
    : null;
  const currentEstimatedWaitSeconds = Number.isFinite(Number(currentStats.estimated_wait_seconds))
    ? clampInt(Number(currentStats.estimated_wait_seconds), 1, 120)
    : null;
  const windowSeconds = Number.isFinite(Number(currentStats.search_window_seconds))
    ? clampInt(Number(currentStats.search_window_seconds), 1, 120)
    : Math.round((currentStats.short_window ? MATCH_SHORT_WAIT_WINDOW_MS : MATCH_NORMAL_WAIT_WINDOW_MS) / 1000);
  const defaultExpiryIso = new Date(
    parseTimestampMs(room.created_at) + resolveSearchWindowMs(currentStats)
  ).toISOString();
  const searchExpiresAt = currentStats.search_expires_at ?? defaultExpiryIso;
  const shortWindow = Boolean(currentStats.short_window);
  if (
    currentPlayersSearching === playersSearching &&
    currentEstimatedWaitSeconds === estimatedWaitSeconds
  ) {
    return room;
  }

  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      metadata: {
        ...metadata,
        matchmaking: {
          players_searching: playersSearching,
          estimated_wait_seconds: estimatedWaitSeconds,
          search_window_seconds: windowSeconds,
          search_expires_at: searchExpiresAt,
          short_window: shortWindow,
        },
      },
    })
    .eq("id", room.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) return room;
  return data as ArenaMultiplayerRoomRow;
};

const refreshMatchmakingStatsIfNeeded = async (room: ArenaMultiplayerRoomRow) => {
  if (room.status !== "waiting" && room.status !== "matched") {
    return room;
  }
  return upsertMatchmakingStats(room);
};

const touchRoomPresence = async (room: ArenaMultiplayerRoomRow, userId: string) => {
  const role = ensureRole(room, userId);
  const adminClient = getSupabaseAdminClient();
  const metadata = getMetadata(room);
  const presence = parsePresence(metadata);
  const nowIso = new Date().toISOString();
  const nextPresence: ArenaPresenceState = {
    ...presence,
    player_one_seen_at: role === "player_one" ? nowIso : presence.player_one_seen_at,
    player_two_seen_at: role === "player_two" ? nowIso : presence.player_two_seen_at,
    heartbeat_every_ms: MATCH_HEARTBEAT_MS,
  };
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      metadata: {
        ...metadata,
        presence: nextPresence,
      },
    })
    .eq("id", room.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) return room;
  return data as ArenaMultiplayerRoomRow;
};

const abandonRoom = async (
  room: ArenaMultiplayerRoomRow,
  reason: string
): Promise<ArenaMultiplayerRoomRow> => {
  const adminClient = getSupabaseAdminClient();
  const metadata = getMetadata(room);
  await logOrphanRoomEvent({
    roomId: room.id,
    reason,
    status: room.status,
    playerOneId: room.player_one_id,
    playerTwoId: room.player_two_id,
  });
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      status: "abandoned",
      finished_at: new Date().toISOString(),
      round_started_at: null,
      metadata: {
        ...metadata,
        lifecycle_event: `abandoned:${reason}`,
      },
    })
    .eq("id", room.id)
    .neq("status", "finished")
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) return room;
  return data as ArenaMultiplayerRoomRow;
};

const cleanupWaitingAndMatchedRooms = async () => {
  const adminClient = getSupabaseAdminClient();
  const nowMs = Date.now();
  const sinceIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .select(ROOM_SELECT_COLUMNS)
    .in("status", ["waiting", "matched", "active", "revealing", "abandoned"])
    .gte("created_at", sinceIso);
  if (error) return;
  for (const row of (data as ArenaMultiplayerRoomRow[] | null) ?? []) {
    if (row.status === "abandoned") {
      const abandonedAtMs = parseTimestampMs(row.finished_at ?? row.updated_at ?? row.created_at);
      if (abandonedAtMs > 0 && nowMs - abandonedAtMs > ABANDONED_ROOM_RETENTION_MS) {
        await adminClient.from("arena_multiplayer_rooms").delete().eq("id", row.id);
      }
      continue;
    }

    const metadata = getMetadata(row);
    const presence = parsePresence(metadata);
    const searchExpiryMs = resolveSearchExpiryMs(row, metadata);
    const isExpiredWaiting = row.status === "waiting" && Date.now() > searchExpiryMs;
    const staleQueueEntry = row.status === "waiting" && isQueueEntryStale(row);
    const queueExpiredReason =
      parseMatchmakingStats(metadata).short_window && isExpiredWaiting
        ? "no_players_available"
        : "waiting_timeout";
    const oneFresh = isPresenceFresh(presence.player_one_seen_at);
    const twoFresh = row.player_two_id ? isPresenceFresh(presence.player_two_seen_at) : false;
    const oneAlive = isPresenceFresh(presence.player_one_seen_at, MATCH_DISCONNECT_GRACE_MS);
    const twoAlive = row.player_two_id
      ? isPresenceFresh(presence.player_two_seen_at, MATCH_DISCONNECT_GRACE_MS)
      : false;
    const activePresenceLost =
      (row.status === "active" || row.status === "revealing") &&
      row.player_two_id !== null &&
      (!oneAlive || !twoAlive);

    if (
      isExpiredWaiting ||
      staleQueueEntry ||
      (row.status === "waiting" && !oneFresh) ||
      (row.status === "matched" && (!oneFresh || !twoFresh)) ||
      activePresenceLost
    ) {
      await abandonRoom(
        row,
        isExpiredWaiting ? queueExpiredReason : staleQueueEntry ? "queue_entry_stale" : "stale_presence"
      );
    }
  }
};

const scheduleMatchmakingCleanup = () => {
  const nowMs = Date.now();
  if (matchmakingCleanupInFlight) {
    return;
  }
  if (nowMs - lastMatchmakingCleanupAtMs < MATCHMAKING_CLEANUP_THROTTLE_MS) {
    return;
  }
  matchmakingCleanupInFlight = cleanupWaitingAndMatchedRooms()
    .catch(() => undefined)
    .finally(() => {
      lastMatchmakingCleanupAtMs = Date.now();
      matchmakingCleanupInFlight = null;
    });
};

const isMissingRpcFunctionError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybeCode = (error as { code?: unknown }).code;
  const maybeMessage = (error as { message?: unknown }).message;
  if (typeof maybeCode === "string" && maybeCode === "PGRST202") {
    return true;
  }
  if (typeof maybeMessage !== "string") {
    return false;
  }
  const normalized = maybeMessage.toLowerCase();
  return (
    normalized.includes("could not find the function") ||
    normalized.includes("function public.arena_claim_waiting_room_atomic")
  );
};

const readClaimedRoomId = (value: unknown): string | null => {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }

  if (Array.isArray(value)) {
    const first = value[0];
    if (typeof first === "string" && first.length > 0) {
      return first;
    }
    if (first && typeof first === "object") {
      const fromNamed = (first as Record<string, unknown>).arena_claim_waiting_room_atomic;
      if (typeof fromNamed === "string" && fromNamed.length > 0) {
        return fromNamed;
      }
    }
    return null;
  }

  if (value && typeof value === "object") {
    const fromNamed = (value as Record<string, unknown>).arena_claim_waiting_room_atomic;
    if (typeof fromNamed === "string" && fromNamed.length > 0) {
      return fromNamed;
    }
  }

  return null;
};

const claimWaitingRoomAtomically = async (input: {
  userId: string;
  gameMode: ArenaMultiplayerGameMode;
  answerInputMode: ArenaFlagAnswerInputMode;
}): Promise<string | null> => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient.rpc("arena_claim_waiting_room_atomic", {
    p_user_id: input.userId,
    p_game_mode: input.gameMode,
    p_answer_input_mode: input.answerInputMode,
  });

  if (error) {
    if (isMissingRpcFunctionError(error)) {
      return null;
    }
    throw new Error(error.message);
  }

  return readClaimedRoomId(data);
};

const createTopicVoteState = (difficulty: number): ArenaTopicVoteState => {
  const options = buildTopicVoteOptions(difficulty);
  return {
    options,
    votes: {},
    counts: computeTopicVoteCounts(options, {}),
    deadline_at: new Date(Date.now() + TOPIC_VOTE_WINDOW_MS).toISOString(),
    locked: false,
    selected_option_id: null,
  };
};

const maybeFinalizeMatchedRoomTopic = async (room: ArenaMultiplayerRoomRow) => {
  if (room.status !== "matched" || !room.player_two_id) return room;
  const metadata = getMetadata(room);
  const presence = parsePresence(metadata);
  if (!isPresenceFresh(presence.player_one_seen_at) || !isPresenceFresh(presence.player_two_seen_at)) {
    return abandonRoom(room, "presence_lost_during_matchmaking");
  }

  if (asGameMode(room.game_mode) === "flag") {
    return activateRoomRound(room, 1);
  }

  const topicVote = parseTopicVote(metadata);
  if (!topicVote) return room;

  const nowMs = Date.now();
  const deadlineMs = Date.parse(topicVote.deadline_at);
  const bothVoted =
    typeof topicVote.votes[room.player_one_id] === "string" &&
    typeof topicVote.votes[room.player_two_id] === "string";
  const expired = Number.isFinite(deadlineMs) ? nowMs >= deadlineMs : false;
  if (!bothVoted && !expired) {
    return room;
  }

  const winnerOption = pickWinningTopicOption(topicVote);
  if (!winnerOption) return room;

  const counts = computeTopicVoteCounts(topicVote.options, topicVote.votes);
  const lockedVote: ArenaTopicVoteState = {
    ...topicVote,
    counts,
    locked: true,
    selected_option_id: winnerOption.id,
  };
  const nextTopic = winnerOption.subtopic
    ? `${winnerOption.topic} - ${winnerOption.subtopic}`
    : winnerOption.topic;

  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      topic: nextTopic,
      metadata: {
        ...metadata,
        topic_profile: {
          topic: winnerOption.topic,
          subtopic: winnerOption.subtopic,
          difficulty: winnerOption.difficulty,
        },
        topic_vote: lockedVote,
      },
    })
    .eq("id", room.id)
    .eq("status", "matched")
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) {
    return room;
  }
  const updated = data as ArenaMultiplayerRoomRow;
  return activateRoomRound(updated, 1);
};

const ensureRoundQuestion = async (room: ArenaMultiplayerRoomRow, roundIndex: number) => {
  if (asGameMode(room.game_mode) === "flag") {
    const metadata = getMetadata(room);
    const batch = generateFlagQuestionBatch({
      difficulty: clampInt(room.difficulty, 1, 10),
      totalQuestions: Math.max(roundIndex, 1),
      variationKey: `${room.id}:fallback`,
      answerMode: resolveFlagQuestionAnswerMode(metadata),
    });
    const fromBatch = batch[roundIndex - 1] ?? batch[0];
    if (fromBatch) {
      return fromBatch;
    }
  }

  const topic = room.topic?.trim().length > 0 ? room.topic : "General Knowledge";
  return generateArenaQuestion({
    topic,
    difficulty: clampInt(room.difficulty, 1, 10),
    questionIndex: roundIndex,
    totalQuestions: room.total_questions,
    variationKey: `${room.id}:${roundIndex}`,
    mode: room.topic?.trim().length > 0 ? "fixed" : "random",
  });
};

const ensureRoundSecret = async (
  roomId: string,
  roundIndex: number,
  question: ArenaQuestionInternal
) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient
    .from("arena_multiplayer_round_secrets")
    .upsert(
      {
        room_id: roomId,
        round_index: roundIndex,
        answer_mode: question.answer_mode,
        correct_answer: question.correct_answer,
        accepted_answers: question.accepted_answers,
        explanation: question.explanation,
      },
      { onConflict: "room_id,round_index" }
    );
  if (error) {
    throw new Error(error.message);
  }
};

const ensureRoomQuestionPlan = async (room: ArenaMultiplayerRoomRow) => {
  const metadata = getMetadata(room);
  const existingPlan = parseQuestionPlan(metadata);
  if (existingPlan.length >= room.total_questions) {
    return room;
  }

  const roomMode = asGameMode(room.game_mode);
  let generatedQuestions: ArenaQuestionInternal[] = [];

  if (roomMode === "flag") {
    const answerMode = resolveFlagQuestionAnswerMode(metadata);
    generatedQuestions = generateFlagQuestionBatch({
      difficulty: clampInt(room.difficulty, 1, 10),
      totalQuestions: room.total_questions,
      variationKey: room.id,
      answerMode,
    });
  } else {
    const mode: ArenaGenerationMode = room.topic?.trim().length > 0 ? "fixed" : "random";
    for (let roundIndex = 1; roundIndex <= room.total_questions; roundIndex += 1) {
      const question = await generateArenaQuestion({
        topic: room.topic ?? "",
        difficulty: clampInt(room.difficulty, 1, 10),
        questionIndex: roundIndex,
        totalQuestions: room.total_questions,
        variationKey: room.id,
        mode,
      });
      generatedQuestions.push(question);
    }
  }

  for (let index = 0; index < generatedQuestions.length; index += 1) {
    const question = generatedQuestions[index];
    if (!question) continue;
    await ensureRoundSecret(room.id, index + 1, question);
  }

  const questionPlanPublic = generatedQuestions.map((question, index) => {
    const publicQuestion = toPublicArenaQuestion(question);
    return {
      round_index: index + 1,
      question: publicQuestion?.question ?? question.question,
      options: publicQuestion?.options ?? question.options,
      answer_mode: (publicQuestion?.answer_mode ?? question.answer_mode) as ArenaMultiplayerAnswerMode,
      echo_taunt: publicQuestion?.echo_taunt ?? question.echo_taunt,
      difficulty: clampInt(publicQuestion?.difficulty ?? question.difficulty, 1, 10),
      flag_emoji: publicQuestion?.flag_emoji,
      flag_iso2: publicQuestion?.flag_iso2,
      flag_image_url: publicQuestion?.flag_image_url,
    };
  });

  const adminClient = getSupabaseAdminClient();
  const generatedTopic = getArenaMatchTopicProfile(room.id);
  const nextTopic =
    roomMode === "flag"
      ? "Flag Game"
      : room.topic?.trim().length > 0
      ? room.topic
      : generatedTopic?.topic?.trim().length
        ? generatedTopic.topic.trim()
        : room.topic;
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      topic: nextTopic,
      metadata: {
        ...metadata,
        topic_profile: generatedTopic ?? undefined,
        question_plan_public: questionPlanPublic,
      },
    })
    .eq("id", room.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();

  if (error || !data?.id) {
    throw new Error(error?.message ?? "Failed to persist multiplayer question plan.");
  }
  return data as ArenaMultiplayerRoomRow;
};

const activateRoomRound = async (room: ArenaMultiplayerRoomRow, roundIndex: number) => {
  const adminClient = getSupabaseAdminClient();
  const preparedRoom = await ensureRoomQuestionPlan(room);
  const metadata = getMetadata(preparedRoom);
  const roomGameMode = asGameMode(preparedRoom.game_mode);
  const questionPlan = parseQuestionPlan(metadata);
  const plannedCandidate = questionPlan.find((entry) => entry.round_index === roundIndex) ?? null;
  const canUsePlannedQuestion =
    plannedCandidate !== null &&
    (roomGameMode !== "flag" ||
      (plannedCandidate.answer_mode === "mcq" &&
        Array.isArray(plannedCandidate.options) &&
        plannedCandidate.options.length === 4));
  const plannedPublic = canUsePlannedQuestion ? plannedCandidate : null;

  let question: ArenaQuestionInternal;
  if (plannedPublic) {
    const secret = await getRoundSecret(preparedRoom.id, roundIndex);
    if (!secret) {
      throw new Error("Missing round secret for planned multiplayer question.");
    }
    const acceptedAnswers = parseArray<string>(secret.accepted_answers).filter(
      (value) => typeof value === "string" && value.trim().length > 0
    );
    question = {
      question: plannedPublic.question,
      options: plannedPublic.answer_mode === "mcq" ? plannedPublic.options : [],
      answer_mode: plannedPublic.answer_mode,
      correct_answer: secret.correct_answer,
      accepted_answers: acceptedAnswers,
      explanation: secret.explanation ?? "",
      echo_answer: secret.correct_answer,
      echo_taunt: plannedPublic.echo_taunt,
      difficulty: clampInt(plannedPublic.difficulty, 1, 10),
      flag_emoji: plannedPublic.flag_emoji,
      flag_iso2: plannedPublic.flag_iso2,
      flag_image_url: plannedPublic.flag_image_url,
    };
  } else {
    question = await ensureRoundQuestion(preparedRoom, roundIndex);
    await ensureRoundSecret(preparedRoom.id, roundIndex, question);
  }

  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      status: "active",
      current_question_index: roundIndex,
      current_question: toPublicArenaQuestion(question),
      round_started_at: new Date().toISOString(),
      player_one_answered: false,
      player_two_answered: false,
      reveal_payload: null,
      metadata: {
        ...metadata,
        reveal_state: undefined,
      },
      started_at: preparedRoom.started_at ?? new Date().toISOString(),
    })
    .eq("id", preparedRoom.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) {
    throw new Error(error?.message ?? "Failed to activate multiplayer round.");
  }
  return data as ArenaMultiplayerRoomRow;
};

const getRoundSecret = async (roomId: string, roundIndex: number) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_round_secrets")
    .select("room_id, round_index, answer_mode, correct_answer, accepted_answers, explanation")
    .eq("room_id", roomId)
    .eq("round_index", roundIndex)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as ArenaRoundSecretRow | null) ?? null;
};

const getRoundAnswers = async (roomId: string, roundIndex: number) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_answers")
    .select("id, room_id, round_index, user_id, answer, timed_out, response_time_ms, verdict, points, locked_at, created_at")
    .eq("room_id", roomId)
    .eq("round_index", roundIndex);
  if (error) {
    throw new Error(error.message);
  }
  return (data as ArenaMultiplayerAnswerRow[] | null) ?? [];
};

const insertAnswer = async (input: {
  roomId: string;
  roundIndex: number;
  userId: string;
  answer: string;
  timedOut: boolean;
  responseTimeMs: number;
}) => {
  const adminClient = getSupabaseAdminClient();
  const payload = {
    room_id: input.roomId,
    round_index: input.roundIndex,
    user_id: input.userId,
    answer: normalizeAnswerText(input.answer),
    timed_out: input.timedOut,
    response_time_ms: clampInt(input.responseTimeMs, 0, 180_000),
    verdict: null,
    points: 0,
  };

  const { error } = await adminClient.from("arena_multiplayer_answers").insert(payload);
  if (error) {
    if (typeof error.message === "string" && error.message.toLowerCase().includes("duplicate")) {
      throw new Error("Answer already submitted for this round.");
    }
    throw new Error(error.message);
  }
};

const persistAnswerVerdict = async (input: {
  answerId: string;
  verdict: ArenaVerdict;
  points: number;
}) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient
    .from("arena_multiplayer_answers")
    .update({
      verdict: input.verdict,
      points: input.points,
    })
    .eq("id", input.answerId);
  if (error) {
    throw new Error(error.message);
  }
};

const buildQuestionInternalForRound = (
  room: ArenaMultiplayerRoomRow,
  secret: ArenaRoundSecretRow
): ArenaQuestionInternal => {
  const publicQuestion =
    room.current_question && typeof room.current_question === "object"
      ? (room.current_question as ArenaQuestionPublic)
      : null;

  const acceptedAnswers = parseArray<string>(secret.accepted_answers).filter(
    (value) => typeof value === "string" && value.trim().length > 0
  );

  return {
    question: publicQuestion?.question ?? "Question unavailable",
    options: Array.isArray(publicQuestion?.options) ? publicQuestion.options : [],
    answer_mode: asAnswerMode(publicQuestion?.answer_mode),
    correct_answer: secret.correct_answer,
    accepted_answers: acceptedAnswers,
    explanation: secret.explanation ?? "",
    echo_answer: secret.correct_answer,
    echo_taunt: "",
    difficulty: clampInt(publicQuestion?.difficulty ?? room.difficulty, 1, 10),
  };
};

const evaluateAndRevealRound = async (room: ArenaMultiplayerRoomRow, forceTimeout: boolean) => {
  if (room.status === "revealing" || room.status === "finished") {
    return room;
  }

  if (room.status !== "active") {
    return room;
  }

  if (!room.player_two_id) {
    return room;
  }

  const roundIndex = room.current_question_index;
  if (roundIndex <= 0) {
    return room;
  }

  const secret = await getRoundSecret(room.id, roundIndex);
  if (!secret) {
    throw new Error("Missing round secret for evaluation.");
  }

  let answers = await getRoundAnswers(room.id, roundIndex);
  const byUser = new Map<string, ArenaMultiplayerAnswerRow>();
  for (const answer of answers) {
    byUser.set(answer.user_id, answer);
  }

  const timeoutMs = room.timer_seconds * 1000;
  if (!byUser.has(room.player_one_id) && forceTimeout) {
    try {
      await insertAnswer({
        roomId: room.id,
        roundIndex,
        userId: room.player_one_id,
        answer: "",
        timedOut: true,
        responseTimeMs: timeoutMs,
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.toLowerCase().includes("already submitted")) {
        throw error;
      }
    }
  }
  if (!byUser.has(room.player_two_id) && forceTimeout) {
    try {
      await insertAnswer({
        roomId: room.id,
        roundIndex,
        userId: room.player_two_id,
        answer: "",
        timedOut: true,
        responseTimeMs: timeoutMs,
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.toLowerCase().includes("already submitted")) {
        throw error;
      }
    }
  }

  answers = await getRoundAnswers(room.id, roundIndex);
  const answerOne = answers.find((item) => item.user_id === room.player_one_id) ?? null;
  const answerTwo = answers.find((item) => item.user_id === room.player_two_id) ?? null;

  if (!answerOne || !answerTwo) {
    return room;
  }

  const question = buildQuestionInternalForRound(room, secret);
  const evaluationOne = evaluateArenaAnswer({
    question,
    answer: answerOne.answer,
    timedOut: answerOne.timed_out,
  });
  const evaluationTwo = evaluateArenaAnswer({
    question,
    answer: answerTwo.answer,
    timedOut: answerTwo.timed_out,
  });

  await persistAnswerVerdict({
    answerId: answerOne.id,
    verdict: evaluationOne.verdictUser,
    points: evaluationOne.pointsUser,
  });
  await persistAnswerVerdict({
    answerId: answerTwo.id,
    verdict: evaluationTwo.verdictUser,
    points: evaluationTwo.pointsUser,
  });

  const scoreOne = room.score_player_one + evaluationOne.pointsUser;
  const scoreTwo = room.score_player_two + evaluationTwo.pointsUser;
  const streakOne = evaluationOne.verdictUser === "correct" ? room.streak_player_one + 1 : 0;
  const streakTwo = evaluationTwo.verdictUser === "correct" ? room.streak_player_two + 1 : 0;

  const roundWinner = resolveRoundWinner(evaluationOne.pointsUser, evaluationTwo.pointsUser);
  const bannerKey: ArenaRevealPayload["banner_key"] =
    roundWinner === "draw"
      ? "balanced"
      : roundWinner === "player_one"
        ? "player_one_dominates"
        : "player_two_dominates";

  const topicDisplay = getTopicDisplay(room);

  const roundResult: ArenaRoundResultStructured = {
    question: question.question,
    correct_answer: question.correct_answer,
    explanation: question.explanation ?? "",
    player1_answer: answerOne.answer,
    player2_answer: answerTwo.answer,
    player1_time: answerOne.response_time_ms,
    player2_time: answerTwo.response_time_ms,
    winner: roundWinner,
  };

  const revealPayload: ArenaRevealPayload = {
    round_index: roundIndex,
    topic: topicDisplay.topic,
    subtopic: topicDisplay.subtopic,
    question: question.question,
    answer_mode: asAnswerMode(question.answer_mode),
    correct_answer: question.correct_answer,
    explanation: question.explanation ?? "",
    winner: roundWinner,
    banner_key: bannerKey,
    player_one: {
      user_id: room.player_one_id,
      pseudo: room.player_one_pseudo,
      answer: answerOne.answer,
      verdict: evaluationOne.verdictUser,
      points: evaluationOne.pointsUser,
      response_time_ms: answerOne.response_time_ms,
      timed_out: answerOne.timed_out,
    },
    player_two: {
      user_id: room.player_two_id,
      pseudo: room.player_two_pseudo ?? "Opponent",
      answer: answerTwo.answer,
      verdict: evaluationTwo.verdictUser,
      points: evaluationTwo.pointsUser,
      response_time_ms: answerTwo.response_time_ms,
      timed_out: answerTwo.timed_out,
    },
    round_result: roundResult,
  };

  const metadata = getMetadata(room);
  const roundHistory = parseArray<ArenaRoundHistoryRow>(metadata.round_history);
  const nextHistory = [
    ...roundHistory,
    {
      round_index: revealPayload.round_index,
      topic: revealPayload.topic,
      subtopic: revealPayload.subtopic,
      question: revealPayload.question,
      correct_answer: revealPayload.correct_answer,
      explanation: revealPayload.explanation,
      answer_mode: revealPayload.answer_mode,
      winner: revealPayload.winner,
      player_one: revealPayload.player_one,
      player_two: revealPayload.player_two,
      round_result: revealPayload.round_result,
    },
  ];
  const revealStartedAt = new Date().toISOString();
  const revealState: ArenaRevealState = {
    round_index: roundIndex,
    started_at: revealStartedAt,
    min_duration_ms: REVEAL_MIN_DURATION_MS,
    ready_player_one: false,
    ready_player_two: false,
  };

  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      status: "revealing",
      reveal_payload: revealPayload,
      score_player_one: scoreOne,
      score_player_two: scoreTwo,
      streak_player_one: streakOne,
      streak_player_two: streakTwo,
      player_one_answered: true,
      player_two_answered: true,
      round_started_at: null,
      metadata: {
        ...metadata,
        round_history: nextHistory,
        reveal_state: revealState,
      },
    })
    .eq("id", room.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();

  if (error || !data?.id) {
    throw new Error(error?.message ?? "Failed to reveal multiplayer round.");
  }

  return data as ArenaMultiplayerRoomRow;
};

const computeMatchOutcome = (room: ArenaMultiplayerRoomRow) => {
  if (room.score_player_one > room.score_player_two) {
    return "player_one";
  }
  if (room.score_player_two > room.score_player_one) {
    return "player_two";
  }
  return "draw";
};

const toPublicPlayerProfile = (profile: ArenaPlayerProfileRow): ArenaPlayerProfile => {
  const division = rankDivisionFromElo(profile.elo_rating).division;
  return {
    user_id: profile.user_id,
    mode: "quiz",
    pseudo: profile.pseudo,
    total_duels: profile.total_duels,
    wins: profile.wins,
    losses: profile.losses,
    draws: profile.draws,
    best_streak: profile.best_streak,
    current_streak: profile.current_streak,
    win_streak: profile.current_streak,
    avg_accuracy: profile.avg_accuracy,
    elo_rating: profile.elo_rating,
    division,
    division_progress: computeDivisionProgress(profile.elo_rating),
  };
};

const getOrCreatePlayerProfile = async (userId: string, pseudo: string) => {
  const adminClient = getSupabaseAdminClient();
  const cleanPseudo = normalizePseudo(pseudo);
  const { data, error } = await adminClient
    .from("arena_player_profiles")
    .upsert(
      {
        user_id: userId,
        pseudo: cleanPseudo,
      },
      { onConflict: "user_id" }
    )
    .select(
      "user_id, pseudo, total_duels, wins, losses, draws, best_streak, current_streak, avg_accuracy, elo_rating"
    )
    .single();
  if (error || !data?.user_id) {
    throw new Error(error?.message ?? "Failed to upsert player profile.");
  }
  return data as ArenaPlayerProfileRow;
};

const getOrCreateArenaModeStat = async (
  userId: string,
  pseudo: string,
  mode: ArenaMultiplayerGameMode
) => {
  const adminClient = getSupabaseAdminClient();
  const cleanPseudo = normalizePseudo(pseudo);
  const { data, error } = await adminClient
    .from("arena_stats")
    .upsert(
      {
        user_id: userId,
        mode,
        pseudo: cleanPseudo,
      },
      { onConflict: "user_id,mode" }
    )
    .select(
      "user_id, mode, pseudo, total_matches, wins, losses, draws, best_streak, current_streak, avg_accuracy, elo_points"
    )
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "Failed to upsert arena mode stats.");
  }
  return {
    ...(data as ArenaModeStatRow),
    mode: asGameMode((data as ArenaModeStatRow).mode),
  } satisfies ArenaModeStatRow;
};

const toPublicModeBucket = (row: ArenaModeStatRow) => {
  const division = rankDivisionFromElo(row.elo_points).division;
  return {
    total_duels: row.total_matches,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    avg_accuracy: row.avg_accuracy,
    elo_rating: row.elo_points,
    division,
    division_progress: computeDivisionProgress(row.elo_points),
    best_streak: row.best_streak,
    current_streak: row.current_streak,
  };
};

const buildProfileFromModeStats = (input: {
  userId: string;
  pseudo: string;
  mode: ArenaMultiplayerGameMode;
  quiz: ArenaModeStatRow;
  flag: ArenaModeStatRow;
}) => {
  const active = input.mode === "flag" ? input.flag : input.quiz;
  const division = rankDivisionFromElo(active.elo_points).division;
  return {
    user_id: input.userId,
    mode: input.mode,
    pseudo: input.pseudo,
    total_duels: active.total_matches,
    wins: active.wins,
    losses: active.losses,
    draws: active.draws,
    best_streak: active.best_streak,
    current_streak: active.current_streak,
    win_streak: active.current_streak,
    avg_accuracy: active.avg_accuracy,
    elo_rating: active.elo_points,
    division,
    division_progress: computeDivisionProgress(active.elo_points),
    by_mode: {
      quiz: toPublicModeBucket(input.quiz),
      flag: toPublicModeBucket(input.flag),
    },
  } satisfies ArenaPlayerProfile;
};

const periodStartIso = (period: ArenaLeaderboardPeriod) => {
  const now = new Date();
  if (period === "all") {
    return null;
  }
  if (period === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.toISOString();
  }
  const days = period === "7d" ? 7 : 30;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
};

export const getArenaLeaderboard = async (input?: {
  mode?: ArenaMultiplayerGameMode;
  period?: ArenaLeaderboardPeriod;
}): Promise<ArenaLeaderboard> => {
  const mode = asGameMode(input?.mode);
  const period: ArenaLeaderboardPeriod =
    input?.period === "today" || input?.period === "7d" || input?.period === "30d" || input?.period === "all"
      ? input.period
      : "7d";
  const adminClient = getSupabaseAdminClient();

  const activeSinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: activeRows, error: activeError } = await adminClient
    .from("arena_multiplayer_rooms")
    .select("player_one_id, player_two_id")
    .eq("status", "finished")
    .eq("game_mode", mode)
    .not("player_two_id", "is", null)
    .gte("finished_at", activeSinceIso);
  if (activeError) {
    throw new Error(activeError.message);
  }
  const activePlayers = new Set<string>();
  for (const row of activeRows ?? []) {
    const one = (row as { player_one_id?: unknown }).player_one_id;
    const two = (row as { player_two_id?: unknown }).player_two_id;
    if (typeof one === "string" && one.length > 0) activePlayers.add(one);
    if (typeof two === "string" && two.length > 0) activePlayers.add(two);
  }
  const activeRankedPlayers7d = activePlayers.size;
  const visibility: ArenaLeaderboard["visibility"] = activeRankedPlayers7d < 20 ? "beta" : "public";

  const { data: rankingRows, error: rankingError } = await adminClient
    .from("arena_stats")
    .select("user_id, pseudo, wins, losses, draws, elo_points, updated_at")
    .eq("mode", mode)
    .order("elo_points", { ascending: false })
    .limit(200);
  if (rankingError) {
    throw new Error(rankingError.message);
  }

  const periodStats = new Map<string, { wins: number; losses: number; draws: number }>();
  const periodSinceIso = periodStartIso(period);
  if (periodSinceIso) {
    const query = adminClient
      .from("arena_multiplayer_rooms")
      .select("player_one_id, player_two_id, score_player_one, score_player_two, finished_at")
      .eq("status", "finished")
      .eq("game_mode", mode)
      .not("player_two_id", "is", null)
      .gte("finished_at", periodSinceIso);
    const { data: periodRows, error: periodError } = await query;
    if (periodError) {
      throw new Error(periodError.message);
    }
    for (const row of periodRows ?? []) {
      const playerOneId = (row as { player_one_id?: unknown }).player_one_id;
      const playerTwoId = (row as { player_two_id?: unknown }).player_two_id;
      const scoreOne = Number((row as { score_player_one?: unknown }).score_player_one);
      const scoreTwo = Number((row as { score_player_two?: unknown }).score_player_two);
      if (
        typeof playerOneId !== "string" ||
        typeof playerTwoId !== "string" ||
        !Number.isFinite(scoreOne) ||
        !Number.isFinite(scoreTwo)
      ) {
        continue;
      }
      const one = periodStats.get(playerOneId) ?? { wins: 0, losses: 0, draws: 0 };
      const two = periodStats.get(playerTwoId) ?? { wins: 0, losses: 0, draws: 0 };
      if (scoreOne > scoreTwo) {
        one.wins += 1;
        two.losses += 1;
      } else if (scoreTwo > scoreOne) {
        two.wins += 1;
        one.losses += 1;
      } else {
        one.draws += 1;
        two.draws += 1;
      }
      periodStats.set(playerOneId, one);
      periodStats.set(playerTwoId, two);
    }
  }

  const fullEntries = ((rankingRows as Array<Record<string, unknown>> | null) ?? [])
    .map((row) => {
      const userId = typeof row.user_id === "string" ? row.user_id : "";
      if (!userId) return null;
      const mmr = Number.isFinite(Number(row.elo_points)) ? Math.max(0, Number(row.elo_points)) : 0;
      const aggregate = periodSinceIso
        ? periodStats.get(userId) ?? { wins: 0, losses: 0, draws: 0 }
        : {
            wins: Number.isFinite(Number(row.wins)) ? Math.max(0, Number(row.wins)) : 0,
            losses: Number.isFinite(Number(row.losses)) ? Math.max(0, Number(row.losses)) : 0,
            draws: Number.isFinite(Number(row.draws)) ? Math.max(0, Number(row.draws)) : 0,
          };
      const totalMatches = aggregate.wins + aggregate.losses + aggregate.draws;
      if (periodSinceIso && totalMatches <= 0) {
        return null;
      }
      const division = rankDivisionFromElo(mmr).division;
      return {
        user_id: userId,
        pseudo:
          typeof row.pseudo === "string" && row.pseudo.trim().length > 0
            ? normalizePseudo(row.pseudo)
            : "Player",
        mmr,
        wins: aggregate.wins,
        losses: aggregate.losses,
        draws: aggregate.draws,
        win_rate: totalMatches > 0 ? Number(((aggregate.wins / totalMatches) * 100).toFixed(2)) : 0,
        rank_tier: visibility === "beta" ? null : division,
        rank_icon: visibility === "beta" ? null : rankIconForDivision(division),
        last_active: typeof row.updated_at === "string" ? row.updated_at : null,
      } satisfies Omit<ArenaLeaderboardEntry, "position">;
    })
    .filter((entry): entry is Omit<ArenaLeaderboardEntry, "position"> => Boolean(entry));

  const visibleEntries = visibility === "beta" ? fullEntries.slice(0, 5) : fullEntries.slice(0, 100);
  const entries: ArenaLeaderboardEntry[] = visibleEntries.map((entry, index) => ({
    position: index + 1,
    ...entry,
  }));

  return {
    mode,
    period,
    active_ranked_players_7d: activeRankedPlayers7d,
    visibility,
    entries,
  };
};

export const getMatchmakingQueueSnapshot = async (input?: {
  gameMode?: ArenaMultiplayerGameMode;
  flagAnswerMode?: ArenaFlagAnswerInputMode;
}): Promise<ArenaMatchmakingSnapshot> => {
  const gameMode = asGameMode(input?.gameMode);
  const answerInputMode =
    gameMode === "flag" ? asFlagAnswerInputMode(input?.flagAnswerMode) : "mcq";
  const playersSearching = await estimatePlayersSearching(gameMode, answerInputMode);
  const shortWindow = playersSearching <= 0;
  const searchWindowSeconds = Math.round(
    (shortWindow ? MATCH_SHORT_WAIT_WINDOW_MS : MATCH_NORMAL_WAIT_WINDOW_MS) / 1000
  );
  const estimatedWaitSeconds = shortWindow
    ? Math.round(MATCH_SHORT_WAIT_WINDOW_MS / 1000)
    : Math.max(4, Math.min(45, Math.round(4 + playersSearching * 1.8)));

  return {
    game_mode: gameMode,
    answer_input_mode: answerInputMode,
    players_searching: playersSearching,
    estimated_wait_seconds: estimatedWaitSeconds,
    search_window_seconds: searchWindowSeconds,
    short_window: shortWindow,
  };
};

const finalizeRoomAndProgression = async (room: ArenaMultiplayerRoomRow) => {
  if (!room.player_two_id) {
    return room;
  }

  const metadata = getMetadata(room);
  const history = parseArray<ArenaRoundHistoryRow>(metadata.round_history);
  const rounds = Math.max(history.length, 1);
  const pointsOne = history.reduce((sum, item) => sum + item.player_one.points, 0);
  const pointsTwo = history.reduce((sum, item) => sum + item.player_two.points, 0);
  const accuracyOne = Number(((pointsOne / (rounds * 2)) * 100).toFixed(2));
  const accuracyTwo = Number(((pointsTwo / (rounds * 2)) * 100).toFixed(2));

  const outcome = computeMatchOutcome(room);
  const gameMode = asGameMode(room.game_mode);
  const profileOne = await getOrCreatePlayerProfile(room.player_one_id, room.player_one_pseudo);
  const profileTwo = await getOrCreatePlayerProfile(room.player_two_id, room.player_two_pseudo ?? "Opponent");
  const [modeOne, modeTwo] = await Promise.all([
    getOrCreateArenaModeStat(room.player_one_id, room.player_one_pseudo, gameMode),
    getOrCreateArenaModeStat(room.player_two_id, room.player_two_pseudo ?? "Opponent", gameMode),
  ]);

  const outcomeScoreOne: 0 | 0.5 | 1 =
    outcome === "player_one" ? 1 : outcome === "draw" ? 0.5 : 0;
  const outcomeScoreTwo: 0 | 0.5 | 1 =
    outcome === "player_two" ? 1 : outcome === "draw" ? 0.5 : 0;
  const eloDeltaOne = clampInt(
    calculateEloDelta(modeOne.elo_points, modeTwo.elo_points, outcomeScoreOne, 32),
    -35,
    35
  );
  const eloDeltaTwo = clampInt(
    calculateEloDelta(modeTwo.elo_points, modeOne.elo_points, outcomeScoreTwo, 32),
    -35,
    35
  );

  const nextOne = {
    pseudo: normalizePseudo(room.player_one_pseudo),
    total_duels: profileOne.total_duels + 1,
    wins: profileOne.wins + (outcome === "player_one" ? 1 : 0),
    losses: profileOne.losses + (outcome === "player_two" ? 1 : 0),
    draws: profileOne.draws + (outcome === "draw" ? 1 : 0),
    current_streak: outcome === "player_one" ? profileOne.current_streak + 1 : 0,
    best_streak: Math.max(profileOne.best_streak, outcome === "player_one" ? profileOne.current_streak + 1 : 0),
    avg_accuracy: Number(
      (
        (profileOne.avg_accuracy * profileOne.total_duels + accuracyOne) /
        Math.max(profileOne.total_duels + 1, 1)
      ).toFixed(2)
    ),
    elo_rating: Math.max(0, profileOne.elo_rating + eloDeltaOne),
  };

  const nextTwo = {
    pseudo: normalizePseudo(room.player_two_pseudo ?? "Opponent"),
    total_duels: profileTwo.total_duels + 1,
    wins: profileTwo.wins + (outcome === "player_two" ? 1 : 0),
    losses: profileTwo.losses + (outcome === "player_one" ? 1 : 0),
    draws: profileTwo.draws + (outcome === "draw" ? 1 : 0),
    current_streak: outcome === "player_two" ? profileTwo.current_streak + 1 : 0,
    best_streak: Math.max(profileTwo.best_streak, outcome === "player_two" ? profileTwo.current_streak + 1 : 0),
    avg_accuracy: Number(
      (
        (profileTwo.avg_accuracy * profileTwo.total_duels + accuracyTwo) /
        Math.max(profileTwo.total_duels + 1, 1)
      ).toFixed(2)
    ),
    elo_rating: Math.max(0, profileTwo.elo_rating + eloDeltaTwo),
  };

  const nextModeOne = {
    pseudo: normalizePseudo(room.player_one_pseudo),
    total_matches: modeOne.total_matches + 1,
    wins: modeOne.wins + (outcome === "player_one" ? 1 : 0),
    losses: modeOne.losses + (outcome === "player_two" ? 1 : 0),
    draws: modeOne.draws + (outcome === "draw" ? 1 : 0),
    current_streak: outcome === "player_one" ? modeOne.current_streak + 1 : 0,
    best_streak: Math.max(modeOne.best_streak, outcome === "player_one" ? modeOne.current_streak + 1 : 0),
    avg_accuracy: Number(
      (
        (modeOne.avg_accuracy * modeOne.total_matches + accuracyOne) /
        Math.max(modeOne.total_matches + 1, 1)
      ).toFixed(2)
    ),
    elo_points: Math.max(0, modeOne.elo_points + eloDeltaOne),
  };

  const nextModeTwo = {
    pseudo: normalizePseudo(room.player_two_pseudo ?? "Opponent"),
    total_matches: modeTwo.total_matches + 1,
    wins: modeTwo.wins + (outcome === "player_two" ? 1 : 0),
    losses: modeTwo.losses + (outcome === "player_one" ? 1 : 0),
    draws: modeTwo.draws + (outcome === "draw" ? 1 : 0),
    current_streak: outcome === "player_two" ? modeTwo.current_streak + 1 : 0,
    best_streak: Math.max(modeTwo.best_streak, outcome === "player_two" ? modeTwo.current_streak + 1 : 0),
    avg_accuracy: Number(
      (
        (modeTwo.avg_accuracy * modeTwo.total_matches + accuracyTwo) /
        Math.max(modeTwo.total_matches + 1, 1)
      ).toFixed(2)
    ),
    elo_points: Math.max(0, modeTwo.elo_points + eloDeltaTwo),
  };

  const adminClient = getSupabaseAdminClient();
  const { error: updateOneError } = await adminClient
    .from("arena_player_profiles")
    .update(nextOne)
    .eq("user_id", room.player_one_id);
  if (updateOneError) throw new Error(updateOneError.message);

  const { error: updateTwoError } = await adminClient
    .from("arena_player_profiles")
    .update(nextTwo)
    .eq("user_id", room.player_two_id);
  if (updateTwoError) throw new Error(updateTwoError.message);

  const { error: updateModeOneError } = await adminClient
    .from("arena_stats")
    .update(nextModeOne)
    .eq("user_id", room.player_one_id)
    .eq("mode", gameMode);
  if (updateModeOneError) throw new Error(updateModeOneError.message);

  const { error: updateModeTwoError } = await adminClient
    .from("arena_stats")
    .update(nextModeTwo)
    .eq("user_id", room.player_two_id)
    .eq("mode", gameMode);
  if (updateModeTwoError) throw new Error(updateModeTwoError.message);

  const { data, error } = await adminClient
    .from("arena_multiplayer_rooms")
    .update({
      status: "finished",
      finished_at: new Date().toISOString(),
      round_started_at: null,
    })
    .eq("id", room.id)
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (error || !data?.id) {
    throw new Error(error?.message ?? "Failed to finalize multiplayer room.");
  }

  try {
    const matchType: ArenaMultiplayerGameMode = asGameMode(room.game_mode);
    const records: Array<Promise<void>> = [
      recordArenaMatchCompletion({
        userId: room.player_one_id,
        matchKey: room.id,
        source: "multiplayer",
        matchType,
      }),
    ];
    if (room.player_two_id) {
      records.push(
        recordArenaMatchCompletion({
          userId: room.player_two_id,
          matchKey: room.id,
          source: "multiplayer",
          matchType,
        })
      );
    }
    await Promise.all(records);
  } catch (recordError) {
    console.warn(
      "[arena-multiplayer] failed to record completion",
      recordError instanceof Error ? recordError.message : recordError
    );
  }

  return data as ArenaMultiplayerRoomRow;
};

const parseTimestampMs = (value: string | null | undefined) => {
  if (!value) {
    return 0;
  }
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const maybeAdvanceRevealingRoom = async (room: ArenaMultiplayerRoomRow) => {
  if (room.status !== "revealing") {
    return room;
  }
  if (!room.player_two_id) {
    return room;
  }

  const revealState = getRevealState(room);
  const startedAtMs = parseTimestampMs(revealState.started_at);
  const elapsedMs = startedAtMs > 0 ? Date.now() - startedAtMs : 0;
  const bothReady = revealState.ready_player_one && revealState.ready_player_two;
  const minDurationReached = elapsedMs >= revealState.min_duration_ms;
  if (!bothReady && !minDurationReached) {
    return room;
  }

  if (room.current_question_index >= room.total_questions) {
    return finalizeRoomAndProgression(room);
  }

  return activateRoomRound(room, room.current_question_index + 1);
};

const setRevealReady = async (room: ArenaMultiplayerRoomRow, userId: string) => {
  if (room.status !== "revealing" || !room.player_two_id) {
    return room;
  }

  const role = ensureRole(room, userId);
  let workingRoom = room;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const metadata = getMetadata(workingRoom);
    const currentRevealState = getRevealState(workingRoom);
    const revealState =
      currentRevealState.round_index === workingRoom.current_question_index
        ? currentRevealState
        : {
            round_index: workingRoom.current_question_index,
            started_at: workingRoom.updated_at,
            min_duration_ms: REVEAL_MIN_DURATION_MS,
            ready_player_one: false,
            ready_player_two: false,
          };
    const alreadyReady =
      role === "player_one" ? revealState.ready_player_one : revealState.ready_player_two;
    if (alreadyReady) {
      return workingRoom;
    }

    const nextRevealState: ArenaRevealState = {
      ...revealState,
      ready_player_one: revealState.ready_player_one || role === "player_one",
      ready_player_two: revealState.ready_player_two || role === "player_two",
    };

    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("arena_multiplayer_rooms")
      .update({
        metadata: {
          ...metadata,
          reveal_state: nextRevealState,
        },
      })
      .eq("id", workingRoom.id)
      .eq("status", "revealing")
      .select(ROOM_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }
    if (!data?.id) {
      return workingRoom;
    }

    workingRoom = data as ArenaMultiplayerRoomRow;
    const postUpdateState = getRevealState(workingRoom);
    const nowReady =
      role === "player_one" ? postUpdateState.ready_player_one : postUpdateState.ready_player_two;
    if (nowReady) {
      return workingRoom;
    }
  }

  return workingRoom;
};

const stabilizeRoomState = async (
  room: ArenaMultiplayerRoomRow,
  input?: {
    autoAdvanceReveal?: boolean;
  }
) => {
  let nextRoom = room;
  const autoAdvanceReveal = input?.autoAdvanceReveal ?? false;

  if (nextRoom.status === "abandoned" || nextRoom.status === "finished") {
    return nextRoom;
  }

  if (nextRoom.status === "waiting") {
    const metadata = getMetadata(nextRoom);
    const presence = parsePresence(metadata);
    const waitingTimedOut = Date.now() > resolveSearchExpiryMs(nextRoom, metadata);
    const staleQueueEntry = isQueueEntryStale(nextRoom);
    const matchmaking = parseMatchmakingStats(metadata);
    const timeoutReason =
      matchmaking.short_window && waitingTimedOut ? "no_players_available" : "waiting_timeout";
    if (waitingTimedOut || staleQueueEntry || !isPresenceFresh(presence.player_one_seen_at)) {
      nextRoom = await abandonRoom(
        nextRoom,
        waitingTimedOut ? timeoutReason : staleQueueEntry ? "queue_entry_stale" : "stale_presence"
      );
      return nextRoom;
    }
  }

  if (nextRoom.status === "matched") {
    nextRoom = await maybeFinalizeMatchedRoomTopic(nextRoom);
    if (nextRoom.status === "abandoned" || nextRoom.status === "active" || nextRoom.status === "finished") {
      return nextRoom;
    }
  }

  if (
    (nextRoom.status === "active" || nextRoom.status === "revealing") &&
    nextRoom.player_two_id
  ) {
    const metadata = getMetadata(nextRoom);
    const presence = parsePresence(metadata);
    const oneAlive = isPresenceFresh(presence.player_one_seen_at, MATCH_DISCONNECT_GRACE_MS);
    const twoAlive = isPresenceFresh(presence.player_two_seen_at, MATCH_DISCONNECT_GRACE_MS);
    if (!oneAlive || !twoAlive) {
      nextRoom = await abandonRoom(nextRoom, "presence_lost_in_match");
      return nextRoom;
    }
  }

  if (nextRoom.status === "active" && nextRoom.player_two_id) {
    if (asGameMode(nextRoom.game_mode) === "flag") {
      const currentQuestionRaw =
        nextRoom.current_question && typeof nextRoom.current_question === "object"
          ? (nextRoom.current_question as ArenaQuestionPublic)
          : null;
      const invalidFlagQuestion =
        !currentQuestionRaw ||
        currentQuestionRaw.answer_mode !== "mcq" ||
        !Array.isArray(currentQuestionRaw.options) ||
        currentQuestionRaw.options.length !== 4;
      if (invalidFlagQuestion) {
        const safeRoundIndex = Math.max(1, nextRoom.current_question_index || 1);
        nextRoom = await activateRoomRound(nextRoom, safeRoundIndex);
        return nextRoom;
      }
    }

    const startedAtMs = parseTimestampMs(nextRoom.round_started_at);
    const elapsedMs = startedAtMs > 0 ? Date.now() - startedAtMs : 0;
    const isTimedOut = elapsedMs >= nextRoom.timer_seconds * 1000;
    if (isTimedOut || (nextRoom.player_one_answered && nextRoom.player_two_answered)) {
      nextRoom = await evaluateAndRevealRound(nextRoom, true);
    }
  }

  if (autoAdvanceReveal && nextRoom.status === "revealing") {
    nextRoom = await maybeAdvanceRevealingRoom(nextRoom);
  }

  return nextRoom;
};

export const getArenaPlayerProfile = async (
  userId: string,
  mode: ArenaMultiplayerGameMode = "quiz"
) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("arena_player_profiles")
    .select(
      "user_id, pseudo, total_duels, wins, losses, draws, best_streak, current_streak, avg_accuracy, elo_rating"
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  const legacy = data as ArenaPlayerProfileRow | null;
  const pseudo =
    normalizePseudo(legacy?.pseudo ?? "") ||
    "Arena Player";

  const [quizStat, flagStat] = await Promise.all([
    getOrCreateArenaModeStat(userId, pseudo, "quiz"),
    getOrCreateArenaModeStat(userId, pseudo, "flag"),
  ]);

  return buildProfileFromModeStats({
    userId,
    pseudo,
    mode,
    quiz: quizStat,
    flag: flagStat,
  });
};

export const upsertArenaPlayerProfile = async (input: {
  userId: string;
  pseudo: string;
  mode?: ArenaMultiplayerGameMode;
}) => {
  const cleanPseudo = normalizePseudo(input.pseudo);
  if (cleanPseudo.length < 3) {
    throw new Error("Pseudo must be at least 3 characters.");
  }
  await getOrCreatePlayerProfile(input.userId, cleanPseudo);
  const [quizStat, flagStat] = await Promise.all([
    getOrCreateArenaModeStat(input.userId, cleanPseudo, "quiz"),
    getOrCreateArenaModeStat(input.userId, cleanPseudo, "flag"),
  ]);
  return buildProfileFromModeStats({
    userId: input.userId,
    pseudo: cleanPseudo,
    mode: asGameMode(input.mode),
    quiz: quizStat,
    flag: flagStat,
  });
};

export const joinRandomMultiplayerRoom = async (input: JoinRandomInput) => {
  const adminClient = getSupabaseAdminClient();
  const pseudo = normalizePseudo(input.pseudo);
  const gameMode = asGameMode(input.gameMode);
  const requestedFlagMode: ArenaFlagAnswerInputMode =
    gameMode === "flag" ? asFlagAnswerInputMode(input.flagAnswerMode) : "mcq";
  if (pseudo.length < 3) {
    throw new Error("Pseudo must be at least 3 characters.");
  }

  await upsertArenaPlayerProfile({
    userId: input.userId,
    pseudo,
  });
  scheduleMatchmakingCleanup();

  const { data: existingRooms, error: existingError } = await adminClient
    .from("arena_multiplayer_rooms")
    .select(ROOM_SELECT_COLUMNS)
    .in("status", ["waiting", "matched", "active", "revealing"])
    .or(`player_one_id.eq.${input.userId},player_two_id.eq.${input.userId}`)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (existingError) {
    throw new Error(existingError.message);
  }

  const existing = (existingRooms as ArenaMultiplayerRoomRow[] | null)?.[0] ?? null;
  if (existing) {
    const existingMetadata = getMetadata(existing);
    const existingFlagMode = parseFlagAnswerMode(existingMetadata);
    if (
      asGameMode(existing.game_mode) !== gameMode &&
      (existing.status === "waiting" ||
        existing.status === "matched" ||
        existing.status === "active" ||
        existing.status === "revealing")
    ) {
      await abandonRoom(existing, "switch_mode");
    } else if (
      gameMode === "flag" &&
      existingFlagMode !== requestedFlagMode &&
      (existing.status === "waiting" || existing.status === "matched")
    ) {
      await abandonRoom(existing, "switch_answer_mode");
    } else {
      if (existing.status === "waiting" || existing.status === "matched") {
        const presence = parsePresence(existingMetadata);
        const oneFresh = isPresenceFresh(presence.player_one_seen_at);
        const twoFresh = existing.player_two_id
          ? isPresenceFresh(presence.player_two_seen_at)
          : true;
        if (!oneFresh || !twoFresh) {
          await abandonRoom(existing, "rejoin_stale_room");
        } else {
          const touched = await touchRoomPresence(existing, input.userId);
          let withStats = await upsertMatchmakingStats(touched);
          withStats = await stabilizeRoomState(withStats, { autoAdvanceReveal: false });
          if (withStats.status !== "abandoned" && withStats.status !== "finished") {
            return mapRoomToClient(withStats, input.userId);
          }
        }
      } else {
        // Active/revealing rooms can become stale if opponent disconnected while
        // the user was outside multiplayer. Stabilize before reusing.
        let stableExisting = await stabilizeRoomState(existing, { autoAdvanceReveal: false });
        stableExisting = await refreshMatchmakingStatsIfNeeded(stableExisting);
        if (stableExisting.status !== "abandoned" && stableExisting.status !== "finished") {
          return mapRoomToClient(stableExisting, input.userId);
        }
      }
    }
  }

  const difficulty = clampInt(input.difficulty ?? 5, 1, 10);
  const totalQuestions =
    input.totalQuestions === 5 || input.totalQuestions === 15 ? input.totalQuestions : 10;
  const timerSeconds =
    input.timerSeconds === 15 || input.timerSeconds === 45 ? input.timerSeconds : 30;

  const claimedRoomId = await claimWaitingRoomAtomically({
    userId: input.userId,
    gameMode,
    answerInputMode: requestedFlagMode,
  });
  if (claimedRoomId) {
    let claimedRoom = await readRoomByIdForUser(claimedRoomId, input.userId);
    claimedRoom = await upsertMatchmakingStats(claimedRoom);
    claimedRoom = await stabilizeRoomState(claimedRoom, { autoAdvanceReveal: false });
    return mapRoomToClient(claimedRoom, input.userId);
  }

  const { data: waitingCandidates, error: waitingError } = await adminClient
    .from("arena_multiplayer_rooms")
    .select(ROOM_SELECT_COLUMNS)
    .eq("status", "waiting")
    .eq("game_mode", gameMode)
    .is("player_two_id", null)
    .neq("player_one_id", input.userId)
    .order("created_at", { ascending: true })
    .limit(25);
  if (waitingError) {
    throw new Error(waitingError.message);
  }

  const nowIso = new Date().toISOString();
  const candidates = ((waitingCandidates as ArenaMultiplayerRoomRow[] | null) ?? []).filter((room) => {
    const metadata = getMetadata(room);
    const presence = parsePresence(metadata);
    const roomAnswerMode = parseFlagAnswerMode(metadata);
    const stillFreshWaiting = Date.now() <= resolveSearchExpiryMs(room, metadata) && !isQueueEntryStale(room);
    return (
      stillFreshWaiting &&
      isPresenceFresh(presence.player_one_seen_at) &&
      (gameMode !== "flag" || roomAnswerMode === requestedFlagMode)
    );
  });

  for (const candidate of candidates) {
    const metadata = getMetadata(candidate);
    const presence = parsePresence(metadata);
    const topicVote =
      gameMode === "quiz" ? createTopicVoteState(candidate.difficulty) : undefined;
    const { data, error } = await adminClient
      .from("arena_multiplayer_rooms")
      .update({
        player_two_id: input.userId,
        player_two_pseudo: pseudo,
        status: "matched",
        started_at: candidate.started_at ?? nowIso,
        round_started_at: null,
        player_one_answered: false,
        player_two_answered: false,
        reveal_payload: null,
      metadata: {
        ...metadata,
        room_capacity: MATCH_ROOM_CAPACITY,
        answer_input_mode: gameMode === "flag" ? parseFlagAnswerMode(metadata) : "mcq",
        matchmaking: {
          ...parseMatchmakingStats(metadata),
          short_window: false,
          search_expires_at: null,
          search_window_seconds: Math.round(MATCH_NORMAL_WAIT_WINDOW_MS / 1000),
        },
        presence: {
          ...presence,
          heartbeat_every_ms: MATCH_HEARTBEAT_MS,
            player_one_seen_at: presence.player_one_seen_at ?? nowIso,
            player_two_seen_at: nowIso,
          },
          topic_vote: topicVote,
          lifecycle_event: gameMode === "flag" ? "matched_flag" : "matched",
        },
      })
      .eq("id", candidate.id)
      .eq("status", "waiting")
      .eq("game_mode", gameMode)
      .is("player_two_id", null)
      .select(ROOM_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      const conflict =
        typeof error.message === "string" &&
        error.message.toLowerCase().includes("duplicate key value");
      if (conflict) {
        continue;
      }
      throw new Error(error.message);
    }
    if (!data?.id) {
      continue;
    }

    let room = await upsertMatchmakingStats(data as ArenaMultiplayerRoomRow);
    room = await stabilizeRoomState(room, { autoAdvanceReveal: false });
    return mapRoomToClient(room, input.userId);
  }

  const cleanTopic = (input.topic ?? "").trim();
  const initialTopic =
    gameMode === "flag"
      ? "Flag Game"
      : cleanTopic.length > 0
        ? cleanTopic
        : "Random Challenge";
  const queueCountForMode = await estimatePlayersSearching(gameMode, requestedFlagMode);
  const shortWindow = queueCountForMode <= 0;
  const searchWindowMs = shortWindow ? MATCH_SHORT_WAIT_WINDOW_MS : MATCH_NORMAL_WAIT_WINDOW_MS;
  const searchExpiresAt = new Date(Date.now() + searchWindowMs).toISOString();
  const estimatedWaitSeconds = shortWindow
    ? Math.round(MATCH_SHORT_WAIT_WINDOW_MS / 1000)
    : Math.max(4, Math.min(45, Math.round(4 + queueCountForMode * 1.8)));
  const topicVote = gameMode === "quiz" ? createTopicVoteState(difficulty) : undefined;
  const { data: created, error: createError } = await adminClient
    .from("arena_multiplayer_rooms")
    .insert({
      game_mode: gameMode,
      topic: initialTopic,
      difficulty,
      total_questions: totalQuestions,
      timer_seconds: timerSeconds,
      status: "waiting",
      player_one_id: input.userId,
      player_one_pseudo: pseudo,
      metadata: {
        room_capacity: MATCH_ROOM_CAPACITY,
        answer_input_mode: requestedFlagMode,
        matchmaking: {
          players_searching: queueCountForMode,
          estimated_wait_seconds: estimatedWaitSeconds,
          search_window_seconds: Math.round(searchWindowMs / 1000),
          search_expires_at: searchExpiresAt,
          short_window: shortWindow,
        } satisfies ArenaMatchmakingStats,
        presence: {
          player_one_seen_at: nowIso,
          player_two_seen_at: null,
          heartbeat_every_ms: MATCH_HEARTBEAT_MS,
        } satisfies ArenaPresenceState,
        topic_vote: topicVote,
        lifecycle_event: gameMode === "flag" ? "waiting_created_flag" : "waiting_created",
      } satisfies ArenaMetadata,
    })
    .select(ROOM_SELECT_COLUMNS)
    .single();
  if (createError || !created?.id) {
    throw new Error(createError?.message ?? "Failed to create matchmaking room.");
  }

  const room = await upsertMatchmakingStats(created as ArenaMultiplayerRoomRow);
  return mapRoomToClient(room, input.userId);
};

export const leaveMultiplayerRoom = async (input: { roomId: string; userId: string }) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  if (room.status === "finished" || room.status === "abandoned") {
    room = await refreshMatchmakingStatsIfNeeded(room);
    return mapRoomToClient(room, input.userId);
  }

  room = await abandonRoom(room, "left_by_user");
  room = await refreshMatchmakingStatsIfNeeded(room);
  return mapRoomToClient(room, input.userId);
};

export const getMultiplayerRoomForUser = async (roomId: string, userId: string) => {
  let room = await readRoomByIdForUser(roomId, userId);
  if (room.status !== "finished" && room.status !== "abandoned") {
    room = await touchRoomPresence(room, userId);
  }
  room = await stabilizeRoomState(room, { autoAdvanceReveal: true });
  room = await refreshMatchmakingStatsIfNeeded(room);
  return mapRoomToClient(room, userId);
};

export const submitMultiplayerAnswer = async (input: SubmitAnswerInput) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  if (room.status !== "finished" && room.status !== "abandoned") {
    room = await touchRoomPresence(room, input.userId);
  }
  room = await stabilizeRoomState(room, { autoAdvanceReveal: true });
  room = await refreshMatchmakingStatsIfNeeded(room);
  if (room.status !== "active") {
    return mapRoomToClient(room, input.userId);
  }
  if (!room.player_two_id) {
    throw new Error("Waiting for opponent.");
  }

  const role = ensureRole(room, input.userId);
  const alreadyAnswered = role === "player_one" ? room.player_one_answered : room.player_two_answered;
  if (alreadyAnswered) {
    const refreshed = await readRoomById(room.id);
    if (refreshed.player_one_answered && refreshed.player_two_answered) {
      const revealed = await evaluateAndRevealRound(refreshed, false);
      return mapRoomToClient(revealed, input.userId);
    }
    return mapRoomToClient(refreshed, input.userId);
  }

  try {
    await insertAnswer({
      roomId: room.id,
      roundIndex: room.current_question_index,
      userId: input.userId,
      answer: input.answer,
      timedOut: input.timedOut,
      responseTimeMs: input.responseTimeMs,
    });
  } catch (error) {
    if (!(error instanceof Error) || !error.message.toLowerCase().includes("already submitted")) {
      throw error;
    }
  }

  const adminClient = getSupabaseAdminClient();
  const answerUpdatePayload =
    role === "player_one"
      ? { player_one_answered: true }
      : { player_two_answered: true };

  const { error: markError } = await adminClient
    .from("arena_multiplayer_rooms")
    .update(answerUpdatePayload)
    .eq("id", room.id)
    .eq("status", "active")
    .eq("current_question_index", room.current_question_index);
  if (markError) {
    throw new Error(markError.message);
  }

  const updatedRoom = await readRoomById(room.id);
  if (updatedRoom.player_one_answered && updatedRoom.player_two_answered) {
    const revealed = await evaluateAndRevealRound(updatedRoom, false);
    return mapRoomToClient(revealed, input.userId);
  }

  return mapRoomToClient(updatedRoom, input.userId);
};

export const tickMultiplayerRoom = async (input: { roomId: string; userId: string }) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  if (room.status !== "finished" && room.status !== "abandoned") {
    room = await touchRoomPresence(room, input.userId);
  }
  room = await stabilizeRoomState(room, { autoAdvanceReveal: true });
  room = await refreshMatchmakingStatsIfNeeded(room);
  if (room.status !== "active") {
    return mapRoomToClient(room, input.userId);
  }
  if (!room.player_two_id) {
    return mapRoomToClient(room, input.userId);
  }

  const nowMs = Date.now();
  const startedMs = room.round_started_at ? new Date(room.round_started_at).getTime() : 0;
  const elapsedMs = startedMs > 0 ? nowMs - startedMs : 0;
  const timedOut = elapsedMs >= room.timer_seconds * 1000;

  if (timedOut || (room.player_one_answered && room.player_two_answered)) {
    room = await evaluateAndRevealRound(room, true);
  }

  return mapRoomToClient(room, input.userId);
};

export const advanceMultiplayerRoom = async (input: { roomId: string; userId: string }) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  if (room.status !== "revealing") {
    room = await refreshMatchmakingStatsIfNeeded(room);
    return mapRoomToClient(room, input.userId);
  }
  if (!room.player_two_id) {
    room = await refreshMatchmakingStatsIfNeeded(room);
    return mapRoomToClient(room, input.userId);
  }
  room = await setRevealReady(room, input.userId);
  room = await maybeAdvanceRevealingRoom(room);
  room = await refreshMatchmakingStatsIfNeeded(room);
  return mapRoomToClient(room, input.userId);
};

export const heartbeatMultiplayerRoom = async (input: { roomId: string; userId: string }) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  if (room.status !== "finished" && room.status !== "abandoned") {
    room = await touchRoomPresence(room, input.userId);
  }
  room = await stabilizeRoomState(room, { autoAdvanceReveal: true });
  room = await refreshMatchmakingStatsIfNeeded(room);
  return mapRoomToClient(room, input.userId);
};

export const voteMultiplayerTopic = async (input: {
  roomId: string;
  userId: string;
  optionId: string;
}) => {
  let room = await readRoomByIdForUser(input.roomId, input.userId);
  room = await touchRoomPresence(room, input.userId);
  room = await stabilizeRoomState(room, { autoAdvanceReveal: true });
  room = await refreshMatchmakingStatsIfNeeded(room);
  if (asGameMode(room.game_mode) === "flag") {
    throw new Error("Topic vote is unavailable in Flag Duel.");
  }
  if (room.status !== "matched") {
    return mapRoomToClient(room, input.userId);
  }
  if (!room.player_two_id) {
    throw new Error("Waiting for opponent to vote.");
  }

  const optionId = input.optionId.trim();
  if (!optionId) {
    throw new Error("Topic option id is required.");
  }

  const adminClient = getSupabaseAdminClient();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const metadata = getMetadata(room);
    const topicVote = parseTopicVote(metadata);
    if (!topicVote) {
      throw new Error("Topic voting state unavailable.");
    }
    if (topicVote.locked) {
      room = await maybeFinalizeMatchedRoomTopic(room);
      return mapRoomToClient(room, input.userId);
    }
    const optionExists = topicVote.options.some((option) => option.id === optionId);
    if (!optionExists) {
      throw new Error("Invalid topic option.");
    }
    const deadlineMs = Date.parse(topicVote.deadline_at);
    if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs) {
      room = await maybeFinalizeMatchedRoomTopic(room);
      return mapRoomToClient(room, input.userId);
    }

    const nextVotes = {
      ...topicVote.votes,
      [input.userId]: optionId,
    };
    const nextCounts = computeTopicVoteCounts(topicVote.options, nextVotes);
    const { data, error } = await adminClient
      .from("arena_multiplayer_rooms")
      .update({
        metadata: {
          ...metadata,
          topic_vote: {
            ...topicVote,
            votes: nextVotes,
            counts: nextCounts,
          },
          lifecycle_event: "topic_vote_cast",
        } satisfies ArenaMetadata,
      })
      .eq("id", room.id)
      .eq("status", "matched")
      .select(ROOM_SELECT_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data?.id) {
      room = data as ArenaMultiplayerRoomRow;
      break;
    }
    room = await readRoomByIdForUser(room.id, input.userId);
  }

  room = await maybeFinalizeMatchedRoomTopic(room);
  room = await refreshMatchmakingStatsIfNeeded(room);
  return mapRoomToClient(room, input.userId);
};
