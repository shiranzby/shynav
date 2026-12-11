// EdgeNav · LiquidGlass Modular Browser Homepage & Project Hub Engine
import { WALLPAPER_PRESETS, UI_SKINS, createClientDefaultState } from "./defaults.js";
import { createEdgeNavGraph } from "./graph.js";
import { createViewportGuard } from "./viewport-guard.js";

const viewportGuard = createViewportGuard();
const IS_STATIC_DEMO = typeof location !== "undefined" && /\.github\.io$/i.test(location.hostname);

const LS_STATE = "edgenav_state_cache_v2";
const LS_ETAG = "edgenav_etag_v2";
const LS_REV = "edgenav_rev_v2";
const LS_MODE = "edgenav_mode";
const LS_SKIN = "edgenav_skin";
const LS_WP = "edgenav_wallpaper";
const LS_RECENT = "edgenav_recent_visits_v1";

function loadRecentIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_RECENT) || "[]");
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function recordRecentVisit(itemId) {
  if (!itemId) return;
  try {
    const next = [itemId, ...loadRecentIds().filter((id) => id !== itemId)].slice(0, 20);
    localStorage.setItem(LS_RECENT, JSON.stringify(next));
  } catch {}
  if (state.modules.dockMode === "recent" || state.modules.dockMode === "both") {
    renderDock();
  }
}

function buildDefaultLogoSvg(accent = "#3b82f6") {
  const safe = /^#[0-9a-fA-F]{3,8}$/.test(accent) ? accent : "#3b82f6";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="edgenavG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="52%" stop-color="${safe}"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#edgenavG)"/><circle cx="32" cy="32" r="20" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2"/><path d="M32 13L38.2 25.8L51 32L38.2 38.2L32 51L25.8 38.2L13 32L25.8 25.8Z" fill="#ffffff"/><circle cx="32" cy="32" r="4.2" fill="${safe}"/></svg>`;
}

const PALETTE = [
  ["#3b82f6", "#6366f1"],
  ["#0ea5e9", "#2563eb"],
  ["#10b981", "#059669"],
  ["#8b5cf6", "#ec4899"],
  ["#f59e0b", "#ea580c"],
  ["#14b8a6", "#0284c7"],
  ["#e11d48", "#9333ea"],
  ["#4f46e5", "#06b6d4"],
];

let state = loadLocalCachedState();
let currentRev = Number(localStorage.getItem(LS_REV) || 0);
let currentEtag = localStorage.getItem(LS_ETAG) || "";
let currentSource = "local-cache";
let authState = { authenticated: false, username: null, adminUsername: "admin", sessionDays: 365, dbConfigured: false, publicSubmissionEnv: true };
let activeGroupId = "ALL";
let activeSubGroupId = "ALL";
let lastTabsSig = "";
let isEditing = false;
let isDrawerOpened = false;
let currentQuery = "";
let firstMatchUrl = null;
let dragPayload = null;
let suppressNextClickUntil = 0;
let autoPushTimer = null;
let hasUnsavedCloudChanges = false;
let lastTriggerPos = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let graphInstance = null;
let pendingImportItems = [];

const $ = (id) => document.getElementById(id);

/* ==================== HELPERS ==================== */
function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadLocalCachedState() {
  try {
    const raw = localStorage.getItem(LS_STATE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.groups)) {
        return mergeWithDefaults(parsed);
      }
    }
  } catch (_) {}
  return createClientDefaultState();
}

function mergeWithDefaults(raw) {
  const def = createClientDefaultState();
  return {
    version: 2,
    brand: { ...def.brand, ...(raw.brand || {}) },
    modules: { ...def.modules, ...(raw.modules || {}) },
    appearance: { ...def.appearance, ...(raw.appearance || {}) },
    searchEngines: Array.isArray(raw.searchEngines) && raw.searchEngines.length ? raw.searchEngines : def.searchEngines,
    groups: Array.isArray(raw.groups) ? raw.groups : def.groups,
  };
}

function saveLocalCache() {
  try {
    localStorage.setItem(LS_STATE, JSON.stringify(state));
    localStorage.setItem(LS_SKIN, state.appearance.skin || "liquid");
    localStorage.setItem(LS_WP, state.appearance.wallpaperPreset || "aurora-glass");
    if (currentRev) localStorage.setItem(LS_REV, String(currentRev));
    if (currentEtag) localStorage.setItem(LS_ETAG, currentEtag);
  } catch (_) {}
}

function hostOf(u) {
  try {
    return new URL(u).hostname;
  } catch (_) {
    return "";
  }
}

function gradientOf(str) {
  let h = 0;
  for (const ch of String(str || "s")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pair = PALETTE[h % PALETTE.length];
  return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
}

function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function toast(msg, type = "info") {
  const stack = $("toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    el.style.transition = "all .22s ease";
    setTimeout(() => el.remove(), 240);
  }, 2800);
}

function requireAdmin(msg = "请先登录管理员账号再进行编辑") {
  if (authState.authenticated) return true;
  toast(msg, "err");
  openModal("modal-login");
  setTimeout(() => $("login-password")?.focus(), 80);
  return false;
}
function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ==================== CUSTOM SELECT (.cselect) ==================== */
function enhanceSelect(sel) {
  if (!sel || sel._cselectWrap) return;
  const wrap = document.createElement("div");
  wrap.className = "cselect";
  wrap.innerHTML =
    '<button type="button" class="cselect-btn"><span class="cselect-label"></span>' +
    '<svg class="cselect-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg></button>' +
    '<div class="cselect-menu" role="listbox"></div>';
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  sel.classList.add("cselect-native");
  sel.setAttribute("tabindex", "-1");
  sel.setAttribute("aria-hidden", "true");
  sel._cselectWrap = wrap;

  const sync = () => {
    wrap.classList.toggle("hidden", sel.classList.contains("hidden"));
    const opts = [...sel.options];
    const cur = opts.find((o) => o.value === sel.value) || opts[0];
    wrap.querySelector(".cselect-label").textContent = cur ? cur.textContent : "请选择";
    wrap.querySelector(".cselect-menu").innerHTML = opts
      .map(
        (o) =>
          `<button type="button" class="cselect-opt${o.value === sel.value ? " active" : ""}" data-v="${escapeHtml(o.value)}">` +
          `<span>${escapeHtml(o.textContent)}</span><span>${o.value === sel.value ? "✓" : ""}</span></button>`
      )
      .join("");
  };
  sel._syncCustomSelect = sync;

  wrap.querySelector(".cselect-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = !wrap.classList.contains("open");
    document.querySelectorAll(".cselect.open").forEach((w) => w.classList.remove("open"));
    wrap.classList.toggle("open", willOpen);
  });
  wrap.querySelector(".cselect-menu").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-v]");
    if (!btn) return;
    const changed = sel.value !== btn.dataset.v;
    sel.value = btn.dataset.v;
    sync();
    wrap.classList.remove("open");
    if (changed) sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  sync();
}

function initAllCustomSelects() {
  document.querySelectorAll("select").forEach(enhanceSelect);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".cselect")) {
      document.querySelectorAll(".cselect.open").forEach((w) => w.classList.remove("open"));
    }
  });
}

/* ==================== FOUR-LAW MODALS ==================== */
function openModal(id) {
  const mask = typeof id === "string" ? $(id) : id;
  if (!mask) return;
  const card = mask.querySelector(".modal-card");
  mask.classList.add("open");
  if (card) {
    requestAnimationFrame(() => {
      const r = card.getBoundingClientRect();
      if (r.width > 0) {
        const ox = Math.max(0, Math.min(r.width, lastTriggerPos.x - r.left));
        const oy = Math.max(0, Math.min(r.height, lastTriggerPos.y - r.top));
        card.style.transformOrigin = `${ox}px ${oy}px`;
      }
    });
  }
}

function closeModal(id) {
  const mask = typeof id === "string" ? $(id) : id;
  if (!mask) return;
  mask.classList.remove("open");
  if (mask.id === "modal-graph" && graphInstance) {
    graphInstance.stop();
  }
}

function initModals() {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.target.closest(".modal-mask.open")) {
        lastTriggerPos = { x: e.clientX, y: e.clientY };
      }
    },
    true
  );

  document.querySelectorAll(".modal-mask").forEach((mask) => {
    let downOnMask = false;
    mask.addEventListener("pointerdown", (e) => {
      downOnMask = e.target === mask;
    });
    mask.addEventListener("pointerup", (e) => {
      if (downOnMask && e.target === mask) closeModal(mask);
      downOnMask = false;
    });
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });
}

/* ==================== THEME & LIQUIDGLASS APPEARANCE ==================== */
let activeColorVt = null;
function setColorMode(mode, point = null) {
  const next = mode === "light" ? "light" : "dark";
  const root = document.documentElement;
  const apply = () => {
    root.dataset.mode = next;
    root.dataset.theme = next;
    try {
      localStorage.setItem(LS_MODE, next);
    } catch (_) {}
    const btn = $("theme-toggle");
    if (btn && btn.value !== next) btn.value = next;
  };

  if (activeColorVt) {
    try { activeColorVt.skipTransition(); } catch (_) {}
    activeColorVt = null;
    root.removeAttribute("data-shiran-vt");
  }

  if (
    point &&
    typeof document.startViewTransition === "function" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    const x = point.x;
    const y = point.y;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );
    viewportGuard.prepare();
    root.setAttribute("data-shiran-vt", "");
    const transition = document.startViewTransition(() => apply());
    activeColorVt = transition;
    transition.ready
      .then(() => {
        if (activeColorVt !== transition) return;
        root.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 1400,
            easing: "cubic-bezier(0.4, 0, 0.5, 1)",
            fill: "forwards",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
    transition.finished.finally(() => {
      if (activeColorVt === transition) {
        activeColorVt = null;
        root.removeAttribute("data-shiran-vt");
      }
    });
  } else {
    apply();
  }
}

function applyAppearanceAndBrand() {
  const root = document.documentElement;
  const ap = state.appearance;
  const br = state.brand;

  root.dataset.skin = ap.skin || "liquid";
  root.dataset.wallpaper = ap.customWallpaperUrl ? "custom" : ap.wallpaperPreset || "aurora-glass";

  root.style.setProperty("--glass-blur", `${ap.glassBlur ?? 22}px`);
  root.style.setProperty("--glass-sat", `${ap.glassSat ?? 175}%`);
  root.style.setProperty("--card-opacity", String(((ap.cardOpacity ?? 56) / 100).toFixed(2)));
  root.style.setProperty("--card-radius", `${ap.cardRadius ?? 18}px`);
  root.style.setProperty("--wp-blur", `${ap.wallpaperBlur ?? 0}px`);
  root.style.setProperty("--wp-dim", String(((ap.wallpaperDim ?? 22) / 100).toFixed(2)));

  // Brand accent color & Hero custom position/scale
  const accent = br.accent || "#3b82f6";
  const m = state.modules;
  root.style.setProperty("--brand", accent);
  root.style.setProperty("--brand-soft", `color-mix(in srgb, ${accent} 18%, transparent)`);
  root.style.setProperty("--brand-line", `color-mix(in srgb, ${accent} 46%, transparent)`);
  root.style.setProperty("--hero-offset-y", `${m.heroOffsetY ?? 0}px`);
  root.style.setProperty("--clock-scale", String(((m.clockScale ?? 100) / 100).toFixed(2)));
  root.style.setProperty("--search-gap", `${m.searchGap ?? 22}px`);
  root.style.setProperty("--dock-gap", `${m.dockGap ?? 24}px`);
  const focalStack = $("focal-stack");
  if (focalStack) focalStack.dataset.order = m.heroOrder || "clock-search-dock";

  // Custom wallpaper image
  const bgImg = $("bg-image");
  if (bgImg) {
    if (ap.customWallpaperUrl) {
      bgImg.style.backgroundImage = `url("${ap.customWallpaperUrl.replace(/"/g, '\\"')}")`;
      bgImg.classList.add("active");
    } else {
      bgImg.style.backgroundImage = "";
      bgImg.classList.remove("active");
    }
  }

  // Brand text, logo (topbar + sidebar), page title, footer & dynamic Favicon
  const nameEl = $("brand-name");
  const subEl = $("brand-sub");
  const sideNameEl = $("side-brand-name");
  const sideSubEl = $("side-brand-sub");
  const footerBrand = $("footer-brand");
  const footerText = $("footer-text");
  const footerSep = $("footer-sep");
  const siteFooter = $("site-footer");

  const dispName = br.name || "EdgeNav";
  if (nameEl) nameEl.textContent = dispName;
  if (sideNameEl) sideNameEl.textContent = dispName;
  if (subEl) {
    subEl.textContent = br.subtitle || "";
    subEl.hidden = !br.subtitle;
  }
  if (sideSubEl) {
    sideSubEl.textContent = br.subtitle || "";
    sideSubEl.hidden = !br.subtitle;
  }
  if (footerBrand) footerBrand.textContent = dispName;
  if (footerText) footerText.textContent = m.customFooter || "Cloudflare Pages + D1 / DO SQLite (0 KV)";
  if (footerSep) footerSep.hidden = !dispName;
  if (siteFooter) siteFooter.hidden = m.showFooter === false;
  document.title = br.subtitle ? `${dispName} · ${br.subtitle}` : dispName;

  const renderLogoInto = (el) => {
    if (!el) return;
    el.innerHTML = "";
    if (br.logoType === "image" && br.logoUrl) {
      const img = document.createElement("img");
      img.src = br.logoUrl;
      img.alt = dispName;
      img.onerror = () => { el.innerHTML = buildDefaultLogoSvg(accent); };
      el.appendChild(img);
    } else if (br.logoType === "monogram") {
      el.textContent = (br.logoText || dispName || "S").slice(0, 2).toUpperCase();
    } else {
      el.innerHTML = buildDefaultLogoSvg(accent);
    }
  };
  renderLogoInto($("brand-logo"));
  renderLogoInto($("side-brand-logo"));

  const fav = $("favicon-link");
  if (fav) {
    if (br.logoType === "image" && br.logoUrl) {
      fav.href = br.logoUrl;
    } else if (br.logoType === "monogram") {
      const ch = encodeURIComponent((br.logoText || dispName || "S").slice(0, 1).toUpperCase());
      const col = encodeURIComponent(accent);
      fav.href = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='9' fill='${col}'/><text x='16' y='22' font-size='16' font-family='sans-serif' font-weight='700' fill='white' text-anchor='middle'>${ch}</text></svg>`;
    } else {
      fav.href = `data:image/svg+xml,${encodeURIComponent(buildDefaultLogoSvg(accent))}`;
    }
  }
}

/* ==================== CLOCK & GREETING ==================== */
let lastClockStr = "";
function updateClock() {
  const m = state.modules;
  const hero = $("hero-section");
  const timeEl = $("clock-time");
  const dateEl = $("clock-date");
  const greetEl = $("clock-greeting");
  const dotEl = $("greeting-dot");
  const metaEl = $("clock-meta");

  if (!hero) return;
  const showAny = m.showClock || m.showDate || m.showGreeting;
  hero.hidden = !showAny;
  if (!showAny) return;

  const now = new Date();
  let hh = now.getHours();
  const rawHour = hh;
  if (!m.clock24h) hh = hh % 12 || 12;
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const str = m.showSeconds ? `${String(hh).padStart(2, "0")}:${mm}:${ss}` : `${String(hh).padStart(2, "0")}:${mm}`;

  if (timeEl) {
    timeEl.hidden = !m.showClock;
    if (str !== lastClockStr) {
      timeEl.textContent = str;
      lastClockStr = str;
    }
  }

  const weeks = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const shortWeeks = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const y = now.getFullYear();
  const mo = now.getMonth() + 1;
  const da = now.getDate();
  const formattedDate =
    m.dateFormat === "iso"
      ? `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`
      : m.dateFormat === "short"
      ? `${mo}/${da} ${shortWeeks[now.getDay()]}`
      : `${mo} 月 ${da} 日 ${weeks[now.getDay()]}`;

  if (dateEl) {
    dateEl.hidden = !m.showDate;
    if (m.showDate) dateEl.textContent = formattedDate;
  }

  if (greetEl) {
    greetEl.hidden = !m.showGreeting;
    if (m.showGreeting) {
      let g = "";
      if (m.customGreeting) {
        const total = state.groups.reduce((s, grp) => s + (grp.items?.length || 0), 0);
        g = m.customGreeting
          .replace(/\{count\}/g, String(total))
          .replace(/\{date\}/g, formattedDate);
      } else {
        g = "夜深了，注意休息";
        if (rawHour >= 5 && rawHour < 9) g = "早安，开启高效一天";
        else if (rawHour >= 9 && rawHour < 12) g = "上午好，专注推进项目";
        else if (rawHour >= 12 && rawHour < 14) g = "午安，稍作小憩";
        else if (rawHour >= 14 && rawHour < 18) g = "下午好，保持心流";
        else if (rawHour >= 18 && rawHour < 23) g = "晚上好，梳理今日进度";
      }
      greetEl.textContent = g;
    }
  }
  if (dotEl) dotEl.hidden = !(m.showDate && m.showGreeting);
  if (metaEl) metaEl.hidden = !(m.showDate || m.showGreeting);
}

/* ==================== FAVICON BUILDER (PRIORITY: CUSTOM ICON -> SITE DEFAULT LOGO VIA EDGE PROXY -> MONOGRAM) ==================== */
function faviconProxyUrl(siteUrl) {
  if (IS_STATIC_DEMO) {
    const h = hostOf(siteUrl);
    return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128` : "";
  }
  return `/api/favicon?url=${encodeURIComponent(siteUrl)}`;
}

function isCustomIconUrl(icon) {
  const s = String(icon || "").trim();
  return /^https?:\/\//i.test(s) || /^data:image\//i.test(s);
}

function buildIconBox(item) {
  const box = document.createElement("div");
  box.className = "icon-box";
  const host = hostOf(item.url);

  // Immediately render crisp gradient monogram so cold-load never shows blank squares
  const d = document.createElement("div");
  d.className = "icon-letter";
  d.style.background = gradientOf(host || item.name || "S");
  d.textContent = ((item.name || host || "?").trim().charAt(0) || "?").toUpperCase();
  box.appendChild(d);

  // Priority: 1) User custom icon URL/dataURI -> 2) Site's own default logo (/api/favicon edge-cached)
  const sources = [];
  if (isCustomIconUrl(item.icon)) sources.push(item.icon.trim());
  if (host && item.url) sources.push(faviconProxyUrl(item.url));

  let idx = 0;
  const probeNext = () => {
    if (idx >= sources.length) return;
    const src = sources[idx++];
    const img = new Image();
    img.className = "icon-img";
    img.alt = "";
    img.draggable = false;
    img.decoding = "async";
    if (!src.startsWith("/")) img.referrerPolicy = "no-referrer";
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      probeNext();
    };
    img.onload = () => {
      if (settled) return;
      if (!img.naturalWidth) {
        fail();
        return;
      }
      settled = true;
      box.classList.add("has-img");
      box.innerHTML = "";
      box.appendChild(img);
    };
    img.onerror = fail;
    setTimeout(() => {
      if (!settled && !img.naturalWidth) fail();
    }, 3200);
    img.src = src;
  };

  if (sources.length) probeNext();
  return box;
}

/* ==================== RENDER MODULES, DOCK, TABS & BOOKMARKS ==================== */
function renderSearchEngines() {
  const sel = $("search-engine-select");
  if (!sel) return;
  const engines = state.searchEngines || [];
  const cur = state.modules.defaultSearchEngine || "local";
  sel.innerHTML = engines
    .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`)
    .join("");
  if (engines.some((e) => e.id === cur)) sel.value = cur;
  else if (engines[0]) sel.value = engines[0].id;
  if (sel._syncCustomSelect) sel._syncCustomSelect();
  updateSearchPlaceholder();
}

function getActiveEngine() {
  const sel = $("search-engine-select");
  const id = sel ? sel.value : "local";
  return (state.searchEngines || []).find((e) => e.id === id) || { id: "local", name: "站内书签", url: "" };
}

function updateSearchPlaceholder() {
  const eng = getActiveEngine();
  const inp = $("search-input");
  if (inp) inp.placeholder = eng.placeholder || "搜索书签、项目名称或域名…";
}

function renderDock() {
  const dockSection = $("dock-section");
  const dockBar = $("dock-bar");
  const dockSwitcher = $("dock-switcher");
  if (!dockSection || !dockBar) return;

  const m = state.modules;
  const dockMode = m.dockMode || "pinned";
  const allItemMap = new Map();
  const pinned = [];
  for (const g of state.groups) {
    for (const it of g.items || []) {
      allItemMap.set(it.id, { groupId: g.id, item: it });
      if (it.pinned) pinned.push({ groupId: g.id, item: it });
    }
  }
  const recent = loadRecentIds()
    .map((id) => allItemMap.get(id))
    .filter(Boolean)
    .slice(0, 12);

  let list = [];
  if (dockMode === "recent") {
    list = recent;
  } else if (dockMode === "both") {
    const pinnedIds = new Set(pinned.map((x) => x.item.id));
    const extraRecent = recent.filter((x) => !pinnedIds.has(x.item.id)).slice(0, 6);
    list = extraRecent.length ? [...pinned, { divider: true }, ...extraRecent] : pinned;
  } else {
    list = pinned;
  }

  const show = m.showDock && (list.length > 0 || dockMode === "recent");
  dockSection.hidden = !show;
  if (!show) return;

  if (dockSwitcher) {
    dockSwitcher.hidden = m.showDockSwitcher === false;
    dockSwitcher.querySelectorAll("[data-dock-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.dockMode === (dockMode === "recent" ? "recent" : "pinned"));
    });
  }

  dockBar.innerHTML = "";
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "dock-empty";
    empty.textContent = "暂无最近访问记录，点击任意书签后将自动出现在这里";
    dockBar.appendChild(empty);
    return;
  }

  const target = m.openInNewTab ? "_blank" : "_self";
  for (const entry of list) {
    if (entry.divider) {
      const div = document.createElement("div");
      div.className = "dock-divider";
      dockBar.appendChild(div);
      continue;
    }
    const { groupId, item: it } = entry;
    const a = document.createElement("a");
    a.className = "dock-item";
    a.href = it.url;
    a.target = target;
    a.rel = "noopener noreferrer";
    a.dataset.itemId = it.id;
    a.dataset.groupId = groupId;
    a.title = `${it.name}${it.desc ? " · " + it.desc : ""}`;
    a.addEventListener("click", () => recordRecentVisit(it.id));
    a.appendChild(buildIconBox(it));
    const lbl = document.createElement("span");
    lbl.className = "dock-label";
    lbl.textContent = it.name;
    a.appendChild(lbl);
    dockBar.appendChild(a);
  }
}

function renderSidebarNav() {
  const sideNav = $("side-nav");
  const sideList = $("side-nav-list");
  const mobileBtn = $("btn-mobile-sidebar");
  const isSidebar = state.modules.layoutMode === "sidebar";
  document.body.dataset.layout = isSidebar ? "sidebar" : "topbar";
  document.body.classList.toggle("sidebar-collapsed", isSidebar && Boolean(state.modules.sidebarCollapsed));

  if (sideNav) sideNav.hidden = !isSidebar;
  if (mobileBtn) mobileBtn.hidden = !isSidebar;
  if (!isSidebar || !sideList) return;

  const visibleGroups = state.groups.filter((g) => g.visible !== false || isEditing);
  const topGroups = visibleGroups.filter((g) => !g.parentId || !visibleGroups.some((p) => p.id === g.parentId));
  const totalItems = visibleGroups.reduce((acc, g) => acc + (g.items?.length || 0), 0);

  sideList.innerHTML = "";
  const addBtn = (gid, subId, title, count, isSub = false) => {
    const b = document.createElement("button");
    b.type = "button";
    const isAct = isSub ? activeGroupId === gid && activeSubGroupId === subId : activeGroupId === gid && activeSubGroupId === "ALL";
    b.className = `side-nav-item${isSub ? " is-sub" : ""}${isAct ? " active" : ""}`;
    b.title = `${title} (${count})`;
    b.innerHTML = `<span class="side-nav-dot"></span><span class="side-nav-title">${escapeHtml(title)}</span><span class="side-nav-cnt mono">${count}</span>`;
    b.addEventListener("click", () => {
      switchGroupTab(gid, subId);
      closeMobileSidebar();
    });
    sideList.appendChild(b);
  };

  addBtn("ALL", "ALL", "全部书签", totalItems, false);
  for (const g of topGroups) {
    addBtn(g.id, "ALL", g.visible === false ? `${g.title} (已隐藏)` : g.title, getGroupTreeItemCount(g.id), false);
    const children = getChildGroups(g.id);
    for (const ch of children) {
      addBtn(g.id, ch.id, ch.title, (ch.items || []).length, true);
    }
  }
}

function closeMobileSidebar() {
  $("side-nav")?.classList.remove("mobile-open");
  $("side-nav-mask")?.classList.remove("open");
}

function syncHorizontalSlider(container, slider, activeSel, instant = false) {
  if (!container || !slider) return;
  const active = container.querySelector(activeSel);
  if (!active || active.offsetWidth === 0) {
    slider.style.opacity = "0";
    return;
  }
  if (instant) slider.style.transition = "none";
  slider.style.opacity = "1";
  slider.style.width = `${active.offsetWidth}px`;
  slider.style.transform = `translateX(${active.offsetLeft}px)`;
  if (instant) {
    void slider.offsetWidth;
    slider.style.transition = "";
  }
}

function getChildGroups(parentId) {
  return state.groups.filter((g) => g.parentId === parentId && (g.visible !== false || isEditing));
}

function getGroupTreeItemCount(groupId) {
  const direct = state.groups.find((g) => g.id === groupId);
  let total = direct ? (direct.items || []).length : 0;
  for (const ch of getChildGroups(groupId)) {
    total += (ch.items || []).length;
  }
  return total;
}

const CARD_ANIM_TYPES = ["radial", "slideUp", "fadeIn", "slideLeft", "slideRight", "convergeIn", "flipIn"];

function resolveCardAnimation() {
  const cfg = state.modules.cardAnimation || "radial";
  if (cfg === "none") return "none";
  if (cfg === "random") return CARD_ANIM_TYPES[Math.floor(Math.random() * CARD_ANIM_TYPES.length)];
  return CARD_ANIM_TYPES.includes(cfg) ? cfg : "radial";
}

function getGridColumnCount(gridEl) {
  if (gridEl) {
    const tpl = getComputedStyle(gridEl).gridTemplateColumns;
    if (tpl && tpl !== "none") {
      const c = tpl.trim().split(/\s+/).filter(Boolean).length;
      if (c > 0) return c;
    }
  }
  return window.innerWidth < 760 ? 2 : 4;
}

function applyCardEntranceAnimation(cards, animType) {
  if (!cards.length || animType === "none") return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cols = getGridColumnCount(cards[0].parentElement);
  const centerCol = (cols - 1) / 2;

  cards.forEach((card, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    let delay = 0;
    if (animType === "radial") {
      delay = (Math.abs(col - centerCol) + row) * 55;
    } else if (animType === "fadeIn") {
      delay = Math.min(360, index * 24);
    } else if (animType === "slideLeft") {
      delay = row * 70;
    } else if (animType === "slideRight") {
      delay = (row + (cols - col - 1) * 0.15) * 60;
    } else if (animType === "convergeIn") {
      const offset = col - centerCol;
      const dist = Math.abs(offset);
      const x = dist <= 0.5 ? 0 : Math.sign(offset) * Math.min(72, 24 + dist * 20);
      const y = dist <= 0.5 ? -24 : 0;
      card.style.setProperty("--card-anim-x", `${x}px`);
      card.style.setProperty("--card-anim-y", `${y}px`);
      const maxD = Math.max(centerCol, cols - centerCol - 1);
      delay = (maxD - dist) * 60;
    } else if (animType === "flipIn") {
      delay = (row + col) * 45;
    } else {
      delay = index * 35;
    }
    card.classList.add("card-anim-enter", `card-anim-${animType}`);
    card.style.animationDelay = `${Math.min(delay, 680)}ms`;
    card.addEventListener(
      "animationend",
      () => {
        card.classList.remove("card-anim-enter", `card-anim-${animType}`);
        card.style.removeProperty("animation-delay");
      },
      { once: true }
    );
  });
}

let tabSwitchTimer = null;
function switchGroupTab(nextGroupId, nextSubId = "ALL") {
  if (activeGroupId === nextGroupId && activeSubGroupId === nextSubId) return;
  activeGroupId = nextGroupId;
  activeSubGroupId = nextSubId;

  const rail = $("group-tabs-rail");
  const slider = $("group-tab-slider");
  const list = $("group-tabs-list");
  if (list) {
    list.querySelectorAll(".gtab-btn").forEach((b) => {
      const isAct = b.dataset.gid === activeGroupId;
      b.classList.toggle("active", isAct);
      if (isAct && rail && rail.scrollWidth > rail.clientWidth) {
        b.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      }
    });
    syncHorizontalSlider(rail, slider, ".gtab-btn.active", false);
  }

  const host = $("groups-host");
  if (!host) {
    renderBookmarks({ animate: true });
    return;
  }
  clearTimeout(tabSwitchTimer);
  host.classList.add("switching");
  tabSwitchTimer = setTimeout(() => {
    renderBookmarks({ animate: true });
    requestAnimationFrame(() => host.classList.remove("switching"));
  }, 110);
}

function renderGroupTabs() {
  const list = $("group-tabs-list");
  const rail = $("group-tabs-rail");
  const slider = $("group-tab-slider");
  if (!list || !rail) return;

  const visibleGroups = state.groups.filter((g) => g.visible !== false || isEditing);
  const topGroups = visibleGroups.filter((g) => !g.parentId || !visibleGroups.some((p) => p.id === g.parentId));
  if (activeGroupId !== "ALL" && !topGroups.some((g) => g.id === activeGroupId)) {
    activeGroupId = "ALL";
    activeSubGroupId = "ALL";
  }

  const totalItems = visibleGroups.reduce((acc, g) => acc + (g.items?.length || 0), 0);
  const tabs = [
    { id: "ALL", title: "全部", count: totalItems },
    ...topGroups.map((g) => ({
      id: g.id,
      title: g.visible === false ? `${g.title} (已隐藏)` : g.title,
      count: getGroupTreeItemCount(g.id),
    })),
  ];

  const sig = tabs.map((t) => `${t.id}:${t.title}:${t.count}`).join("|");
  if (sig !== lastTabsSig) {
    lastTabsSig = sig;
    list.innerHTML = "";
    for (const t of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `gtab-btn${activeGroupId === t.id ? " active" : ""}`;
      btn.dataset.gid = t.id;
      btn.innerHTML = `<span>${escapeHtml(t.title)}</span><span class="gtab-count mono">${t.count}</span>`;
      btn.addEventListener("click", () => switchGroupTab(t.id, "ALL"));
      list.appendChild(btn);
    }
    requestAnimationFrame(() => syncHorizontalSlider(rail, slider, ".gtab-btn.active", true));
  } else {
    list.querySelectorAll(".gtab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.gid === activeGroupId);
    });
    requestAnimationFrame(() => syncHorizontalSlider(rail, slider, ".gtab-btn.active", false));
  }

  // Secondary sub-tabs bar for multi-level categories
  const subBar = $("sub-tabs-bar");
  if (subBar) {
    const children = activeGroupId === "ALL" ? [] : getChildGroups(activeGroupId);
    if (!children.length) {
      subBar.hidden = true;
      subBar.innerHTML = "";
      activeSubGroupId = "ALL";
    } else {
      if (activeSubGroupId !== "ALL" && !children.some((c) => c.id === activeSubGroupId)) {
        activeSubGroupId = "ALL";
      }
      subBar.hidden = false;
      subBar.innerHTML = "";
      const subTabs = [
        { id: "ALL", title: "全部子分类" },
        ...children.map((c) => ({ id: c.id, title: `${c.title} (${(c.items || []).length})` })),
      ];
      for (const st of subTabs) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `sub-tab-btn${activeSubGroupId === st.id ? " active" : ""}`;
        b.textContent = st.title;
        b.addEventListener("click", () => switchGroupTab(activeGroupId, st.id));
        subBar.appendChild(b);
      }
    }
  }
}

function renderBookmarks({ animate = false } = {}) {
  const m = state.modules;
  const kw = currentQuery.trim().toLowerCase();
  const kwTokens = kw ? kw.split(/\s+/).filter(Boolean) : [];

  // Topbar, brand chip, collapsible actions & floating corner visibility
  const topbar = $("topbar");
  const floatCorner = $("floating-corner");
  const brandChip = $("brand-chip");
  const totalCountEl = $("total-count");
  const topbarActions = $("topbar-actions");
  if (topbar) topbar.hidden = !m.showTopbar;
  if (floatCorner) floatCorner.hidden = m.showTopbar;
  if (brandChip) brandChip.hidden = m.showBrandChip === false;
  if (totalCountEl) totalCountEl.hidden = m.showBrandCount === false;
  if (topbarActions) topbarActions.classList.toggle("collapsed", Boolean(m.topbarActionsCollapsed));

  // Search & search hint visibility
  const searchSec = $("search-section");
  const searchHint = $("search-hint-row");
  if (searchSec) searchSec.hidden = !m.showSearch;
  if (searchHint) searchHint.hidden = m.showSearchHint === false;

  // Group tabs bar & sync chip visibility (sync chip hidden by default)
  const tabsBar = $("group-tabs-bar");
  const syncChip = $("sync-chip");
  if (tabsBar) tabsBar.hidden = m.showGroupTabs === false;
  if (syncChip) syncChip.hidden = !m.showSyncChip;

  renderSidebarNav();

  // Body layout attributes
  document.body.dataset.cardStyle = m.cardStyle || "card";
  document.body.dataset.density = m.gridDensity || "comfortable";
  const viewLbl = $("view-style-label");
  if (viewLbl) viewLbl.textContent = m.cardStyle === "compact" ? "图标" : "卡片";

  // Total count across visible groups
  const allVisibleCount = state.groups
    .filter((g) => g.visible !== false || isEditing)
    .reduce((sum, g) => sum + (g.items?.length || 0), 0);
  const totalEl = $("total-count");
  if (totalEl) totalEl.textContent = String(allVisibleCount);

  // Determine whether bookmarks section is shown (bookmarksMode: expanded | collapsed | hidden)
  const bookmarksSec = $("bookmarks-section");
  const revealWrap = $("drawer-reveal-wrap");
  const revealBtn = $("btn-toggle-drawer");
  const revealLbl = $("drawer-reveal-label");

  const forceShowForSearchOrEdit = Boolean(kw) || isEditing;
  let showMatrix = true;
  if (m.bookmarksMode === "hidden" && !forceShowForSearchOrEdit) {
    showMatrix = false;
  } else if (m.bookmarksMode === "collapsed" && !isDrawerOpened && !forceShowForSearchOrEdit) {
    showMatrix = false;
  }

  if (revealWrap && revealBtn && revealLbl) {
    const showRevealPill = m.bookmarksMode === "collapsed" && !kw && !isEditing;
    revealWrap.hidden = !showRevealPill;
    revealBtn.classList.toggle("expanded", isDrawerOpened);
    revealLbl.textContent = isDrawerOpened
      ? "收起书签"
      : `全部书签 · ${allVisibleCount}`;
  }

  document.body.classList.toggle("minimal-center", !showMatrix);
  if (bookmarksSec) bookmarksSec.hidden = !showMatrix;

  renderGroupTabs();
  if (!showMatrix) {
    // Still calculate firstMatchUrl for search if needed
    firstMatchUrl = null;
    return;
  }

  const host = $("groups-host");
  if (!host) return;
  host.innerHTML = "";
  firstMatchUrl = null;

  const target = m.openInNewTab ? "_blank" : "_self";
  let matchedCount = 0;

  const groupsToRender = state.groups.filter((g) => {
    if (!isEditing && g.visible === false) return false;
    if (activeGroupId !== "ALL") {
      if (activeSubGroupId !== "ALL") return g.id === activeSubGroupId;
      return g.id === activeGroupId || g.parentId === activeGroupId;
    }
    return true;
  });

  const allCardsForAnim = [];
  for (const g of groupsToRender) {
    const hits = (g.items || []).filter((it) => {
      if (!kwTokens.length) return true;
      const hay = `${it.name} ${it.url} ${it.desc || ""} ${it.tag || ""} ${g.title || ""}`.toLowerCase();
      return kwTokens.every((t) => hay.includes(t));
    });
    if (!hits.length && (!isEditing || kw)) continue;

    matchedCount += hits.length;
    const block = document.createElement("div");
    block.className = "group-block";
    block.dataset.groupId = g.id;

    const head = document.createElement("div");
    head.className = "group-header";
    head.innerHTML =
      `<div class="group-title-wrap">` +
      `<h2 class="group-title">${escapeHtml(g.title)}</h2>` +
      `<span class="group-badge mono">${hits.length}</span>` +
      `${g.visible === false ? '<span class="group-badge">主页已隐藏</span>' : ""}` +
      `</div>`;
    block.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "tile-grid";
    grid.dataset.groupId = g.id;

    for (const it of hits) {
      if (!firstMatchUrl) firstMatchUrl = it.url;

      const a = document.createElement("a");
      a.className = "nav-tile";
      a.href = it.url;
      a.target = target;
      a.rel = "noopener noreferrer";
      a.dataset.itemId = it.id;
      a.dataset.groupId = g.id;
      a.draggable = false;

      a.addEventListener("click", (e) => {
        if (Date.now() < suppressNextClickUntil) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (isEditing) {
          e.preventDefault();
          openItemModal(g.id, it);
          return;
        }
        recordRecentVisit(it.id);
      });

      a.appendChild(buildIconBox(it));

      const body = document.createElement("div");
      body.className = "tile-body";

      const titleRow = document.createElement("div");
      titleRow.className = "tile-title-row";
      const nameEl = document.createElement("div");
      nameEl.className = "tile-name";
      nameEl.textContent = it.name;
      titleRow.appendChild(nameEl);

      if (m.showTags && it.tag) {
        const tag = document.createElement("span");
        tag.className = "tile-tag";
        tag.textContent = it.tag;
        titleRow.appendChild(tag);
      }
      body.appendChild(titleRow);

      if (m.showDomain) {
        const dm = document.createElement("div");
        dm.className = "tile-domain mono";
        dm.textContent = hostOf(it.url);
        body.appendChild(dm);
      }

      if (m.showDesc && it.desc) {
        const ds = document.createElement("div");
        ds.className = "tile-desc";
        ds.textContent = it.desc;
        body.appendChild(ds);
      }
      a.appendChild(body);

      // Optional quick repo link button
      if (it.repo && /^https?:\/\//i.test(it.repo)) {
        const repoBtn = document.createElement("button");
        repoBtn.type = "button";
        repoBtn.className = "tile-repo-btn";
        repoBtn.title = `打开代码仓库: ${it.repo}`;
        repoBtn.innerHTML =
          '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1-.02-1.96-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>';
        repoBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          window.open(it.repo, "_blank", "noopener,noreferrer");
        });
        a.appendChild(repoBtn);
      }

      // Edit mode inline quick buttons (Pin to Dock / Edit / Delete)
      const tools = document.createElement("div");
      tools.className = "tile-edit-tools";
      tools.innerHTML =
        `<button type="button" class="tile-tool-btn${it.pinned ? " pinned" : ""}" data-act="pin" title="${it.pinned ? "取消钉选 Dock" : "钉选到高频 Dock"}">` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg></button>` +
        `<button type="button" class="tile-tool-btn" data-act="edit" title="编辑条目">` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>` +
        `<button type="button" class="tile-tool-btn danger" data-act="del" title="删除条目">` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg></button>`;

      tools.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.target.closest("[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === "pin") {
          it.pinned = !it.pinned;
          onStateMutated(it.pinned ? `已钉选「${it.name}」到高频 Dock` : `已取消钉选「${it.name}」`);
        } else if (act === "edit") {
          openItemModal(g.id, it);
        } else if (act === "del") {
          g.items = g.items.filter((x) => x.id !== it.id);
          onStateMutated(`已移除「${it.name}」`);
        }
      });
      a.appendChild(tools);
      grid.appendChild(a);
      allCardsForAnim.push(a);
    }

    block.appendChild(grid);
    host.appendChild(block);
  }

  if (animate && allCardsForAnim.length) {
    applyCardEntranceAnimation(allCardsForAnim, resolveCardAnimation());
  }

  if (!matchedCount && kw) {
    const empty = document.createElement("div");
    empty.className = "empty-state glass-panel";
    empty.textContent = `站内没有匹配「${kw}」的书签，可切换顶部搜索引擎或按 Enter 搜索全网。`;
    host.appendChild(empty);
  }

  const statusText = $("search-status-text");
  if (statusText) {
    if (kw) statusText.textContent = `站内命中 ${matchedCount} 个入口${firstMatchUrl ? " · 按 Enter 立即打开首项" : ""}`;
    else statusText.textContent = `共收录 ${allVisibleCount} 个入口 · 支持站内实时检索与全网搜索`;
  }
}

function moveItem(fromGroupId, itemId, toGroupId, targetItemId) {
  if (!requireAdmin()) return;
  if (fromGroupId === toGroupId && itemId === targetItemId) return;
  const fromG = state.groups.find((g) => g.id === fromGroupId);
  const toG = state.groups.find((g) => g.id === toGroupId);
  if (!fromG || !toG) return;
  const idx = fromG.items.findIndex((x) => x.id === itemId);
  if (idx < 0) return;
  const [moved] = fromG.items.splice(idx, 1);
  if (targetItemId) {
    const tIdx = toG.items.findIndex((x) => x.id === targetItemId);
    if (tIdx >= 0) toG.items.splice(tIdx, 0, moved);
    else toG.items.push(moved);
  } else {
    toG.items.push(moved);
  }
  onStateMutated("排序已更新");
}

function renderAll() {
  applyAppearanceAndBrand();
  updateClock();
  renderSearchEngines();
  renderDock();
  renderBookmarks();
  renderAuthUI();
}

/* ==================== STATE MUTATION & LOW-WRITE CLOUD SYNC ==================== */
function setSyncBadge(mode, text) {
  const chip = $("sync-chip");
  const lbl = $("sync-label");
  if (chip) {
    chip.classList.remove("syncing", "offline");
    if (mode === "syncing") chip.classList.add("syncing");
    else if (mode === "offline") chip.classList.add("offline");
  }
  if (lbl) lbl.textContent = text;
}

function onStateMutated(toastMsg = "", { immediatePush = false, allowGuestPreview = false, render = true } = {}) {
  if (!authState.authenticated && !allowGuestPreview) {
    requireAdmin();
    return;
  }
  saveLocalCache();
  if (render) renderAll();
  if (toastMsg) toast(toastMsg, "ok");

  if (!authState.authenticated) {
    const note = $("settings-dirty-note");
    if (note) note.textContent = "访客本地预览（登录后才可编辑书签并同步云端）";
    return;
  }

  hasUnsavedCloudChanges = true;
  clearTimeout(autoPushTimer);
  if (immediatePush) {
    pushStateToCloud();
  } else {
    setSyncBadge("syncing", "准备合并同步…");
    autoPushTimer = setTimeout(() => pushStateToCloud({ silent: true }), 550);
  }
}

async function pullStateFromCloud({ fresh = false } = {}) {
  if (IS_STATIC_DEMO) {
    currentSource = "local-cache";
    setSyncBadge("ok", "在线演示模式");
    updateCloudStatsUI();
    return;
  }
  try {
    const headers = {};
    if (!fresh && currentEtag) headers["If-None-Match"] = currentEtag;
    const url = fresh ? "/api/state?fresh=1" : "/api/state";
    const res = await fetch(url, { headers });
    if (res.status === 304) {
      currentSource = "edge-304";
      setSyncBadge("ok", "云端最新 (304)");
      updateCloudStatsUI();
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.ok && data.state) {
      state = mergeWithDefaults(data.state);
      currentRev = data.updatedAt || "";
      currentEtag = res.headers.get("etag") || `"edgenav-${currentRev}"`;
      currentSource = data.source || "cloud";
      saveLocalCache();
      renderAll();
      setSyncBadge("ok", "云端最新");
      updateCloudStatsUI();
    }
  } catch (_) {
    setSyncBadge("offline", "本地缓存模式");
  }
}

async function pushStateToCloud({ silent = false } = {}) {
  if (!authState.authenticated) {
    openModal("modal-login");
    toast("请先登录管理员账号再同步到云端");
    return false;
  }
  setSyncBadge("syncing", "正在同步云端…");
  try {
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      authState.authenticated = false;
      renderAuthUI();
      openModal("modal-login");
      toast("登录会话已过期，请重新登录", "err");
      setSyncBadge("offline", "需重新登录");
      return false;
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    state = mergeWithDefaults(data.state);
    currentRev = data.updatedAt || new Date().toISOString();
    currentEtag = `"edgenav-${currentRev}"`;
    currentSource = data.source || "dosqlite";
    hasUnsavedCloudChanges = false;
    saveLocalCache();
    if (!silent) renderAll();
    updateCloudStatsUI();
    setSyncBadge("ok", "已同步");
    const note = $("settings-dirty-note");
    if (note) note.textContent = "已同步至云端";
    if (!silent) toast("已同步至云端", "ok");
    return true;
  } catch (err) {
    setSyncBadge("offline", "同步失败");
    toast(`云端同步失败: ${err.message}`, "err");
    return false;
  }
}

/* ==================== AUTHENTICATION ==================== */
async function checkAuthMe() {
  if (IS_STATIC_DEMO) {
    authState.publicSubmissionEnv = false;
    renderAuthUI();
    return;
  }
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    if (data && data.ok) {
      authState = {
        authenticated: Boolean(data.authenticated),
        username: data.username || null,
        adminUsername: data.adminUsername || "admin",
        sessionDays: Number(data.sessionDays || 365),
        dbConfigured: Boolean(data.dbConfigured),
        publicSubmissionEnv: data.publicSubmissionEnv !== false,
      };
      if (!authState.authenticated && isEditing) {
        isEditing = false;
        document.body.classList.remove("editing");
      }
      renderAuthUI();
    }
  } catch (_) {}
}

function renderAuthUI() {
  const pill = $("btn-auth");
  const lbl = $("auth-label");
  if (pill && lbl) {
    pill.classList.toggle("signed-in", authState.authenticated);
    lbl.textContent = authState.authenticated ? authState.username || "已登录" : "登录";
  }

  // Strict security: hide add/edit controls when not logged in
  const btnAdd = $("btn-add-item");
  const btnEdit = $("btn-edit-mode");
  const btnSubmit = $("btn-submit-bookmark");
  const pendingTabBtn = $("stab-btn-pending");
  if (btnAdd) btnAdd.hidden = !authState.authenticated;
  if (btnEdit) btnEdit.hidden = !authState.authenticated;
  if (pendingTabBtn) pendingTabBtn.hidden = !authState.authenticated;
  if (btnSubmit) {
    const canSubmit = state.modules.allowPublicSubmission !== false && authState.publicSubmissionEnv !== false;
    btnSubmit.hidden = !canSubmit;
  }

  const desc = $("auth-status-desc");
  const btnLogin = $("btn-settings-login");
  const btnLogout = $("btn-settings-logout");
  const btnRevoke = $("btn-revoke-others");
  const passForm = $("form-password");
  const secUser = $("sec-username");
  const secDays = $("sec-days");
  const loginUser = $("login-username");

  if (loginUser && !loginUser.value) loginUser.value = authState.adminUsername || "admin";
  if (desc) {
    desc.textContent = authState.authenticated
      ? `已登录管理员：${authState.username}（持久免登录 ${authState.sessionDays} 天 · 自动续期）`
      : "当前为访客只读模式（未登录禁止编辑书签与配置）";
  }
  if (btnLogin) btnLogin.hidden = authState.authenticated;
  if (btnLogout) btnLogout.hidden = !authState.authenticated;
  if (btnRevoke) btnRevoke.hidden = !authState.authenticated;
  if (passForm) passForm.hidden = !authState.authenticated;
  if (secUser && authState.authenticated) secUser.value = authState.username || authState.adminUsername || "admin";
  if (secDays && authState.authenticated) secDays.value = String(authState.sessionDays || 365);

  const saveBtn = $("btn-settings-save");
  if (saveBtn) saveBtn.textContent = authState.authenticated ? "保存到云端" : "登录并保存";

  // Lock/unlock admin-only controls in Settings
  ["btn-settings-add-group", "btn-force-push", "btn-reset-defaults", "btn-load-public-libs", "btn-webdav-save", "btn-webdav-test", "btn-webdav-backup", "btn-webdav-list"].forEach((id) => {
    const el = $(id);
    if (el) el.disabled = !authState.authenticated;
  });
  const importInp = $("input-import-file");
  if (importInp) importInp.disabled = !authState.authenticated;

  updateCloudStatsUI();
}

function updateCloudStatsUI() {
  const srcEl = $("stat-source");
  const revEl = $("stat-rev");
  const labels = {
    memory: "Worker 内存 (0 DB读)",
    "edge-cache": "边缘缓存 (0 DB读)",
    "edge-304": "ETag 304 (0 DB读)",
    d1: "Cloudflare D1 (1 行)",
    dosqlite: "DO SQLite (1 行)",
    "local-cache": "浏览器 SWR 秒开",
    "defaults-no-db": "默认基线",
  };
  if (srcEl) srcEl.textContent = labels[currentSource] || currentSource;
  if (revEl) {
    if (typeof currentRev === "string" && currentRev.includes("T")) {
      const dt = new Date(currentRev);
      revEl.textContent = Number.isNaN(dt.getTime()) ? "已同步" : dt.toLocaleTimeString("zh-CN", { hour12: false });
    } else {
      revEl.textContent = currentRev ? "已同步" : "本地";
    }
  }
}

/* ==================== BOOKMARK ADD / EDIT MODAL ==================== */
function openItemModal(groupId = null, item = null) {
  if (!requireAdmin()) return;
  const titleEl = $("modal-item-title");
  const idInput = $("item-id");
  const origGroupInput = $("item-orig-group");
  const nameInput = $("item-name");
  const urlInput = $("item-url");
  const groupSel = $("item-group");
  const tagInput = $("item-tag");
  const iconInput = $("item-icon");
  const repoInput = $("item-repo");
  const descInput = $("item-desc");
  const pinnedInput = $("item-pinned");
  const delBtn = $("btn-item-delete");

  // Populate group select
  if (!state.groups.length) {
    state.groups.push({ id: uid("grp"), title: "默认分组", visible: true, items: [] });
  }
  groupSel.innerHTML = state.groups
    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`)
    .join("");

  if (item) {
    titleEl.textContent = "编辑书签 / 开发项目";
    idInput.value = item.id;
    origGroupInput.value = groupId || state.groups[0].id;
    nameInput.value = item.name || "";
    urlInput.value = item.url || "";
    groupSel.value = groupId || state.groups[0].id;
    tagInput.value = item.tag || "";
    iconInput.value = item.icon === "monogram" ? "" : item.icon || "";
    repoInput.value = item.repo || "";
    descInput.value = item.desc || "";
    pinnedInput.checked = Boolean(item.pinned);
    delBtn.hidden = false;
  } else {
    titleEl.textContent = "添加书签 / 开发项目";
    idInput.value = "";
    origGroupInput.value = "";
    nameInput.value = "";
    urlInput.value = "";
    groupSel.value =
      groupId && state.groups.some((g) => g.id === groupId)
        ? groupId
        : activeGroupId !== "ALL" && state.groups.some((g) => g.id === activeGroupId)
        ? activeGroupId
        : state.groups[0].id;
    tagInput.value = "";
    iconInput.value = "";
    repoInput.value = "";
    descInput.value = "";
    pinnedInput.checked = false;
    delBtn.hidden = true;
  }

  if (groupSel._syncCustomSelect) groupSel._syncCustomSelect();
  updateItemPreview();
  openModal("modal-item");
  setTimeout(() => urlInput.focus(), 80);
}

function updateItemPreview() {
  const url = ($("item-url")?.value || "").trim();
  const name = ($("item-name")?.value || "").trim();
  const icon = ($("item-icon")?.value || "").trim();
  const normalizedUrl = url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
  const host = hostOf(normalizedUrl);
  const dispName = name || host || "新入口预览";

  const pName = $("item-preview-name");
  const pUrl = $("item-preview-url");
  const pIco = $("item-preview-ico");
  if (pName) pName.textContent = dispName;
  if (pUrl) pUrl.textContent = normalizedUrl || "https://example.com";
  if (pIco) {
    pIco.innerHTML = "";
    pIco.style.background = gradientOf(host || dispName);
    pIco.textContent = dispName.charAt(0).toUpperCase();
    const src = isCustomIconUrl(icon)
      ? icon
      : host && normalizedUrl
      ? faviconProxyUrl(normalizedUrl)
      : "";
    if (src) {
      const img = document.createElement("img");
      img.alt = "";
      if (!src.startsWith("/")) img.referrerPolicy = "no-referrer";
      img.onload = () => {
        if (!img.naturalWidth) return;
        pIco.innerHTML = "";
        pIco.style.background = "var(--soft-bg)";
        pIco.appendChild(img);
      };
      img.src = src;
    }
  }
}

/* ==================== SETTINGS CENTER HYDRATION ==================== */
function openSettingsModal() {
  hydrateSettingsControls();
  openModal("modal-settings");
  requestAnimationFrame(() => {
    syncHorizontalSlider($("settings-nav"), $("settings-nav-slider"), ".seg-btn.active", true);
  });
}

function hydrateSettingsControls() {
  const m = state.modules;
  const ap = state.appearance;
  const br = state.brand;

  // Layout mode & Bookmarks mode segmented choices
  document.querySelectorAll("#seg-layout-mode button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.val === (m.layoutMode || "topbar"));
  });
  document.querySelectorAll("#seg-bookmarks-mode button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.val === m.bookmarksMode);
  });

  // Module range sliders (heroOffsetY, clockScale, searchGap, dockGap)
  const modUnits = { heroOffsetY: "px", clockScale: "%", searchGap: "px", dockGap: "px" };
  const modFallback = { heroOffsetY: 0, clockScale: 100, searchGap: 22, dockGap: 24 };
  document.querySelectorAll("[data-mod-range]").forEach((inp) => {
    const key = inp.dataset.modRange;
    const val = m[key] ?? modFallback[key] ?? 0;
    inp.value = String(val);
    const lbl = $(`val-${key}`);
    if (lbl) lbl.textContent = `${val}${modUnits[key] || ""}`;
  });

  // Hero order, Dock mode, date format & custom texts
  const ho = $("set-hero-order");
  if (ho) { ho.value = m.heroOrder || "clock-search-dock"; ho._syncCustomSelect?.(); }
  const dm = $("set-dock-mode");
  if (dm) { dm.value = m.dockMode || "pinned"; dm._syncCustomSelect?.(); }
  const df = $("set-date-format");
  if (df) { df.value = m.dateFormat || "cn"; df._syncCustomSelect?.(); }
  const cg = $("set-custom-greeting");
  if (cg) cg.value = m.customGreeting || "";
  const cf = $("set-custom-footer");
  if (cf) cf.value = m.customFooter || "";

  // Module toggles
  document.querySelectorAll("[data-mod]").forEach((inp) => {
    inp.checked = Boolean(m[inp.dataset.mod]);
  });

  // Card style, density & animation selects
  const cs = $("set-card-style");
  if (cs) { cs.value = m.cardStyle || "card"; cs._syncCustomSelect?.(); }
  const gd = $("set-grid-density");
  if (gd) { gd.value = m.gridDensity || "comfortable"; gd._syncCustomSelect?.(); }
  const ca = $("set-card-animation");
  if (ca) { ca.value = m.cardAnimation || "radial"; ca._syncCustomSelect?.(); }

  // Skins
  const skinGrid = $("skin-grid");
  if (skinGrid) {
    skinGrid.innerHTML = UI_SKINS.map(
      (s) =>
        `<button type="button" class="skin-card${ap.skin === s.id ? " active" : ""}" data-skin-pick="${s.id}">` +
        `<div class="skin-card-name">${escapeHtml(s.name)}</div>` +
        `<div class="skin-card-desc">${escapeHtml(s.desc)}</div></button>`
    ).join("");
  }

  // Wallpaper presets
  const wpGrid = $("wallpaper-grid");
  if (wpGrid) {
    wpGrid.innerHTML = WALLPAPER_PRESETS.map(
      (w) =>
        `<button type="button" class="wp-card${!ap.customWallpaperUrl && ap.wallpaperPreset === w.id ? " active" : ""}" data-wp-pick="${w.id}" style="background:${w.preview}">` +
        `<div class="wp-card-label">${escapeHtml(w.label)}</div>` +
        `<div class="wp-card-desc">${escapeHtml(w.desc)}</div></button>`
    ).join("");
  }
  const wpInput = $("set-custom-wp");
  if (wpInput) wpInput.value = ap.customWallpaperUrl || "";

  // LiquidGlass sliders
  const units = { glassBlur: "px", glassSat: "%", cardOpacity: "%", cardRadius: "px", wallpaperBlur: "px", wallpaperDim: "%" };
  document.querySelectorAll("[data-range]").forEach((inp) => {
    const key = inp.dataset.range;
    const val = ap[key] ?? 0;
    inp.value = String(val);
    const label = $(`val-${key}`);
    if (label) label.textContent = `${val}${units[key] || ""}`;
  });

  // Brand inputs
  const bn = $("set-brand-name"); if (bn) bn.value = br.name || "";
  const bs = $("set-brand-sub"); if (bs) bs.value = br.subtitle || "";
  const lt = $("set-logo-type"); if (lt) { lt.value = br.logoType || "icon"; lt._syncCustomSelect?.(); }
  const lx = $("set-logo-text"); if (lx) lx.value = br.logoText || "S";
  const ba = $("set-brand-accent"); if (ba) ba.value = br.accent || "#3b82f6";
  const lu = $("set-logo-url"); if (lu) lu.value = br.logoUrl || "";
  const fl = $("field-logo-url"); if (fl) fl.hidden = br.logoType !== "image";

  renderGroupManageList();
  renderAuthUI();
}

function renderGroupManageList() {
  const host = $("group-manage-list");
  if (!host) return;
  host.innerHTML = "";
  const locked = !authState.authenticated;
  if (locked) {
    const warn = document.createElement("div");
    warn.className = "locked-banner";
    warn.textContent = "访客模式下分组与书签管理已锁定，请先登录管理员账号。";
    host.appendChild(warn);
  }
  state.groups.forEach((g, idx) => {
    const row = document.createElement("div");
    row.className = "gm-row";
    const parentOpts = [
      `<option value="">顶级分类</option>`,
      ...state.groups
        .filter((p) => p.id !== g.id && !p.parentId)
        .map((p) => `<option value="${escapeHtml(p.id)}"${g.parentId === p.id ? " selected" : ""}>隶属: ${escapeHtml(p.title)}</option>`),
    ].join("");
    row.innerHTML =
      `<input type="text" class="gm-name" value="${escapeHtml(g.title)}" aria-label="分组名称" ${locked ? "disabled" : ""}>` +
      `<select class="gm-parent-sel" aria-label="所属上级分类" ${locked ? "disabled" : ""}>${parentOpts}</select>` +
      `<span class="gm-count mono">${(g.items || []).length} 项</span>` +
      `<button type="button" class="btn-soft btn-sm" data-gact="vis" ${locked ? "disabled" : ""}>${g.visible === false ? "已隐藏" : "显示中"}</button>` +
      `<button type="button" class="btn-soft btn-sm" data-gact="up" ${locked || idx === 0 ? "disabled" : ""}>↑</button>` +
      `<button type="button" class="btn-soft btn-sm" data-gact="down" ${locked || idx === state.groups.length - 1 ? "disabled" : ""}>↓</button>` +
      `<button type="button" class="btn-danger gm-del-btn" data-gact="del" title="删除分组" aria-label="删除分组" ${locked ? "disabled" : ""}>` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg></button>`;

    const nameInp = row.querySelector(".gm-name");
    nameInp.addEventListener("change", () => {
      if (!requireAdmin()) return;
      const v = nameInp.value.trim();
      if (v) {
        g.title = v;
        onStateMutated();
      } else {
        nameInp.value = g.title;
      }
    });

    const parentSel = row.querySelector(".gm-parent-sel");
    enhanceSelect(parentSel);
    if (locked && parentSel._cselectWrap) {
      const cbtn = parentSel._cselectWrap.querySelector(".cselect-btn");
      if (cbtn) cbtn.disabled = true;
    }
    parentSel.addEventListener("change", () => {
      if (!requireAdmin()) return;
      g.parentId = parentSel.value || "";
      onStateMutated(`已更新「${g.title}」的分类层级`);
    });

    row.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-gact]");
      if (!btn) return;
      if (!requireAdmin()) return;
      const act = btn.dataset.gact;
      if (act === "vis") {
        g.visible = g.visible === false ? true : false;
        renderGroupManageList();
        onStateMutated(g.visible ? `分组「${g.title}」已显示` : `分组「${g.title}」已在主页隐藏`);
      } else if (act === "up" && idx > 0) {
        [state.groups[idx - 1], state.groups[idx]] = [state.groups[idx], state.groups[idx - 1]];
        renderGroupManageList();
        onStateMutated();
      } else if (act === "down" && idx < state.groups.length - 1) {
        [state.groups[idx + 1], state.groups[idx]] = [state.groups[idx], state.groups[idx + 1]];
        renderGroupManageList();
        onStateMutated();
      } else if (act === "del") {
        if (state.groups.length <= 1) {
          toast("至少保留一个分组", "err");
          return;
        }
        if ((g.items || []).length > 0 && !confirm(`确定删除分组「${g.title}」及其下的 ${g.items.length} 个书签？`)) {
          return;
        }
        state.groups.splice(idx, 1);
        renderGroupManageList();
        onStateMutated(`已删除分组「${g.title}」`);
      }
    });
    host.appendChild(row);
  });
}

/* ==================== DATA EXPORT & IMPORT (JSON / CSV / CHROME HTML) ==================== */
function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function exportJsonBackup() {
  const safe = {
    exportedAt: new Date().toISOString(),
    app: "EdgeNav",
    state,
  };
  downloadBlob(JSON.stringify(safe, null, 2), `edgenav-backup-${todayStr()}.json`, "application/json;charset=utf-8");
  toast("已导出脱敏 JSON 备份", "ok");
}

function exportCsvBookmarks() {
  const headers = ["分组", "名称", "网址", "标签", "简述", "代码仓库", "高频Dock"];
  const rows = [];
  for (const g of state.groups) {
    for (const it of g.items || []) {
      rows.push([g.title, it.name, it.url, it.tag || "", it.desc || "", it.repo || "", it.pinned ? "是" : "否"]);
    }
  }
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  downloadBlob(csv, `edgenav-bookmarks-${todayStr()}.csv`, "text/csv;charset=utf-8");
  toast("已导出 UTF-8 BOM CSV 书签表", "ok");
}

function normalizeUrlKey(u) {
  return String(u || "").trim().replace(/\/+$/, "").toLowerCase();
}

function openImportPreviewModal(items, defaultGroupTitle = "") {
  if (!requireAdmin()) return;
  const seen = new Set(state.groups.flatMap((g) => (g.items || []).map((i) => normalizeUrlKey(i.url))));
  const unique = [];
  const batchSeen = new Set();
  for (const it of items) {
    const key = normalizeUrlKey(it.url);
    if (!/^https?:\/\//i.test(it.url) || seen.has(key) || batchSeen.has(key)) continue;
    batchSeen.add(key);
    unique.push({ ...it, checked: true });
  }
  if (!unique.length) {
    toast("所有书签均已存在或无有效链接", "info");
    return;
  }

  pendingImportItems = unique;
  const sel = $("import-target-group");
  if (sel) {
    sel.innerHTML = [
      `<option value="__BY_FOLDER__">按原文件夹 / 分类自动建组</option>`,
      ...state.groups.map((g) => `<option value="${escapeHtml(g.id)}">归入：${escapeHtml(g.title)}</option>`),
    ].join("");
    if (defaultGroupTitle) sel.value = "__BY_FOLDER__";
    sel._syncCustomSelect?.();
  }

  const list = $("import-preview-list");
  if (list) {
    list.innerHTML = pendingImportItems
      .map(
        (it, idx) =>
          `<label class="import-item-row">` +
          `<input type="checkbox" data-imp-idx="${idx}" checked>` +
          `<div class="import-item-info">` +
          `<div class="import-item-name">${escapeHtml(it.name)} ${it.folder ? `<span class="tile-tag">${escapeHtml(it.folder)}</span>` : ""}</div>` +
          `<div class="import-item-url mono">${escapeHtml(it.url)}</div>` +
          `</div></label>`
      )
      .join("");
  }
  const sum = $("import-preview-summary");
  if (sum) sum.textContent = `发现 ${unique.length} 条可导入新书签（已自动跳过站内重复网址）`;
  updateImportSelectedCount();
  openModal("modal-import-preview");
}

function updateImportSelectedCount() {
  const cnt = pendingImportItems.filter((x) => x.checked).length;
  const el = $("import-selected-count");
  if (el) el.textContent = `已选 ${cnt} 条`;
}

function importBookmarkFile(file) {
  if (!requireAdmin()) return;
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || "");
    if (/\.json$/i.test(file.name) || text.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(text);
        const candidate = parsed.state || parsed;
        if (Array.isArray(candidate.groups)) {
          state = mergeWithDefaults(candidate);
          hydrateSettingsControls();
          onStateMutated("JSON 备份导入成功");
          return;
        }
        if (Array.isArray(candidate.sites)) {
          const items = candidate.sites.map((s) => ({
            name: String(s.name || hostOf(s.url) || "书签").slice(0, 60),
            url: String(s.url || ""),
            desc: String(s.desc || s.description || "").slice(0, 120),
            tag: String(s.catalog || s.category || "导入").slice(0, 20),
            folder: String(s.catalog || s.category || "导入").slice(0, 40),
          }));
          openImportPreviewModal(items, "JSON 导入");
          return;
        }
        throw new Error("JSON 缺少 groups 或 sites 字段");
      } catch (err) {
        toast(`JSON 解析失败: ${err.message}`, "err");
      }
      return;
    }

    // Parse Chrome / Edge / Firefox HTML bookmarks export preserving folder hierarchy
    try {
      const doc = new DOMParser().parseFromString(text, "text/html");
      const links = [...doc.querySelectorAll("a[href]")];
      if (!links.length) throw new Error("未在 HTML 中识别到有效书签链接");
      const importedItems = [];
      for (const a of links) {
        const href = a.getAttribute("href") || "";
        if (!/^https?:\/\//i.test(href)) continue;
        let folder = "浏览器导入";
        const dl = a.closest("dl");
        const prevDt = dl?.previousElementSibling;
        const h3 = prevDt?.tagName === "H3" ? prevDt : prevDt?.querySelector?.("h3");
        if (h3 && h3.textContent.trim()) folder = h3.textContent.trim().slice(0, 40);
        importedItems.push({
          name: (a.textContent || hostOf(href)).trim().slice(0, 60),
          url: href,
          desc: "",
          tag: folder.slice(0, 16),
          folder,
        });
      }
      openImportPreviewModal(importedItems, "浏览器导入");
    } catch (err) {
      toast(`书签导入失败: ${err.message}`, "err");
    }
  };
  reader.readAsText(file, "utf-8");
}

async function fetchPublicBookmarkJson(relPath) {
  const urls = [
    `https://cdn.jsdelivr.net/gh/jy02739244/bookmark-library@main/${relPath}`,
    `https://raw.githubusercontent.com/jy02739244/bookmark-library/main/${relPath}`,
  ];
  for (const u of urls) {
    try {
      const res = await fetch(u);
      if (res.ok) return await res.json();
    } catch (_) {}
  }
  throw new Error("无法连接 GitHub / jsDelivr 公共书签库");
}

async function loadPublicBookmarkLibraries() {
  if (!requireAdmin()) return;
  const host = $("public-lib-list");
  if (!host) return;
  host.innerHTML = `<div class="block-hint">正在加载公共书签库清单…</div>`;
  try {
    const data = await fetchPublicBookmarkJson("index.json");
    const libs = Array.isArray(data.libraries) ? data.libraries : [];
    if (!libs.length) {
      host.innerHTML = `<div class="block-hint">未找到可用书签库</div>`;
      return;
    }
    host.innerHTML = libs
      .map(
        (lib) =>
          `<div class="public-lib-card">` +
          `<div class="public-lib-info">` +
          `<div class="public-lib-name">${escapeHtml(lib.name)} <span class="group-badge mono">${Number(lib.count || 0)} 项</span></div>` +
          `<div class="public-lib-desc">${escapeHtml(lib.description || "")}</div>` +
          `</div>` +
          `<button type="button" class="btn-soft btn-sm" data-lib-file="${escapeHtml(lib.file)}" data-lib-name="${escapeHtml(lib.name)}">预览导入</button>` +
          `</div>`
      )
      .join("");
  } catch (err) {
    host.innerHTML = `<div class="form-err">${escapeHtml(err.message)}</div>`;
  }
}

async function loadPendingSubmissions() {
  if (!authState.authenticated) return;
  const host = $("pending-list");
  if (!host) return;
  host.innerHTML = `<div class="block-hint">正在加载待审核投稿…</div>`;
  try {
    const res = await fetch("/api/submissions");
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "加载失败");
    renderPendingList(data.items || []);
  } catch (err) {
    host.innerHTML = `<div class="form-err">${escapeHtml(err.message)}</div>`;
  }
}

async function loadWebdavConfig() {
  if (!authState.authenticated) return;
  try {
    const res = await fetch("/api/webdav/config");
    const data = await res.json();
    if (!res.ok || !data.ok || !data.config) return;
    const c = data.config;
    const prov = $("webdav-provider");
    if (prov) { prov.value = c.provider || "jianguoyun"; prov._syncCustomSelect?.(); }
    const urlInp = $("webdav-url");
    if (urlInp) urlInp.value = c.url || "https://dav.jianguoyun.com/dav/";
    const dirInp = $("webdav-dir");
    if (dirInp) dirInp.value = c.dir ?? "edgenav";
    const userInp = $("webdav-username");
    if (userInp) userInp.value = c.username || "";
    const passInp = $("webdav-password");
    if (passInp) {
      passInp.value = "";
      passInp.placeholder = c.hasPassword ? "已安全保存（留空保持不变）" : "请输入坚果云应用密码";
    }
    const lastEl = $("webdav-last-backup");
    if (lastEl) {
      if (c.lastBackupAt) {
        const dt = new Date(c.lastBackupAt);
        lastEl.textContent = Number.isNaN(dt.getTime()) ? "已备份" : `上次备份 ${dt.toLocaleString("zh-CN", { hour12: false })}`;
      } else {
        lastEl.textContent = "尚未备份";
      }
    }
  } catch (_) {}
}

function getWebdavFormPayload() {
  return {
    provider: $("webdav-provider")?.value || "jianguoyun",
    url: ($("webdav-url")?.value || "").trim() || "https://dav.jianguoyun.com/dav/",
    dir: ($("webdav-dir")?.value || "").trim(),
    username: ($("webdav-username")?.value || "").trim(),
    password: $("webdav-password")?.value || "",
  };
}

function renderPendingList(items) {
  const host = $("pending-list");
  const tabBtn = $("stab-btn-pending");
  if (tabBtn) tabBtn.textContent = items.length ? `待审核 (${items.length})` : "待审核";
  if (!host) return;
  if (!items.length) {
    host.innerHTML = `<div class="block-hint">暂无待审核的访客投稿</div>`;
    return;
  }
  host.innerHTML = "";
  for (const it of items) {
    const row = document.createElement("div");
    row.className = "pending-item";
    const grpTitle = state.groups.find((g) => g.id === it.groupId)?.title || "默认分组";
    row.innerHTML =
      `<div class="pending-info">` +
      `<div class="pending-title">${escapeHtml(it.name)} <span class="tile-tag">${escapeHtml(grpTitle)}</span></div>` +
      `<div class="pending-meta mono">${escapeHtml(it.url)}${it.desc ? " · " + escapeHtml(it.desc) : ""}${it.submitter ? " · 投稿人: " + escapeHtml(it.submitter) : ""}</div>` +
      `</div>` +
      `<div class="pending-actions">` +
      `<button type="button" class="btn-primary btn-sm" data-rev-act="approve" data-rev-id="${escapeHtml(it.id)}" data-rev-gid="${escapeHtml(it.groupId || "")}">通过</button>` +
      `<button type="button" class="btn-danger btn-sm" data-rev-act="reject" data-rev-id="${escapeHtml(it.id)}">拒绝</button>` +
      `</div>`;
    host.appendChild(row);
  }
}

/* ==================== SEARCH & SHORTCUTS ==================== */
function executeSearch() {
  const kw = currentQuery.trim();
  const eng = getActiveEngine();
  if (eng.id === "local" || !eng.url) {
    if (firstMatchUrl) {
      window.open(firstMatchUrl, state.modules.openInNewTab ? "_blank" : "_self", "noopener,noreferrer");
    } else if (kw) {
      // Fallback to Google if local has no match
      window.open(`https://www.google.com/search?q=${encodeURIComponent(kw)}`, "_blank", "noopener,noreferrer");
    }
    return;
  }
  if (!kw) return;
  const targetUrl = eng.url.replace("{q}", encodeURIComponent(kw));
  window.open(targetUrl, state.modules.openInNewTab ? "_blank" : "_self", "noopener,noreferrer");
}

function toggleEditMode(force) {
  if (!authState.authenticated) {
    if (force !== false) requireAdmin();
    isEditing = false;
  } else {
    isEditing = typeof force === "boolean" ? force : !isEditing;
  }
  document.body.classList.toggle("editing", isEditing);
  const btn = $("btn-edit-mode");
  const banner = $("edit-banner");
  const lbl = $("edit-mode-label");
  if (btn) btn.classList.toggle("active", isEditing);
  if (banner) banner.hidden = !isEditing;
  if (lbl) lbl.textContent = isEditing ? "完成" : "管理";
  renderBookmarks();
}

/* ==================== EVENT WIRING ==================== */
function bindEvents() {
  // Authentic v4.0 shiran-theme-toggle binding
  const themeBtn = $("theme-toggle");
  if (themeBtn) {
    themeBtn.addEventListener("change", (e) => {
      setColorMode(e.detail, e.point || null);
    });
  }

  // Brand chip quick reset filter
  $("brand-chip")?.addEventListener("click", () => {
    activeGroupId = "ALL";
    currentQuery = "";
    const inp = $("search-input");
    if (inp) inp.value = "";
    const clr = $("search-clear");
    if (clr) clr.hidden = true;
    renderBookmarks();
  });

  // Topbar actions
  $("btn-add-item")?.addEventListener("click", () => openItemModal());
  $("btn-edit-mode")?.addEventListener("click", () => toggleEditMode());
  $("btn-view-style")?.addEventListener("click", () => {
    state.modules.cardStyle = state.modules.cardStyle === "compact" ? "card" : "compact";
    onStateMutated(`已切换为${state.modules.cardStyle === "compact" ? "紧凑图标" : "标准玻璃卡片"}视图`, { allowGuestPreview: true });
  });
  $("btn-submit-bookmark")?.addEventListener("click", () => {
    const sel = $("submit-group");
    if (sel) {
      sel.innerHTML = state.groups.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`).join("");
      sel._syncCustomSelect?.();
    }
    const errEl = $("submit-err");
    if (errEl) errEl.textContent = "";
    openModal("modal-submit");
    setTimeout(() => $("submit-url")?.focus(), 80);
  });
  $("btn-open-graph")?.addEventListener("click", () => {
    openModal("modal-graph");
    setTimeout(() => {
      if (!graphInstance) {
        graphInstance = createEdgeNavGraph({
          canvas: $("graph-canvas"),
          container: $("graph-container"),
          tooltip: $("graph-tooltip"),
          statsScope: $("graph-stats-scope"),
          statsCounts: $("graph-stats-counts"),
          btnBack: $("graph-btn-back"),
          btnUp: $("graph-btn-up"),
          btnFullscreen: $("graph-btn-fullscreen"),
          onSelectCategory: (gid) => switchGroupTab(gid || "ALL", "ALL"),
        });
      }
      graphInstance.start(state, activeGroupId);
    }, 60);
  });
  $("btn-settings")?.addEventListener("click", openSettingsModal);
  $("btn-float-settings")?.addEventListener("click", openSettingsModal);
  $("btn-toggle-actions")?.addEventListener("click", () => {
    state.modules.topbarActionsCollapsed = !state.modules.topbarActionsCollapsed;
    $("topbar-actions")?.classList.toggle("collapsed", Boolean(state.modules.topbarActionsCollapsed));
    const sw = document.querySelector('[data-mod="topbarActionsCollapsed"]');
    if (sw) sw.checked = Boolean(state.modules.topbarActionsCollapsed);
    // Avoid full DOM re-render so expanding/collapsing topbar has ZERO page flash
    onStateMutated("", { allowGuestPreview: true, render: false });
  });

  // Dock inline switcher (常用 / 最近)
  $("dock-switcher")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dock-mode]");
    if (!btn) return;
    state.modules.dockMode = btn.dataset.dockMode;
    renderDock();
    onStateMutated("", { allowGuestPreview: true, render: false });
  });

  // Sidebar navigation actions
  $("btn-sidebar-collapse")?.addEventListener("click", () => {
    state.modules.sidebarCollapsed = !state.modules.sidebarCollapsed;
    document.body.classList.toggle("sidebar-collapsed", Boolean(state.modules.sidebarCollapsed));
    onStateMutated("", { allowGuestPreview: true, render: false });
  });
  $("btn-mobile-sidebar")?.addEventListener("click", () => {
    $("side-nav")?.classList.toggle("mobile-open");
    $("side-nav-mask")?.classList.toggle("open");
  });
  $("side-nav-mask")?.addEventListener("click", closeMobileSidebar);
  $("side-brand")?.addEventListener("click", () => {
    switchGroupTab("ALL", "ALL");
    closeMobileSidebar();
  });
  $("btn-side-graph")?.addEventListener("click", () => {
    closeMobileSidebar();
    $("btn-open-graph")?.click();
  });
  $("btn-side-settings")?.addEventListener("click", () => {
    closeMobileSidebar();
    openSettingsModal();
  });
  $("btn-auth")?.addEventListener("click", () => {
    if (authState.authenticated) {
      openSettingsModal();
      document.querySelector('.seg-btn[data-stab="cloud"]')?.click();
    } else {
      openModal("modal-login");
      setTimeout(() => $("login-password")?.focus(), 80);
    }
  });

  // Collapsed drawer toggle button with smooth FLIP movement + gentle wheel-down to reveal
  const toggleBookmarksDrawer = (nextOpen) => {
    const wrap = $("drawer-reveal-wrap");
    const prevRect = wrap && !wrap.hidden ? wrap.getBoundingClientRect() : null;
    isDrawerOpened = typeof nextOpen === "boolean" ? nextOpen : !isDrawerOpened;
    renderBookmarks({ animate: isDrawerOpened });

    const bSec = $("bookmarks-section");
    if (isDrawerOpened && bSec) {
      bSec.classList.remove("revealing");
      void bSec.offsetWidth;
      bSec.classList.add("revealing");
    }
    if (wrap && prevRect && !wrap.hidden) {
      const nextRect = wrap.getBoundingClientRect();
      const dy = prevRect.top - nextRect.top;
      if (Math.abs(dy) > 2) {
        const baseTransform = getComputedStyle(wrap).transform;
        const isCenteredFixed = document.body.classList.contains("minimal-center");
        const fromT = isCenteredFixed ? `translate(-50%, ${dy}px)` : `translate3d(0, ${dy}px, 0)`;
        const toT = isCenteredFixed ? "translate(-50%, 0)" : "translate3d(0, 0, 0)";
        wrap.animate(
          [{ transform: fromT }, { transform: toT }],
          { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    }
  };

  $("btn-toggle-drawer")?.addEventListener("click", () => toggleBookmarksDrawer());
  window.addEventListener("wheel", (e) => {
    if (
      state.modules.bookmarksMode === "collapsed" &&
      !isDrawerOpened &&
      e.deltaY > 28 &&
      !document.querySelector(".modal-mask.open")
    ) {
      toggleBookmarksDrawer(true);
    }
  }, { passive: true });

  // Edit banner actions
  $("btn-banner-add")?.addEventListener("click", () => openItemModal());
  $("btn-banner-group")?.addEventListener("click", () => {
    if (!requireAdmin()) return;
    const title = (prompt("请输入新分组名称：") || "").trim();
    if (!title) return;
    state.groups.push({ id: uid("grp"), title: title.slice(0, 40), parentId: "", visible: true, items: [] });
    onStateMutated(`已新建分组「${title}」`);
  });
  $("btn-banner-done")?.addEventListener("click", () => toggleEditMode(false));

  // Search box
  const sInput = $("search-input");
  const sClear = $("search-clear");
  const sEngine = $("search-engine-select");
  sInput?.addEventListener("input", () => {
    currentQuery = sInput.value;
    if (sClear) sClear.hidden = !currentQuery;
    renderBookmarks();
  });
  sInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      executeSearch();
    } else if (e.key === "Escape") {
      currentQuery = "";
      sInput.value = "";
      if (sClear) sClear.hidden = true;
      renderBookmarks();
      sInput.blur();
    }
  });
  sClear?.addEventListener("click", () => {
    currentQuery = "";
    if (sInput) { sInput.value = ""; sInput.focus(); }
    sClear.hidden = true;
    renderBookmarks();
  });
  $("search-go")?.addEventListener("click", executeSearch);
  sEngine?.addEventListener("change", () => {
    state.modules.defaultSearchEngine = sEngine.value;
    updateSearchPlaceholder();
    saveLocalCache();
  });

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const openSelects = document.querySelectorAll(".cselect.open");
      if (openSelects.length) {
        openSelects.forEach((w) => w.classList.remove("open"));
        return;
      }
      const openMasks = [...document.querySelectorAll(".modal-mask.open")];
      if (openMasks.length) {
        closeModal(openMasks[openMasks.length - 1]);
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      sInput?.focus();
      sInput?.select();
      return;
    }
    if (e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      openSettingsModal();
      return;
    }
    const tag = (document.activeElement || {}).tagName;
    if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && !document.querySelector(".modal-mask.open")) {
      e.preventDefault();
      sInput?.focus();
    }
  });

  // Bookmark add/edit form
  ["item-url", "item-name", "item-icon"].forEach((id) => {
    $(id)?.addEventListener("input", updateItemPreview);
  });
  $("btn-item-icon-reset")?.addEventListener("click", () => {
    const inp = $("item-icon");
    if (inp) inp.value = "";
    updateItemPreview();
    toast("已重置为站点默认 Logo");
  });

  $("form-item")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!requireAdmin()) return;
    let url = ($("item-url").value || "").trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      url = new URL(url).href;
    } catch (_) {
      toast("网址格式不正确", "err");
      return;
    }
    const itemId = $("item-id").value;
    const origGroupId = $("item-orig-group").value;
    const targetGroupId = $("item-group").value;
    const targetGroup = state.groups.find((g) => g.id === targetGroupId) || state.groups[0];
    const nextItem = {
      id: itemId || uid("it"),
      name: ($("item-name").value || "").trim() || hostOf(url),
      url,
      icon: ($("item-icon").value || "").trim(),
      desc: ($("item-desc").value || "").trim(),
      tag: ($("item-tag").value || "").trim(),
      repo: ($("item-repo").value || "").trim(),
      pinned: Boolean($("item-pinned").checked),
    };

    if (itemId) {
      const origG = state.groups.find((g) => g.id === origGroupId);
      if (origG && origG.id === targetGroup.id) {
        const idx = origG.items.findIndex((x) => x.id === itemId);
        if (idx >= 0) origG.items[idx] = nextItem;
        else origG.items.push(nextItem);
      } else {
        if (origG) origG.items = origG.items.filter((x) => x.id !== itemId);
        targetGroup.items.push(nextItem);
      }
      closeModal("modal-item");
      onStateMutated(`已更新「${nextItem.name}」`);
    } else {
      targetGroup.items.push(nextItem);
      closeModal("modal-item");
      onStateMutated(`已添加「${nextItem.name}」`);
    }
  });

  $("btn-item-delete")?.addEventListener("click", () => {
    if (!requireAdmin()) return;
    const itemId = $("item-id").value;
    const origGroupId = $("item-orig-group").value;
    const g = state.groups.find((x) => x.id === origGroupId);
    if (g && itemId) {
      g.items = g.items.filter((x) => x.id !== itemId);
      closeModal("modal-item");
      onStateMutated("已删除书签");
    }
  });

  // Settings navigation tabs (spring slider)
  const sNav = $("settings-nav");
  const sSlider = $("settings-nav-slider");
  sNav?.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    sNav.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const targetPane = btn.dataset.stab;
    document.querySelectorAll(".stab-pane").forEach((p) => {
      p.classList.toggle("active", p.dataset.pane === targetPane);
    });
    syncHorizontalSlider(sNav, sSlider, ".seg-btn.active");
    if (targetPane === "pending") loadPendingSubmissions();
    if (targetPane === "data" && authState.authenticated) loadWebdavConfig();
  });

  // Settings: Layout mode (topbar / sidebar)
  $("seg-layout-mode")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    state.modules.layoutMode = btn.dataset.val;
    document.querySelectorAll("#seg-layout-mode button").forEach((b) => b.classList.toggle("active", b === btn));
    onStateMutated(state.modules.layoutMode === "sidebar" ? "已切换为侧边栏导航工作台" : "已切换为居中极简主页", { allowGuestPreview: true });
  });

  // Settings: Module range sliders (heroOffsetY, clockScale, searchGap, dockGap — live 60fps preview)
  const modUnits = { heroOffsetY: "px", clockScale: "%", searchGap: "px", dockGap: "px" };
  document.querySelectorAll("[data-mod-range]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const key = inp.dataset.modRange;
      const val = Number(inp.value);
      state.modules[key] = val;
      const lbl = $(`val-${key}`);
      if (lbl) lbl.textContent = `${val}${modUnits[key] || ""}`;
      applyAppearanceAndBrand();
      saveLocalCache();
    });
    inp.addEventListener("change", () => onStateMutated("", { allowGuestPreview: true, render: false }));
  });

  $("set-hero-order")?.addEventListener("change", (e) => {
    state.modules.heroOrder = e.target.value;
    applyAppearanceAndBrand();
    onStateMutated("", { allowGuestPreview: true, render: false });
  });
  $("set-dock-mode")?.addEventListener("change", (e) => {
    state.modules.dockMode = e.target.value;
    onStateMutated("", { allowGuestPreview: true });
  });
  $("set-date-format")?.addEventListener("change", (e) => {
    state.modules.dateFormat = e.target.value;
    onStateMutated("", { allowGuestPreview: true });
  });
  $("set-custom-greeting")?.addEventListener("input", (e) => {
    state.modules.customGreeting = e.target.value;
    updateClock();
  });
  $("set-custom-greeting")?.addEventListener("change", () => onStateMutated("", { allowGuestPreview: true }));
  $("set-custom-footer")?.addEventListener("input", (e) => {
    state.modules.customFooter = e.target.value;
    applyAppearanceAndBrand();
  });
  $("set-custom-footer")?.addEventListener("change", () => onStateMutated("", { allowGuestPreview: true }));

  // Settings: Bookmarks display mode (expanded / collapsed / hidden)
  $("seg-bookmarks-mode")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    state.modules.bookmarksMode = btn.dataset.val;
    isDrawerOpened = false;
    document.querySelectorAll("#seg-bookmarks-mode button").forEach((b) => b.classList.toggle("active", b === btn));
    onStateMutated("", { allowGuestPreview: true });
  });

  // Settings: Module boolean toggles
  document.querySelectorAll("[data-mod]").forEach((inp) => {
    inp.addEventListener("change", () => {
      state.modules[inp.dataset.mod] = inp.checked;
      onStateMutated("", { allowGuestPreview: inp.dataset.mod !== "allowPublicSubmission" });
    });
  });

  $("set-card-style")?.addEventListener("change", (e) => {
    state.modules.cardStyle = e.target.value;
    onStateMutated("", { allowGuestPreview: true });
  });
  $("set-grid-density")?.addEventListener("change", (e) => {
    state.modules.gridDensity = e.target.value;
    onStateMutated("", { allowGuestPreview: true });
  });
  $("set-card-animation")?.addEventListener("change", (e) => {
    state.modules.cardAnimation = e.target.value;
    onStateMutated("", { allowGuestPreview: true });
  });

  // Settings: Structural skin picker
  $("skin-grid")?.addEventListener("click", (e) => {
    const card = e.target.closest("[data-skin-pick]");
    if (!card) return;
    state.appearance.skin = card.dataset.skinPick;
    document.querySelectorAll(".skin-card").forEach((c) => c.classList.toggle("active", c === card));
    onStateMutated("", { allowGuestPreview: true });
  });

  // Settings: Wallpaper preset picker
  $("wallpaper-grid")?.addEventListener("click", (e) => {
    const card = e.target.closest("[data-wp-pick]");
    if (!card) return;
    state.appearance.wallpaperPreset = card.dataset.wpPick;
    state.appearance.customWallpaperUrl = "";
    const inp = $("set-custom-wp");
    if (inp) inp.value = "";
    document.querySelectorAll(".wp-card").forEach((c) => c.classList.toggle("active", c === card));
    onStateMutated("", { allowGuestPreview: true });
  });

  $("set-custom-wp")?.addEventListener("change", (e) => {
    state.appearance.customWallpaperUrl = e.target.value.trim();
    document.querySelectorAll(".wp-card").forEach((c) => c.classList.remove("active"));
    onStateMutated("", { allowGuestPreview: true });
  });
  $("btn-clear-wp")?.addEventListener("click", () => {
    state.appearance.customWallpaperUrl = "";
    const inp = $("set-custom-wp");
    if (inp) inp.value = "";
    hydrateSettingsControls();
    onStateMutated("", { allowGuestPreview: true });
  });

  // Settings: LiquidGlass range sliders (live 60fps preview)
  const units = { glassBlur: "px", glassSat: "%", cardOpacity: "%", cardRadius: "px", wallpaperBlur: "px", wallpaperDim: "%" };
  document.querySelectorAll("[data-range]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const key = inp.dataset.range;
      const val = Number(inp.value);
      state.appearance[key] = val;
      const lbl = $(`val-${key}`);
      if (lbl) lbl.textContent = `${val}${units[key] || ""}`;
      applyAppearanceAndBrand();
      saveLocalCache();
    });
    inp.addEventListener("change", () => onStateMutated("", { allowGuestPreview: true, render: false }));
  });

  // Settings: Brand controls
  $("set-brand-name")?.addEventListener("input", (e) => {
    state.brand.name = e.target.value;
    applyAppearanceAndBrand();
  });
  $("set-brand-name")?.addEventListener("change", () => onStateMutated());
  $("set-brand-sub")?.addEventListener("input", (e) => {
    state.brand.subtitle = e.target.value;
    applyAppearanceAndBrand();
  });
  $("set-brand-sub")?.addEventListener("change", () => onStateMutated());
  $("set-logo-type")?.addEventListener("change", (e) => {
    state.brand.logoType = e.target.value;
    const fl = $("field-logo-url");
    if (fl) fl.hidden = state.brand.logoType !== "image";
    onStateMutated();
  });
  $("set-logo-text")?.addEventListener("input", (e) => {
    state.brand.logoText = e.target.value;
    applyAppearanceAndBrand();
  });
  $("set-logo-text")?.addEventListener("change", () => onStateMutated());
  $("set-brand-accent")?.addEventListener("input", (e) => {
    state.brand.accent = e.target.value;
    applyAppearanceAndBrand();
  });
  $("set-brand-accent")?.addEventListener("change", () => onStateMutated());
  $("set-logo-url")?.addEventListener("change", (e) => {
    state.brand.logoUrl = e.target.value.trim();
    onStateMutated();
  });

  // Settings: Add Group button
  $("btn-settings-add-group")?.addEventListener("click", () => {
    if (!requireAdmin()) return;
    const title = (prompt("请输入新分组名称：") || "").trim();
    if (!title) return;
    state.groups.push({ id: uid("grp"), title: title.slice(0, 40), parentId: "", visible: true, items: [] });
    renderGroupManageList();
    onStateMutated(`已新建分组「${title}」`);
  });

  // Settings: Cloud sync buttons
  $("btn-settings-save")?.addEventListener("click", () => pushStateToCloud());
  $("btn-force-push")?.addEventListener("click", () => pushStateToCloud());
  $("btn-force-pull")?.addEventListener("click", async () => {
    await pullStateFromCloud({ fresh: true });
    hydrateSettingsControls();
    toast("已从云端拉取最新配置", "ok");
  });
  $("btn-check-meta")?.addEventListener("click", async () => {
    if (!authState.authenticated) {
      openModal("modal-login");
      return;
    }
    const out = $("db-meta-output");
    if (out) { out.hidden = false; out.textContent = "查询中…"; }
    try {
      const res = await fetch("/api/db/meta");
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const m = data.meta || {};
      const kb = ((Number(m.size_bytes || 0)) / 1024).toFixed(1);
      out.textContent =
        `库 ID: ${data.dbId} | 表数量: ${m.table_count ?? (m.tables?.length || 1)} | 容量: ${kb} KB\n` +
        `数据表: ${(m.tables || []).map((t) => `${t.name}(${t.row_count}行)`).join(", ") || "nav_store"}`;
    } catch (err) {
      if (out) out.textContent = `查询失败: ${err.message}`;
    }
  });

  // Auth modals & forms
  $("btn-settings-login")?.addEventListener("click", () => {
    openModal("modal-login");
    setTimeout(() => $("login-password")?.focus(), 80);
  });

  $("form-login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("login-err");
    if (errEl) errEl.textContent = "";
    const username = ($("login-username")?.value || "").trim();
    const password = $("login-password")?.value || "";
    const remember = $("login-remember") ? Boolean($("login-remember").checked) : true;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, remember }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (errEl) errEl.textContent = data.error || "登录失败";
        return;
      }
      authState.authenticated = true;
      authState.username = data.username || username;
      authState.sessionDays = Number(data.sessionDays || 30);
      $("login-password").value = "";
      closeModal("modal-login");
      renderAuthUI();
      toast(`欢迎回来，${authState.username}`, "ok");
      if (hasUnsavedCloudChanges) {
        await pushStateToCloud();
      }
    } catch (err) {
      if (errEl) errEl.textContent = `网络错误: ${err.message}`;
    }
  });

  $("btn-settings-logout")?.addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    authState.authenticated = false;
    authState.username = null;
    renderAuthUI();
    toast("已退出登录");
  });

  $("btn-revoke-others")?.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/auth/revoke-others", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "操作失败");
      toast("已注销所有其他设备会话，本机保持登录", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  });

  $("form-password")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("sec-err");
    if (errEl) errEl.textContent = "";
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: $("sec-username").value.trim(),
          sessionDays: Number($("sec-days").value || 30),
          currentPassword: $("sec-cur-pass").value,
          newPassword: $("sec-new-pass").value,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (errEl) errEl.textContent = data.error || "更新失败";
        return;
      }
      authState.username = data.username;
      authState.sessionDays = data.sessionDays;
      $("sec-cur-pass").value = "";
      $("sec-new-pass").value = "";
      renderAuthUI();
      toast("账号安全策略已更新，其他设备已自动下线", "ok");
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });

  // Data export/import
  $("btn-export-json")?.addEventListener("click", exportJsonBackup);
  $("btn-export-csv")?.addEventListener("click", exportCsvBookmarks);
  $("input-import-file")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) importBookmarkFile(f);
    e.target.value = "";
  });
  $("btn-reset-defaults")?.addEventListener("click", () => {
    if (!requireAdmin()) return;
    if (!confirm("确定恢复默认液态玻璃外观与基线书签？")) return;
    state = createClientDefaultState();
    hydrateSettingsControls();
    onStateMutated("已恢复默认配置");
  });

  // Guest bookmark submission
  $("form-submit")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("submit-err");
    if (errEl) errEl.textContent = "";
    const url = ($("submit-url")?.value || "").trim();
    const name = ($("submit-name")?.value || "").trim();
    const groupId = $("submit-group")?.value || "";
    const desc = ($("submit-desc")?.value || "").trim();
    const submitter = ($("submit-by")?.value || "").trim();
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, name, groupId, desc, submitter }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (errEl) errEl.textContent = data.error || "投稿失败";
        return;
      }
      $("form-submit").reset();
      closeModal("modal-submit");
      toast("投稿成功，等待管理员审核", "ok");
    } catch (err) {
      if (errEl) errEl.textContent = `网络错误: ${err.message}`;
    }
  });

  // Admin pending submissions review
  $("btn-refresh-pending")?.addEventListener("click", loadPendingSubmissions);
  $("pending-list")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-rev-act]");
    if (!btn || !requireAdmin()) return;
    const action = btn.dataset.revAct;
    const id = btn.dataset.revId;
    const groupId = btn.dataset.revGid || "";
    try {
      const res = await fetch("/api/submissions/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, groupId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "处理失败");
      renderPendingList(data.items || []);
      if (action === "approve" && data.state) {
        state = mergeWithDefaults(data.state);
        if (data.rev) currentRev = Number(data.rev);
        saveLocalCache();
        renderAll();
        toast("已审核通过并同步至云端", "ok");
      } else {
        toast("已拒绝并移除该投稿");
      }
    } catch (err) {
      toast(err.message, "err");
    }
  });

  // WebDAV backup & restore (default Jianguoyun)
  $("webdav-provider")?.addEventListener("change", (e) => {
    const urlInp = $("webdav-url");
    if (e.target.value === "jianguoyun" && urlInp) {
      urlInp.value = "https://dav.jianguoyun.com/dav/";
    }
  });
  $("btn-webdav-save")?.addEventListener("click", async () => {
    if (!requireAdmin()) return;
    const msgEl = $("webdav-msg");
    if (msgEl) msgEl.textContent = "";
    try {
      const res = await fetch("/api/webdav/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(getWebdavFormPayload()),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "保存失败");
      await loadWebdavConfig();
      toast("WebDAV 配置已保存", "ok");
    } catch (err) {
      if (msgEl) msgEl.textContent = err.message;
    }
  });
  $("btn-webdav-test")?.addEventListener("click", async () => {
    if (!requireAdmin()) return;
    const msgEl = $("webdav-msg");
    if (msgEl) msgEl.textContent = "正在测试连接…";
    try {
      const res = await fetch("/api/webdav/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(getWebdavFormPayload()),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "连接失败");
      if (msgEl) msgEl.textContent = "";
      toast("WebDAV 连接测试通过", "ok");
    } catch (err) {
      if (msgEl) msgEl.textContent = err.message;
    }
  });
  $("btn-webdav-backup")?.addEventListener("click", async () => {
    if (!requireAdmin()) return;
    const msgEl = $("webdav-msg");
    if (msgEl) msgEl.textContent = "正在上传备份…";
    try {
      const res = await fetch("/api/webdav/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(getWebdavFormPayload()),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "备份失败");
      if (msgEl) msgEl.textContent = "";
      await loadWebdavConfig();
      toast(`已备份至 WebDAV：${data.fileName}`, "ok");
    } catch (err) {
      if (msgEl) msgEl.textContent = err.message;
    }
  });
  $("btn-webdav-list")?.addEventListener("click", async () => {
    if (!requireAdmin()) return;
    const listEl = $("webdav-file-list");
    const msgEl = $("webdav-msg");
    if (msgEl) msgEl.textContent = "";
    if (listEl) listEl.innerHTML = `<div class="block-hint">正在读取 WebDAV 备份列表…</div>`;
    try {
      const res = await fetch("/api/webdav/list");
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "读取失败");
      const files = data.files || [];
      if (!files.length) {
        if (listEl) listEl.innerHTML = `<div class="block-hint">WebDAV 目录中暂无 .json 备份文件</div>`;
        return;
      }
      if (listEl) {
        listEl.innerHTML = files
          .slice(0, 15)
          .map(
            (f) =>
              `<div class="public-lib-card">` +
              `<div class="public-lib-info">` +
              `<div class="public-lib-name mono">${escapeHtml(f.name)}</div>` +
              `<div class="public-lib-desc">${f.size ? `${(f.size / 1024).toFixed(1)} KB` : ""}${f.lastModified ? ` · ${escapeHtml(f.lastModified)}` : ""}</div>` +
              `</div>` +
              `<button type="button" class="btn-soft btn-sm" data-wd-restore="${escapeHtml(f.name)}">还原此备份</button>` +
              `</div>`
          )
          .join("");
      }
    } catch (err) {
      if (listEl) listEl.innerHTML = "";
      if (msgEl) msgEl.textContent = err.message;
    }
  });
  $("webdav-file-list")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-wd-restore]");
    if (!btn || !requireAdmin()) return;
    const fileName = btn.dataset.wdRestore;
    if (!confirm(`确定从 WebDAV 备份「${fileName}」还原配置与书签？当前配置将被覆盖。`)) return;
    btn.disabled = true;
    btn.textContent = "还原中…";
    try {
      const res = await fetch("/api/webdav/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "还原失败");
      state = mergeWithDefaults(data.state);
      currentRev = data.updatedAt || new Date().toISOString();
      saveLocalCache();
      renderAll();
      hydrateSettingsControls();
      toast(`已从「${fileName}」还原成功`, "ok");
    } catch (err) {
      toast(err.message, "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "还原此备份";
    }
  });

  // Public bookmark library one-click import
  $("btn-load-public-libs")?.addEventListener("click", loadPublicBookmarkLibraries);
  $("public-lib-list")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-lib-file]");
    if (!btn || !requireAdmin()) return;
    const file = btn.dataset.libFile;
    const libName = btn.dataset.libName || "公共书签库";
    btn.disabled = true;
    btn.textContent = "加载中…";
    try {
      const data = await fetchPublicBookmarkJson(file);
      const rawItems = Array.isArray(data) ? data : Array.isArray(data.sites) ? data.sites : Array.isArray(data.bookmarks) ? data.bookmarks : [];
      const mapped = rawItems.map((it) => ({
        name: String(it.name || it.title || hostOf(it.url) || "书签").slice(0, 60),
        url: String(it.url || ""),
        desc: String(it.desc || it.description || "").slice(0, 120),
        tag: libName.slice(0, 16),
        folder: String(it.category || it.catalog || libName).slice(0, 40),
      }));
      openImportPreviewModal(mapped, libName);
    } catch (err) {
      toast(err.message, "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "预览导入";
    }
  });

  // Import preview modal interactions
  $("import-preview-list")?.addEventListener("change", (e) => {
    const cb = e.target.closest("[data-imp-idx]");
    if (!cb) return;
    const idx = Number(cb.dataset.impIdx);
    if (pendingImportItems[idx]) pendingImportItems[idx].checked = cb.checked;
    updateImportSelectedCount();
  });
  $("btn-import-select-all")?.addEventListener("click", () => {
    pendingImportItems.forEach((x) => { x.checked = true; });
    document.querySelectorAll("[data-imp-idx]").forEach((cb) => { cb.checked = true; });
    updateImportSelectedCount();
  });
  $("btn-import-select-none")?.addEventListener("click", () => {
    pendingImportItems.forEach((x) => { x.checked = false; });
    document.querySelectorAll("[data-imp-idx]").forEach((cb) => { cb.checked = false; });
    updateImportSelectedCount();
  });
  $("btn-import-confirm")?.addEventListener("click", () => {
    if (!requireAdmin()) return;
    const selected = pendingImportItems.filter((x) => x.checked);
    if (!selected.length) {
      toast("请至少勾选 1 条书签", "err");
      return;
    }
    const targetVal = $("import-target-group")?.value || "__BY_FOLDER__";
    if (targetVal === "__BY_FOLDER__") {
      const folderMap = new Map();
      for (const it of selected) {
        const fname = it.folder || "导入书签";
        let grp = state.groups.find((g) => g.title === fname) || folderMap.get(fname);
        if (!grp) {
          grp = { id: uid("grp"), title: fname, parentId: "", visible: true, items: [] };
          state.groups.push(grp);
          folderMap.set(fname, grp);
        }
        grp.items.push({
          id: uid("it"),
          name: it.name,
          url: it.url,
          icon: "",
          desc: it.desc || "",
          tag: it.tag || "导入",
          repo: "",
          pinned: false,
        });
      }
    } else {
      const grp = state.groups.find((g) => g.id === targetVal) || state.groups[0];
      for (const it of selected) {
        grp.items.push({
          id: uid("it"),
          name: it.name,
          url: it.url,
          icon: "",
          desc: it.desc || "",
          tag: it.tag || "导入",
          repo: "",
          pinned: false,
        });
      }
    }
    closeModal("modal-import-preview");
    hydrateSettingsControls();
    onStateMutated(`成功导入 ${selected.length} 条书签`);
  });

  // Relationship graph toolbar
  $("graph-btn-up")?.addEventListener("click", () => graphInstance?.goUp());
  $("graph-btn-back")?.addEventListener("click", () => graphInstance?.resetFilter());
  $("graph-btn-zoom-in")?.addEventListener("click", () => graphInstance?.zoomBy(1.2));
  $("graph-btn-zoom-out")?.addEventListener("click", () => graphInstance?.zoomBy(0.84));
  $("graph-btn-fit")?.addEventListener("click", () => graphInstance?.fitView());
  $("graph-btn-fullscreen")?.addEventListener("click", () => graphInstance?.toggleFullscreen());

  // Resize slider sync
  window.addEventListener("resize", () => {
    closeContextMenu();
    syncHorizontalSlider($("group-tabs-rail"), $("group-tab-slider"), ".gtab-btn.active", true);
    if ($("modal-settings")?.classList.contains("open")) {
      syncHorizontalSlider($("settings-nav"), $("settings-nav-slider"), ".seg-btn.active", true);
    }
  });
}

/* ==================== LIVE PRESS-AND-HOLD FLIP DRAG-AND-DROP ==================== */
function findItemRef(groupId, itemId) {
  const g = state.groups.find((x) => x.id === groupId);
  const it = g?.items?.find((x) => x.id === itemId);
  return g && it ? { group: g, item: it } : null;
}

function captureTileRects(grids) {
  const map = new Map();
  for (const grid of grids) {
    if (!grid) continue;
    grid.querySelectorAll(".nav-tile").forEach((el) => {
      if (!el.classList.contains("drag-placeholder")) {
        map.set(el, el.getBoundingClientRect());
      }
    });
  }
  return map;
}

function playFlipTransitions(beforeMap) {
  for (const [el, prev] of beforeMap.entries()) {
    if (!el.isConnected) continue;
    const next = el.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    el.dataset.flipping = "1";
    el.style.transition = "none";
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    void el.offsetWidth;
    el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "translate3d(0, 0, 0)";
    const clear = () => {
      delete el.dataset.flipping;
      el.style.transition = "";
      el.style.transform = "";
    };
    el.addEventListener("transitionend", clear, { once: true });
    setTimeout(clear, 240);
  }
}

function syncStateFromDomOrder() {
  const host = $("groups-host");
  if (!host) return false;
  const itemPool = new Map();
  for (const g of state.groups) {
    for (const it of g.items || []) itemPool.set(it.id, it);
  }

  let changed = false;
  const grids = [...host.querySelectorAll(".tile-grid")];
  for (const grid of grids) {
    const gid = grid.dataset.groupId;
    const g = state.groups.find((x) => x.id === gid);
    if (!g) continue;
    const domIds = [...grid.querySelectorAll(".nav-tile")].map((el) => el.dataset.itemId);
    const prevIds = (g.items || []).map((x) => x.id);
    if (domIds.length !== prevIds.length || domIds.some((id, idx) => id !== prevIds[idx])) {
      changed = true;
    }
    // Preserve items filtered out by search if any, otherwise apply exact DOM order
    if (!currentQuery.trim()) {
      g.items = domIds.map((id) => itemPool.get(id)).filter(Boolean);
    }
    // Update visible badge count immediately
    const badge = grid.closest(".group-block")?.querySelector(".group-badge");
    if (badge) badge.textContent = String(domIds.length);
  }
  return changed;
}

function initLiveCardDrag() {
  const host = $("groups-host");
  if (!host) return;
  host.addEventListener("dragstart", (e) => e.preventDefault());

  let pending = null;
  let active = null;
  let holdTimer = null;
  let autoScrollRaf = 0;
  let lastPointerY = 0;

  function clearPending() {
    clearTimeout(holdTimer);
    holdTimer = null;
    pending = null;
  }

  function startDrag(p, curX, curY) {
    if (!authState.authenticated) {
      clearPending();
      suppressNextClickUntil = Date.now() + 350;
      requireAdmin("请先登录管理员账号再拖动书签排序");
      return;
    }
    if (currentQuery.trim()) {
      clearPending();
      toast("搜索过滤时暂不支持拖动排序，请先清空搜索框");
      return;
    }
    closeContextMenu();
    const tile = p.tile;
    const rect = tile.getBoundingClientRect();
    const ghost = tile.cloneNode(true);
    ghost.classList.add("nav-tile-ghost");
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.transform = `translate3d(${curX - p.startX}px, ${curY - p.startY}px, 0) scale(1.04)`;
    document.body.appendChild(ghost);

    tile.classList.add("drag-placeholder");
    document.body.classList.add("is-dragging-tile");

    active = {
      pointerId: p.pointerId,
      tile,
      ghost,
      startX: p.startX,
      startY: p.startY,
      originRect: rect,
      moved: false,
    };
    lastPointerY = curY;
    clearPending();

    const stepAutoScroll = () => {
      if (!active) return;
      const edge = 64;
      if (lastPointerY < edge) window.scrollBy(0, -10);
      else if (lastPointerY > window.innerHeight - edge) window.scrollBy(0, 10);
      autoScrollRaf = requestAnimationFrame(stepAutoScroll);
    };
    autoScrollRaf = requestAnimationFrame(stepAutoScroll);
  }

  function performLiveSwap(clientX, clientY) {
    if (!active) return;
    const els = document.elementsFromPoint(clientX, clientY);
    const targetTile = els.find(
      (el) =>
        el.classList?.contains("nav-tile") &&
        el !== active.tile &&
        !el.classList.contains("nav-tile-ghost") &&
        el.dataset.flipping !== "1"
    );
    const targetGrid = targetTile?.closest(".tile-grid") || els.find((el) => el.classList?.contains("tile-grid"));
    if (!targetGrid) return;

    const srcGrid = active.tile.closest(".tile-grid");
    if (targetTile) {
      const targetRect = targetTile.getBoundingClientRect();
      const children = [...targetGrid.children];
      const srcIdx = children.indexOf(active.tile);
      const tgtIdx = children.indexOf(targetTile);
      const sameGrid = srcGrid === targetGrid;

      let insertBeforeNode = null;
      if (sameGrid) {
        if (srcIdx < tgtIdx) {
          insertBeforeNode = targetTile.nextElementSibling;
        } else {
          insertBeforeNode = targetTile;
        }
      } else {
        const afterHalf = clientX > targetRect.left + targetRect.width / 2;
        insertBeforeNode = afterHalf ? targetTile.nextElementSibling : targetTile;
      }

      if (insertBeforeNode === active.tile || active.tile.nextElementSibling === insertBeforeNode) return;
      const before = captureTileRects(sameGrid ? [targetGrid] : [srcGrid, targetGrid]);
      targetGrid.insertBefore(active.tile, insertBeforeNode);
      active.tile.dataset.groupId = targetGrid.dataset.groupId;
      active.moved = true;
      playFlipTransitions(before);
    } else if (srcGrid !== targetGrid) {
      // Cross-group drop onto empty space inside another group grid
      const before = captureTileRects([srcGrid, targetGrid]);
      targetGrid.appendChild(active.tile);
      active.tile.dataset.groupId = targetGrid.dataset.groupId;
      active.moved = true;
      playFlipTransitions(before);
    }
  }

  function finishDrag(cancelled = false) {
    if (!active) return;
    cancelAnimationFrame(autoScrollRaf);
    const { tile, ghost, originRect, moved } = active;
    active = null;
    suppressNextClickUntil = Date.now() + 360;
    document.body.classList.remove("is-dragging-tile");

    const finalRect = tile.getBoundingClientRect();
    ghost.classList.add("dropping");
    ghost.style.transform = `translate3d(${finalRect.left - originRect.left}px, ${finalRect.top - originRect.top}px, 0) scale(1)`;
    ghost.style.opacity = "0.85";

    setTimeout(() => {
      ghost.remove();
      tile.classList.remove("drag-placeholder");
      if (!cancelled && moved) {
        const changed = syncStateFromDomOrder();
        if (changed) {
          onStateMutated("书签位置已更新");
        }
      }
    }, 185);
  }

  host.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (e.target.closest(".tile-repo-btn, .tile-edit-tools, button")) return;
    const tile = e.target.closest(".nav-tile");
    if (!tile) return;

    pending = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      tile,
      startX: e.clientX,
      startY: e.clientY,
    };

    const holdDelay = e.pointerType === "touch" ? 260 : 180;
    holdTimer = setTimeout(() => {
      if (pending) startDrag(pending, pending.startX, pending.startY);
    }, holdDelay);
  });

  window.addEventListener("pointermove", (e) => {
    if (pending && e.pointerId === pending.pointerId) {
      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
      if (pending.pointerType === "touch") {
        // Cancel hold if finger scrolls before hold threshold
        if (dist > 10) clearPending();
      } else if (dist > 7) {
        startDrag(pending, e.clientX, e.clientY);
      }
    }
    if (!active || e.pointerId !== active.pointerId) return;
    e.preventDefault();
    lastPointerY = e.clientY;
    active.ghost.style.transform = `translate3d(${e.clientX - active.startX}px, ${e.clientY - active.startY}px, 0) scale(1.04)`;
    performLiveSwap(e.clientX, e.clientY);
  }, { passive: false });

  window.addEventListener("pointerup", (e) => {
    if (pending && e.pointerId === pending.pointerId) clearPending();
    if (active && e.pointerId === active.pointerId) finishDrag(false);
  });

  window.addEventListener("pointercancel", (e) => {
    if (pending && e.pointerId === pending.pointerId) clearPending();
    if (active && e.pointerId === active.pointerId) finishDrag(true);
  });
}

/* ==================== CONTEXT-AWARE LIQUIDGLASS RIGHT-CLICK MENU ==================== */
const CTX_ICONS = {
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  repo: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1-.02-1.96-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  graph: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
};

let ctxOpenedAt = 0;
function closeContextMenu() {
  const menu = $("ctx-menu");
  if (menu) menu.hidden = true;
}

function copyText(str, okMsg = "已复制到剪贴板") {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(str).then(() => toast(okMsg, "ok")).catch(() => toast("复制失败", "err"));
  } else {
    toast("当前环境不支持剪贴板 API", "err");
  }
}

function showContextMenu(x, y, title, entries) {
  const menu = $("ctx-menu");
  if (!menu) return;
  menu.innerHTML = "";
  if (title) {
    const hd = document.createElement("div");
    hd.className = "ctx-header";
    hd.textContent = title;
    menu.appendChild(hd);
  }
  for (const entry of entries) {
    if (entry === "sep") {
      const sep = document.createElement("div");
      sep.className = "ctx-sep";
      menu.appendChild(sep);
      continue;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ctx-item${entry.danger ? " danger" : ""}${entry.muted ? " muted" : ""}`;
    btn.innerHTML = `<span class="ctx-ico">${CTX_ICONS[entry.icon] || ""}</span><span>${escapeHtml(entry.label)}</span>`;
    btn.addEventListener("click", () => {
      closeContextMenu();
      entry.action?.();
    });
    menu.appendChild(btn);
  }

  menu.hidden = false;
  ctxOpenedAt = Date.now();
  menu.style.left = "0px";
  menu.style.top = "0px";
  const r = menu.getBoundingClientRect();
  const pad = 8;
  const left = Math.max(pad, Math.min(x, window.innerWidth - r.width - pad));
  const top = Math.max(pad, Math.min(y, window.innerHeight - r.height - pad));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.transformOrigin = `${x > left + r.width / 2 ? "right" : "left"} ${y > top + r.height / 2 ? "bottom" : "top"}`;
}

function initContextMenu() {
  document.addEventListener("contextmenu", (e) => {
    // Allow native menu in text inputs, textareas, and inside open modals
    if (e.target.closest("input, textarea, [contenteditable='true'], .modal-mask.open")) return;
    e.preventDefault();

    const cx = e.clientX;
    const cy = e.clientY;
    lastTriggerPos = { x: cx, y: cy };

    // 0. Brand chip (.brand-chip)
    if (e.target.closest("#brand-chip")) {
      const items = [
        {
          label: "修改站点名称 / 副标题 / Logo",
          icon: "edit",
          action: () => {
            openSettingsModal();
            document.querySelector('.seg-btn[data-stab="brand"]')?.click();
          },
        },
        {
          label: "隐藏左上角品牌胶囊",
          icon: "eye",
          action: () => {
            state.modules.showBrandChip = false;
            onStateMutated("已隐藏左上角品牌胶囊（可在设置中恢复）", { allowGuestPreview: true });
          },
        },
        {
          label: state.modules.layoutMode === "sidebar" ? "切换为经典居中主页" : "切换为侧边栏导航布局",
          icon: "grid",
          action: () => {
            state.modules.layoutMode = state.modules.layoutMode === "sidebar" ? "topbar" : "sidebar";
            onStateMutated("", { allowGuestPreview: true });
          },
        },
      ];
      showContextMenu(cx, cy, state.brand?.name || "站点品牌", items);
      return;
    }

    // 1. Bookmark tile (.nav-tile)
    const tile = e.target.closest(".nav-tile");
    if (tile) {
      const ref = findItemRef(tile.dataset.groupId, tile.dataset.itemId);
      if (!ref) return;
      const { group: g, item: it } = ref;
      const items = [
        { label: "新标签页打开", icon: "open", action: () => window.open(it.url, "_blank", "noopener,noreferrer") },
        { label: "复制书签网址", icon: "copy", action: () => copyText(it.url, `已复制 ${hostOf(it.url) || it.url}`) },
      ];
      if (it.repo && /^https?:\/\//i.test(it.repo)) {
        items.push({ label: "打开代码仓库", icon: "repo", action: () => window.open(it.repo, "_blank", "noopener,noreferrer") });
      }
      items.push("sep");
      if (authState.authenticated) {
        items.push(
          {
            label: it.pinned ? "取消钉选高频 Dock" : "钉选到高频 Dock",
            icon: "pin",
            action: () => {
              it.pinned = !it.pinned;
              onStateMutated(it.pinned ? `已钉选「${it.name}」到高频 Dock` : `已取消钉选「${it.name}」`);
            },
          },
          { label: "编辑书签 / 自定义图标", icon: "edit", action: () => openItemModal(g.id, it) },
          {
            label: "删除书签",
            icon: "del",
            danger: true,
            action: () => {
              if (!confirm(`确定删除书签「${it.name}」？`)) return;
              g.items = g.items.filter((x) => x.id !== it.id);
              onStateMutated(`已删除「${it.name}」`);
            },
          }
        );
      } else {
        items.push({ label: "登录管理员以编辑 / 拖动", icon: "lock", muted: true, action: () => requireAdmin() });
      }
      showContextMenu(cx, cy, it.name, items);
      return;
    }

    // 2. Dock item (.dock-item)
    const dockEl = e.target.closest(".dock-item");
    if (dockEl) {
      const ref = findItemRef(dockEl.dataset.groupId, dockEl.dataset.itemId);
      if (!ref) return;
      const { group: g, item: it } = ref;
      const items = [
        { label: "新标签页打开", icon: "open", action: () => window.open(it.url, "_blank", "noopener,noreferrer") },
        { label: "复制网址", icon: "copy", action: () => copyText(it.url) },
        "sep",
      ];
      if (authState.authenticated) {
        items.push(
          {
            label: "取消钉选 Dock",
            icon: "pin",
            action: () => {
              it.pinned = false;
              onStateMutated(`已取消钉选「${it.name}」`);
            },
          },
          { label: "编辑书签 / 图标", icon: "edit", action: () => openItemModal(g.id, it) }
        );
      } else {
        items.push({ label: "登录管理员以管理 Dock", icon: "lock", muted: true, action: () => requireAdmin() });
      }
      showContextMenu(cx, cy, `Dock · ${it.name}`, items);
      return;
    }

    // 3. Group tab (.gtab-btn) or Group header (.group-header)
    const gtab = e.target.closest(".gtab-btn");
    const ghead = e.target.closest(".group-header");
    const targetGid = gtab ? gtab.dataset.gid : ghead?.closest(".group-block")?.dataset.groupId;
    if (targetGid && targetGid !== "ALL") {
      const g = state.groups.find((x) => x.id === targetGid);
      if (g) {
        const items = [
          { label: "仅查看此分组", icon: "eye", action: () => switchGroupTab(g.id, "ALL") },
        ];
        if (authState.authenticated) {
          items.push(
            "sep",
            { label: "在此分组添加书签", icon: "plus", action: () => openItemModal(g.id) },
            {
              label: "重命名分组",
              icon: "edit",
              action: () => {
                const next = (prompt("请输入新的分组名称：", g.title) || "").trim();
                if (!next || next === g.title) return;
                g.title = next.slice(0, 40);
                onStateMutated(`已重命名为「${g.title}」`);
              },
            },
            {
              label: g.visible === false ? "在主页显示分组" : "在主页隐藏分组",
              icon: "eye",
              action: () => {
                g.visible = g.visible === false;
                onStateMutated(g.visible ? `已显示分组「${g.title}」` : `已隐藏分组「${g.title}」`);
              },
            },
            {
              label: "删除分组",
              icon: "del",
              danger: true,
              action: () => {
                if (state.groups.length <= 1) { toast("至少保留一个分组", "err"); return; }
                if ((g.items || []).length && !confirm(`确定删除分组「${g.title}」及其下 ${g.items.length} 个书签？`)) return;
                state.groups = state.groups.filter((x) => x.id !== g.id);
                onStateMutated(`已删除分组「${g.title}」`);
              },
            }
          );
        } else {
          items.push("sep", { label: "登录管理员以编辑分组", icon: "lock", muted: true, action: () => requireAdmin() });
        }
        showContextMenu(cx, cy, `分组 · ${g.title}`, items);
        return;
      }
    }

    // 4. Search shell (.search-shell)
    if (e.target.closest(".search-shell")) {
      const items = [];
      if (currentQuery.trim()) {
        items.push({
          label: "清空当前搜索",
          icon: "del",
          action: () => {
            currentQuery = "";
            const inp = $("search-input");
            if (inp) inp.value = "";
            const clr = $("search-clear");
            if (clr) clr.hidden = true;
            renderBookmarks();
          },
        });
      }
      items.push(
        { label: "打开书签关系图谱", icon: "graph", action: () => $("btn-open-graph")?.click() },
        { label: "打开主页设置", icon: "settings", action: openSettingsModal }
      );
      showContextMenu(cx, cy, "搜索栏", items);
      return;
    }

    // 5. General Page Blank Area
    const curMode = document.documentElement.dataset.mode === "light" ? "light" : "dark";
    const items = [];
    if (authState.authenticated) {
      items.push(
        { label: "添加新书签 / 项目", icon: "plus", action: () => openItemModal() },
        { label: isEditing ? "退出管理模式" : "进入管理模式", icon: "edit", action: () => toggleEditMode() },
        "sep"
      );
    } else if (state.modules.allowPublicSubmission !== false && authState.publicSubmissionEnv !== false) {
      items.push({ label: "投稿推荐书签", icon: "plus", action: () => $("btn-submit-bookmark")?.click() }, "sep");
    }
    items.push(
      {
        label: state.modules.layoutMode === "sidebar" ? "切换为经典居中主页" : "切换为侧边栏导航布局",
        icon: "grid",
        action: () => {
          state.modules.layoutMode = state.modules.layoutMode === "sidebar" ? "topbar" : "sidebar";
          onStateMutated(state.modules.layoutMode === "sidebar" ? "已切换为侧边栏导航" : "已切换为居中主页", { allowGuestPreview: true });
        },
      },
      {
        label: state.modules.topbarActionsCollapsed ? "向左展开右上角工具栏" : "收起右上角工具栏（仅保留设置）",
        icon: "eye",
        action: () => $("btn-toggle-actions")?.click(),
      },
      {
        label: state.modules.cardStyle === "compact" ? "切换为标准玻璃卡片" : "切换为紧凑图标视图",
        icon: "grid",
        action: () => $("btn-view-style")?.click(),
      },
      {
        label: curMode === "dark" ? "切换为日间浅色主题" : "切换为夜间深色主题",
        icon: "theme",
        action: () => setColorMode(curMode === "dark" ? "light" : "dark", { x: cx, y: cy }),
      },
      { label: "查看书签关系图谱", icon: "graph", action: () => $("btn-open-graph")?.click() },
      { label: "打开设置中心", icon: "settings", action: openSettingsModal }
    );
    if (!authState.authenticated) {
      items.push("sep", { label: "管理员登录", icon: "lock", action: () => openModal("modal-login") });
    }
    showContextMenu(cx, cy, state.brand?.name || "EdgeNav", items);
  });

  document.addEventListener("pointerdown", (e) => {
    if (e.button === 2) return;
    if (Date.now() - ctxOpenedAt < 80) return;
    const menu = $("ctx-menu");
    if (menu && !menu.hidden && !e.target.closest("#ctx-menu")) closeContextMenu();
  }, true);
  window.addEventListener("scroll", closeContextMenu, { passive: true });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeContextMenu();
  });
}

/* ==================== BOOTSTRAP ==================== */
function init() {
  initAllCustomSelects();
  initModals();
  initLiveCardDrag();
  initContextMenu();
  bindEvents();
  renderAll();
  setInterval(updateClock, 1000);
  // Silent background SWR sync + auth status check
  pullStateFromCloud();
  checkAuthMe();
}

init();
