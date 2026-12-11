# 🤖 AI Agent 自动部署指南（EdgeNav）

本文档专供 AI 编程助手（OpenCode / Claude Code / Codex / Cursor 等）在为用户自动部署 **EdgeNav** 至 Cloudflare Pages 时严格执行，确保**零出错、0 KV 占用、端到端可验证**。

---

## 1. 部署前硬性约束

1. **严禁使用 Cloudflare KV**：本项目完全不需要 KV，禁止创建或绑定任何 KV Namespace。
2. **默认存储优先使用 Cloudflare D1（变量名 `DB`）**：仅当用户明确指定外部 DO SQLite Hub 时才配置 `DOSQLITE_BASE_URL` / `DOSQLITE_DB_ID` / `DOSQLITE_TOKEN`。
3. **禁止在命令日志或 Git 中明文泄漏密钥**：`ADMIN_PASSWORD` 与 `SESSION_SECRET` 必须写入 Cloudflare Pages Secrets 或本地被 `.gitignore` 忽略的 `.dev.vars`。
4. **无需任何前端打包步骤**：`public/` 与 `functions/` 均为原生静态资源与 ES Modules，构建命令留空即可。

---

## 2. 端到端自动部署流程（Wrangler CLI）

### Step 1：前置检查与本地验证
```bash
npm test
```
必须确认 5 项验证门禁全部输出 `ALL VERIFICATION GATES PASSED.`。

### Step 2：确认 Cloudflare 认证
确认以下任一认证可用：
- 环境变量 `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`
- 或 `CLOUDFLARE_EMAIL` + `CLOUDFLARE_API_KEY`（Global API Key）+ `CLOUDFLARE_ACCOUNT_ID`
- 或已完成 `npx wrangler login`

### Step 3：创建并初始化 D1 数据库
```bash
# 创建数据库（若已存在则跳过并复用其 database_id）
npx wrangler d1 create edgenav-db

# 执行建表 SQL（仅 1 张表 nav_store）
npx wrangler d1 execute edgenav-db --remote --file=schema.sql
```

### Step 4：更新 `wrangler.toml` 绑定 D1（仅本地部署用，勿提交真实 ID 到公开仓）
在 `wrangler.toml` 中取消注释并填入真实的 `database_id`：
```toml
[[d1_databases]]
binding = "DB"
database_name = "edgenav-db"
database_id = "<YOUR_REAL_D1_DATABASE_ID>"
```

### Step 5：创建 Pages 项目、配置机密并部署
```bash
# 创建项目（若已存在可跳过）
npx wrangler pages project create edgenav --production-branch=main

# 生成强随机密钥并写入 Pages Secrets（示例使用 Node 生成）
# ADMIN_USERNAME 默认为 admin，可按用户要求自定义
echo "<USER_ADMIN_PASSWORD>" | npx wrangler pages secret put ADMIN_PASSWORD --project-name=edgenav
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler pages secret put SESSION_SECRET --project-name=edgenav

# 推送部署 public/ 与 functions/
npx wrangler pages deploy public --project-name=edgenav --branch=main
```

> 若通过 Cloudflare REST API 绑定 D1 到 Pages 项目：
> `PATCH /accounts/{account_id}/pages/projects/edgenav`
> 在 `deployment_configs.production.d1_databases` 中设置 `{ "DB": { "id": "<D1_DATABASE_ID>" } }`。

---

## 3. 部署后必做 5 项线上探活验收

将 `<DOMAIN>` 替换为实际线上地址（如 `https://edgenav.pages.dev` 或自定义域名），逐项验证：

1. **首页可读**：`GET <DOMAIN>/` → `HTTP 200`
2. **健康检查与 0 KV 验证**：`GET <DOMAIN>/api/health` → 必须返回：
   ```json
   { "ok": true, "kv_used": false, "db_configured": true }
   ```
3. **公开状态与缓存**：
   - `GET <DOMAIN>/api/state` → `200 OK`，返回 `ok: true` 及 `etag`
   - 携带 `If-None-Match: <etag>` 再次请求 → `304 Not Modified`
4. **边缘图标代理**：`GET <DOMAIN>/api/favicon?url=https://github.com` → `200 OK`（`image/*`）
5. **管理员鉴权闭环**：
   - `POST <DOMAIN>/api/auth/login`（带初始账密）→ `200 OK` 并返回 `Set-Cookie: edgenav_session=...; HttpOnly`
   - 携带该 Cookie 调用 `GET <DOMAIN>/api/db/meta` → `200 OK`，确认 `tables` 含 `nav_store`

---

## 4. 常见问题速查

| 现象 | 排查方式 |
| :--- | :--- |
| `/api/health` 显示 `db_configured: false` | Pages 项目生产环境未绑定名称为 `DB` 的 D1 数据库（或未配置 DO SQLite 环境变量），绑定后需重新部署一次 |
| 登录提示「尚未在环境变量中配置初始 ADMIN_PASSWORD」 | 未在 Pages Secrets 配置 `ADMIN_PASSWORD` 并重新部署 |
| 刷新页面后登录态丢失 | 确认站点走 HTTPS，且已配置固定 `SESSION_SECRET`（未设时密钥会在重启后变化） |
| 坚果云 WebDAV 提示 401/403 | 必须使用坚果云「安全选项 → 第三方应用管理」生成的专用应用密码，而非登录密码 |
