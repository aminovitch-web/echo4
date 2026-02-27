const PROD_FALLBACK_APP_URL = "https://echo4.vercel.app";

const trimTrailingSlash = (value: string) => value.replace(/\/$/, "");

const parseUrl = (value: string) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

const isLocalHostname = (hostname: string) =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";

const pickConfiguredAppUrl = () => {
  const candidates = [process.env.NEXT_PUBLIC_APP_URL, process.env.APP_URL];

  for (const rawCandidate of candidates) {
    const candidate = rawCandidate?.trim();
    if (!candidate) {
      continue;
    }

    const parsed = parseUrl(candidate);
    if (parsed && !isLocalHostname(parsed.hostname)) {
      return trimTrailingSlash(candidate);
    }
  }

  for (const rawCandidate of candidates) {
    const candidate = rawCandidate?.trim();
    if (!candidate) {
      continue;
    }

    const parsed = parseUrl(candidate);
    if (parsed) {
      return trimTrailingSlash(candidate);
    }
  }

  return PROD_FALLBACK_APP_URL;
};

const appendPath = (baseUrl: string, path?: string) => {
  if (!path) {
    return baseUrl;
  }

  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
};

export const getServerAppUrl = (path?: string) => appendPath(pickConfiguredAppUrl(), path);

export const getBrowserAppUrl = (path?: string) => {
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    const parsedOrigin = parseUrl(origin);

    if (parsedOrigin && !isLocalHostname(parsedOrigin.hostname)) {
      return appendPath(trimTrailingSlash(origin), path);
    }
  }

  return appendPath(pickConfiguredAppUrl(), path);
};
