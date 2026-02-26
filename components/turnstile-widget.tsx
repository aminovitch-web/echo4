"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "compact" | "flexible";
          appearance?: "always" | "execute" | "interaction-only";
          execution?: "render" | "execute";
        }
      ) => string | number;
      remove?: (widgetId: string | number) => void;
      reset?: (widgetId?: string | number) => void;
    };
  }
}

type TurnstileWidgetProps = {
  siteKey: string;
  onTokenChange: (token: string | null) => void;
  onError?: (message: string) => void;
  className?: string;
  resetSignal?: number;
};

export default function TurnstileWidget({
  siteKey,
  onTokenChange,
  onError,
  className,
  resetSignal,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | number | null>(null);
  const [scriptReady, setScriptReady] = useState(
    typeof window !== "undefined" && !!window.turnstile
  );
  const [scriptLoadError, setScriptLoadError] = useState(false);

  useEffect(() => {
    if (!siteKey || !scriptReady || !containerRef.current || !window.turnstile) {
      return;
    }

    if (widgetIdRef.current !== null) {
      return;
    }

    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      theme: "auto",
      size: "normal",
      appearance: "always",
      execution: "render",
      callback: (token) => {
        onTokenChange(token);
      },
      "expired-callback": () => {
        onTokenChange(null);
        onError?.("Captcha expired. Please validate again.");
      },
      "error-callback": () => {
        onTokenChange(null);
        onError?.("Captcha verification failed. Please retry.");
      },
    });

    return () => {
      if (widgetIdRef.current !== null && window.turnstile?.remove) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
    };
  }, [onError, onTokenChange, scriptReady, siteKey]);

  useEffect(() => {
    if (widgetIdRef.current === null || !window.turnstile?.reset) {
      return;
    }

    window.turnstile.reset(widgetIdRef.current);
    onTokenChange(null);
  }, [onTokenChange, resetSignal]);

  if (!siteKey) {
    return null;
  }

  return (
    <div className="space-y-2">
      <Script
        id="cloudflare-turnstile"
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onLoad={() => setScriptReady(true)}
        onError={() => {
          setScriptLoadError(true);
          onError?.("Captcha script failed to load. Please refresh and try again.");
        }}
      />
      <div ref={containerRef} className={className ?? "min-h-[65px]"} />
      {scriptLoadError && (
        <p className="text-xs text-[var(--danger-text)]">
          Captcha failed to load. Refresh this page.
        </p>
      )}
      <p className="text-xs text-[var(--muted)]">
        This site is protected by Turnstile and Cloudflare.
      </p>
    </div>
  );
}
