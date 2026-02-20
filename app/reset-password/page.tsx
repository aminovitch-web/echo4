"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const PASSWORD_MIN_LENGTH = 8;

const normalizeRecoveryError = (message: string) => {
  if (message.toLowerCase().includes("expired")) {
    return "This reset link has expired. Request a new one.";
  }

  return message;
};

export default function ResetPasswordPage() {
  const router = useRouter();
  const [checkingLink, setCheckingLink] = useState(true);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const logSecurityEvent = async (input: {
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
          event_type: "password_reset",
          metadata: input.metadata ?? {},
        }),
      });
    } catch {
      // no-op
    }
  };

  useEffect(() => {
    let isMounted = true;

    const prepareRecoverySession = async () => {
      try {
        let hasRecoverySession = false;

        if (typeof window !== "undefined") {
          const currentUrl = new URL(window.location.href);
          const tokenHash = currentUrl.searchParams.get("token_hash");
          const type = currentUrl.searchParams.get("type");

          if (tokenHash && type === "recovery") {
            const { error } = await supabase.auth.verifyOtp({
              type: "recovery",
              token_hash: tokenHash,
            });

            if (error) {
              throw error;
            }

            hasRecoverySession = true;
            window.history.replaceState({}, document.title, "/reset-password");
          }

          if (!hasRecoverySession) {
            const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
            const accessToken = hashParams.get("access_token");
            const refreshToken = hashParams.get("refresh_token");
            const hashType = hashParams.get("type");

            if (hashType === "recovery" && accessToken && refreshToken) {
              const { error } = await supabase.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });

              if (error) {
                throw error;
              }

              hasRecoverySession = true;
              window.history.replaceState({}, document.title, "/reset-password");
            }
          }
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session) {
          hasRecoverySession = true;
        }

        if (!isMounted) {
          return;
        }

        setRecoveryReady(hasRecoverySession);

        if (!hasRecoverySession) {
          setErrorMessage("Invalid or expired reset link. Request a new password reset email.");
        }
      } catch (error) {
        if (!isMounted) {
          return;
        }

        const message =
          error instanceof Error ? normalizeRecoveryError(error.message) : "Unable to verify reset link.";
        setErrorMessage(message);
        setRecoveryReady(false);
      } finally {
        if (isMounted) {
          setCheckingLink(false);
        }
      }
    };

    void prepareRecoverySession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) {
        return;
      }

      if (event === "PASSWORD_RECOVERY" || !!session) {
        setRecoveryReady(true);
        setErrorMessage("");
        setCheckingLink(false);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setSuccessMessage("");
    setErrorMessage("");

    if (password.length < PASSWORD_MIN_LENGTH) {
      setErrorMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
      setLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      void logSecurityEvent({
        metadata: {
          outcome: "password_update_failed",
          reason: error.message,
        },
      });
      setErrorMessage(error.message);
      setLoading(false);
      return;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    void logSecurityEvent({
      accessToken: session?.access_token ?? null,
      metadata: {
        outcome: "password_updated",
      },
    });

    setSuccessMessage("Password updated successfully. Redirecting to dashboard...");
    setLoading(false);
    setTimeout(() => {
      router.replace("/chat");
    }, 500);
  };

  if (checkingLink) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center py-8 sm:py-10">
        <p className="text-sm text-[var(--muted)]">Verifying reset link...</p>
      </main>
    );
  }

  return (
    <main className="app-shell flex min-h-screen items-center justify-center py-8 sm:py-10">
      <section className="grid w-full max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <article className="hero-panel relative flex min-h-[400px] flex-col justify-center overflow-hidden rounded-3xl p-10 lg:min-h-[440px] lg:p-16">
          <div className="absolute inset-x-10 top-10 h-px neon-line opacity-80" />
          <div className="absolute bottom-12 right-10 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <div className="absolute -left-16 bottom-10 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />

          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-[#dcfce9]">
            Security
          </p>
          <h1 className="relative mt-4 max-w-2xl text-4xl font-semibold leading-tight sm:text-5xl">
            Choose a new password
          </h1>
          <p className="relative mt-5 max-w-xl text-base text-[#d8efe0]">
            Use a strong password you have not used before to protect your account.
          </p>
        </article>

        <section className="app-card flex min-h-[400px] flex-col justify-center rounded-3xl p-10 lg:min-h-[440px] lg:p-12">
          <div className="mb-7 flex items-center justify-between">
            <h2 className="text-2xl font-semibold text-[var(--primary)]">Reset Password</h2>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--accent)]">
              Auth
            </p>
          </div>

          {recoveryReady ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label
                  htmlFor="new-password"
                  className="mb-2 block text-sm font-medium text-[var(--muted)]"
                >
                  New password
                </label>
                <input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  className="input-base w-full rounded-xl px-4 py-3 text-sm transition"
                  placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-2 block text-sm font-medium text-[var(--muted)]"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  className="input-base w-full rounded-xl px-4 py-3 text-sm transition"
                  placeholder="Repeat your new password"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full rounded-xl px-4 py-3 text-base font-medium transition disabled:cursor-not-allowed disabled:opacity-70"
              >
                {loading ? "Updating password..." : "Update password"}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-[var(--muted)]">
                This reset link is not usable anymore. Request a new one from the forgot password page.
              </p>
              <Link
                href="/forgot-password"
                className="btn-primary inline-flex rounded-xl px-4 py-3 text-sm font-medium"
              >
                Request a new reset link
              </Link>
            </div>
          )}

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
        </section>
      </section>
    </main>
  );
}
