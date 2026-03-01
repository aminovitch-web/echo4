import OpenAI from "openai";
import { recordAiRequestMetric } from "@/lib/server/admin-observability";

export type ArenaAnswerMode = "mcq" | "text";
export type ArenaVerdict = "correct" | "partial" | "wrong";
export type ArenaResultBadge = "dominated_echo" | "balanced_match" | "echo_crushed_you";
export type ArenaDifficultyTier = "warmup" | "competitive" | "advanced" | "brutal";
export type ArenaMultiplayerGameMode = "quiz" | "flag";

export type ArenaQuestionInternal = {
  question: string;
  options: string[];
  answer_mode: ArenaAnswerMode;
  correct_answer: string;
  accepted_answers: string[];
  explanation: string;
  echo_answer: string;
  echo_taunt: string;
  difficulty: number;
  flag_emoji?: string;
  flag_iso2?: string;
  flag_image_url?: string;
};

export type ArenaQuestionPublic = {
  question: string;
  options: string[];
  answer_mode: ArenaAnswerMode;
  echo_taunt: string;
  difficulty: number;
  flag_emoji?: string;
  flag_iso2?: string;
  flag_image_url?: string;
};

export type ArenaRoundResultPublic = {
  verdictUser: ArenaVerdict;
  verdictEcho: ArenaVerdict;
  pointsUser: number;
  pointsEcho: number;
  explanation: string;
  echoAnswer: string;
  echoTaunt: string;
};

export type ArenaGenerationMode = "fixed" | "random" | "mixed";
export type ArenaQuestionType = "multiple_choice" | "true_false" | "text_input";
type ArenaDifficultyLabel = "Easy" | "Medium" | "Hard";

type ArenaTopicProfile = {
  topic: string;
  subtopic: string;
  difficulty: ArenaDifficultyLabel;
};

type ArenaGeneratedQuestion = {
  id?: unknown;
  question?: unknown;
  type?: unknown;
  options?: unknown;
  correct_answer?: unknown;
  explanation?: unknown;
};

type ArenaMatchGenerationState = {
  createdAtMs: number;
  topicProfile: ArenaTopicProfile;
  questions: ArenaQuestionInternal[];
};

type ArenaEvaluationResult = {
  verdictUser: ArenaVerdict;
  pointsUser: number;
  explanation: string;
  echoAnswer: string;
  echoTaunt: string;
};

const DEFAULT_TOPICS = [
  "World History",
  "Space Exploration",
  "Cinema Classics",
  "Startup and Business",
  "Football Legends",
  "Science Facts",
  "Geography Challenge",
  "Art and Culture",
  "Programming Trivia",
  "Mythology",
  "Music Through Decades",
  "Economics Basics",
  "Ancient Civilizations",
  "AI and Technology",
  "Nature and Wildlife",
];

const ARENA_TAUNTS = [
  "Let's see if you deserve that level.",
  "That was slow.",
  "Impressive.",
  "You'll need better than that.",
  "Sharp answer.",
  "Not your best move.",
  "Keep up.",
  "Echo does not miss twice.",
];

const DIFFICULTY_TIER_MAP: Record<ArenaDifficultyTier, number> = {
  warmup: 2,
  competitive: 5,
  advanced: 7,
  brutal: 9,
};

const TOPIC_SYSTEM_PROMPT_TEMPLATE = [
  "You are the EkoArena quiz topic architect.",
  "Generate diverse, concrete quiz topics for competitive rounds.",
  "Output strict JSON only.",
  "Forbidden pattern: do not focus on capital-city questions.",
  "Avoid repeating previous subtopics.",
  "No vague or subjective topics.",
].join(" ");

const QUESTION_SYSTEM_PROMPT_TEMPLATE = [
  "You are the EkoArena quiz question engine.",
  "Generate objective, unambiguous questions with one verifiable answer.",
  "Output strict JSON only.",
  "Enforce diversity in question style and structure.",
  "Forbidden pattern: do not produce a capitals-only quiz.",
  "Do not repeat question text patterns.",
  "Use concise explanations (<= 250 chars).",
].join(" ");

const MATCH_STATE_TTL_MS = 20 * 60 * 1000;
const RECENT_SUBTOPICS_LIMIT = 36;
const RECENT_QUESTIONS_LIMIT = 240;
const SUBTOPIC_AVOID_WINDOW = 8;
const QUESTION_AVOID_WINDOW = 28;

const RECENT_SUBTOPICS: string[] = [];
const RECENT_QUESTION_FINGERPRINTS: string[] = [];
const MATCH_STATE_CACHE = new Map<string, ArenaMatchGenerationState>();

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const answersMatch = (left: string, right: string) => {
  const leftTrim = left.trim();
  const rightTrim = right.trim();
  const leftNormalized = normalizeText(leftTrim);
  const rightNormalized = normalizeText(rightTrim);

  if (leftNormalized.length > 0 && rightNormalized.length > 0) {
    return leftNormalized === rightNormalized;
  }

  return leftTrim === rightTrim;
};

const truncateWords = (value: string, maxWords: number) => {
  const words = value.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(" ").trim();
};

const truncateChars = (value: string, maxChars: number) => value.slice(0, maxChars).trim();

const ensureSentenceLength = (value: string, maxChars: number) => {
  const trimmed = truncateChars(value, maxChars);
  return trimmed.length > 0 ? trimmed : "No explanation available.";
};

const randomItem = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];

const hashString = (value: string) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
};

const createSeededRandom = (seed: number) => {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const pickWithRng = <T>(items: T[], rng: () => number) => {
  if (items.length === 0) return null;
  const index = Math.floor(rng() * items.length);
  return items[index] ?? items[0] ?? null;
};

const shuffleWithRng = <T>(items: T[], rng: () => number) => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j] as T;
    copy[j] = temp as T;
  }
  return copy;
};

type FlagCountry = {
  country: string;
  flag: string;
  iso2: string;
  family: string;
  level: 1 | 2 | 3;
};

const FLAG_COUNTRIES: FlagCountry[] = [
  { country: "France", flag: "????", iso2: "fr", family: "vertical_tricolor", level: 1 },
  { country: "Germany", flag: "????", iso2: "de", family: "horizontal_tricolor", level: 1 },
  { country: "Brazil", flag: "????", iso2: "br", family: "diamond_globe", level: 1 },
  { country: "United States", flag: "????", iso2: "us", family: "stars_stripes", level: 1 },
  { country: "Japan", flag: "????", iso2: "jp", family: "sun_disc", level: 1 },
  { country: "Nigeria", flag: "????", iso2: "ng", family: "vertical_tricolor", level: 2 },
  { country: "Romania", flag: "????", iso2: "ro", family: "vertical_tricolor", level: 2 },
  { country: "Chile", flag: "????", iso2: "cl", family: "canton_star", level: 2 },
  { country: "Norway", flag: "????", iso2: "no", family: "nordic_cross", level: 2 },
  { country: "Thailand", flag: "????", iso2: "th", family: "horizontal_multiband", level: 2 },
  { country: "Bhutan", flag: "????", iso2: "bt", family: "diagonal_emblem", level: 3 },
  { country: "Eswatini", flag: "????", iso2: "sz", family: "emblem_bands", level: 3 },
  { country: "Kiribati", flag: "????", iso2: "ki", family: "bird_waves", level: 3 },
  { country: "Moldova", flag: "????", iso2: "md", family: "vertical_tricolor_emblem", level: 3 },
  { country: "Papua New Guinea", flag: "????", iso2: "pg", family: "diagonal_stars_bird", level: 3 },
];

const FLAG_COUNTRY_ALIASES: Record<string, string[]> = {
  "United States": ["USA", "US", "United States of America", "Etats Unis", "États-Unis"],
  "Papua New Guinea": ["PNG"],
  Eswatini: ["Swaziland"],
};

const getFlagAcceptedAnswers = (country: string) => {
  const aliases = FLAG_COUNTRY_ALIASES[country] ?? [];
  return normalizeAcceptedAnswers(country, aliases);
};

const getFlagDifficultyLevel = (difficulty: number): 1 | 2 | 3 => {
  const clamped = clamp(Math.round(difficulty), 1, 10);
  if (clamped <= 3) return 1;
  if (clamped <= 7) return 2;
  return 3;
};

const buildFlagPool = (level: 1 | 2 | 3) => {
  const primary = FLAG_COUNTRIES.filter((item) => item.level === level);
  const secondary =
    level === 1
      ? FLAG_COUNTRIES.filter((item) => item.level === 2)
      : level === 2
        ? FLAG_COUNTRIES.filter((item) => item.level !== 2)
        : FLAG_COUNTRIES.filter((item) => item.level === 2);
  const tertiary = FLAG_COUNTRIES.filter(
    (item) => !primary.some((entry) => entry.country === item.country) &&
      !secondary.some((entry) => entry.country === item.country)
  );
  return [...primary, ...secondary, ...tertiary];
};

const buildFlagDistractors = (input: {
  pool: FlagCountry[];
  correct: FlagCountry;
  usedCountries: Set<string>;
  rng: () => number;
}) => {
  const differentFamily = input.pool.filter(
    (item) =>
      item.country !== input.correct.country &&
      item.family !== input.correct.family &&
      !input.usedCountries.has(item.country)
  );
  const fallback = input.pool.filter(
    (item) => item.country !== input.correct.country && !input.usedCountries.has(item.country)
  );

  const picked: FlagCountry[] = [];
  for (const source of [differentFamily, fallback]) {
    for (const candidate of shuffleWithRng(source, input.rng)) {
      if (picked.some((item) => item.country === candidate.country)) continue;
      picked.push(candidate);
      if (picked.length >= 3) return picked;
    }
  }

  // Last-resort fill to guarantee 4 options structure.
  for (const candidate of shuffleWithRng(input.pool, input.rng)) {
    if (candidate.country === input.correct.country) continue;
    if (picked.some((item) => item.country === candidate.country)) continue;
    picked.push(candidate);
    if (picked.length >= 3) return picked;
  }

  return picked;
};

const buildFlagMcqOptions = (input: {
  pool: FlagCountry[];
  correct: FlagCountry;
  usedCountries: Set<string>;
  rng: () => number;
}) => {
  const picked = buildFlagDistractors(input);
  if (picked.length < 3) {
    for (const candidate of shuffleWithRng(input.pool, input.rng)) {
      if (candidate.country === input.correct.country) continue;
      if (picked.some((item) => item.country === candidate.country)) continue;
      picked.push(candidate);
      if (picked.length >= 3) break;
    }
  }
  return shuffleWithRng(
    [input.correct.country, ...picked.map((item) => item.country)].slice(0, 4),
    input.rng
  );
};

export const generateFlagQuestionBatch = (input: {
  difficulty: number;
  totalQuestions: number;
  variationKey: string;
  answerMode?: "mcq" | "text";
}) => {
  const safeTotal = clamp(Math.round(input.totalQuestions), 1, 15);
  const level = getFlagDifficultyLevel(input.difficulty);
  const pool = buildFlagPool(level);
  const rng = createSeededRandom(hashString(`${input.variationKey}|flag|${level}|${safeTotal}`));
  const ordered = shuffleWithRng(pool, rng);
  const usedCountries = new Set<string>();
  const output: ArenaQuestionInternal[] = [];
  const answerMode = input.answerMode === "text" ? "text" : "mcq";

  let cursor = 0;
  while (output.length < safeTotal && cursor < ordered.length * 4) {
    const correct = ordered[cursor % ordered.length] ?? null;
    cursor += 1;
    if (!correct) continue;
    if (usedCountries.has(correct.country)) continue;

    usedCountries.add(correct.country);
    const taunt = pickWithRng(ARENA_TAUNTS, rng) ?? ARENA_TAUNTS[0] ?? "Nice try.";
    const mcqOptions = buildFlagMcqOptions({
      pool,
      correct,
      usedCountries,
      rng,
    });
    const questionText =
      answerMode === "text"
        ? "Flag Duel: Identify this flag and type the country name."
        : "Flag Duel: Which country does this flag belong to?";

    output.push({
      question: questionText,
      options: answerMode === "mcq" ? mcqOptions : [],
      answer_mode: answerMode,
      correct_answer: correct.country,
      accepted_answers: getFlagAcceptedAnswers(correct.country),
      explanation: `${correct.flag} is the flag of ${correct.country}.`,
      echo_answer: correct.country,
      echo_taunt: truncateWords(taunt, 15),
      difficulty: clamp(Math.round(input.difficulty), 1, 10),
      flag_emoji: correct.flag,
      flag_iso2: correct.iso2,
      flag_image_url: `https://flagcdn.com/w320/${correct.iso2}.png`,
    });
  }

  if (output.length < safeTotal) {
    // deterministic fallback preserving selected answer mode.
    for (let index = output.length + 1; index <= safeTotal; index += 1) {
      const fallback = ordered[(index - 1) % ordered.length] ?? ordered[0] ?? null;
      if (!fallback) {
        output.push(
          buildFallbackQuestion({
            topic: "Flag Game",
            difficulty: clamp(Math.round(input.difficulty), 1, 10),
            questionIndex: index,
            variationKey: `${input.variationKey}:flag-fallback:${index}`,
          })
        );
        continue;
      }
      const fallbackOptions = buildFlagMcqOptions({
        pool,
        correct: fallback,
        usedCountries,
        rng,
      });
      output.push({
        question:
          answerMode === "text"
            ? "Flag Duel: Identify this flag and type the country name."
            : "Flag Duel: Which country does this flag belong to?",
        options: answerMode === "mcq" ? fallbackOptions : [],
        answer_mode: answerMode,
        correct_answer: fallback.country,
        accepted_answers: getFlagAcceptedAnswers(fallback.country),
        explanation: `${fallback.flag} is the flag of ${fallback.country}.`,
        echo_answer: fallback.country,
        echo_taunt: randomItem(ARENA_TAUNTS),
        difficulty: clamp(Math.round(input.difficulty), 1, 10),
        flag_emoji: fallback.flag,
        flag_iso2: fallback.iso2,
        flag_image_url: `https://flagcdn.com/w320/${fallback.iso2}.png`,
      });
    }
  }

  return output.slice(0, safeTotal);
};

const weightedCategoryPool: Array<{
  category: string;
  weight: number;
  subtopics: string[];
}> = [
  {
    category: "World History",
    weight: 16,
    subtopics: [
      "Turning points and treaties",
      "Industrial revolutions",
      "Movements and reforms",
      "Scientific milestones in context",
    ],
  },
  {
    category: "Science & Nature",
    weight: 15,
    subtopics: [
      "Ecosystems and food chains",
      "Human body systems",
      "Physics in daily life",
      "Chemistry of common materials",
    ],
  },
  {
    category: "Technology",
    weight: 13,
    subtopics: [
      "Internet protocols",
      "Computing fundamentals",
      "Cybersecurity basics",
      "AI applications",
    ],
  },
  {
    category: "Business & Economics",
    weight: 12,
    subtopics: [
      "Market structures",
      "Unit economics",
      "Behavioral finance",
      "Supply chain decisions",
    ],
  },
  {
    category: "Arts & Culture",
    weight: 10,
    subtopics: [
      "Cinema movements",
      "Music evolution",
      "Architecture eras",
      "Literary genres",
    ],
  },
  {
    category: "Geography",
    weight: 10,
    subtopics: [
      "Biomes and climates",
      "Rivers and mountain systems",
      "Geopolitical regions",
      "Trade routes and chokepoints",
    ],
  },
  {
    category: "Sports",
    weight: 8,
    subtopics: [
      "Competition formats",
      "Legendary rivalries",
      "Rulebook edge cases",
      "Records and milestones",
    ],
  },
  {
    category: "Mythology & Philosophy",
    weight: 6,
    subtopics: [
      "Greek myths",
      "Norse myths",
      "Ethical dilemmas",
      "Classical schools of thought",
    ],
  },
];

const clampDifficultyLabel = (difficulty: number): ArenaDifficultyLabel => {
  const clamped = clamp(Math.round(difficulty), 1, 10);
  if (clamped <= 3) {
    return "Easy";
  }
  if (clamped <= 7) {
    return "Medium";
  }
  return "Hard";
};

const clampGenerationMode = (
  mode: ArenaGenerationMode | undefined,
  hasFixedTopic: boolean
): ArenaGenerationMode => {
  if (mode === "fixed" || mode === "random" || mode === "mixed") {
    return mode;
  }
  return hasFixedTopic ? "fixed" : "random";
};

const weightedPick = <T extends { weight: number }>(items: T[], seed: number) => {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.weight), 0);
  if (total <= 0) {
    return items[seed % Math.max(items.length, 1)] ?? items[0];
  }
  let cursor = seed % total;
  for (const item of items) {
    const weight = Math.max(0, item.weight);
    if (cursor < weight) {
      return item;
    }
    cursor -= weight;
  }
  return items[0];
};

const pushRecentFingerprint = (bucket: string[], value: string, limit: number) => {
  const normalized = normalizeText(value);
  if (normalized.length === 0) {
    return;
  }
  const existing = bucket.indexOf(normalized);
  if (existing >= 0) {
    bucket.splice(existing, 1);
  }
  bucket.unshift(normalized);
  if (bucket.length > limit) {
    bucket.length = limit;
  }
};

const pruneMatchStateCache = () => {
  const now = Date.now();
  for (const [key, state] of MATCH_STATE_CACHE.entries()) {
    if (now - state.createdAtMs > MATCH_STATE_TTL_MS) {
      MATCH_STATE_CACHE.delete(key);
    }
  }
};

const normalizeQuestionType = (value: unknown): ArenaQuestionType => {
  if (typeof value !== "string") {
    return "multiple_choice";
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "true_false" || normalized === "truefalse" || normalized === "boolean") {
    return "true_false";
  }
  if (normalized === "text_input" || normalized === "text" || normalized === "short_text") {
    return "text_input";
  }
  return "multiple_choice";
};

const isCapitalBiasQuestion = (value: string) => /capital(?:\s+city)?\s+of/i.test(value);

const getMatchKey = (input: {
  topic: string;
  difficulty: number;
  totalQuestions: number;
  variationKey?: string;
}) => {
  const variationKey = input.variationKey?.trim();
  if (variationKey && variationKey.length > 0) {
    const [root] = variationKey.split(":");
    return root && root.trim().length > 0 ? root.trim() : variationKey;
  }
  return [
    normalizeText(input.topic || "random"),
    String(clamp(Math.round(input.difficulty), 1, 10)),
    String(input.totalQuestions),
  ].join("|");
};

const parseJsonObject = (raw: string | null | undefined) => {
  if (!raw || raw.trim().length === 0) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
};

const dedupeByNormalized = (values: string[]) => {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const raw of values) {
    const cleaned = raw.trim();
    if (cleaned.length === 0) {
      continue;
    }
    const normalized = normalizeText(cleaned);
    if (normalized.length === 0 || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    output.push(cleaned);
  }

  return output;
};

const normalizeAcceptedAnswers = (correctAnswer: string, rawCandidates: string[]) => {
  const normalizedCorrect = normalizeText(correctAnswer);
  const uniqueCandidates = dedupeByNormalized(rawCandidates).filter(
    (candidate) => normalizeText(candidate) !== normalizedCorrect
  );

  return [correctAnswer, ...uniqueCandidates].slice(0, 8);
};

const sanitizeMcqOptions = (rawOptions: unknown[], correctAnswer: string) => {
  const optionStrings = rawOptions
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);

  let uniqueOptions = dedupeByNormalized(optionStrings);
  const normalizedCorrect = normalizeText(correctAnswer);
  const hasCorrect = uniqueOptions.some((option) => normalizeText(option) === normalizedCorrect);

  if (!hasCorrect) {
    uniqueOptions = dedupeByNormalized([correctAnswer, ...uniqueOptions]);
  }

  if (uniqueOptions.length < 4) {
    return null;
  }

  const candidateOptions = uniqueOptions.slice(0, 4);
  const candidateHasCorrect = candidateOptions.some(
    (option) => normalizeText(option) === normalizedCorrect
  );

  if (!candidateHasCorrect) {
    candidateOptions[3] = correctAnswer;
  }

  const finalized = dedupeByNormalized(candidateOptions);
  if (finalized.length < 4) {
    return null;
  }

  return finalized.slice(0, 4);
};

const buildFallbackQuestion = (input: {
  topic: string;
  difficulty: number;
  questionIndex: number;
  variationKey?: string;
}) => {
  const mode: ArenaAnswerMode = input.difficulty <= 5 ? "mcq" : "text";
  const seed = hashString(
    `${input.topic}|${input.difficulty}|${input.questionIndex}|${input.variationKey ?? ""}`
  );
  const questionStems = [
    `On "${input.topic}", which statement is most accurate for round ${input.questionIndex}?`,
    `Round ${input.questionIndex}: what is the strongest reference point in "${input.topic}"?`,
    `In "${input.topic}", choose the best-supported answer for this round.`,
    `Which option best matches the accepted knowledge on "${input.topic}"?`,
  ];
  const question = questionStems[seed % questionStems.length] ?? questionStems[0]!;

  if (mode === "mcq") {
    const packs: Array<{ correct: string; wrong: string[] }> = [
      {
        correct: "It is the most recognized mainstream answer.",
        wrong: [
          "It appeared only in the 21st century.",
          "It has no practical relevance.",
          "It is purely fictional.",
        ],
      },
      {
        correct: "It aligns with the strongest historical consensus.",
        wrong: [
          "It was disproven by all modern sources.",
          "It is based only on rumors.",
          "It has never been documented.",
        ],
      },
      {
        correct: "It matches the commonly taught canonical version.",
        wrong: [
          "It contradicts every reliable reference.",
          "It exists only in satire.",
          "It is an unresolved paradox.",
        ],
      },
      {
        correct: "It is the broadest accepted baseline answer.",
        wrong: [
          "It was invented in a fan forum.",
          "It is considered impossible by experts.",
          "It has no verifiable source.",
        ],
      },
    ];
    const pickedPack = packs[seed % packs.length] ?? packs[0]!;
    const correct = pickedPack.correct;
    const rotatedWrong = [
      pickedPack.wrong[seed % pickedPack.wrong.length]!,
      pickedPack.wrong[(seed + 1) % pickedPack.wrong.length]!,
      pickedPack.wrong[(seed + 2) % pickedPack.wrong.length]!,
    ];
    const correctIndex = seed % 4;
    const options = [...rotatedWrong];
    options.splice(correctIndex, 0, correct);
    return {
      question,
      options,
      answer_mode: "mcq" as const,
      correct_answer: correct,
      accepted_answers: [correct],
      explanation:
        "The correct option aligns with the broadly accepted reference most learners recognize first.",
      echo_answer: correct,
      echo_taunt: randomItem(ARENA_TAUNTS),
      difficulty: input.difficulty,
    } satisfies ArenaQuestionInternal;
  }

  const textAnswers = [
    "The most recognized mainstream answer.",
    "The strongest consensus-based answer.",
    "The canonical reference answer.",
    "The accepted baseline interpretation.",
  ];
  const textAnswer = textAnswers[seed % textAnswers.length] ?? textAnswers[0]!;
  return {
    question,
    options: [],
    answer_mode: "text" as const,
    correct_answer: textAnswer,
    accepted_answers: [textAnswer, "mainstream answer", "recognized reference"],
    explanation:
      "A concise mainstream reference answer is expected at higher difficulty text rounds.",
    echo_answer: textAnswer,
    echo_taunt: randomItem(ARENA_TAUNTS),
    difficulty: input.difficulty,
  } satisfies ArenaQuestionInternal;
};

const sanitizeQuestionFromModel = (
  parsed: Record<string, unknown> | null,
  fallbackInput: { topic: string; difficulty: number; questionIndex: number; variationKey?: string }
) => {
  if (!parsed) {
    return buildFallbackQuestion(fallbackInput);
  }

  const mode: ArenaAnswerMode =
    parsed.answer_mode === "text" || fallbackInput.difficulty > 5 ? "text" : "mcq";

  const rawQuestion = typeof parsed.question === "string" ? parsed.question.trim() : "";
  const question = ensureSentenceLength(rawQuestion, 260);

  const explanation = ensureSentenceLength(
    typeof parsed.explanation === "string" ? parsed.explanation : "",
    250
  );

  const echoAnswer = ensureSentenceLength(
    typeof parsed.echo_answer === "string"
      ? parsed.echo_answer
      : typeof parsed.correct_answer === "string"
        ? parsed.correct_answer
        : "",
    140
  );

  const rawTaunt =
    typeof parsed.echo_taunt === "string" ? parsed.echo_taunt : randomItem(ARENA_TAUNTS);
  const echoTaunt = truncateWords(rawTaunt, 15) || randomItem(ARENA_TAUNTS);

  const correctAnswer = ensureSentenceLength(
    typeof parsed.correct_answer === "string" ? parsed.correct_answer : "",
    180
  );

  const acceptedAnswersRaw =
    Array.isArray(parsed.accepted_answers) && parsed.accepted_answers.length > 0
      ? parsed.accepted_answers
          .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
          .filter((entry) => entry.length > 0)
      : [];

  const acceptedAnswers = normalizeAcceptedAnswers(correctAnswer, acceptedAnswersRaw);

  if (mode === "mcq") {
    const rawOptions = Array.isArray(parsed.options) ? parsed.options : [];
    const sanitizedOptions = sanitizeMcqOptions(rawOptions, correctAnswer);
    if (!sanitizedOptions) {
      return buildFallbackQuestion(fallbackInput);
    }

    return {
      question,
      options: sanitizedOptions,
      answer_mode: "mcq" as const,
      correct_answer: correctAnswer,
      accepted_answers: acceptedAnswers,
      explanation,
      echo_answer: echoAnswer,
      echo_taunt: echoTaunt,
      difficulty: clamp(Math.round(fallbackInput.difficulty), 1, 10),
    } satisfies ArenaQuestionInternal;
  }

  return {
    question,
    options: [],
    answer_mode: "text" as const,
    correct_answer: correctAnswer,
    accepted_answers: acceptedAnswers,
    explanation,
    echo_answer: echoAnswer,
    echo_taunt: echoTaunt,
    difficulty: clamp(Math.round(fallbackInput.difficulty), 1, 10),
  } satisfies ArenaQuestionInternal;
};

const sanitizeTopicProfile = (
  parsed: Record<string, unknown> | null,
  input: {
    requestedTopic: string;
    difficultyLabel: ArenaDifficultyLabel;
    mode: ArenaGenerationMode;
    matchKey: string;
  }
): ArenaTopicProfile => {
  const fallbackSeed = hashString(`${input.matchKey}|topic|${input.requestedTopic}`);
  const fallbackCategory = weightedPick(weightedCategoryPool, fallbackSeed);
  const fallbackSubtopics = fallbackCategory?.subtopics ?? ["Core fundamentals"];
  const fallbackSubtopic = fallbackSubtopics[fallbackSeed % fallbackSubtopics.length] ?? "Core fundamentals";

  const fallbackTopic = input.requestedTopic.trim().length > 0 ? input.requestedTopic.trim() : fallbackCategory?.category ?? "General Knowledge";
  const fallback: ArenaTopicProfile = {
    topic: truncateChars(fallbackTopic, 64) || "General Knowledge",
    subtopic: truncateChars(fallbackSubtopic, 88) || "Core fundamentals",
    difficulty: input.difficultyLabel,
  };

  if (!parsed) {
    return fallback;
  }

  const topicRaw = typeof parsed.topic === "string" ? truncateChars(parsed.topic, 64) : "";
  const subtopicRaw = typeof parsed.subtopic === "string" ? truncateChars(parsed.subtopic, 88) : "";
  const difficultyRaw = typeof parsed.difficulty === "string" ? parsed.difficulty.trim().toLowerCase() : "";

  const normalizedDifficulty: ArenaDifficultyLabel =
    difficultyRaw === "easy"
      ? "Easy"
      : difficultyRaw === "hard"
        ? "Hard"
        : difficultyRaw === "medium"
          ? "Medium"
          : input.difficultyLabel;

  const topic =
    input.mode === "fixed" && input.requestedTopic.trim().length > 0
      ? truncateChars(input.requestedTopic.trim(), 64)
      : topicRaw.length > 0
        ? topicRaw
        : fallback.topic;
  let subtopic = subtopicRaw.length > 0 ? subtopicRaw : fallback.subtopic;

  const latestSubtopic = RECENT_SUBTOPICS[0] ?? "";
  if (latestSubtopic.length > 0 && normalizeText(subtopic) === latestSubtopic) {
    const nextIndex = (fallbackSeed + 1) % fallbackSubtopics.length;
    subtopic = fallbackSubtopics[nextIndex] ?? fallback.subtopic;
  }

  return {
    topic,
    subtopic,
    difficulty: normalizedDifficulty,
  };
};

const generateTopicProfile = async (input: {
  requestedTopic: string;
  difficultyLabel: ArenaDifficultyLabel;
  mode: ArenaGenerationMode;
  matchKey: string;
}) => {
  const forbiddenSubtopics = RECENT_SUBTOPICS.slice(0, SUBTOPIC_AVOID_WINDOW);
  if (!process.env.OPENAI_API_KEY) {
    return sanitizeTopicProfile(null, input);
  }

  try {
    const openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });

    const userPrompt = [
      `Mode: ${input.mode}`,
      `Requested topic (optional): ${input.requestedTopic || "none"}`,
      `Difficulty: ${input.difficultyLabel}`,
      `Recent subtopics to avoid: ${forbiddenSubtopics.join(" | ") || "none"}`,
      "Return strict JSON:",
      "{",
      '  "topic": "string",',
      '  "subtopic": "string",',
      '  "difficulty": "Easy|Medium|Hard"',
      "}",
      "Rules:",
      "- Never return a capitals-only theme.",
      "- Do not repeat recent subtopics.",
      "- Topic must be objective and suitable for quiz questions.",
    ].join("\n");

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      temperature: 0.9,
      max_tokens: 220,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: TOPIC_SYSTEM_PROMPT_TEMPLATE,
        },
        {
          role: "user",
          content: userPrompt,
        },
      ],
    });

    void recordAiRequestMetric({
      route: "api/arena/topic-generation",
      model: "gpt-4o",
      success: true,
      inputChars: TOPIC_SYSTEM_PROMPT_TEMPLATE.length + userPrompt.length,
      outputChars: completion.choices[0]?.message?.content?.length ?? 0,
    });

    const parsed = parseJsonObject(completion.choices[0]?.message?.content ?? "");
    return sanitizeTopicProfile(parsed, input);
  } catch {
    void recordAiRequestMetric({
      route: "api/arena/topic-generation",
      model: "gpt-4o",
      success: false,
      inputChars: TOPIC_SYSTEM_PROMPT_TEMPLATE.length + input.requestedTopic.length,
      outputChars: 0,
      errorType: "arena_topic_generation_failed",
    });
    return sanitizeTopicProfile(null, input);
  }
};

const sanitizeQuestionFromBatchItem = (
  item: ArenaGeneratedQuestion,
  input: {
    topicProfile: ArenaTopicProfile;
    difficulty: number;
    questionIndex: number;
    matchKey: string;
  }
) => {
  const questionType = normalizeQuestionType(item.type);
  const rawQuestion = typeof item.question === "string" ? truncateChars(item.question, 260) : "";
  if (rawQuestion.length === 0 || isCapitalBiasQuestion(rawQuestion)) {
    return null;
  }

  const explanation = ensureSentenceLength(
    typeof item.explanation === "string" ? item.explanation : "",
    250
  );

  if (questionType === "true_false") {
    const normalizedCorrect = normalizeText(
      typeof item.correct_answer === "string" ? item.correct_answer : ""
    );
    const correct =
      normalizedCorrect === "true" || normalizedCorrect === "vrai" || normalizedCorrect === "yes"
        ? "True"
        : "False";

    return {
      question: rawQuestion,
      options: ["True", "False"],
      answer_mode: "mcq" as const,
      correct_answer: correct,
      accepted_answers: normalizeAcceptedAnswers(correct, [
        correct.toLowerCase(),
        correct === "True" ? "yes" : "no",
      ]),
      explanation,
      echo_answer: correct,
      echo_taunt: randomItem(ARENA_TAUNTS),
      difficulty: clamp(Math.round(input.difficulty), 1, 10),
    } satisfies ArenaQuestionInternal;
  }

  if (questionType === "text_input") {
    const correctAnswer = ensureSentenceLength(
      typeof item.correct_answer === "string" ? item.correct_answer : "",
      180
    );
    return {
      question: rawQuestion,
      options: [],
      answer_mode: "text" as const,
      correct_answer: correctAnswer,
      accepted_answers: normalizeAcceptedAnswers(correctAnswer, [
        correctAnswer,
        correctAnswer.split(",")[0] ?? "",
      ]),
      explanation,
      echo_answer: correctAnswer,
      echo_taunt: randomItem(ARENA_TAUNTS),
      difficulty: clamp(Math.round(input.difficulty), 1, 10),
    } satisfies ArenaQuestionInternal;
  }

  const converted = sanitizeQuestionFromModel(
    {
      question: rawQuestion,
      options: Array.isArray(item.options) ? item.options : [],
      answer_mode: "mcq",
      correct_answer: typeof item.correct_answer === "string" ? item.correct_answer : "",
      accepted_answers: [],
      explanation,
      echo_answer: typeof item.correct_answer === "string" ? item.correct_answer : "",
      echo_taunt: randomItem(ARENA_TAUNTS),
    },
    {
      topic: `${input.topicProfile.topic} - ${input.topicProfile.subtopic}`,
      difficulty: input.difficulty,
      questionIndex: input.questionIndex,
      variationKey: `${input.matchKey}:${input.questionIndex}:mcq`,
    }
  );

  if (isCapitalBiasQuestion(converted.question)) {
    return null;
  }
  return converted;
};

const buildQuestionBatchFallback = (input: {
  topicProfile: ArenaTopicProfile;
  difficulty: number;
  totalQuestions: number;
  matchKey: string;
  existingFingerprints: Set<string>;
}) => {
  const fallbackQuestions: ArenaQuestionInternal[] = [];
  let guard = 0;
  while (fallbackQuestions.length < input.totalQuestions && guard < input.totalQuestions * 8) {
    guard += 1;
    const candidate = buildFallbackQuestion({
      topic: `${input.topicProfile.topic} - ${input.topicProfile.subtopic}`,
      difficulty: input.difficulty,
      questionIndex: fallbackQuestions.length + 1,
      variationKey: `${input.matchKey}:${guard}:fallback`,
    });
    const fingerprint = normalizeText(candidate.question);
    if (
      fingerprint.length === 0 ||
      input.existingFingerprints.has(fingerprint) ||
      RECENT_QUESTION_FINGERPRINTS.includes(fingerprint)
    ) {
      continue;
    }
    input.existingFingerprints.add(fingerprint);
    fallbackQuestions.push(candidate);
  }
  return fallbackQuestions;
};

const generateQuestionBatch = async (input: {
  topicProfile: ArenaTopicProfile;
  difficulty: number;
  totalQuestions: number;
  matchKey: string;
}) => {
  const avoidQuestionFingerprints = RECENT_QUESTION_FINGERPRINTS.slice(0, QUESTION_AVOID_WINDOW);
  const questionFingerprintSet = new Set<string>();
  const questions: ArenaQuestionInternal[] = [];

  const parseBatchPayload = (parsed: Record<string, unknown> | null) => {
    if (!parsed || !Array.isArray(parsed.questions)) {
      return [] as ArenaGeneratedQuestion[];
    }
    return parsed.questions as ArenaGeneratedQuestion[];
  };

  if (process.env.OPENAI_API_KEY) {
    try {
      const openai = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      });

      const userPrompt = [
        `Topic: ${input.topicProfile.topic}`,
        `Subtopic focus: ${input.topicProfile.subtopic}`,
        `Difficulty: ${input.topicProfile.difficulty}`,
        `Count: ${input.totalQuestions}`,
        `Avoid repeating these question fingerprints: ${avoidQuestionFingerprints.join(" | ") || "none"}`,
        "Return strict JSON:",
        "{",
        '  "questions": [',
        "    {",
        '      "id": "string",',
        '      "question": "string",',
        '      "type": "multiple_choice|true_false|text_input",',
        '      "options": ["string"],',
        '      "correct_answer": "string",',
        '      "explanation": "string"',
        "    }",
        "  ]",
        "}",
        "Rules:",
        "- Use diverse question structures.",
        "- Never generate a capitals-only set.",
        "- Questions must be objective and non-ambiguous.",
        "- Explanations must remain short and factual.",
      ].join("\n");

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        temperature: 0.95,
        max_tokens: Math.max(900, input.totalQuestions * 180),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: QUESTION_SYSTEM_PROMPT_TEMPLATE,
          },
          {
            role: "user",
            content: userPrompt,
          },
        ],
      });

      void recordAiRequestMetric({
        route: "api/arena/question-generation",
        model: "gpt-4o",
        success: true,
        inputChars: QUESTION_SYSTEM_PROMPT_TEMPLATE.length + userPrompt.length,
        outputChars: completion.choices[0]?.message?.content?.length ?? 0,
      });

      const parsed = parseJsonObject(completion.choices[0]?.message?.content ?? "");
      const rawQuestions = parseBatchPayload(parsed);
      for (let idx = 0; idx < rawQuestions.length; idx += 1) {
        const sanitized = sanitizeQuestionFromBatchItem(rawQuestions[idx] ?? {}, {
          topicProfile: input.topicProfile,
          difficulty: input.difficulty,
          questionIndex: idx + 1,
          matchKey: input.matchKey,
        });
        if (!sanitized) {
          continue;
        }
        const fingerprint = normalizeText(sanitized.question);
        if (
          fingerprint.length === 0 ||
          questionFingerprintSet.has(fingerprint) ||
          RECENT_QUESTION_FINGERPRINTS.includes(fingerprint)
        ) {
          continue;
        }
        questionFingerprintSet.add(fingerprint);
        questions.push(sanitized);
        if (questions.length >= input.totalQuestions) {
          break;
        }
      }
    } catch {
      void recordAiRequestMetric({
        route: "api/arena/question-generation",
        model: "gpt-4o",
        success: false,
        inputChars:
          QUESTION_SYSTEM_PROMPT_TEMPLATE.length +
          input.topicProfile.topic.length +
          input.topicProfile.subtopic.length,
        outputChars: 0,
        errorType: "arena_question_generation_failed",
      });
      // fallback below
    }
  }

  if (questions.length < input.totalQuestions) {
    const fallbackQuestions = buildQuestionBatchFallback({
      topicProfile: input.topicProfile,
      difficulty: input.difficulty,
      totalQuestions: input.totalQuestions - questions.length,
      matchKey: input.matchKey,
      existingFingerprints: questionFingerprintSet,
    });
    questions.push(...fallbackQuestions);
  }

  return questions.slice(0, input.totalQuestions);
};

const buildMatchGenerationState = async (input: {
  topic: string;
  difficulty: number;
  totalQuestions: number;
  variationKey?: string;
  mode?: ArenaGenerationMode;
}) => {
  const matchKey = getMatchKey(input);
  const hasFixedTopic = input.topic.trim().length > 0;
  const mode = clampGenerationMode(input.mode, hasFixedTopic);
  const difficultyLabel = clampDifficultyLabel(input.difficulty);
  const requestedTopic = truncateChars(input.topic.trim(), 64);

  const topicProfile = await generateTopicProfile({
    requestedTopic,
    difficultyLabel,
    mode,
    matchKey,
  });
  const questions = await generateQuestionBatch({
    topicProfile,
    difficulty: input.difficulty,
    totalQuestions: input.totalQuestions,
    matchKey,
  });

  pushRecentFingerprint(RECENT_SUBTOPICS, topicProfile.subtopic, RECENT_SUBTOPICS_LIMIT);
  for (const question of questions) {
    pushRecentFingerprint(
      RECENT_QUESTION_FINGERPRINTS,
      question.question,
      RECENT_QUESTIONS_LIMIT
    );
  }

  const state: ArenaMatchGenerationState = {
    createdAtMs: Date.now(),
    topicProfile,
    questions,
  };
  MATCH_STATE_CACHE.set(matchKey, state);
  return state;
};

export const getArenaMatchTopicProfile = (matchKey: string) => {
  pruneMatchStateCache();
  const state = MATCH_STATE_CACHE.get(matchKey.trim());
  if (!state) {
    return null;
  }
  return {
    topic: state.topicProfile.topic,
    subtopic: state.topicProfile.subtopic,
    difficulty: state.topicProfile.difficulty,
  };
};

export const pickArenaSuggestedTopics = (count = 5) => {
  const pool = [...DEFAULT_TOPICS];
  const selected: string[] = [];

  while (pool.length > 0 && selected.length < count) {
    const index = Math.floor(Math.random() * pool.length);
    const [picked] = pool.splice(index, 1);
    if (picked) {
      selected.push(picked);
    }
  }

  if (selected.length < count) {
    for (const topic of DEFAULT_TOPICS) {
      if (selected.length >= count) {
        break;
      }
      if (!selected.includes(topic)) {
        selected.push(topic);
      }
    }
  }

  return selected;
};

export const getRandomArenaTopic = () => randomItem(DEFAULT_TOPICS);

export const getDifficultyFromTier = (tier: ArenaDifficultyTier) => DIFFICULTY_TIER_MAP[tier];

export const getArenaDifficultyTier = (difficulty: number): ArenaDifficultyTier => {
  const clamped = clamp(Math.round(difficulty), 1, 10);
  if (clamped <= 3) {
    return "warmup";
  }
  if (clamped <= 6) {
    return "competitive";
  }
  if (clamped <= 8) {
    return "advanced";
  }
  return "brutal";
};

export const parseArenaDifficultyTier = (value: unknown): ArenaDifficultyTier | null => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  if (
    normalized === "warmup" ||
    normalized === "competitive" ||
    normalized === "advanced" ||
    normalized === "brutal"
  ) {
    return normalized;
  }

  return null;
};

export const getArenaDifficultyLabel = (difficulty: number) => {
  const tier = getArenaDifficultyTier(difficulty);
  if (tier === "warmup") {
    return "Warm-up";
  }
  if (tier === "competitive") {
    return "Competitive";
  }
  if (tier === "advanced") {
    return "Advanced";
  }
  return "Brutal";
};

export const toPublicArenaQuestion = (
  question: ArenaQuestionInternal | null | undefined
): ArenaQuestionPublic | null => {
  if (!question) {
    return null;
  }

  return {
    question: question.question,
    options: question.options,
    answer_mode: question.answer_mode,
    echo_taunt: question.echo_taunt,
    difficulty: clamp(question.difficulty, 1, 10),
    flag_emoji: question.flag_emoji,
    flag_iso2: question.flag_iso2,
    flag_image_url: question.flag_image_url,
  };
};

export const generateArenaQuestion = async (input: {
  topic: string;
  difficulty: number;
  questionIndex: number;
  totalQuestions: number;
  variationKey?: string;
  mode?: ArenaGenerationMode;
}) => {
  pruneMatchStateCache();

  const sanitizedDifficulty = clamp(Math.round(input.difficulty), 1, 10);
  const totalQuestions = [5, 10, 15].includes(Math.round(input.totalQuestions))
    ? Math.round(input.totalQuestions)
    : clamp(Math.round(input.totalQuestions), 1, 20);
  const safeQuestionIndex = clamp(Math.round(input.questionIndex), 1, Math.max(totalQuestions, 1));
  const matchKey = getMatchKey({
    topic: input.topic,
    difficulty: sanitizedDifficulty,
    totalQuestions,
    variationKey: input.variationKey,
  });

  let state = MATCH_STATE_CACHE.get(matchKey);
  if (!state || state.questions.length < totalQuestions) {
    state = await buildMatchGenerationState({
      topic: input.topic,
      difficulty: sanitizedDifficulty,
      totalQuestions,
      variationKey: input.variationKey,
      mode: input.mode,
    });
  }

  const question =
    state.questions[safeQuestionIndex - 1] ??
    buildFallbackQuestion({
      topic: `${state.topicProfile.topic} - ${state.topicProfile.subtopic}`,
      difficulty: sanitizedDifficulty,
      questionIndex: safeQuestionIndex,
      variationKey: `${matchKey}:${safeQuestionIndex}:late-fallback`,
    });

  return question;
};

const computeTokenOverlap = (left: string, right: string) => {
  const leftTokens = normalizeText(left)
    .split(" ")
    .filter((token) => token.length >= 3);
  const rightTokens = normalizeText(right)
    .split(" ")
    .filter((token) => token.length >= 3);

  if (leftTokens.length === 0 || rightTokens.length === 0) {
    return 0;
  }

  const rightSet = new Set(rightTokens);
  let matches = 0;
  for (const token of leftTokens) {
    if (rightSet.has(token)) {
      matches += 1;
    }
  }

  return matches / Math.max(leftTokens.length, rightTokens.length);
};

const pointsFromVerdict = (verdict: ArenaVerdict) => {
  if (verdict === "correct") {
    return 2;
  }
  if (verdict === "partial") {
    return 1;
  }
  return 0;
};

export const simulateEchoVerdict = (difficulty: number): ArenaVerdict => {
  const clamped = clamp(Math.round(difficulty), 1, 10);

  let thresholds: { correct: number; partial: number };
  if (clamped <= 3) {
    thresholds = { correct: 0.85, partial: 0.95 };
  } else if (clamped <= 6) {
    thresholds = { correct: 0.65, partial: 0.85 };
  } else if (clamped <= 8) {
    thresholds = { correct: 0.5, partial: 0.75 };
  } else {
    thresholds = { correct: 0.35, partial: 0.65 };
  }

  const roll = Math.random();
  if (roll < thresholds.correct) {
    return "correct";
  }
  if (roll < thresholds.partial) {
    return "partial";
  }
  return "wrong";
};

export const getVerdictPoints = pointsFromVerdict;

export const evaluateArenaAnswer = (input: {
  question: ArenaQuestionInternal;
  answer: string;
  timedOut?: boolean;
}): ArenaEvaluationResult => {
  const answerValue = input.answer.trim();
  const normalizedAnswer = normalizeText(answerValue);
  const accepted = normalizeAcceptedAnswers(input.question.correct_answer, input.question.accepted_answers)
    .map((value) => normalizeText(value))
    .filter((value) => value.length > 0);

  if (input.timedOut || normalizedAnswer.length === 0) {
    return {
      verdictUser: "wrong",
      pointsUser: 0,
      explanation: "Time's up. No valid answer was submitted within the countdown.",
      echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
      echoTaunt: truncateWords("Too late. Echo takes that point.", 15),
    };
  }

  if (input.question.answer_mode === "mcq") {
    const optionIndex = ["a", "b", "c", "d"].indexOf(normalizedAnswer);
    const answerFromLetter =
      optionIndex >= 0 && optionIndex < input.question.options.length
        ? String(input.question.options[optionIndex] ?? "").trim()
        : null;

    const mcqCorrect =
      answersMatch(answerValue, input.question.correct_answer) ||
      (answerFromLetter !== null && answersMatch(answerFromLetter, input.question.correct_answer));

    if (mcqCorrect) {
      return {
        verdictUser: "correct",
        pointsUser: pointsFromVerdict("correct"),
        explanation: ensureSentenceLength(input.question.explanation, 250),
        echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
        echoTaunt: truncateWords(input.question.echo_taunt, 15),
      };
    }

    return {
      verdictUser: "wrong",
      pointsUser: pointsFromVerdict("wrong"),
      explanation: ensureSentenceLength(input.question.explanation, 250),
      echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
      echoTaunt: truncateWords(input.question.echo_taunt, 15),
    };
  }

  if (accepted.includes(normalizedAnswer)) {
    return {
      verdictUser: "correct",
      pointsUser: pointsFromVerdict("correct"),
      explanation: ensureSentenceLength(input.question.explanation, 250),
      echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
      echoTaunt: truncateWords(input.question.echo_taunt, 15),
    };
  }

  const hasSoftMatch = accepted.some((candidate) => {
    if (candidate.length === 0) {
      return false;
    }
    if (normalizedAnswer.includes(candidate) || candidate.includes(normalizedAnswer)) {
      return true;
    }
    return computeTokenOverlap(normalizedAnswer, candidate) >= 0.55;
  });

  if (hasSoftMatch) {
    return {
      verdictUser: "partial",
      pointsUser: pointsFromVerdict("partial"),
      explanation: ensureSentenceLength(input.question.explanation, 250),
      echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
      echoTaunt: truncateWords("Closer. Echo still sees your gap.", 15),
    };
  }

  return {
    verdictUser: "wrong",
    pointsUser: pointsFromVerdict("wrong"),
    explanation: ensureSentenceLength(input.question.explanation, 250),
    echoAnswer: ensureSentenceLength(input.question.echo_answer, 140),
    echoTaunt: truncateWords(input.question.echo_taunt, 15),
  };
};

export const buildArenaResultBadge = (scoreUser: number, scoreEcho: number): ArenaResultBadge => {
  const gap = scoreUser - scoreEcho;
  if (gap >= 3) {
    return "dominated_echo";
  }
  if (gap <= -3) {
    return "echo_crushed_you";
  }
  return "balanced_match";
};
