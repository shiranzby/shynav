// Web Crypto PBKDF2 / SHA-256 password hashing & stateless HMAC-SHA256 session cookies (0 KV!)

const ENC = new TextEncoder();
const DEC = new TextDecoder();

export const SESSION_COOKIE_NAME = "edgenav_session";
export const LEGACY_SESSION_COOKIE_NAME = "shynav_session";

function toHex(buf) {
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function toBase64Url(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomHex(byteLen = 16) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return toHex(buf);
}

export async function timingSafeEqualStr(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", ENC.encode(sa)),
    crypto.subtle.digest("SHA-256", ENC.encode(sb)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0 && sa.length === sb.length;
}

export async function hashPassword(password, salt, domain = "edgenav:v2") {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    ENC.encode(String(password)),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: ENC.encode(`${domain}:${salt}`),
      iterations: 60000,
    },
    keyMaterial,
    256
  );
  const prefix = domain === "edgenav:v2" ? "pbkdf2v2$" : "pbkdf2$";
  return `${prefix}${toHex(bits)}`;
}

export async function verifyPassword(password, salt, storedHash) {
  if (!storedHash || !salt) return false;
  const domain = String(storedHash).startsWith("pbkdf2v2$") ? "edgenav:v2" : "shynav:v2";
  const computed = await hashPassword(password, salt, domain);
  return timingSafeEqualStr(computed, storedHash);
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    ENC.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(payload, secret) {
  const body = toBase64Url(ENC.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, ENC.encode(body));
  return `${body}.${toBase64Url(sig)}`;
}

export async function verifySessionToken(token, secret) {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  if (!sigStr) return null;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigStr);
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, ENC.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(DEC.decode(fromBase64Url(body)));
    if (!payload || typeof payload !== "object") return null;
    if (typeof payload.exp === "number" && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(request) {
  const header = request.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function buildSessionCookie(value, maxAgeSeconds, request) {
  const isHttps = new URL(request.url).protocol === "https:";
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    isHttps ? "Secure" : "",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ]
    .filter(Boolean)
    .join("; ");
}
