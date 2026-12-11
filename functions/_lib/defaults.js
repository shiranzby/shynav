// Clean open-source default baseline state for EdgeNav

export function createDefaultState() {
  return {
    version: 2,
    brand: {
      name: "EdgeNav",
      subtitle: "液态玻璃个人主页与项目导航",
      logoType: "icon", // icon | monogram | image
      logoText: "E",
      logoUrl: "",
      accent: "#3b82f6",
    },
    modules: {
      layoutMode: "topbar", // topbar | sidebar
      sidebarCollapsed: false,
      showTopbar: true,
      showBrandChip: true,
      showBrandCount: true,
      topbarActionsCollapsed: false,
      showClock: true,
      clock24h: true,
      showSeconds: false,
      showDate: true,
      dateFormat: "cn", // cn | iso | short
      showGreeting: true,
      customGreeting: "",
      heroOffsetY: 0, // -48 to 80 px
      clockScale: 100, // 70 to 135 %
      heroOrder: "clock-search-dock", // clock-search-dock | search-clock-dock | clock-dock-search | dock-clock-search
      searchGap: 22, // 4 to 64 px
      dockGap: 24, // 4 to 64 px
      showSearch: true,
      showSearchHint: true,
      showDock: true,
      dockMode: "pinned", // pinned | recent | both
      showDockSwitcher: true,
      showGroupTabs: true,
      showSyncChip: false,
      showFooter: true,
      customFooter: "",
      bookmarksMode: "expanded", // expanded | collapsed | hidden
      cardStyle: "card", // card | compact
      showDomain: true,
      showDesc: false,
      showTags: true,
      openInNewTab: true,
      gridDensity: "comfortable", // compact | comfortable | spacious
      cardAnimation: "radial", // radial | slideUp | fadeIn | slideLeft | slideRight | convergeIn | flipIn | random | none
      allowPublicSubmission: true,
      defaultSearchEngine: "local",
    },
    appearance: {
      skin: "liquid", // liquid | bento | linear | radar | salt
      defaultMode: "dark", // dark | light | system
      wallpaperPreset: "aurora-glass", // aurora-glass | glacial-mist | sunset-silk | emerald-tide | midnight-ink | pure-minimal | custom
      customWallpaperUrl: "",
      wallpaperBlur: 0, // 0 - 30 px
      wallpaperDim: 22, // 0 - 70 %
      glassBlur: 22, // 0 - 40 px
      glassSat: 175, // 100 - 220 %
      cardOpacity: 56, // 12 - 96 %
      cardRadius: 18, // 8 - 28 px
    },
    searchEngines: [
      { id: "local", name: "站内书签", placeholder: "搜索书签、项目名称或域名…", url: "" },
      { id: "google", name: "Google", placeholder: "使用 Google 搜索全网…", url: "https://www.google.com/search?q={q}" },
      { id: "bing", name: "Bing", placeholder: "使用 Bing 搜索全网…", url: "https://www.bing.com/search?q={q}" },
      { id: "github", name: "GitHub", placeholder: "搜索 GitHub 仓库与代码…", url: "https://github.com/search?q={q}" },
      { id: "metaso", name: "秘塔 AI", placeholder: "使用秘塔 AI 搜索…", url: "https://metaso.cn/?q={q}" },
      { id: "baidu", name: "百度", placeholder: "使用百度搜索…", url: "https://www.baidu.com/s?wd={q}" },
    ],
    groups: [
      {
        id: "grp_dev",
        title: "开发与云平台",
        parentId: "",
        visible: true,
        items: [
          { id: "it_github", name: "GitHub", url: "https://github.com", icon: "", desc: "全球最大的开源代码托管与协作平台", tag: "Dev", repo: "", pinned: true },
          { id: "it_cloudflare", name: "Cloudflare", url: "https://dash.cloudflare.com", icon: "", desc: "Pages / Workers / D1 / R2 边缘云控制台", tag: "Cloud", repo: "", pinned: true },
          { id: "it_vercel", name: "Vercel", url: "https://vercel.com", icon: "", desc: "现代前端应用构建与全球部署平台", tag: "Cloud", repo: "", pinned: true },
          { id: "it_mdn", name: "MDN Web Docs", url: "https://developer.mozilla.org", icon: "", desc: "权威 Web 标准、CSS 与 JavaScript 文档", tag: "Docs", repo: "", pinned: false },
          { id: "it_npmjs", name: "npm Registry", url: "https://www.npmjs.com", icon: "", desc: "JavaScript / TypeScript 软件包生态中心", tag: "Pkg", repo: "", pinned: false },
        ],
      },
      {
        id: "grp_ai",
        title: "AI 与智能工作台",
        parentId: "",
        visible: true,
        items: [
          { id: "it_chatgpt", name: "ChatGPT", url: "https://chatgpt.com", icon: "", desc: "OpenAI 对话、推理与多模态 AI 助手", tag: "AI", repo: "", pinned: true },
          { id: "it_claude", name: "Claude", url: "https://claude.ai", icon: "", desc: "Anthropic 编程与长文深度分析助手", tag: "AI", repo: "", pinned: true },
          { id: "it_gemini", name: "Google Gemini", url: "https://gemini.google.com", icon: "", desc: "Google 多模态 AI 助手与工作台", tag: "AI", repo: "", pinned: true },
          { id: "it_hf", name: "Hugging Face", url: "https://huggingface.co", icon: "", desc: "开源大模型、数据集与 Spaces 社区", tag: "ML", repo: "", pinned: false },
          { id: "it_perplexity", name: "Perplexity", url: "https://www.perplexity.ai", icon: "", desc: "带引用溯源的实时 AI 搜索引擎", tag: "Search", repo: "", pinned: false },
        ],
      },
      {
        id: "grp_design",
        title: "设计与效率工具",
        parentId: "",
        visible: true,
        items: [
          { id: "it_figma", name: "Figma", url: "https://www.figma.com", icon: "", desc: "云端协作 UI/UX 原型与设计系统工具", tag: "Design", repo: "", pinned: true },
          { id: "it_excalidraw", name: "Excalidraw", url: "https://excalidraw.com", icon: "", desc: "开源手绘风格架构图与白板工具", tag: "Draw", repo: "https://github.com/excalidraw/excalidraw", pinned: false },
          { id: "it_transform", name: "Transform Tools", url: "https://transform.tools", icon: "", desc: "JSON / TypeScript / SVG 在线格式互转", tag: "Tool", repo: "https://github.com/ritz078/transform", pinned: false },
          { id: "it_caniuse", name: "Can I use", url: "https://caniuse.com", icon: "", desc: "现代浏览器 Web API 与 CSS 兼容性查询", tag: "Web", repo: "", pinned: false },
          { id: "it_linear", name: "Linear", url: "https://linear.app", icon: "", desc: "极速工程团队任务追踪与产品规划平台", tag: "App", repo: "", pinned: false },
        ],
      },
      {
        id: "grp_community",
        title: "技术社区与资讯",
        parentId: "",
        visible: true,
        items: [
          { id: "it_hn", name: "Hacker News", url: "https://news.ycombinator.com", icon: "", desc: "全球极客与创业技术新闻社区", tag: "News", repo: "", pinned: false },
          { id: "it_so", name: "Stack Overflow", url: "https://stackoverflow.com", icon: "", desc: "开发者技术问答知识库", tag: "Q&A", repo: "", pinned: false },
          { id: "it_v2ex", name: "V2EX", url: "https://www.v2ex.com", icon: "", desc: "中文创意工作者与开发者社区", tag: "Forum", repo: "", pinned: false },
          { id: "it_linuxdo", name: "LINUX DO", url: "https://linux.do", icon: "", desc: "活跃的开源与 AI 技术交流社区", tag: "Forum", repo: "", pinned: false },
          { id: "it_ph", name: "Product Hunt", url: "https://www.producthunt.com", icon: "", desc: "发现全球最新科技产品与独立工具", tag: "Trend", repo: "", pinned: false },
        ],
      },
    ],
  };
}

export function sanitizeState(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== "object") return def;

  const brand = {
    name: String(raw.brand?.name || def.brand.name).trim().slice(0, 40) || def.brand.name,
    subtitle: String(raw.brand?.subtitle ?? def.brand.subtitle).trim().slice(0, 80),
    logoType: ["monogram", "icon", "image"].includes(raw.brand?.logoType) ? raw.brand.logoType : def.brand.logoType,
    logoText: String(raw.brand?.logoText || def.brand.logoText).trim().slice(0, 4) || "S",
    logoUrl: String(raw.brand?.logoUrl || "").trim().slice(0, 500),
    accent: /^#[0-9a-fA-F]{3,8}$/.test(String(raw.brand?.accent || "")) ? raw.brand.accent : def.brand.accent,
  };

  const clamp = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const m = raw.modules || {};
  const modules = {
    layoutMode: ["topbar", "sidebar"].includes(m.layoutMode) ? m.layoutMode : def.modules.layoutMode,
    sidebarCollapsed: m.sidebarCollapsed !== undefined ? Boolean(m.sidebarCollapsed) : def.modules.sidebarCollapsed,
    showTopbar: m.showTopbar !== undefined ? Boolean(m.showTopbar) : def.modules.showTopbar,
    showBrandChip: m.showBrandChip !== undefined ? Boolean(m.showBrandChip) : def.modules.showBrandChip,
    showBrandCount: m.showBrandCount !== undefined ? Boolean(m.showBrandCount) : def.modules.showBrandCount,
    topbarActionsCollapsed: m.topbarActionsCollapsed !== undefined ? Boolean(m.topbarActionsCollapsed) : def.modules.topbarActionsCollapsed,
    showClock: m.showClock !== undefined ? Boolean(m.showClock) : def.modules.showClock,
    clock24h: m.clock24h !== undefined ? Boolean(m.clock24h) : def.modules.clock24h,
    showSeconds: m.showSeconds !== undefined ? Boolean(m.showSeconds) : def.modules.showSeconds,
    showDate: m.showDate !== undefined ? Boolean(m.showDate) : def.modules.showDate,
    dateFormat: ["cn", "iso", "short"].includes(m.dateFormat) ? m.dateFormat : def.modules.dateFormat,
    showGreeting: m.showGreeting !== undefined ? Boolean(m.showGreeting) : def.modules.showGreeting,
    customGreeting: String(m.customGreeting ?? def.modules.customGreeting).trim().slice(0, 80),
    heroOffsetY: clamp(m.heroOffsetY, -48, 80, def.modules.heroOffsetY),
    clockScale: clamp(m.clockScale, 70, 135, def.modules.clockScale),
    heroOrder: ["clock-search-dock", "search-clock-dock", "clock-dock-search", "dock-clock-search"].includes(m.heroOrder)
      ? m.heroOrder
      : def.modules.heroOrder,
    searchGap: clamp(m.searchGap, 4, 64, def.modules.searchGap),
    dockGap: clamp(m.dockGap, 4, 64, def.modules.dockGap),
    showSearch: m.showSearch !== undefined ? Boolean(m.showSearch) : def.modules.showSearch,
    showSearchHint: m.showSearchHint !== undefined ? Boolean(m.showSearchHint) : def.modules.showSearchHint,
    showDock: m.showDock !== undefined ? Boolean(m.showDock) : def.modules.showDock,
    dockMode: ["pinned", "recent", "both"].includes(m.dockMode) ? m.dockMode : def.modules.dockMode,
    showDockSwitcher: m.showDockSwitcher !== undefined ? Boolean(m.showDockSwitcher) : def.modules.showDockSwitcher,
    showGroupTabs: m.showGroupTabs !== undefined ? Boolean(m.showGroupTabs) : def.modules.showGroupTabs,
    showSyncChip: m.showSyncChip !== undefined ? Boolean(m.showSyncChip) : def.modules.showSyncChip,
    showFooter: m.showFooter !== undefined ? Boolean(m.showFooter) : def.modules.showFooter,
    customFooter: String(m.customFooter ?? def.modules.customFooter).trim().slice(0, 80),
    bookmarksMode: ["expanded", "collapsed", "hidden"].includes(m.bookmarksMode) ? m.bookmarksMode : def.modules.bookmarksMode,
    cardStyle: ["card", "compact"].includes(m.cardStyle) ? m.cardStyle : def.modules.cardStyle,
    showDomain: m.showDomain !== undefined ? Boolean(m.showDomain) : def.modules.showDomain,
    showDesc: m.showDesc !== undefined ? Boolean(m.showDesc) : def.modules.showDesc,
    showTags: m.showTags !== undefined ? Boolean(m.showTags) : def.modules.showTags,
    openInNewTab: m.openInNewTab !== undefined ? Boolean(m.openInNewTab) : def.modules.openInNewTab,
    gridDensity: ["compact", "comfortable", "spacious"].includes(m.gridDensity) ? m.gridDensity : def.modules.gridDensity,
    cardAnimation: ["radial", "slideUp", "fadeIn", "slideLeft", "slideRight", "convergeIn", "flipIn", "random", "none"].includes(m.cardAnimation)
      ? m.cardAnimation
      : def.modules.cardAnimation,
    allowPublicSubmission: m.allowPublicSubmission !== undefined ? Boolean(m.allowPublicSubmission) : def.modules.allowPublicSubmission,
    defaultSearchEngine: String(m.defaultSearchEngine || def.modules.defaultSearchEngine).slice(0, 32),
  };

  const a = raw.appearance || {};
  const appearance = {
    skin: ["liquid", "bento", "linear", "radar", "salt"].includes(a.skin) ? a.skin : def.appearance.skin,
    defaultMode: ["dark", "light", "system"].includes(a.defaultMode) ? a.defaultMode : def.appearance.defaultMode,
    wallpaperPreset: ["aurora-glass", "glacial-mist", "sunset-silk", "emerald-tide", "midnight-ink", "pure-minimal", "custom"].includes(a.wallpaperPreset)
      ? a.wallpaperPreset
      : def.appearance.wallpaperPreset,
    customWallpaperUrl: String(a.customWallpaperUrl || "").trim().slice(0, 1000),
    wallpaperBlur: clamp(a.wallpaperBlur, 0, 30, def.appearance.wallpaperBlur),
    wallpaperDim: clamp(a.wallpaperDim, 0, 75, def.appearance.wallpaperDim),
    glassBlur: clamp(a.glassBlur, 0, 40, def.appearance.glassBlur),
    glassSat: clamp(a.glassSat, 100, 220, def.appearance.glassSat),
    cardOpacity: clamp(a.cardOpacity, 12, 96, def.appearance.cardOpacity),
    cardRadius: clamp(a.cardRadius, 8, 28, def.appearance.cardRadius),
  };

  const searchEngines = Array.isArray(raw.searchEngines) && raw.searchEngines.length
    ? raw.searchEngines.slice(0, 12).map((e, idx) => ({
        id: String(e.id || `eng_${idx}`).trim().slice(0, 32),
        name: String(e.name || "搜索").trim().slice(0, 24),
        placeholder: String(e.placeholder || "输入关键词搜索…").trim().slice(0, 80),
        url: String(e.url || "").trim().slice(0, 300),
      }))
    : def.searchEngines;

  const groups = Array.isArray(raw.groups)
    ? raw.groups.slice(0, 40).map((g, gi) => ({
        id: String(g.id || `grp_${gi}`).trim().slice(0, 48),
        title: String(g.title || `分组 ${gi + 1}`).trim().slice(0, 40),
        parentId: String(g.parentId || "").trim().slice(0, 48),
        visible: g.visible !== false,
        items: Array.isArray(g.items)
          ? g.items.slice(0, 200).map((it, ii) => ({
              id: String(it.id || `it_${gi}_${ii}`).trim().slice(0, 48),
              name: String(it.name || "").trim().slice(0, 60) || "未命名入口",
              url: String(it.url || "").trim().slice(0, 600),
              icon: (() => {
                const rawIco = String(it.icon || "").trim();
                if (/^data:image\//i.test(rawIco)) return rawIco.slice(0, 8192);
                if (/^https?:\/\//i.test(rawIco) || rawIco === "monogram") return rawIco.slice(0, 600);
                return "";
              })(),
              desc: String(it.desc || "").trim().slice(0, 120),
              tag: String(it.tag || "").trim().slice(0, 20),
              repo: String(it.repo || "").trim().slice(0, 400),
              pinned: Boolean(it.pinned),
            })).filter((it) => /^https?:\/\//i.test(it.url))
          : [],
      }))
    : def.groups;

  return {
    version: 2,
    brand,
    modules,
    appearance,
    searchEngines,
    groups,
  };
}
