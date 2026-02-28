"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getBrowserAppUrl } from "@/lib/app-url";
import OAuthProviderButton from "@/components/oauth-provider-button";
import TurnstileWidget from "@/components/turnstile-widget";

export default function LoginPage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  const captchaRequired = turnstileSiteKey.length > 0;

  const logSecurityEvent = async (input: {
    eventType: "login_success" | "login_failed";
    metadata?: Record<string, unknown>;
    accessToken?: string | null;
  }) => {
    try {
      await fetch("/api/security/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(input.accessToken
            ? {
                Authorization: `Bearer ${input.accessToken}`,
              }
            : {}),
        },
        body: JSON.stringify({
          event_type: input.eventType,
          metadata: input.metadata ?? {},
        }),
      });
    } catch {
      // no-op
    }
  };

  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!isMounted) {
        return;
      }

      if (session) {
        router.replace("/chat");
        return;
      }

      setCheckingSession(false);
    };

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.replace("/chat");
        return;
      }

      setCheckingSession(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setErrorMessage("");

    if (captchaRequired && !captchaToken) {
      setErrorMessage("Please complete the captcha challenge.");
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: {
        captchaToken: captchaToken ?? undefined,
      },
    });

    if (error) {
      if (captchaRequired) {
        setCaptchaResetSignal((current) => current + 1);
      }
      void logSecurityEvent({
        eventType: "login_failed",
        metadata: {
          method: "password",
          email,
          reason: error.message,
        },
      });
      setErrorMessage(error.message);
      setLoading(false);
      return;
    }

    void logSecurityEvent({
      eventType: "login_success",
      accessToken: data.session?.access_token ?? null,
      metadata: {
        method: "password",
      },
    });

    router.replace("/chat");
  };

  const handleOAuthLogin = async (provider: "google" | "azure" | "github") => {
    setLoading(true);
    setErrorMessage("");

    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getBrowserAppUrl("/chat"),
      },
    });

    if (error) {
      void logSecurityEvent({
        eventType: "login_failed",
        metadata: {
          method: provider,
          reason: error.message,
        },
      });
      setErrorMessage(error.message);
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center px-4 py-8 sm:px-6 sm:py-10 md:px-8 lg:px-0">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell flex min-h-screen items-center justify-center px-4 py-8 sm:px-6 sm:py-10 md:px-8 lg:px-0">
      <section className="grid w-full max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <article className="hero-panel relative hidden min-h-[400px] flex-col justify-center overflow-hidden rounded-3xl p-10 lg:flex lg:min-h-[440px] lg:p-16">
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-80" />
          <div className="absolute bottom-12 right-10 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <div className="absolute -left-16 bottom-10 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-[#dcfce9]">
            Welcome back
          </p>
          <h1 className="relative mt-4 max-w-2xl text-4xl font-semibold leading-tight sm:text-5xl">
            Access your structured workspace.
            <br />
            Return to clarity and competition.
          </h1>
          <p className="relative mt-5 max-w-xl text-base text-[#d8efe0]">
            Structured intelligence in chat and competitive depth in EkoArena.
          </p>
          <p className="relative mt-3 max-w-xl text-sm text-[#d8efe0]/85">
            Continue your workflow with control, then enter EkoArena when you want pressure.
          </p>
          <div className="relative mt-8 grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-[#89eab7]/40 bg-[#173026]/55 px-4 py-3">
              Structured conversations
            </div>
            <div className="rounded-xl border border-[#89eab7]/40 bg-[#173026]/55 px-4 py-3">
              Competitive EkoArena duels
            </div>
          </div>
        </article>

        <section className="app-card mx-auto flex w-full max-w-xl min-h-[400px] flex-col justify-center rounded-3xl p-5 sm:p-8 lg:min-h-[440px] lg:max-w-none lg:p-12">
          <div className="mb-7 flex items-center justify-between">
            <h2 className="text-2xl font-semibold text-[var(--primary)]">Account Access</h2>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--accent)]">
              Auth
            </p>
          </div>

          <div className="mb-8 grid w-full grid-cols-2 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-1.5 sm:inline-flex sm:w-auto">
            <Link
              href="/login"
              className="inline-flex h-11 items-center justify-center rounded-lg bg-[var(--primary)] px-6 text-base font-medium text-[#f7f2e5] sm:h-auto sm:py-3"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="inline-flex h-11 items-center justify-center rounded-lg px-6 text-base font-medium text-[var(--muted)] transition hover:text-[var(--primary)] sm:h-auto sm:py-3"
            >
              Sign up
            </Link>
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
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="password" className="block text-sm font-medium text-[var(--muted)]">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-[var(--accent)] transition hover:text-[var(--primary)]"
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="input-base w-full rounded-xl px-4 py-3 text-sm transition"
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
              className="btn-primary h-11 w-full rounded-xl px-4 text-base font-medium transition disabled:cursor-not-allowed disabled:opacity-70 sm:h-auto sm:py-3"
            >
              {loading ? "Logging in..." : "Log in"}
            </button>

            <div className="flex items-center gap-3 text-xs uppercase tracking-[0.14em] text-[var(--muted)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>OR</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <div className="grid gap-3">
              <OAuthProviderButton
                provider="google"
                disabled={loading}
                onClick={() => {
                  void handleOAuthLogin("google");
                }}
              />
              <OAuthProviderButton
                provider="azure"
                disabled={loading}
                onClick={() => {
                  void handleOAuthLogin("azure");
                }}
              />
              <OAuthProviderButton
                provider="github"
                disabled={loading}
                onClick={() => {
                  void handleOAuthLogin("github");
                }}
              />
            </div>
          </form>

          {errorMessage && (
            <p className="alert-error mt-4 rounded-xl px-3 py-2 text-sm break-words">
              {errorMessage}
            </p>
          )}

          <p className="mt-6 text-sm text-[var(--muted)]">
            New here?{" "}
            <Link href="/signup" className="font-semibold text-[var(--primary)] hover:text-[var(--primary-hover)]">
              Start free in seconds.
            </Link>
          </p>
        </section>
      </section>
    </main>
  );
}

