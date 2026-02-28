import { createHmac, timingSafeEqual } from "node:crypto";

export type AdminRole = "admin" | "super_admin";
export type AdminExperienceMode = "standard" | "unlimited";

export type AdminSessionPayload = {
  userId: string;
  role: AdminRole;
  mode: AdminExperienceMode;
  iat: number;
  exp: number;
};

export const ADMIN_SESSION_COOKIE_NAME = "echo4_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 15 * 60;

const toBase64Url = (value: string) => Buffer.from(value, "utf8").toString("base64url");
const fromBase64Url = (value: string) => Buffer.from(value, "base64url").toString("utf8");

const getAdminSessionSecret = () => {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error("Missing or weak ADMIN_SESSION_SECRET (min 32 chars).");
  }
  return secret;
};

const signPayload = (payloadPart: string) => {
  const secret = getAdminSessionSecret();
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
};

const safeSignatureEquals = (expected: string, received: string) => {
  const expectedBuffer = Buffer.from(expected, "utf8");
  const receivedBuffer = Buffer.from(received, "utf8");
  if (expectedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, receivedBuffer);
};

const isValidRole = (value: unknown): value is AdminRole =>
  value === "admin" || value === "super_admin";
const isValidMode = (value: unknown): value is AdminExperienceMode =>
  value === "standard" || value === "unlimited";

export const createAdminSessionToken = (input: {
  userId: string;
  role: AdminRole;
  mode?: AdminExperienceMode;
  nowSeconds?: number;
  ttlSeconds?: number;
}) => {
  const nowSeconds =
    typeof input.nowSeconds === "number" && Number.isFinite(input.nowSeconds)
      ? Math.floor(input.nowSeconds)
      : Math.floor(Date.now() / 1000);
  const ttlSeconds =
    typeof input.ttlSeconds === "number" && Number.isFinite(input.ttlSeconds)
      ? Math.max(60, Math.floor(input.ttlSeconds))
      : ADMIN_SESSION_TTL_SECONDS;

  const payload: AdminSessionPayload = {
    userId: input.userId,
    role: input.role,
    mode: isValidMode(input.mode) ? input.mode : "standard",
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const payloadPart = toBase64Url(JSON.stringify(payload));
  const signaturePart = signPayload(payloadPart);
  return `${payloadPart}.${signaturePart}`;
};

export const verifyAdminSessionToken = (token: string | null | undefined) => {
  if (!token || typeof token !== "string") {
    return null;
  }

  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) {
    return null;
  }

  const payloadPart = token.slice(0, dotIndex);
  const signaturePart = token.slice(dotIndex + 1);
  if (!payloadPart || !signaturePart) {
    return null;
  }

  const expectedSignature = signPayload(payloadPart);
  if (!safeSignatureEquals(expectedSignature, signaturePart)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(payloadPart));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const payload = parsed as Partial<AdminSessionPayload>;
  const parsedMode = isValidMode(payload.mode) ? payload.mode : "standard";

  if (
    typeof payload.userId !== "string" ||
    payload.userId.trim().length === 0 ||
    !isValidRole(payload.role) ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number"
  ) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (payload.exp <= nowSeconds) {
    return null;
  }

  return {
    userId: payload.userId,
    role: payload.role,
    mode: parsedMode,
    iat: Math.floor(payload.iat),
    exp: Math.floor(payload.exp),
  } as AdminSessionPayload;
};

