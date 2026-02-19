"use client";

type OAuthProvider = "google" | "apple";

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

function AppleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-5 w-5"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fill="currentColor"
        d="M16.37 12.66c.03 3.28 2.88 4.37 2.91 4.38-.02.08-.45 1.55-1.5 3.08-.9 1.32-1.84 2.64-3.3 2.67-1.44.03-1.9-.86-3.54-.86-1.65 0-2.16.83-3.52.89-1.41.05-2.49-1.42-3.4-2.74-1.85-2.67-3.25-7.54-1.36-10.81.93-1.62 2.6-2.64 4.41-2.67 1.38-.03 2.68.93 3.54.93.85 0 2.44-1.15 4.12-.98.7.03 2.67.28 3.94 2.13-.1.06-2.35 1.37-2.33 4.08Zm-2.78-7.96c.76-.92 1.27-2.2 1.13-3.47-1.09.04-2.4.73-3.18 1.65-.7.81-1.31 2.11-1.15 3.35 1.22.1 2.45-.62 3.2-1.53Z"
      />
    </svg>
  );
}

export default function OAuthProviderButton({
  provider,
  disabled = false,
  onClick,
}: OAuthProviderButtonProps) {
  const isGoogle = provider === "google";
  const label = isGoogle ? "Continue with Google" : "Continue with Apple";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-base font-medium transition disabled:cursor-not-allowed disabled:opacity-70 ${
        isGoogle
          ? "border-[#d6d6d6] bg-white text-[#1f1f1f] hover:bg-[#f7f7f7]"
          : "border-black/80 bg-black text-white hover:bg-[#111111]"
      }`}
      aria-label={label}
      title={label}
    >
      {isGoogle ? <GoogleIcon /> : <AppleIcon />}
      <span>{label}</span>
    </button>
  );
}

