import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const supabaseOrigin = (() => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    return null;
  }

  try {
    return new URL(supabaseUrl).origin;
  } catch {
    return null;
  }
})();

const supabaseWssOrigin =
  supabaseOrigin && supabaseOrigin.startsWith("https://")
    ? supabaseOrigin.replace(/^https:\/\//, "wss://")
    : null;

const connectSrcValues = [
  "'self'",
  "https://api.stripe.com",
  "https://js.stripe.com",
  "https://challenges.cloudflare.com",
  supabaseOrigin,
  supabaseWssOrigin,
  !isProduction ? "http://localhost:*" : null,
  !isProduction ? "http://127.0.0.1:*" : null,
  !isProduction ? "ws://localhost:*" : null,
  !isProduction ? "ws://127.0.0.1:*" : null,
].filter((value): value is string => Boolean(value));

const scriptSrcValues = [
  "'self'",
  "'unsafe-inline'",
  !isProduction ? "'unsafe-eval'" : null,
  "https://js.stripe.com",
  "https://challenges.cloudflare.com",
].filter((value): value is string => Boolean(value));

const cspDirectives = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob: data: https:",
  `script-src ${scriptSrcValues.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  `connect-src ${connectSrcValues.join(" ")}`,
  "frame-src https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com",
  "form-action 'self' https://checkout.stripe.com",
];

if (isProduction) {
  cspDirectives.push("upgrade-insecure-requests");
}

const contentSecurityPolicy = cspDirectives.join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(), browsing-topics=()",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
