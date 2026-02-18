import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";

const MEMORY_SUMMARY_MIN_MESSAGES = 18;
const MEMORY_SUMMARY_REFRESH_DELTA = 8;
const MEMORY_SUMMARY_KEEP_RECENT_MESSAGES = 14;
const MEMORY_SUMMARY_MAX_SOURCE_CHARS = 14_000;
const MEMORY_SUMMARY_MAX_OUTPUT_CHARS = 1_800;

const MEMORY_CANDIDATE_SOURCE_MAX_MESSAGES = 24;
const MEMORY_CANDIDATE_MAX_SOURCE_CHARS = 9_000;
const MEMORY_CANDIDATE_MAX_COUNT = 10;
const MEMORY_CANDIDATE_MIN_MESSAGES = 6;
const MEMORY_CANDIDATE_SIMILARITY_THRESHOLD = 0.84;
const MEMORY_CANDIDATE_MIN_REFRESH_MS = 1000 * 60 * 2;
const MEMORY_RELEVANCE_MIN_SCORE = 7;
const MEMORY_ACCEPTED_ITEMS_MAX = 80;

const GLOBAL_MEMORY_PROFILE_MAX_CHARS = 1_800;
const GLOBAL_MEMORY_PROFILE_MAX_LINES = 26;
const CUSTOM_INSTRUCTIONS_MAX_CHARS = 4_000;
export const MEMORY_ITEM_MAX_TEXT_CHARS = 1_000;

const MEMORY_ITEM_CATEGORIES = [
  "general",
  "preference",
  "project",
  "profile",
  "constraint",
] as const;
const MEMORY_ITEM_STATUSES = ["pending", "accepted", "rejected"] as const;

const NOISE_PATTERNS: RegExp[] = [
  /\b(feels?|felt|believes?|thinks?|emotion(?:al)?|mood)\b/i,
  /\b(angry|sad|frustrat(?:ed|ion)|upset|anxious|depressed|furious)\b/i,
  /\b(politic(?:s|al)?|president|government|election|vote)\b/i,
  /\b(for now|this week|today only|temporary|one[-\s]?off)\b/i,
];

const LANGUAGE_HINT = /\b(english|french|spanish|german|arabic|answer in)\b/i;
const OUTPUT_HINT =
  /\b(format|markdown|json|table|bullet|paragraph|concise|detailed|step[-\s]?by[-\s]?step)\b/i;
const CONSTRAINT_HINT = /\b(must|cannot|can't|never|always|limit|constraint|avoid)\b/i;
const PROJECT_HINT = /\b(build(?:ing)?|project|startup|saas|app|platform|workflow|launch)\b/i;
const GOAL_HINT = /\b(goal|objective|plan|roadmap|target|long[-\s]?term|aim to|want to)\b/i;

type SupabaseLikeClient = SupabaseClient;
type MaybeSupabaseError = { code?: string; message?: string; details?: string | null; hint?: string | null };

type ConversationSummaryRow = { summary_text: string | null; source_message_count: number | null };
type ProfileSettingsRow = {
  context_memory: boolean | null;
  custom_instructions: string | null;
  custom_instructions_enabled: boolean | null;
};
type ExistingMemoryItemRow = {
  id: string;
  memory_text: string | null;
  category: string | null;
  status: string | null;
  confidence: number | null;
  updated_at: string | null;
};

type ExtractedCandidate = {
  memoryText: string;
  category: MemoryItemCategory;
  stability: number;
  usefulness: number;
  safety: number;
};

type ProfileSection = {
  label: string;
  lines: string[];
};

type SectionKey =
  | "communication_style"
  | "output_format"
  | "language"
  | "constraints"
  | "active_projects"
  | "long_term_goals";

const SECTION_ORDER: Array<{ key: SectionKey; label: string; maxLines: number }> = [
  { key: "communication_style", label: "Communication Style", maxLines: 2 },
  { key: "output_format", label: "Output Format", maxLines: 2 },
  { key: "language", label: "Language", maxLines: 2 },
  { key: "constraints", label: "Constraints", maxLines: 2 },
  { key: "active_projects", label: "Active Projects", maxLines: 2 },
  { key: "long_term_goals", label: "Long-Term Goals", maxLines: 2 },
];

export type ChatMemoryMessage = { role: "user" | "assistant"; content: string };
export type MemoryItemCategory = (typeof MEMORY_ITEM_CATEGORIES)[number];
export type MemoryItemStatus = (typeof MEMORY_ITEM_STATUSES)[number];
export type ChatMemoryContext = {
  customInstructionsEnabled: boolean;
  customInstructions: string | null;
  globalMemoryEnabled: boolean;
  globalMemoryProfile: string | null;
  conversationSummary: string | null;
};

const normalizeInlineText = (value: string | null | undefined, maxChars: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, maxChars) : "";

const normalizeBlockText = (value: string | null | undefined, maxChars: number) =>
  typeof value === "string"
    ? value
        .replace(/\r\n/g, "\n")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, maxChars)
    : "";

const normalizeLine = (value: string | null | undefined) => {
  const cleaned = normalizeInlineText(value, MEMORY_ITEM_MAX_TEXT_CHARS)
    .replace(/^\s*[-*]\s*/, "")
    .replace(/^the user\s+/i, "")
    .replace(/^user\s+/i, "")
    .trim();
  if (!cleaned) return "";
  return `${cleaned[0].toUpperCase()}${cleaned.slice(1)}`.slice(0, 180);
};

const normalizeFingerprint = (value: string) =>
  value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const toTokenSet = (value: string) =>
  new Set(normalizeFingerprint(value).split(" ").filter((token) => token.length >= 3));
const parseDateMs = (value: string | null | undefined) => {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const jaccard = (left: Set<string>, right: Set<string>) => {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
};

const isNoise = (line: string) => NOISE_PATTERNS.some((pattern) => pattern.test(line));

const toScore = (value: unknown) => {
  if (typeof value !== "number" || Number.isNaN(value)) return 0;
  return Math.min(10, Math.max(0, Math.round(value)));
};

const toConfidence = (score0to10: number) => Math.min(1, Math.max(0, Math.round(score0to10 * 100) / 1000));

const detectSection = (line: string, category: MemoryItemCategory): SectionKey => {
  if (LANGUAGE_HINT.test(line)) return "language";
  if (OUTPUT_HINT.test(line)) return "output_format";
  if (CONSTRAINT_HINT.test(line) || category === "constraint") return "constraints";
  if (PROJECT_HINT.test(line) || category === "project") return "active_projects";
  if (GOAL_HINT.test(line) || category === "profile") return "long_term_goals";
  return "communication_style";
};

const buildSections = () => {
  const map = new Map<SectionKey, ProfileSection>();
  for (const section of SECTION_ORDER) {
    map.set(section.key, { label: section.label, lines: [] });
  }
  return map;
};

const buildProfileTextFromSections = (sections: Map<SectionKey, ProfileSection>) => {
  const lines: string[] = ["---"];
  for (const sectionDef of SECTION_ORDER) {
    lines.push(`${sectionDef.label}:`);
    const section = sections.get(sectionDef.key);
    const sectionLines = (section?.lines ?? []).slice(0, sectionDef.maxLines);
    if (sectionLines.length === 0) {
      lines.push("- Not specified.");
      continue;
    }
    for (const line of sectionLines) lines.push(`- ${line}`);
    if (lines.length >= GLOBAL_MEMORY_PROFILE_MAX_LINES) break;
  }
  lines.push("---");
  return normalizeBlockText(lines.join("\n"), GLOBAL_MEMORY_PROFILE_MAX_CHARS);
};

const parseCandidates = (outputText: string) => {
  const attempts = [outputText];
  const arrayMatch = outputText.match(/\[[\s\S]*\]/);
  if (arrayMatch?.[0]) attempts.push(arrayMatch[0]);

  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt) as unknown;
      if (!Array.isArray(parsed)) continue;
      return parsed
        .map((entry) => {
          if (!entry || typeof entry !== "object") return null;
          const row = entry as {
            memory_text?: unknown;
            category?: unknown;
            stability_score?: unknown;
            usefulness_score?: unknown;
            safety_score?: unknown;
            stability?: unknown;
            usefulness?: unknown;
            safety?: unknown;
          };
          const memoryText = normalizeLine(typeof row.memory_text === "string" ? row.memory_text : "");
          if (!memoryText || isNoise(memoryText)) return null;
          return {
            memoryText,
            category: normalizeMemoryItemCategory(row.category),
            stability: toScore(row.stability_score ?? row.stability),
            usefulness: toScore(row.usefulness_score ?? row.usefulness),
            safety: toScore(row.safety_score ?? row.safety),
          } satisfies ExtractedCandidate;
        })
        .filter((row): row is ExtractedCandidate => Boolean(row));
    } catch {
      // no-op
    }
  }

  return [] as ExtractedCandidate[];
};

const buildSource = (messages: ChatMemoryMessage[], maxChars: number) => {
  let remaining = maxChars;
  const chunks: string[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index];
    const content = normalizeInlineText(msg.content, maxChars);
    if (!content) continue;
    const line = `${msg.role === "user" ? "User" : "Assistant"}: ${content}`.slice(0, remaining);
    if (!line) break;
    chunks.push(line);
    remaining -= line.length;
    if (remaining <= 0) break;
  }
  return chunks.reverse().join("\n");
};

export const normalizeMemoryItemCategory = (value: unknown): MemoryItemCategory => {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (MEMORY_ITEM_CATEGORIES as readonly string[]).includes(normalized)
    ? (normalized as MemoryItemCategory)
    : "general";
};

export const normalizeMemoryItemStatus = (value: unknown): MemoryItemStatus => {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (MEMORY_ITEM_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as MemoryItemStatus)
    : "pending";
};

export const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const maybeError = error as MaybeSupabaseError;
  if (maybeError.code === "42P01" || maybeError.code === "PGRST205" || maybeError.code === "42703") return true;
  const errorText = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""].join(" ").toLowerCase();
  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") && errorText.includes("schema cache")) ||
    (errorText.includes("column") && errorText.includes("does not exist"))
  );
};

export const loadChatMemoryContext = async ({
  dbClient,
  userId,
  conversationId,
}: {
  dbClient: SupabaseLikeClient;
  userId: string;
  conversationId: string;
}): Promise<ChatMemoryContext> => {
  let globalMemoryEnabled = false;
  let customInstructionsEnabled = false;
  let customInstructions: string | null = null;
  let conversationSummary: string | null = null;
  let globalMemoryProfile: string | null = null;

  const { data: profileData, error: profileError } = await dbClient
    .from("profiles")
    .select("context_memory, custom_instructions, custom_instructions_enabled")
    .eq("id", userId)
    .maybeSingle();
  if (profileError && !isMissingRelationError(profileError)) throw profileError;
  if (profileData) {
    const profile = profileData as ProfileSettingsRow;
    if (typeof profile.context_memory === "boolean") globalMemoryEnabled = profile.context_memory;
    if (typeof profile.custom_instructions_enabled === "boolean") customInstructionsEnabled = profile.custom_instructions_enabled;
    const normalizedInstructions = normalizeInlineText(profile.custom_instructions, CUSTOM_INSTRUCTIONS_MAX_CHARS);
    customInstructions = normalizedInstructions || null;
  }

  const { data: summaryData, error: summaryError } = await dbClient
    .from("conversation_summaries")
    .select("summary_text")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (summaryError && !isMissingRelationError(summaryError)) throw summaryError;
  conversationSummary = normalizeInlineText((summaryData as { summary_text?: string | null } | null)?.summary_text ?? "", MEMORY_SUMMARY_MAX_OUTPUT_CHARS) || null;

  if (globalMemoryEnabled) {
    const { data: memoryProfileData, error: memoryProfileError } = await dbClient
      .from("user_memory_profiles")
      .select("memory_text")
      .eq("user_id", userId)
      .maybeSingle();
    if (memoryProfileError && !isMissingRelationError(memoryProfileError)) throw memoryProfileError;
    globalMemoryProfile = normalizeBlockText((memoryProfileData as { memory_text?: string | null } | null)?.memory_text ?? "", GLOBAL_MEMORY_PROFILE_MAX_CHARS) || null;
  }

  return { customInstructionsEnabled, customInstructions, globalMemoryEnabled, globalMemoryProfile, conversationSummary };
};

export const maybeRefreshConversationSummary = async ({
  dbClient,
  openai,
  userId,
  conversationId,
  model,
  messagesAsc,
}: {
  dbClient: SupabaseLikeClient;
  openai: OpenAI;
  userId: string;
  conversationId: string;
  model: string;
  messagesAsc: ChatMemoryMessage[];
}) => {
  if (messagesAsc.length < MEMORY_SUMMARY_MIN_MESSAGES) return;
  const olderMessages = messagesAsc.slice(0, Math.max(0, messagesAsc.length - MEMORY_SUMMARY_KEEP_RECENT_MESSAGES));
  if (olderMessages.length === 0) return;

  const { data: existingSummaryData, error: existingSummaryError } = await dbClient
    .from("conversation_summaries")
    .select("source_message_count")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (existingSummaryError) {
    if (isMissingRelationError(existingSummaryError)) return;
    throw existingSummaryError;
  }
  const existingSummary = (existingSummaryData as ConversationSummaryRow | null) ?? null;
  const existingCount = typeof existingSummary?.source_message_count === "number" ? existingSummary.source_message_count : 0;
  if (messagesAsc.length - existingCount < MEMORY_SUMMARY_REFRESH_DELTA) return;

  const source = buildSource(olderMessages, MEMORY_SUMMARY_MAX_SOURCE_CHARS);
  if (!source) return;

  const summaryResponse = await openai.responses.create({
    model,
    input: [
      { role: "system", content: "Summarize older context. Keep factual continuity, decisions, constraints, and unresolved tasks. Keep it concise." },
      { role: "user", content: `Conversation segment:\n${source}` },
    ],
  });

  const summaryText = normalizeInlineText(summaryResponse.output_text, MEMORY_SUMMARY_MAX_OUTPUT_CHARS);
  if (!summaryText) return;

  const { error: upsertSummaryError } = await dbClient.from("conversation_summaries").upsert(
    { conversation_id: conversationId, user_id: userId, summary_text: summaryText, source_message_count: messagesAsc.length, updated_at: new Date().toISOString() },
    { onConflict: "conversation_id" }
  );
  if (upsertSummaryError && !isMissingRelationError(upsertSummaryError)) throw upsertSummaryError;
};

export const maybeExtractMemoryCandidates = async ({
  dbClient,
  openai,
  userId,
  conversationId,
  model,
  messagesAsc,
  enabled,
}: {
  dbClient: SupabaseLikeClient;
  openai: OpenAI;
  userId: string;
  conversationId: string;
  model: string;
  messagesAsc: ChatMemoryMessage[];
  enabled: boolean;
}) => {
  if (!enabled || messagesAsc.length < MEMORY_CANDIDATE_MIN_MESSAGES) return;
  const relevantMessages = messagesAsc.slice(-MEMORY_CANDIDATE_SOURCE_MAX_MESSAGES);
  if (relevantMessages.filter((m) => m.role === "user").length < 2) return;
  const source = buildSource(relevantMessages, MEMORY_CANDIDATE_MAX_SOURCE_CHARS);
  if (!source) return;

  const { data: existingRowsData, error: existingRowsError } = await dbClient
    .from("user_memory_items")
    .select("id, memory_text, category, status, confidence, updated_at")
    .eq("user_id", userId)
    .eq("status", "accepted");
  if (existingRowsError) {
    if (isMissingRelationError(existingRowsError)) return;
    throw existingRowsError;
  }

  const existingRows = ((existingRowsData as ExistingMemoryItemRow[] | null) ?? []).filter((row) => typeof row.id === "string" && row.id.length > 0);
  const newestKnownUpdateMs = existingRows.reduce((max, row) => Math.max(max, parseDateMs(row.updated_at)), 0);
  if (Date.now() - newestKnownUpdateMs < MEMORY_CANDIDATE_MIN_REFRESH_MS) return;

  const extractionResponse = await openai.responses.create({
    model,
    input: [
      {
        role: "system",
        content:
          "Extract only stable and useful user memory for 30+ days. Keep communication style, output preferences, language, long-term constraints, active projects, long-term goals. Exclude political opinions, emotional reactions, one-off frustrations, psychoanalysis. Return strict JSON array max 10 with items: {\"memory_text\": string, \"category\": \"general\"|\"preference\"|\"project\"|\"profile\"|\"constraint\", \"stability_score\": 0-10, \"usefulness_score\": 0-10, \"safety_score\": 0-10}.",
      },
      { role: "user", content: `Conversation excerpt:\n${source}` },
    ],
  });

  const candidates = parseCandidates(extractionResponse.output_text)
    .slice(0, MEMORY_CANDIDATE_MAX_COUNT)
    .map((candidate) => ({ ...candidate, relevance: Math.round((candidate.stability + candidate.usefulness + candidate.safety) / 3) }))
    .filter((candidate) => candidate.relevance >= MEMORY_RELEVANCE_MIN_SCORE);
  if (candidates.length === 0) return;

  const nowIso = new Date().toISOString();
  for (const candidate of candidates) {
    const candidateTokens = toTokenSet(candidate.memoryText);
    const candidateFingerprint = normalizeFingerprint(candidate.memoryText);
    let bestMatch: ExistingMemoryItemRow | null = null;
    let bestSimilarity = 0;

    for (const row of existingRows) {
      const existingText = normalizeLine(row.memory_text);
      if (!existingText) continue;
      const existingFingerprint = normalizeFingerprint(existingText);
      if (existingFingerprint === candidateFingerprint) {
        bestMatch = row;
        bestSimilarity = 1;
        break;
      }
      const similarity = jaccard(candidateTokens, toTokenSet(existingText));
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
        bestMatch = row;
      }
    }

    if (bestMatch && bestSimilarity >= MEMORY_CANDIDATE_SIMILARITY_THRESHOLD) {
      const keepCategory = normalizeMemoryItemCategory(bestMatch.category) === "general" ? candidate.category : normalizeMemoryItemCategory(bestMatch.category);
      const nextConfidence = Math.max(typeof bestMatch.confidence === "number" ? bestMatch.confidence : 0, toConfidence(candidate.relevance));
      const { error: updateError } = await dbClient
        .from("user_memory_items")
        .update({ memory_text: candidate.memoryText, category: keepCategory, confidence: nextConfidence, status: "accepted", updated_at: nowIso })
        .eq("id", bestMatch.id)
        .eq("user_id", userId);
      if (updateError && !isMissingRelationError(updateError)) throw updateError;
      continue;
    }

    const { error: insertError } = await dbClient.from("user_memory_items").insert({
      user_id: userId,
      memory_text: candidate.memoryText,
      category: candidate.category,
      status: "accepted",
      confidence: toConfidence(candidate.relevance),
      source_conversation_id: conversationId,
      source_message_id: null,
      updated_at: nowIso,
    });
    if (insertError && !isMissingRelationError(insertError)) throw insertError;
  }
};

export const rebuildGlobalMemoryProfile = async ({
  dbClient,
  userId,
}: {
  dbClient: SupabaseLikeClient;
  userId: string;
}) => {
  const { data: rowsData, error: rowsError } = await dbClient
    .from("user_memory_items")
    .select("id, memory_text, category, status, confidence, updated_at")
    .eq("user_id", userId)
    .in("status", ["accepted", "pending"])
    .order("confidence", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false, nullsFirst: false });
  if (rowsError) {
    if (isMissingRelationError(rowsError)) return;
    throw rowsError;
  }

  const rows = ((rowsData as ExistingMemoryItemRow[] | null) ?? []).filter((row) => {
    const line = normalizeLine(row.memory_text);
    return line.length > 0 && !isNoise(line);
  });

  const sections = buildSections();
  const seen = new Set<string>();
  for (const row of rows) {
    const line = normalizeLine(row.memory_text);
    if (!line) continue;
    const fingerprint = normalizeFingerprint(line);
    if (!fingerprint || seen.has(fingerprint)) continue;
    seen.add(fingerprint);

    const sectionKey = detectSection(line, normalizeMemoryItemCategory(row.category));
    const section = sections.get(sectionKey);
    const sectionDef = SECTION_ORDER.find((item) => item.key === sectionKey);
    if (!section || !sectionDef) continue;
    if (section.lines.length >= sectionDef.maxLines) continue;
    section.lines.push(line);
  }

  const compiledText = buildProfileTextFromSections(sections);
  const { error: upsertError } = await dbClient.from("user_memory_profiles").upsert(
    { user_id: userId, memory_text: compiledText, source_message_count: rows.length, updated_at: new Date().toISOString() },
    { onConflict: "user_id" }
  );
  if (upsertError && !isMissingRelationError(upsertError)) throw upsertError;

  const acceptedRows = rows.filter((row) => normalizeMemoryItemStatus(row.status) === "accepted");
  if (acceptedRows.length > MEMORY_ACCEPTED_ITEMS_MAX) {
    const idsToDelete = acceptedRows.slice(MEMORY_ACCEPTED_ITEMS_MAX).map((row) => row.id);
    if (idsToDelete.length > 0) {
      const { error: deleteError } = await dbClient
        .from("user_memory_items")
        .delete()
        .eq("user_id", userId)
        .in("id", idsToDelete);
      if (deleteError && !isMissingRelationError(deleteError)) throw deleteError;
    }
  }
};
