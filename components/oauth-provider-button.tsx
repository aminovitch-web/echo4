"use client";

type OAuthProvider = "google" | "azure" | "github";

type OAuthProviderButtonProps = {
  provider: OAuthProvider;
  disabled?: boolean;
  onClick: () => void;
};

function GoogleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-5 w-5"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M21.35 12.2c0-.64-.06-1.25-.16-1.84H12v3.48h5.26a4.5 4.5 0 0 1-1.96 2.95v2.45h3.18c1.86-1.71 2.87-4.24 2.87-7.04Z"
        fill="#4285F4"
      />
      <path
        d="M12 21.75c2.63 0 4.84-.87 6.45-2.36l-3.18-2.45c-.88.6-2 .95-3.27.95-2.51 0-4.64-1.7-5.4-3.98H3.31v2.53A9.74 9.74 0 0 0 12 21.75Z"
        fill="#34A853"
      />
      <path
        d="M6.6 13.91a5.85 5.85 0 0 1 0-3.73V7.65H3.31a9.75 9.75 0 0 0 0 8.79l3.29-2.53Z"
        fill="#FBBC04"
      />
      <path
        d="M12 6.2c1.43 0 2.72.5 3.74 1.45l2.8-2.8A9.36 9.36 0 0 0 12 2.25 9.74 9.74 0 0 0 3.31 7.65l3.29 2.53C7.36 7.9 9.49 6.2 12 6.2Z"
        fill="#EA4335"
      />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-5 w-5"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="3" y="3" width="8" height="8" fill="#F25022" />
      <rect x="13" y="3" width="8" height="8" fill="#7FBA00" />
      <rect x="3" y="13" width="8" height="8" fill="#00A4EF" />
      <rect x="13" y="13" width="8" height="8" fill="#FFB900" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-5 w-5"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fill="currentColor"
        d="M12 .5a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.23c-3.35.73-4.06-1.43-4.06-1.43-.55-1.4-1.34-1.77-1.34-1.77-1.09-.75.08-.73.08-.73 1.2.09 1.83 1.24 1.83 1.24 1.08 1.84 2.82 1.31 3.5 1 .11-.78.42-1.31.76-1.61-2.68-.31-5.5-1.34-5.5-5.97 0-1.32.47-2.39 1.24-3.24-.12-.31-.54-1.58.12-3.29 0 0 1.01-.32 3.3 1.24a11.5 11.5 0 0 1 6 0c2.29-1.56 3.3-1.24 3.3-1.24.66 1.71.24 2.98.12 3.29.77.85 1.24 1.92 1.24 3.24 0 4.64-2.83 5.66-5.52 5.96.43.37.82 1.11.82 2.24v3.32c0 .32.21.7.83.58A12 12 0 0 0 12 .5Z"
      />
    </svg>
  );
}

export default function OAuthProviderButton({
  provider,
  disabled = false,
  onClick,
}: OAuthProviderButtonProps) {
  const labelMap: Record<OAuthProvider, string> = {
    google: "Continue with Google",
    azure: "Continue with Microsoft",
    github: "Continue with GitHub",
  };
  const label = labelMap[provider];

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-medium text-[var(--primary)] transition hover:border-[var(--accent)] hover:bg-[var(--surface-soft)] disabled:cursor-not-allowed disabled:opacity-70"
      aria-label={label}
      title={label}
    >
      {provider === "google" ? <GoogleIcon /> : null}
      {provider === "azure" ? <MicrosoftIcon /> : null}
      {provider === "github" ? <GitHubIcon /> : null}
      <span>{label}</span>
    </button>
  );
}

