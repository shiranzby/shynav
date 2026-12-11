# 🧭 EdgeNav · 液态玻璃浏览器主页与开源书签导航

<p align="center">
  <strong>LiquidGlass 光学质感 × 高度模块化自由定制 × Cloudflare 0 KV 极速边缘架构</strong>
</p>

<p align="center">
  <a href="https://shiranzby.github.io/EdgeNav/"><strong>🌐 在线效果演示 (GitHub Pages)</strong></a> •
  <a href="#-核心特性">核心特性</a> •
  <a href="#-cloudflare-pages--d1-部署教程">部署教程</a> •
  <a href="#-ai-一键自动部署">AI 自动部署</a> •
  <a href="#-webdav-云端备份坚果云">WebDAV 备份</a>
</p>

> **🌐 在线演示**：[`https://shiranzby.github.io/EdgeNav/`](https://shiranzby.github.io/EdgeNav/)  
> 演示页托管于 GitHub Pages（纯静态预览模式），可直接体验 5 套皮肤、光影壁纸、毛玻璃实时滑块、侧边栏导航、60fps 真圆形日夜切换、右键菜单与关系图谱；部署到 **Cloudflare Pages + D1** 后即可解锁管理员登录、拖拽排序云同步、访客投稿审核、边缘图标代理与 WebDAV 备份等完整能力。

**EdgeNav** 是一款专为 Cloudflare Pages 打造的开源个人浏览器主页与项目书签导航站。它以 **LiquidGlass（液态玻璃）** 通透光影质感为核心，提供极高自由度的模块化定制能力：站点品牌、标题、副标题、Logo、配色、皮肤、壁纸与模块排版均可在设置面板中高度自定义；既可以作为极简纯净的浏览器起始页，也能承载数百个多级分类书签与开发项目，全程 **0 第三方前端构建依赖、0 Cloudflare KV 占用**，单表 1 行快照配合多层边缘缓存，轻松长期稳定运行在 Cloudflare 免费额度内。

---

## ✨ 核心特性

| 维度 | 亮点说明 |
| :--- | :--- |
| **🧊 LiquidGlass 液态玻璃 × 5 套皮肤** | 内置 `liquid`（液态玻璃）/ `bento`（便当盒）/ `linear`（工程台）/ `radar`（指挥网格）/ `salt`（极净分层）5 套结构级皮肤与 6 套光影壁纸（支持自定义高清壁纸 URL），毛玻璃模糊度、饱和度、卡片透明度、圆角、暗角均可 60fps 实时滑块精调 |
| **🌗 60fps 真圆形日夜主题切换** | 集成新版 [Day-night-toggle-button v5.0](https://github.com/shiranzby/Day-night-toggle-button)：GPU 驱动云朵漂移与星光闪烁（0 JS 定时器）+ `ViewportGuard` 视口级裁剪 + 1400ms 真圆形硬边 View Transition |
| **🧩 双导航形态 × 极致模块自定义** | 支持一键切换 **「经典居中主页」** 与 **「侧边栏导航工作台」**；左上角品牌胶囊独立显隐、右上角工具栏向左展开/向右收起（收起仅留设置齿轮）、时钟/搜索框/快捷栏顺序与间距自由调整、整体上移、自定义日期与问候语、极简贴底书签展开把手 |
| **⚡ 常用 / 最近双模快捷栏 Dock** | 支持「常用（自行置顶）」「最近（本地自动记录访问，0 DB 写）」「常用+最近混合」三种模式，快捷栏内嵌一键切换 |
| **🖱️ 接管右键菜单 + FLIP 实时拖动排序** | 针对书签卡片、Dock 项、分组标签、品牌胶囊、搜索栏与空白处提供不同的液态玻璃右键菜单；每张书签卡片支持按住/长按直接拖动，相邻卡片实时 FLIP 平滑让位并自动云端同步 |
| **🖼️ 智能默认 Logo + 自定义图标** | 内置边缘缓存 `/api/favicon`（7 天缓存、0 KV、0 DB）：自动解析目标站点 `<link rel="icon">`（含内联 SVG Data URI），优先显示站点原生 Logo，同时支持任意 URL / `data:image/` 自定义图标与一键恢复默认 |
| **📂 多级分类 + 力导向关系图谱** | 支持二级子分类与分组独立显隐；内置 Canvas 力导向关系图谱，支持拖拽、缩放、全屏、双击分类下钻并与主页栏目联动（0 额外数据库读） |
| **🔒 严格安全与持久免登录** | 未登录访客严禁编辑书签与配置；管理员采用 PBKDF2-SHA256 哈希 + 无状态 HMAC `HttpOnly` Cookie，支持持久登录自动滑动续期与一键注销其他设备 |
| **📝 访客投稿与数据主权** | 支持访客提交推荐书签（管理员后台一键审核，可通过环境变量关闭）；支持脱敏 JSON / UTF-8 BOM CSV 导出、Chrome/Edge HTML 书签带预览去重导入、公共书签库一键导入，以及 **服务端无跨域 WebDAV 备份/还原（默认支持坚果云）** |

---

## 🏗️ 架构与免费额度设计（0 KV · 极致低读写）

| 资源层 | 实现方式 | 消耗说明 |
| :--- | :--- | :--- |
| **Cloudflare KV** | **完全不使用** | `0` 读 / `0` 写（彻底规避 1,000 写/日限额） |
| **Cloudflare Pages** | 纯静态原生 HTML/CSS/ESM（免构建）+ Pages Functions API | 静态资产免费无限流量 |
| **Cloudflare D1（或外部 DO SQLite）** | 单表 `nav_store` 少量行快照 + Worker Isolate 60s 内存热缓存 + Edge Cache API + 浏览器 `localStorage` SWR + `ETag` `304` | 绝大多数访问 `0` 数据库读；编辑时 550ms 防抖合并为单行 `INSERT OR REPLACE` |

---

## 🚀 Cloudflare Pages + D1 部署教程

无需本地构建工具，**纯原生静态目录 `public` + `functions`**，支持 **GitHub 绑定自动部署** 或 **Wrangler CLI 一键部署**。

### 方式一：Cloudflare 控制台可视化部署（推荐新手）

1. **Fork 本仓库**到你的 GitHub 账号。
2. **创建 D1 数据库**：
   - 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧 **存储和数据库 → D1 SQL 数据库 → 创建**。
   - 数据库名称填 `edgenav-db`，创建后进入 **控制台 (Console)** 执行建表语句（即仓库根目录的 [`schema.sql`](schema.sql)）：
     ```sql
     CREATE TABLE IF NOT EXISTS nav_store (
       k TEXT PRIMARY KEY,
       v TEXT NOT NULL,
       rev INTEGER NOT NULL DEFAULT 1,
       updated_at TEXT NOT NULL
     );
     ```
3. **创建 Pages 项目**：
   - 进入 **Workers 和 Pages → 创建 → Pages → 连接到 Git**，选择你 Fork 的 `edgenav` 仓库。
   - **构建命令**：留空（无需构建）
   - **构建输出目录**：填写 `public`
   - 点击 **保存并部署**。
4. **绑定 D1 数据库与环境变量**：
   - 进入刚创建的 Pages 项目 → **设置 → 绑定 → 添加 → D1 数据库**：
     - 变量名称：**`DB`**（必须大写 `DB`）
     - D1 数据库：选择 `edgenav-db`
   - 进入 **设置 → 变量和机密 → 添加**：
     | 变量名 | 必填 | 类型 | 说明 |
     | :--- | :---: | :---: | :--- |
     | `ADMIN_USERNAME` | 可选 | 文本 | 管理员账号，默认 `admin` |
     | `ADMIN_PASSWORD` | **必填** | **机密 (Secret)** | 首次启动的初始管理员密码（至少 6 位，上线后可在页面随时修改） |
     | `SESSION_SECRET` | **必填** | **机密 (Secret)** | 随机 32+ 位字符串，用于签发会话 Cookie |
     | `ENABLE_PUBLIC_SUBMISSION` | 可选 | 文本 | `true` 开启访客投稿，`false` 关闭（默认 `true`） |
5. **重新部署并绑定域名**：
   - 在 Pages 项目的 **部署** 页点击最新部署右侧的 **重试部署** 使绑定生效。
   - 如需自定义域名，在 **自定义域** 中添加域名即可自动签发 HTTPS 证书。

---

### 方式二：Wrangler CLI 命令行快速部署

```bash
# 1. 克隆仓库
git clone https://github.com/shiranzby/EdgeNav.git
cd EdgeNav

# 2. 登录 Cloudflare（或设置环境变量 CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY + CLOUDFLARE_ACCOUNT_ID）
npx wrangler login

# 3. 创建 D1 数据库并初始化表结构
npx wrangler d1 create edgenav-db
# 复制输出的 database_id 填入 wrangler.toml 的 [[d1_databases]] 中
npx wrangler d1 execute edgenav-db --remote --file=schema.sql

# 4. 创建 Pages 项目并推送部署
npx wrangler pages project create edgenav --production-branch=main
npx wrangler pages deploy public --project-name=edgenav

# 5. 设置管理员密码与会话密钥（按提示输入）
npx wrangler pages secret put ADMIN_PASSWORD --project-name=edgenav
npx wrangler pages secret put SESSION_SECRET --project-name=edgenav
```

> **进阶存储模式（可选）**：如果你自建了兼容 D1 HTTP 协议的 **DO SQLite Hub**，只需在 Pages 机密中配置 `DOSQLITE_BASE_URL`、`DOSQLITE_DB_ID`、`DOSQLITE_TOKEN`（程序会自动优先使用 DO SQLite，未配置时自动使用 D1 `DB`，均未配置时自动以纯静态预览模式运行）。

---

## 🤖 AI 一键自动部署

本项目专为 AI 编程助手（OpenCode / Claude Code / Codex / Cursor 等）准备了完整自动化部署说明：**[`AI-DEPLOY.md`](AI-DEPLOY.md)**。

你只需把下面这段提示词直接发给你的 AI 助手，即可全自动完成建库、设密、部署与全链路探活验收：

```text
请阅读本仓库的 README.md 和 AI-DEPLOY.md，严格按其中的步骤把 EdgeNav 部署到我的 Cloudflare Pages（使用 Cloudflare D1 数据库绑定 DB，严禁创建或绑定 KV）：
1. 创建并初始化 D1 数据库 edgenav-db（执行 schema.sql）；
2. 自动生成强随机 SESSION_SECRET 与管理员初始密码（部署完成后安全告知我）；
3. 完成 Cloudflare Pages 部署与 D1 绑定；
4. 自动验证 /api/health（确认 kv_used: false）、/api/state、/api/favicon 与管理员登录。
```

---

## ☁️ WebDAV 云端备份（坚果云）

登录后进入 **设置 → 数据备份 → WebDAV 云端备份与还原**：
1. 默认已预置 **坚果云** 服务器地址 `https://dav.jianguoyun.com/dav/` 与子目录 `edgenav`。
2. 登录坚果云网页版 → **账户信息 → 安全选项 → 第三方应用管理 → 添加应用**，生成专用「应用密码」。
3. 填入你的坚果云登录邮箱与应用密码 → 点击 **保存配置** → **测试连接** → **立即备份到 WebDAV**。
4. 所有 WebDAV 请求均通过本站 Cloudflare Pages Functions 服务端转发，**无浏览器跨域报错**，密码仅安全存储在你的云端数据库中，不会导出到前端或备份 JSON 文件中。

---

## 🧪 本地开发与验证

```bash
# 运行完整自动化门禁（语法检查、内联脚本解析、DOM ID 0 缺失校验、鉴权加密与 XSS 过滤单测）
npm test

# 本地启动 Pages Functions 开发服务器（访问 http://127.0.0.1:8788）
npm run dev
```

本地调试管理员登录时，可在项目根目录创建 `.dev.vars`（已被 `.gitignore` 忽略）：

```dotenv
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-local-password
SESSION_SECRET=local-dev-random-secret-32chars
```

---

## 📁 目录结构

```text
edgenav/
├── public/
│   ├── index.html               # 完整单页应用（零构建）
│   └── assets/
│       ├── app.js               # 主交互引擎（搜索、Dock、FLIP 拖拽、右键菜单、设置、WebDAV、导入导出）
│       ├── styles.css           # LiquidGlass + 5 套皮肤 + 侧边栏导航样式
│       ├── defaults.js          # 前端基线配置与壁纸预设
│       ├── graph.js             # Canvas 力导向书签关系图谱引擎
│       ├── theme-button.js      # Day-night-toggle-button v5.0 按钮组件
│       └── viewport-guard.js    # 视口级离屏渲染隔离守卫
├── functions/
│   ├── api/[[path]].js          # Pages Functions API（状态、鉴权、投稿、/api/favicon、/api/webdav/*）
│   └── _lib/
│       ├── store.js             # D1 / DO SQLite 双引擎适配 + 内存/边缘缓存（0 KV）
│       ├── dosqlite.js          # 可选外部 DO SQLite HTTP 客户端
│       ├── auth.js              # Web Crypto PBKDF2-SHA256 与无状态 HMAC Cookie
│       └── defaults.js          # 服务端状态校验与 XSS 清洗器
├── schema.sql                   # Cloudflare D1 建表 SQL
├── wrangler.toml                # Wrangler 默认配置
├── wrangler.example.toml        # 含 D1 绑定的配置模板
├── AI-DEPLOY.md                 # 给 AI Agent 的端到端自动部署规范
└── tests/verify.mjs             # 自动化测试门禁
```

---

## 📄 开源协议

基于 [MIT License](LICENSE) 开源，欢迎 Star、Fork 与 PR。
