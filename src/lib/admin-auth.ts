import crypto from "node:crypto";

export const ADMIN_COOKIE_NAME = "tp_admin_session";
export const ADMIN_SESSION_TTL_SEC = 60 * 60 * 12;

export function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD || "1234";
}

function getSessionSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    crypto
      .createHash("sha256")
      .update(`tp-admin-local-${getAdminPassword()}`)
      .digest("hex")
  );
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function verifyPassword(input: string): boolean {
  if (typeof input !== "string" || input.length === 0) return false;
  const a = sha256Buffer(input);
  const b = sha256Buffer(getAdminPassword());
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(nowMs = Date.now()): string {
  const payload = {
    v: 1,
    exp: nowMs + ADMIN_SESSION_TTL_SEC * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("hex");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  nowMs = Date.now()
): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, sigHex] = parts;
  if (!encoded || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;

  const expectedHex = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("hex");

  const sigBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { v?: number; exp?: number };
    return parsed.v === 1 && typeof parsed.exp === "number" && parsed.exp > nowMs;
  } catch {
    return false;
  }
}

export function sanitizePreviewPath(rawPath: string | null): string {
  if (!rawPath) return "/";
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) return "/";
  if (trimmed.startsWith("//")) return "/";
  if (/[\r\n\\]/.test(trimmed)) return "/";
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(trimmed)) return "/";
  return trimmed;
}

export function getStagingPreviewBaseUrl(): string {
  const fallback =
    "https://transportes-porto-git-staging-f0-ld-3-n.vercel.app";
  return (process.env.STAGING_PREVIEW_URL || fallback).replace(/\/+$/, "");
}

export function getAdminNoCacheHeaders(): HeadersInit {
  return {
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "X-Robots-Tag": "noindex, nofollow",
  };
}
