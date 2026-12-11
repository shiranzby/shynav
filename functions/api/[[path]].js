// Cloudflare Pages Functions API Router for EdgeNav (0 KV, ultra-low D1 / DO SQLite reads/writes)

import {
  LEGACY_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  buildSessionCookie,
  hashPassword,
  parseCookies,
  randomHex,
  signSessionToken,
  timingSafeEqualStr,
  verifyPassword,
  verifySessionToken,
} from "../_lib/auth.js";
import {
  addPendingSubmission,
  getAuthConfig,
  getDbClient,
  getPendingSubmissions,
  getPublicState,
  getStorageEngine,
  getWebdavConfig,
  isDbConfigured,
  reviewPendingSubmission,
  saveAuthConfig,
  savePublicState,
  saveWebdavConfig,
} from "../_lib/store.js";

const submitRateMap = new Map();
function checkSubmitRateLimit(ip) {
  const now = Date.now();
  const key = ip || "anon";
  const arr = (submitRateMap.get(key) || []).filter((t) => now - t < 60_000);
  if (arr.length >= 5) return false;
  arr.push(now);
  submitRateMap.set(key, arr);
  if (submitRateMap.size > 500) {
    for (const [k, v] of submitRateMap.entries()) {
      if (!v.some((t) => now - t < 60_000)) submitRateMap.delete(k);
    }
  }
  return true;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function getSessionSecret(env) {
  return String(
    env.SESSION_SECRET ||
      env.DOSQLITE_TOKEN ||
      env.ADMIN_PASSWORD ||
      "edgenav-local-dev-secret-change-me"
  );
}

async function getVerifiedSession(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME] || cookies[LEGACY_SESSION_COOKIE_NAME];
  if (!token) return null;
  const payload = await verifySessionToken(token, getSessionSecret(env));
  if (!payload || !payload.u) return null;
  const auth = await getAuthConfig(env);
  if (Number(payload.v || 0) !== Number(auth.sessionVersion || 1)) return null;
  return {
    username: payload.u,
    sessionVersion: Number(payload.v || 1),
    sessionDays: Number(payload.d || auth.sessionDays || 365),
    persistent: payload.p !== false,
    issuedAt: Number(payload.iat || 0),
  };
}

function isPrivateHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd|fe80)/i.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
}

function decodeDataImage(dataUri) {
  const m = String(dataUri || "").match(/^data:(image\/[a-z0-9.+-]+)(;charset=[^;,]+)?(;base64)?,([\s\S]*)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const isB64 = Boolean(m[3]);
  const raw = m[4] || "";
  try {
    if (isB64) {
      const bin = atob(raw.replace(/\s+/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { mime, body: bytes };
    }
    return { mime, body: new TextEncoder().encode(decodeURIComponent(raw)) };
  } catch {
    return null;
  }
}

function extractIconLinksFromHtml(html, baseUrl) {
  const candidates = [];
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const relM = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const hrefM = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rel = (relM?.[1] || relM?.[2] || relM?.[3] || "").toLowerCase();
    const href = (hrefM?.[1] || hrefM?.[2] || hrefM?.[3] || "").trim().replace(/&amp;/g, "&");
    if (!href || !/\bicon\b/.test(rel)) continue;
    let prio = 2;
    if (/\.svg(\?|$)/i.test(href) || /^data:image\/svg/i.test(href)) prio = 0;
    else if (rel.includes("apple-touch-icon")) prio = 1;
    else if (rel === "icon" || rel === "shortcut icon") prio = 1;
    if (/^data:image\//i.test(href)) {
      candidates.push({ prio, dataUri: href });
    } else {
      try {
        const resolved = new URL(href, baseUrl).href;
        if (/^https?:\/\//i.test(resolved)) candidates.push({ prio, url: resolved });
      } catch {}
    }
  }
  candidates.sort((a, b) => a.prio - b.prio);
  return candidates;
}

async function fetchIconBytes(iconUrl, timeoutMs = 2400) {
  try {
    const u = new URL(iconUrl);
    if (!["http:", "https:"].includes(u.protocol) || isPrivateHost(u.hostname)) return null;
    const res = await fetch(iconUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Mozilla/5.0 (compatible; EdgeNav/2.1)" },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const isImg = ct.startsWith("image/") || ct === "application/octet-stream" || /\.(ico|png|svg|webp|jpg|jpeg)(\?|$)/i.test(u.pathname);
    if (!isImg) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength < 24 || buf.byteLength > 512 * 1024) return null;
    // Reject HTML error pages disguised with wrong mime
    if (buf[0] === 0x3c && new TextDecoder().decode(buf.slice(0, 64)).toLowerCase().includes("<html")) return null;
    const finalMime = ct.startsWith("image/")
      ? ct
      : /\.svg(\?|$)/i.test(u.pathname)
      ? "image/svg+xml"
      : /\.png(\?|$)/i.test(u.pathname)
      ? "image/png"
      : "image/x-icon";
    return { mime: finalMime, body: buf };
  } catch {
    return null;
  }
}

async function handleFaviconProxy(request) {
  const reqUrl = new URL(request.url);
  const rawTarget = (reqUrl.searchParams.get("url") || "").trim();
  let target;
  try {
    target = new URL(/^https?:\/\//i.test(rawTarget) ? rawTarget : `https://${rawTarget}`);
  } catch {
    return new Response(null, { status: 204 });
  }
  if (!["http:", "https:"].includes(target.protocol) || isPrivateHost(target.hostname)) {
    return new Response(null, { status: 204 });
  }

  const cacheKey = new Request(`${reqUrl.origin}/__edge_cache/favicon_v1?h=${encodeURIComponent(target.hostname)}`, { method: "GET" });
  try {
    if (typeof caches !== "undefined" && caches.default) {
      const hit = await caches.default.match(cacheKey);
      if (hit) return hit;
    }
  } catch {}

  let found = null;

  // Step 1: Parse site's own HTML <link rel="icon"> (captures inline SVG data URIs, custom /logo.svg, etc.)
  try {
    const pageRes = await fetch(target.origin + (target.pathname === "/" ? "/" : target.pathname), {
      redirect: "follow",
      signal: AbortSignal.timeout(2800),
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; EdgeNav/2.1)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (pageRes.ok && (pageRes.headers.get("content-type") || "").toLowerCase().includes("text/html")) {
      const reader = pageRes.body?.getReader();
      let headHtml = "";
      if (reader) {
        const dec = new TextDecoder();
        let total = 0;
        while (total < 49152) {
          const { done, value } = await reader.read();
          if (done) break;
          headHtml += dec.decode(value, { stream: true });
          total += value.byteLength;
          if (/<\/head>/i.test(headHtml)) break;
        }
        try { reader.cancel(); } catch {}
      } else {
        headHtml = (await pageRes.text()).slice(0, 49152);
      }
      const links = extractIconLinksFromHtml(headHtml, pageRes.url || target.origin);
      for (const cand of links.slice(0, 4)) {
        if (cand.dataUri) {
          const dec = decodeDataImage(cand.dataUri);
          if (dec && dec.body.byteLength > 20) { found = dec; break; }
        } else if (cand.url) {
          const fetched = await fetchIconBytes(cand.url, 2200);
          if (fetched) { found = fetched; break; }
        }
      }
    }
  } catch {}

  // Step 2: Direct site default root icon paths
  if (!found) {
    for (const p of ["/favicon.svg", "/favicon.ico", "/apple-touch-icon.png"]) {
      const fetched = await fetchIconBytes(`${target.origin}${p}`, 1800);
      if (fetched) { found = fetched; break; }
    }
  }

  // Step 3: Public favicon fallback for well-known external sites
  if (!found) {
    const s2 = await fetchIconBytes(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(target.hostname)}&sz=128`, 2200);
    if (s2 && s2.body.byteLength > 120) found = s2;
  }

  const response = found
    ? new Response(found.body, {
        status: 200,
        headers: {
          "content-type": found.mime,
          "cache-control": "public, max-age=604800, stale-while-revalidate=86400",
          "x-content-type-options": "nosniff",
        },
      })
    : new Response(null, {
        status: 204,
        headers: { "cache-control": "public, max-age=86400" },
      });

  try {
    if (typeof caches !== "undefined" && caches.default) {
      await caches.default.put(cacheKey, response.clone());
    }
  } catch {}

  return response;
}

function buildWebdavAuthHeader(username, password) {
  const raw = `${username}:${password}`;
  const bytes = new TextEncoder().encode(raw);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `Basic ${btoa(bin)}`;
}

function resolveWebdavBase(cfg) {
  let u;
  try {
    u = new URL(cfg.url || "https://dav.jianguoyun.com/dav/");
  } catch {
    const err = new Error("WebDAV 地址格式不正确");
    err.status = 400;
    throw err;
  }
  if (!["http:", "https:"].includes(u.protocol) || isPrivateHost(u.hostname)) {
    const err = new Error("WebDAV 仅支持公网 http/https 地址");
    err.status = 400;
    throw err;
  }
  const rootUrl = u.href.endsWith("/") ? u.href : `${u.href}/`;
  const dirPart = (cfg.dir || "").replace(/^\/+|\/+$/g, "");
  const dirUrl = dirPart ? `${rootUrl}${dirPart.split("/").map(encodeURIComponent).join("/")}/` : rootUrl;
  return { rootUrl, dirUrl, dirPart };
}

async function ensureWebdavDir(cfg, authHeader) {
  const { rootUrl, dirUrl, dirPart } = resolveWebdavBase(cfg);
  if (!dirPart) return dirUrl;
  // Create nested directory segments if needed (405/301/200/201 are all fine)
  let cur = rootUrl;
  for (const seg of dirPart.split("/").filter(Boolean)) {
    cur += `${encodeURIComponent(seg)}/`;
    const r = await fetch(cur, {
      method: "MKCOL",
      headers: { Authorization: authHeader, "User-Agent": "EdgeNav-WebDAV/2.1" },
      signal: AbortSignal.timeout(8000),
    });
    if (![200, 201, 204, 301, 302, 405, 409].includes(r.status)) {
      const err = new Error(`WebDAV 创建目录失败 (HTTP ${r.status})，请检查账号与应用密码`);
      err.status = r.status === 401 || r.status === 403 ? r.status : 502;
      throw err;
    }
  }
  return dirUrl;
}

function parseWebdavPropfindXml(xml) {
  const files = [];
  const blocks = xml.match(/<(?:[a-z0-9]+:)?response\b[\s\S]*?<\/(?:[a-z0-9]+:)?response>/gi) || [];
  for (const b of blocks) {
    const hrefM = b.match(/<(?:[a-z0-9]+:)?href[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?href>/i);
    if (!hrefM) continue;
    let href = hrefM[1].trim();
    try { href = decodeURIComponent(href); } catch {}
    const name = href.replace(/\/+$/, "").split("/").pop() || "";
    if (!/\.json$/i.test(name)) continue;
    const modM = b.match(/<(?:[a-z0-9]+:)?getlastmodified[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?getlastmodified>/i);
    const lenM = b.match(/<(?:[a-z0-9]+:)?getcontentlength[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?getcontentlength>/i);
    files.push({
      name,
      size: Number(lenM?.[1]?.trim() || 0),
      lastModified: modM?.[1]?.trim() || "",
    });
  }
  files.sort((a, b) => (b.name > a.name ? 1 : -1));
  return files;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  try {
    // 1. Lightweight health probe (0 DB reads)
    if (path === "/api/health" && method === "GET") {
      const engine = getStorageEngine(env);
      return json({
        ok: true,
        service: "edgenav",
        storage: engine === "d1" ? "cloudflare-d1" : engine === "dosqlite" ? "dosqlite-hub" : "static-local",
        kv_used: false,
        db_configured: isDbConfigured(env),
        db_id: env.DOSQLITE_DB_ID || (engine === "d1" ? "D1" : "none"),
        time: new Date().toISOString(),
      });
    }

    // 1.5 Edge-cached site default logo / favicon resolver (0 KV, 0 DB reads)
    if (path === "/api/favicon" && method === "GET") {
      return handleFaviconProxy(request);
    }

    // 2. Public state read (Memory -> Edge Cache API -> DO SQLite 1 row, ETag 304)
    if (path === "/api/state" && method === "GET") {
      const bypass = url.searchParams.get("fresh") === "1";
      const data = await getPublicState(env, request.url, { bypassCache: bypass });
      const etag = `"edgenav-${data.updatedAt || "1"}"`;
      const inm = request.headers.get("if-none-match");
      if (!bypass && inm && inm === etag) {
        return new Response(null, {
          status: 304,
          headers: {
            etag,
            "cache-control": "public, max-age=30, stale-while-revalidate=300",
            "x-edgenav-source": data.source,
          },
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          rev: data.rev,
          updatedAt: data.updatedAt,
          source: data.source,
          dbConfigured: isDbConfigured(env),
          state: data.state,
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            etag,
            "cache-control": bypass
              ? "no-store"
              : "public, max-age=30, stale-while-revalidate=300",
            "x-edgenav-source": data.source,
          },
        }
      );
    }

    // 3. Authenticated state write (1 single-row atomic UPSERT + purge caches)
    if (path === "/api/state" && method === "PUT") {
      const session = await getVerifiedSession(request, env);
      if (!session) {
        return json({ ok: false, error: "请先登录管理员账号再保存到云端" }, 401);
      }
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object" || !body.state) {
        return json({ ok: false, error: "请求体缺少 state 字段" }, 400);
      }
      const saved = await savePublicState(env, request.url, body.state);
      return json({
        ok: true,
        rev: saved.rev,
        updatedAt: saved.updatedAt,
        source: saved.source,
        state: saved.state,
      });
    }

    // 4. Auth status (with sliding session renewal for persistent login)
    if (path === "/api/auth/me" && method === "GET") {
      const session = await getVerifiedSession(request, env);
      const auth = await getAuthConfig(env);
      const extraHeaders = {};
      if (session && session.persistent && Date.now() - session.issuedAt > 86400_000) {
        const days = Math.max(30, Number(session.sessionDays || auth.sessionDays || 365));
        const maxAge = days * 86400;
        const renewed = await signSessionToken(
          {
            u: session.username,
            v: session.sessionVersion,
            d: days,
            p: true,
            iat: Date.now(),
            exp: Date.now() + maxAge * 1000,
          },
          getSessionSecret(env)
        );
        extraHeaders["set-cookie"] = buildSessionCookie(renewed, maxAge, request);
      }
      return json(
        {
          ok: true,
          authenticated: Boolean(session),
          username: session ? session.username : null,
          adminUsername: auth.username,
          sessionDays: Number(auth.sessionDays || 365),
          dbConfigured: isDbConfigured(env),
          needsSetup: Boolean(auth.needsSetup),
          publicSubmissionEnv: String(env.ENABLE_PUBLIC_SUBMISSION ?? "true") !== "false",
        },
        200,
        extraHeaders
      );
    }

    // 5. Admin login
    if (path === "/api/auth/login" && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const persistent = body.remember !== false;
      if (!password) {
        return json({ ok: false, error: "请输入管理员密码" }, 400);
      }
      const auth = await getAuthConfig(env, { bypassCache: true });
      if (!auth.passwordHash) {
        return json({ ok: false, error: "尚未在环境变量中配置初始 ADMIN_PASSWORD" }, 503);
      }
      const userOk = !username || (await timingSafeEqualStr(username, auth.username));
      const passOk = await verifyPassword(password, auth.salt, auth.passwordHash);
      if (!userOk || !passOk) {
        return json({ ok: false, error: "账号或密码不正确" }, 401);
      }
      const days = persistent ? Math.max(365, Number(auth.sessionDays || 365)) : 1;
      const maxAge = days * 86400;
      const token = await signSessionToken(
        {
          u: auth.username,
          v: auth.sessionVersion,
          d: days,
          p: persistent,
          iat: Date.now(),
          exp: Date.now() + maxAge * 1000,
        },
        getSessionSecret(env)
      );
      return json(
        {
          ok: true,
          username: auth.username,
          sessionDays: days,
          persistent,
        },
        200,
        { "set-cookie": buildSessionCookie(token, maxAge, request) }
      );
    }

    // 6. Logout
    if (path === "/api/auth/logout" && method === "POST") {
      return json({ ok: true }, 200, {
        "set-cookie": buildSessionCookie("", 0, request),
      });
    }

    // 7. Update credentials & session policy
    if (path === "/api/auth/password" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);

      const body = await request.json().catch(() => ({}));
      const currentPassword = String(body.currentPassword || "");
      const newPassword = String(body.newPassword || "");
      const nextUsername = String(body.username || "").trim();
      const nextDays = Number(body.sessionDays || session.sessionDays || 30);

      const auth = await getAuthConfig(env, { bypassCache: true });
      const valid = await verifyPassword(currentPassword, auth.salt, auth.passwordHash);
      if (!valid) {
        return json({ ok: false, error: "当前密码验证失败" }, 403);
      }
      if (newPassword && newPassword.length < 6) {
        return json({ ok: false, error: "新密码长度不能少于 6 位" }, 400);
      }

      const nextSalt = newPassword ? randomHex(16) : auth.salt;
      const nextHash = newPassword ? await hashPassword(newPassword, nextSalt) : auth.passwordHash;
      const nextVersion = Number(auth.sessionVersion || 1) + 1;

      const updated = await saveAuthConfig(env, {
        username: nextUsername || auth.username,
        salt: nextSalt,
        passwordHash: nextHash,
        sessionVersion: nextVersion,
        sessionDays: nextDays,
      });

      const maxAge = updated.sessionDays * 86400;
      const token = await signSessionToken(
        {
          u: updated.username,
          v: updated.sessionVersion,
          exp: Date.now() + maxAge * 1000,
        },
        getSessionSecret(env)
      );
      return json(
        {
          ok: true,
          username: updated.username,
          sessionDays: updated.sessionDays,
          sessionVersion: updated.sessionVersion,
        },
        200,
        { "set-cookie": buildSessionCookie(token, maxAge, request) }
      );
    }

    // 8. Revoke all other sessions
    if (path === "/api/auth/revoke-others" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);

      const auth = await getAuthConfig(env, { bypassCache: true });
      const updated = await saveAuthConfig(env, {
        ...auth,
        sessionVersion: Number(auth.sessionVersion || 1) + 1,
      });
      const maxAge = updated.sessionDays * 86400;
      const token = await signSessionToken(
        {
          u: updated.username,
          v: updated.sessionVersion,
          exp: Date.now() + maxAge * 1000,
        },
        getSessionSecret(env)
      );
      return json(
        { ok: true, sessionVersion: updated.sessionVersion },
        200,
        { "set-cookie": buildSessionCookie(token, maxAge, request) }
      );
    }

    // 9. On-demand database meta check (admin only, never polled automatically)
    if (path === "/api/db/meta" && method === "GET") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const db = getDbClient(env);
      if (!db) return json({ ok: false, error: "数据库尚未配置" }, 503);
      const meta = await db.meta();
      const engine = getStorageEngine(env);
      return json({
        ok: true,
        storage: engine,
        dbId: engine === "d1" ? "Cloudflare D1 (DB)" : env.DOSQLITE_DB_ID || "edgenav-db",
        meta,
      });
    }

    // 10. Guest bookmark submissions (0 KV, on-demand DO SQLite)
    if (path === "/api/submissions" && method === "POST") {
      if (String(env.ENABLE_PUBLIC_SUBMISSION ?? "true") === "false") {
        return json({ ok: false, error: "管理员已关闭访客投稿功能" }, 403);
      }
      const pub = await getPublicState(env, request.url);
      if (pub.state?.modules?.allowPublicSubmission === false) {
        return json({ ok: false, error: "访客投稿当前已关闭" }, 403);
      }
      const ip = request.headers.get("cf-connecting-ip") || "local";
      if (!checkSubmitRateLimit(ip)) {
        return json({ ok: false, error: "提交过于频繁，请 1 分钟后再试" }, 429);
      }
      const body = await request.json().catch(() => ({}));
      const entry = await addPendingSubmission(env, body);
      return json({ ok: true, entry }, 201);
    }

    if (path === "/api/submissions" && method === "GET") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const items = await getPendingSubmissions(env);
      return json({ ok: true, items });
    }

    if (path === "/api/submissions/review" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const id = String(body.id || "");
      const action = body.action === "approve" ? "approve" : "reject";
      const targetGroupId = String(body.groupId || "");
      const res = await reviewPendingSubmission(env, request.url, id, action, targetGroupId);
      return json({
        ok: true,
        items: res.remaining,
        rev: res.updatedState?.rev || null,
        state: res.updatedState?.state || null,
      });
    }

    // 11. Admin WebDAV backup & restore (default Jianguoyun, server-side proxy, 0 KV)
    if (path === "/api/webdav/config" && method === "GET") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const cfg = await getWebdavConfig(env);
      return json({
        ok: true,
        config: {
          provider: cfg.provider,
          url: cfg.url,
          dir: cfg.dir,
          username: cfg.username,
          hasPassword: Boolean(cfg.password),
          lastBackupAt: cfg.lastBackupAt,
        },
      });
    }

    if (path === "/api/webdav/config" && method === "PUT") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const saved = await saveWebdavConfig(env, body);
      return json({
        ok: true,
        config: {
          provider: saved.provider,
          url: saved.url,
          dir: saved.dir,
          username: saved.username,
          hasPassword: Boolean(saved.password),
          lastBackupAt: saved.lastBackupAt,
        },
      });
    }

    if (path === "/api/webdav/test" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const saved = await getWebdavConfig(env);
      const cfg = {
        provider: body.provider || saved.provider,
        url: body.url || saved.url,
        dir: body.dir !== undefined ? body.dir : saved.dir,
        username: body.username !== undefined ? body.username : saved.username,
        password: body.password ? body.password : saved.password,
      };
      if (!cfg.username || !cfg.password) {
        return json({ ok: false, error: "请先填写 WebDAV 账号与应用密码" }, 400);
      }
      const authHeader = buildWebdavAuthHeader(cfg.username, cfg.password);
      const dirUrl = await ensureWebdavDir(cfg, authHeader);
      const prop = await fetch(dirUrl, {
        method: "PROPFIND",
        headers: {
          Authorization: authHeader,
          Depth: "1",
          "User-Agent": "EdgeNav-WebDAV/2.1",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (![200, 207].includes(prop.status)) {
        return json({ ok: false, error: `WebDAV 鉴权或连接失败 (HTTP ${prop.status})` }, 502);
      }
      return json({ ok: true, dirUrl });
    }

    if (path === "/api/webdav/backup" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const saved = await getWebdavConfig(env);
      const cfg = {
        provider: body.provider || saved.provider,
        url: body.url || saved.url,
        dir: body.dir !== undefined ? body.dir : saved.dir,
        username: body.username !== undefined ? body.username : saved.username,
        password: body.password ? body.password : saved.password,
      };
      if (!cfg.username || !cfg.password) {
        return json({ ok: false, error: "请先填写并保存 WebDAV 账号与应用密码" }, 400);
      }
      const authHeader = buildWebdavAuthHeader(cfg.username, cfg.password);
      const dirUrl = await ensureWebdavDir(cfg, authHeader);
      const pub = await getPublicState(env, request.url, { bypassCache: true });
      const nowIso = new Date().toISOString();
      const stamp = nowIso.replace(/[:.]/g, "-").slice(0, 19);
      const payload = JSON.stringify({ exportedAt: nowIso, app: "EdgeNav", state: pub.state }, null, 2);

      const fileName = `edgenav-${stamp}.json`;
      for (const name of [fileName, "edgenav-latest.json"]) {
        const putRes = await fetch(`${dirUrl}${encodeURIComponent(name)}`, {
          method: "PUT",
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "EdgeNav-WebDAV/2.1",
          },
          body: payload,
          signal: AbortSignal.timeout(10000),
        });
        if (![200, 201, 204].includes(putRes.status)) {
          return json({ ok: false, error: `上传备份文件失败 (HTTP ${putRes.status})` }, 502);
        }
      }
      await saveWebdavConfig(env, { ...cfg, lastBackupAt: nowIso });
      return json({ ok: true, fileName, lastBackupAt: nowIso });
    }

    if (path === "/api/webdav/list" && method === "GET") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const cfg = await getWebdavConfig(env);
      if (!cfg.username || !cfg.password) {
        return json({ ok: false, error: "请先保存 WebDAV 配置" }, 400);
      }
      const authHeader = buildWebdavAuthHeader(cfg.username, cfg.password);
      const dirUrl = await ensureWebdavDir(cfg, authHeader);
      const prop = await fetch(dirUrl, {
        method: "PROPFIND",
        headers: { Authorization: authHeader, Depth: "1", "User-Agent": "EdgeNav-WebDAV/2.1" },
        signal: AbortSignal.timeout(8000),
      });
      if (![200, 207].includes(prop.status)) {
        return json({ ok: false, error: `读取备份列表失败 (HTTP ${prop.status})` }, 502);
      }
      const xml = await prop.text();
      return json({ ok: true, files: parseWebdavPropfindXml(xml) });
    }

    if (path === "/api/webdav/restore" && method === "POST") {
      const session = await getVerifiedSession(request, env);
      if (!session) return json({ ok: false, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const fileName = String(body.fileName || "edgenav-latest.json").trim();
      if (!/^[a-zA-Z0-9._-]+\.json$/.test(fileName)) {
        return json({ ok: false, error: "无效的备份文件名" }, 400);
      }
      const cfg = await getWebdavConfig(env);
      if (!cfg.username || !cfg.password) {
        return json({ ok: false, error: "请先保存 WebDAV 配置" }, 400);
      }
      const authHeader = buildWebdavAuthHeader(cfg.username, cfg.password);
      const { dirUrl } = resolveWebdavBase(cfg);
      const getRes = await fetch(`${dirUrl}${encodeURIComponent(fileName)}`, {
        method: "GET",
        headers: { Authorization: authHeader, "User-Agent": "EdgeNav-WebDAV/2.1" },
        signal: AbortSignal.timeout(10000),
      });
      if (!getRes.ok) {
        return json({ ok: false, error: `下载备份失败 (HTTP ${getRes.status})` }, 502);
      }
      const parsed = await getRes.json().catch(() => null);
      const candidate = parsed?.state || parsed;
      if (!candidate || !Array.isArray(candidate.groups)) {
        return json({ ok: false, error: "备份文件格式无效（缺少 groups）" }, 400);
      }
      const restored = await savePublicState(env, request.url, candidate);
      return json({ ok: true, updatedAt: restored.updatedAt, state: restored.state });
    }

    return json({ ok: false, error: "not_found" }, 404);
  } catch (err) {
    const status = Number(err?.status) || 500;
    return json(
      {
        ok: false,
        error: status >= 500 ? `服务端异常: ${err?.message || "unknown"}` : err?.message || "请求失败",
      },
      status
    );
  }
}
