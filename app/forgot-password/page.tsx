"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { supabase } from "@/lib/supabase";
import TurnstileWidget from "@/components/turnstile-widget";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  const captchaRequired = turnstileSiteKey.length > 0;

  const logSecurityEvent = async (input: {
    metadata?: Record<string, unknown>;
  }) => {
    try {
      await fetch("/api/security/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          event_type: "password_reset",
          metadata: input.metadata ?? {},
        }),
      });
    } catch {
      // no-op
    }
  };

  const resolveRedirectUrl = () => {
    const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
    if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
      return `${configuredAppUrl.replace(/\/$/, "")}/reset-password`;
    }

    if (typeof window !== "undefined") {
      return `${window.location.origin}/reset-password`;
    }

    return undefined;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setSuccessMessage("");
    setErrorMessage("");

    if (captchaRequired && !captchaToken) {
      setErrorMessage("Please complete the captcha challenge.");
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: resolveRedirectUrl(),
      captchaToken: captchaToken ?? undefined,
    });

    if (error) {
      if (captchaRequired) {
        setCaptchaResetSignal((current) => current + 1);
      }
      void logSecurityEvent({
        metadata: {
          email,
          outcome: "request_failed",
          reason: error.message,
        },
      });
      setErrorMessage(error.message);
      setLoading(false);
      return;
    }

    void logSecurityEvent({
      metadata: {
        email,
        outcome: "request_sent",
      },
    });

    setSuccessMessage(
      "If an account exists for this email, a reset link has been sent. Check your inbox."
    );
    setLoading(false);
  };

  return (
    <main className="app-shell flex min-h-screen items-center justify-center py-8 sm:py-10">
      <section className="grid w-full max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <article className="hero-panel relative flex min-h-[400px] flex-col justify-center overflow-hidden rounded-3xl p-10 lg:min-h-[440px] lg:p-16">
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-80" />
          <div className="absolute bottom-12 right-10 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <div className="absolute -left-16 bottom-10 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-[#dcfce9]">
            Account Recovery
          </p>
          <h1 className="relative mt-4 max-w-2xl text-4xl font-semibold leading-tight sm:text-5xl">
            Reset your ECHO4 password
          </h1>
          <p className="relative mt-5 max-w-xl text-base text-[#d8efe0]">
            Enter your email and we will send you a secure link to set a new password.
          </p>
          <p className="relative mt-6 text-sm opacity-80">
            The reset link expires for security reasons.
          </p>
        </article>

        <section className="app-card flex min-h-[400px] flex-col justify-center rounded-3xl p-10 lg:min-h-[440px] lg:p-12">
          <div className="mb-7 flex items-center justify-between">
            <h2 className="text-2xl font-semibold text-[var(--primary)]">Forgot Password</h2>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--accent)]">
              Auth
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-[var(--muted)]">
                Email
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                className="input-base w-full rounded-xl px-4 py-3 text-sm transition"
                placeholder="you@example.com"
              />
            </div>

            <TurnstileWidget
              siteKey={turnstileSiteKey}
              onTokenChange={setCaptchaToken}
              onError={setErrorMessage}
              resetSignal={captchaResetSignal}
            />

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full rounded-xl px-4 py-3 text-base font-medium transition disabled:cursor-not-allowed disabled:opacity-70"
            >
              {loading ? "Sending reset link..." : "Send reset link"}
            </button>
          </form>

          {successMessage && (
            <p className="alert-success mt-4 rounded-xl px-3 py-2 text-sm">
              {successMessage}
            </p>
          )}

          {errorMessage && (
            <p className="alert-error mt-4 rounded-xl px-3 py-2 text-sm">
              {errorMessage}
            </p>
          )}

          <div className="mt-6">
            <Link
              href="/login"
              className="text-sm font-medium text-[var(--accent)] transition hover:text-[var(--primary)]"
            >
              Back to login
            </Link>
          </div>
        </section>
      </section>
    </main>
  );
}
