import { NextRequest, NextResponse } from "next/server";
import { getServerAppUrl } from "@/lib/app-url";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSupabaseAuthClient } from "@/lib/server/supabase";

type PasswordResetBody = {
  email?: unknown;
  captchaToken?: unknown;
};

export async function POST(request: NextRequest) {
  const rateLimitResponse = await enforceApiRateLimit({
    request,
    scope: "auth.password_reset",
    windowSeconds: 60,
    ipLimit: 6,
    errorMessage: "Too many password reset attempts. Try again shortly.",
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  let body: PasswordResetBody;

  try {
    body = (await request.json()) as PasswordResetBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const captchaToken =
    typeof body.captchaToken === "string" && body.captchaToken.trim().length > 0
      ? body.captchaToken.trim()
      : undefined;

  if (!email) {
    return NextResponse.json({ error: "Email is required." }, { status: 400 });
  }

  const authClient = getSupabaseAuthClient();
  const { error } = await authClient.auth.resetPasswordForEmail(email, {
    redirectTo: getServerAppUrl("/reset-password"),
    captchaToken,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
