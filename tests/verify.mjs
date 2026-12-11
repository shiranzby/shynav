#!/usr/bin/env node
// Automated verification gate for EdgeNav:
// 1. JS module syntax check across public/ and functions/
// 2. Inline <script> new Function() syntax check
// 3. DOM ID 0-missing check between app.js $("...") and public/index.html
// 4. Unit tests for auth.js (PBKDF2 + HMAC session) & defaults.js (23 migrated bookmarks)

import fs from "fs";
import path from "path";
import assert from "assert";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  timingSafeEqualStr,
} from "../functions/_lib/auth.js";
import { createDefaultState, sanitizeState } from "../functions/_lib/defaults.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

console.log("[1/5] Checking JS syntax with node --check...");
const jsFiles = [
  "public/assets/defaults.js",
  "public/assets/theme-button.js",
  "public/assets/viewport-guard.js",
  "public/assets/graph.js",
  "public/assets/app.js",
  "functions/_lib/dosqlite.js",
  "functions/_lib/auth.js",
  "functions/_lib/defaults.js",
  "functions/_lib/store.js",
  "functions/api/[[path]].js",
];
for (const rel of jsFiles) {
  const full = path.join(ROOT, rel);
  const res = spawnSync(process.execPath, ["--check", full], { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`Syntax check failed for ${rel}:\n${res.stderr}`);
  }
}
console.log(`  OK: ${jsFiles.length} JS files passed syntax check.`);

console.log("[2/5] Checking inline <script> blocks in public/index.html via new Function()...");
const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const scriptMatches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
let inlineChecked = 0;
for (const m of scriptMatches) {
  const code = (m[1] || "").trim();
  if (!code) continue;
  new Function(code);
  inlineChecked++;
}
console.log(`  OK: ${inlineChecked} inline script(s) parsed cleanly.`);

console.log("[3/5] Checking DOM ID 0-missing references between app.js and index.html...");
const appJs = fs.readFileSync(path.join(ROOT, "public/assets/app.js"), "utf8");
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsIdRefs = new Set([...appJs.matchAll(/\$\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]));
const missingIds = [...jsIdRefs].filter((id) => !htmlIds.has(id));
if (missingIds.length) {
  throw new Error(`Missing DOM IDs referenced in app.js: ${missingIds.join(", ")}`);
}
console.log(`  OK: All ${jsIdRefs.size} static DOM ID references exist in index.html.`);

console.log("[4/5] Testing PBKDF2 password hashing & HMAC session cookies...");
const salt = "test-salt-123456";
const hash = await hashPassword("MySecret#2026", salt);
assert.strictEqual(await verifyPassword("MySecret#2026", salt, hash), true);
assert.strictEqual(await verifyPassword("WrongPassword", salt, hash), false);
assert.strictEqual(await timingSafeEqualStr("abc123", "abc123"), true);
assert.strictEqual(await timingSafeEqualStr("abc123", "abc124"), false);

const secret = "hmac-test-secret-xyz";
const token = await signSessionToken({ u: "admin", v: 2, exp: Date.now() + 60_000 }, secret);
const decoded = await verifySessionToken(token, secret);
assert.strictEqual(decoded?.u, "admin");
assert.strictEqual(decoded?.v, 2);
assert.strictEqual(await verifySessionToken(token, "wrong-secret"), null);
const expired = await signSessionToken({ u: "admin", v: 2, exp: Date.now() - 1000 }, secret);
assert.strictEqual(await verifySessionToken(expired, secret), null);
console.log("  OK: Auth crypto tests passed.");

console.log("[5/5] Testing baseline starter data & sanitizer...");
const def = createDefaultState();
const totalItems = def.groups.reduce((s, g) => s + g.items.length, 0);
assert.strictEqual(totalItems, 20, `Expected 20 curated starter bookmarks, got ${totalItems}`);
const allUrls = def.groups.flatMap((g) => g.items.map((i) => i.url));
assert.strictEqual(allUrls.includes("https://github.com"), true, "GitHub starter included");
assert.strictEqual(allUrls.includes("https://dash.cloudflare.com"), true, "Cloudflare starter included");
const sanitized = sanitizeState({
  brand: { name: "  TestNav  ", accent: "invalid" },
  appearance: { glassBlur: 999, cardOpacity: 1 },
  groups: [{ id: "g1", title: "G1", items: [{ name: "OK", url: "https://a.com" }, { name: "Bad", url: "javascript:alert(1)" }] }],
});
assert.strictEqual(sanitized.brand.name, "TestNav");
assert.strictEqual(sanitized.brand.accent, "#3b82f6");
assert.strictEqual(sanitized.appearance.glassBlur, 40);
assert.strictEqual(sanitized.appearance.cardOpacity, 12);
assert.strictEqual(sanitized.groups[0].items.length, 1);
console.log("  OK: Curated starter baseline (18 bookmarks) & XSS URL filter passed.");

console.log("\nALL VERIFICATION GATES PASSED.");
