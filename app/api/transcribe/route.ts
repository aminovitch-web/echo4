import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const TRANSCRIPTION_MODEL =
  process.env.OPENAI_TRANSCRIBE_MODEL ?? "gpt-4o-mini-transcribe";
const TRANSCRIPTION_FALLBACK_MODEL = "whisper-1";

const getReadableTranscriptionError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return "Failed to transcribe audio.";
  }

  const maybeError = error as {
    message?: string;
    error?: { message?: string };
  };

  const nestedMessage = maybeError.error?.message?.trim();
  if (nestedMessage) {
    return nestedMessage;
  }

  const directMessage = maybeError.message?.trim();
  if (directMessage) {
    return directMessage;
  }

  return "Failed to transcribe audio.";
};

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;

  if (!openaiApiKey || !supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Server configuration error." },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get("authorization");
  const accessToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error: userError,
  } = await authClient.auth.getUser(accessToken);

  if (userError || !user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const audio = formData.get("audio");
  if (!(audio instanceof File)) {
    return NextResponse.json(
      { error: "Field `audio` is required." },
      { status: 400 }
    );
  }

  if (audio.size <= 0) {
    return NextResponse.json(
      { error: "Audio file is empty." },
      { status: 400 }
    );
  }

  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio file is too large (max 25MB)." },
      { status: 413 }
    );
  }

  if (audio.type && !audio.type.startsWith("audio/")) {
    return NextResponse.json(
      { error: "Invalid audio format. Please record again and retry." },
      { status: 400 }
    );
  }

  try {
    const openai = new OpenAI({ apiKey: openaiApiKey });

    const modelsToTry =
      TRANSCRIPTION_MODEL === TRANSCRIPTION_FALLBACK_MODEL
        ? [TRANSCRIPTION_FALLBACK_MODEL]
        : [TRANSCRIPTION_MODEL, TRANSCRIPTION_FALLBACK_MODEL];

    let lastError: unknown = null;
    for (const model of modelsToTry) {
      try {
        const result = await openai.audio.transcriptions.create({
          model,
          file: audio,
        });

        return NextResponse.json({
          text: result.text?.trim() ?? "",
        });
      } catch (modelError) {
        lastError = modelError;
      }
    }

    throw lastError;
  } catch (error) {
    console.error("OpenAI transcription error:", error);
    return NextResponse.json(
      { error: getReadableTranscriptionError(error) },
      { status: 500 }
    );
  }
}
