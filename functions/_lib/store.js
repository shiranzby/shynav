// Ultra-low-read/write store backed by Cloudflare D1 or DO SQLite Hub (0 KV!)
// Architecture:
//   - Single small table `nav_store` (keys: 'public_state', 'auth_config', 'pending_submissions', 'webdav_config')
//   - Worker Isolate hot memory cache (60s TTL) -> 0 DB reads on hot paths
//   - Cloudflare Edge Cache API (`caches.default`) for public state -> near-0 DB reads globally
//   - Single-row atomic UPSERT on save -> 1 row written per edit

import { createDoSqliteClient } from "./dosqlite.js";
import { createDefaultState, sanitizeState } from "./defaults.js";
import { hashPassword, randomHex } from "./auth.js";

export const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS nav_store (k TEXT PRIMARY KEY, v TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);`;

const MEM_TTL_MS = 60_000;
const AUTH_TTL_MS = 120_000;

let memPublic = null; // { state, rev, updatedAt, fetchedAt }
let memAuth = null; // { auth, fetchedAt }
let schemaEnsured = false;

export function resetMemoryCache() {
  memPublic = null;
  memAuth = null;
}

export function getStorageEngine(env) {
  if (env && env.DOSQLITE_TOKEN && env.DOSQLITE_BASE_URL) return "dosqlite";
  if (env && env.DB && typeof env.DB.prepare === "function") return "d1";
  return "none";
}

export function isDbConfigured(env) {
  return getStorageEngine(env) !== "none";
}

export function getDbClient(env) {
  const engine = getStorageEngine(env);
  if (engine === "dosqlite") {
    const fetcher =
      env.DOSQLITE && typeof env.DOSQLITE.fetch === "function"
        ? (url, init) => env.DOSQLITE.fetch(url, init)
        : fetch;
    return createDoSqliteClient({
      baseUrl: env.DOSQLITE_BASE_URL,
      dbId: env.DOSQLITE_DB_ID || "edgenav-db",
      token: env.DOSQLITE_TOKEN,
      fetcher,
    });
  }
  if (engine === "d1") {
    const d1 = env.DB;
    return {
      prepare: (sql) => d1.prepare(sql),
      exec: (sql) => d1.exec(sql),
      batch: (stmts) => d1.batch(stmts),
      async meta() {
        const rows = await d1.prepare("SELECT k, length(v) AS bytes FROM nav_store").all();
        const list = rows?.results || [];
        const totalBytes = list.reduce((sum, r) => sum + Number(r.bytes || 0), 0);
        return {
          table_count: 1,
          size_bytes: totalBytes,
          tables: [{ name: "nav_store", row_count: list.length }],
        };
      },
    };
  }
  return null;
}

async function ensureSchema(db) {
  if (schemaEnsured) return;
  await db.exec(SCHEMA_SQL);
  schemaEnsured = true;
}

export function edgeCacheKey(requestUrl) {
  const u = new URL(requestUrl);
  return new Request(`${u.origin}/__edge_cache/public_state_v2`, { method: "GET" });
}

export async function purgeEdgeCache(requestUrl) {
  try {
    if (typeof caches !== "undefined" && caches.default) {
      await caches.default.delete(edgeCacheKey(requestUrl));
    }
  } catch {
    // Edge Cache API unavailable in local dev mock; ignore safely
  }
}

export async function getPublicState(env, requestUrl, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && memPublic && now - memPublic.fetchedAt < MEM_TTL_MS) {
    return { ...memPublic, source: "memory" };
  }

  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const hit = await caches.default.match(edgeCacheKey(requestUrl));
      if (hit) {
        const payload = await hit.json();
        memPublic = {
          state: payload.state,
          rev: payload.rev,
          updatedAt: payload.updatedAt,
          fetchedAt: now,
        };
        return { ...memPublic, source: "edge-cache" };
      }
    } catch {
      // Ignore cache miss/errors
    }
  }

  const db = getDbClient(env);
  if (!db) {
    const fallback = {
      state: createDefaultState(),
      rev: 1,
      updatedAt: new Date().toISOString(),
      fetchedAt: now,
    };
    memPublic = fallback;
    return { ...fallback, source: "defaults-no-db" };
  }

  let row = null;
  try {
    row = await db
      .prepare("SELECT v, rev, updated_at FROM nav_store WHERE k = ?")
      .bind("public_state")
      .first();
  } catch (err) {
    // Table might not exist on first run
    if (/no such table/i.test(String(err?.message || ""))) {
      await ensureSchema(db);
      row = null;
    } else {
      throw err;
    }
  }

  let result;
  if (!row) {
    await ensureSchema(db);
    const seed = createDefaultState();
    const updatedAt = new Date().toISOString();
    await db
      .prepare(
        "INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)"
      )
      .bind("public_state", JSON.stringify(seed), 1, updatedAt)
      .run();
    result = { state: seed, rev: 1, updatedAt, fetchedAt: now };
  } else {
    let parsed;
    try {
      parsed = sanitizeState(JSON.parse(row.v));
    } catch {
      parsed = createDefaultState();
    }
    result = {
      state: parsed,
      rev: Number(row.rev || 1),
      updatedAt: String(row.updated_at || new Date().toISOString()),
      fetchedAt: now,
    };
  }

  memPublic = result;

  if (typeof caches !== "undefined" && caches.default) {
    try {
      const cacheRes = new Response(
        JSON.stringify({
          state: result.state,
          rev: result.rev,
          updatedAt: result.updatedAt,
        }),
        {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "public, max-age=120",
          },
        }
      );
      await caches.default.put(edgeCacheKey(requestUrl), cacheRes);
    } catch {
      // Ignore cache put errors
    }
  }

  const engine = getStorageEngine(env);
  return { ...result, source: engine === "d1" ? "d1" : "dosqlite" };
}

export async function savePublicState(env, requestUrl, nextState) {
  const db = getDbClient(env);
  if (!db) {
    const err = new Error("数据库尚未配置（请绑定 Cloudflare D1 `DB` 或配置 DO SQLite 环境变量）");
    err.status = 503;
    throw err;
  }

  const clean = sanitizeState(nextState);
  const updatedAt = new Date().toISOString();

  await ensureSchema(db);
  await db
    .prepare(
      "INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)"
    )
    .bind("public_state", JSON.stringify(clean), 1, updatedAt)
    .run();

  memPublic = {
    state: clean,
    rev: 1,
    updatedAt,
    fetchedAt: Date.now(),
  };

  await purgeEdgeCache(requestUrl);
  const engine = getStorageEngine(env);
  return { ...memPublic, source: engine === "d1" ? "d1" : "dosqlite" };
}

export async function getAuthConfig(env, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && memAuth && now - memAuth.fetchedAt < AUTH_TTL_MS) {
    return memAuth.auth;
  }

  const defaultUsername = String(env.ADMIN_USERNAME || "admin").trim() || "admin";
  const envPassword = String(env.ADMIN_PASSWORD || "").trim();

  const db = getDbClient(env);
  if (!db) {
    const salt = "local-fallback-salt";
    const fallbackAuth = {
      username: defaultUsername,
      salt,
      passwordHash: envPassword ? await hashPassword(envPassword, salt) : "",
      sessionVersion: 1,
      sessionDays: 30,
      initializedFromEnv: true,
    };
    memAuth = { auth: fallbackAuth, fetchedAt: now };
    return fallbackAuth;
  }

  let row = null;
  try {
    row = await db
      .prepare("SELECT v FROM nav_store WHERE k = ?")
      .bind("auth_config")
      .first();
  } catch (err) {
    if (/no such table/i.test(String(err?.message || ""))) {
      await ensureSchema(db);
      row = null;
    } else {
      throw err;
    }
  }

  if (row && row.v) {
    try {
      const parsed = JSON.parse(row.v);
      const auth = {
        username: String(parsed.username || defaultUsername),
        salt: String(parsed.salt || ""),
        passwordHash: String(parsed.passwordHash || ""),
        sessionVersion: Number(parsed.sessionVersion || 1),
        sessionDays: Math.min(3650, Math.max(1, Number(parsed.sessionDays || 365))),
      };
      memAuth = { auth, fetchedAt: now };
      return auth;
    } catch {
      // fall through to re-init
    }
  }

  // First-time bootstrap from env.ADMIN_PASSWORD
  if (!envPassword) {
    const emptyAuth = {
      username: defaultUsername,
      salt: "",
      passwordHash: "",
      sessionVersion: 1,
      sessionDays: 30,
      needsSetup: true,
    };
    return emptyAuth;
  }

  await ensureSchema(db);
  const salt = randomHex(16);
  const passwordHash = await hashPassword(envPassword, salt);
  const initialAuth = {
    username: defaultUsername,
    salt,
    passwordHash,
    sessionVersion: 1,
    sessionDays: 30,
  };
  await db
    .prepare(
      "INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)"
    )
    .bind("auth_config", JSON.stringify(initialAuth), 1, new Date().toISOString())
    .run();

  memAuth = { auth: initialAuth, fetchedAt: now };
  return initialAuth;
}

export async function saveAuthConfig(env, nextAuth) {
  const db = getDbClient(env);
  if (!db) {
    const err = new Error("DO SQLite 数据库尚未配置");
    err.status = 503;
    throw err;
  }
  await ensureSchema(db);
  const clean = {
    username: String(nextAuth.username || "admin").trim().slice(0, 40) || "admin",
    salt: String(nextAuth.salt || ""),
    passwordHash: String(nextAuth.passwordHash || ""),
    sessionVersion: Number(nextAuth.sessionVersion || 1),
    sessionDays: Math.min(3650, Math.max(1, Math.round(Number(nextAuth.sessionDays || 365)))),
  };
  await db
    .prepare(
      "INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)"
    )
    .bind("auth_config", JSON.stringify(clean), clean.sessionVersion, new Date().toISOString())
    .run();
  memAuth = { auth: clean, fetchedAt: Date.now() };
  return clean;
}

/* ==================== PENDING GUEST SUBMISSIONS (0 KV, ON-DEMAND ONLY) ==================== */
let memPending = null; // { items, fetchedAt }

export async function getPendingSubmissions(env, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && memPending && now - memPending.fetchedAt < 30_000) {
    return memPending.items;
  }
  const db = getDbClient(env);
  if (!db) return [];
  let row = null;
  try {
    row = await db
      .prepare("SELECT v FROM nav_store WHERE k = ?")
      .bind("pending_submissions")
      .first();
  } catch (err) {
    if (/no such table/i.test(String(err?.message || ""))) {
      await ensureSchema(db);
      row = null;
    } else {
      throw err;
    }
  }
  let items = [];
  if (row && row.v) {
    try {
      const parsed = JSON.parse(row.v);
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      items = [];
    }
  }
  memPending = { items, fetchedAt: now };
  return items;
}

async function savePendingSubmissions(env, items) {
  const db = getDbClient(env);
  if (!db) {
    const err = new Error("DO SQLite 数据库尚未配置");
    err.status = 503;
    throw err;
  }
  await ensureSchema(db);
  const clean = items.slice(0, 100);
  await db
    .prepare("INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)")
    .bind("pending_submissions", JSON.stringify(clean), 1, new Date().toISOString())
    .run();
  memPending = { items: clean, fetchedAt: Date.now() };
  return clean;
}

export async function addPendingSubmission(env, input) {
  const urlStr = String(input.url || "").trim().slice(0, 600);
  let parsedUrl;
  try {
    parsedUrl = new URL(/^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`);
  } catch {
    const err = new Error("请输入有效的 http/https 网址");
    err.status = 400;
    throw err;
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    const err = new Error("仅支持 http/https 网址");
    err.status = 400;
    throw err;
  }
  const normalized = parsedUrl.href;
  const items = await getPendingSubmissions(env, { bypassCache: true });
  const normKey = normalized.replace(/\/+$/, "").toLowerCase();
  if (items.some((x) => String(x.url || "").replace(/\/+$/, "").toLowerCase() === normKey)) {
    const err = new Error("该网址已在待审核队列中");
    err.status = 409;
    throw err;
  }
  const entry = {
    id: `sub_${Date.now().toString(36)}_${randomHex(3)}`,
    name: String(input.name || parsedUrl.hostname).trim().slice(0, 60) || parsedUrl.hostname,
    url: normalized,
    desc: String(input.desc || "").trim().slice(0, 120),
    tag: String(input.tag || "投稿").trim().slice(0, 20),
    groupId: String(input.groupId || "").trim().slice(0, 48),
    submitter: String(input.submitter || "").trim().slice(0, 30),
    submittedAt: new Date().toISOString(),
  };
  items.unshift(entry);
  await savePendingSubmissions(env, items);
  return entry;
}

export async function reviewPendingSubmission(env, requestUrl, id, action, targetGroupId = "") {
  const items = await getPendingSubmissions(env, { bypassCache: true });
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) {
    const err = new Error("该投稿记录不存在或已被处理");
    err.status = 404;
    throw err;
  }
  const [target] = items.splice(idx, 1);
  let updatedState = null;

  if (action === "approve") {
    const current = await getPublicState(env, requestUrl, { bypassCache: true });
    const nextState = JSON.parse(JSON.stringify(current.state));
    const gid = targetGroupId || target.groupId;
    const grp = nextState.groups.find((g) => g.id === gid) || nextState.groups[0];
    if (grp) {
      grp.items.push({
        id: `it_${Date.now().toString(36)}_${randomHex(2)}`,
        name: target.name,
        url: target.url,
        icon: "",
        desc: target.desc || "",
        tag: target.tag || "收录",
        repo: "",
        pinned: false,
      });
    }
    updatedState = await savePublicState(env, requestUrl, nextState);
  }

  const remaining = await savePendingSubmissions(env, items);
  return { remaining, updatedState };
}

/* ==================== ADMIN WEBDAV CONFIG (0 KV, DEFAULT JIANGUOYUN) ==================== */
export function defaultWebdavConfig() {
  return {
    provider: "jianguoyun",
    url: "https://dav.jianguoyun.com/dav/",
    dir: "edgenav",
    username: "",
    password: "",
    lastBackupAt: "",
  };
}

export async function getWebdavConfig(env) {
  const def = defaultWebdavConfig();
  const db = getDbClient(env);
  if (!db) return def;
  let row = null;
  try {
    row = await db
      .prepare("SELECT v FROM nav_store WHERE k = ?")
      .bind("webdav_config")
      .first();
  } catch (err) {
    if (/no such table/i.test(String(err?.message || ""))) {
      await ensureSchema(db);
      row = null;
    } else {
      throw err;
    }
  }
  if (!row || !row.v) return def;
  try {
    const parsed = JSON.parse(row.v);
    return {
      provider: parsed.provider === "custom" ? "custom" : "jianguoyun",
      url: String(parsed.url || def.url).trim(),
      dir: String(parsed.dir ?? def.dir).trim(),
      username: String(parsed.username || "").trim(),
      password: String(parsed.password || ""),
      lastBackupAt: String(parsed.lastBackupAt || ""),
    };
  } catch {
    return def;
  }
}

export async function saveWebdavConfig(env, patch) {
  const db = getDbClient(env);
  if (!db) {
    const err = new Error("DO SQLite 数据库尚未配置");
    err.status = 503;
    throw err;
  }
  const prev = await getWebdavConfig(env);
  const provider = patch.provider === "custom" ? "custom" : "jianguoyun";
  const rawUrl = String(patch.url ?? (provider === "jianguoyun" ? "https://dav.jianguoyun.com/dav/" : prev.url)).trim();
  const cleanDir = String(patch.dir ?? prev.dir).trim().replace(/^\/+|\/+$/g, "").slice(0, 80);
  const next = {
    provider,
    url: rawUrl.endsWith("/") ? rawUrl : `${rawUrl}/`,
    dir: cleanDir,
    username: String(patch.username ?? prev.username).trim().slice(0, 120),
    password: patch.password ? String(patch.password).slice(0, 200) : prev.password,
    lastBackupAt: patch.lastBackupAt !== undefined ? String(patch.lastBackupAt) : prev.lastBackupAt,
  };
  await ensureSchema(db);
  await db
    .prepare("INSERT OR REPLACE INTO nav_store (k, v, rev, updated_at) VALUES (?, ?, ?, ?)")
    .bind("webdav_config", JSON.stringify(next), 1, new Date().toISOString())
    .run();
  return next;
}
