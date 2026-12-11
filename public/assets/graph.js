// Force-directed Relationship Graph Engine for EdgeNav (inspired by iori-nav, 0 DB reads)
export function createEdgeNavGraph({
  canvas,
  container,
  tooltip,
  statsScope,
  statsCounts,
  btnBack,
  btnUp,
  btnFullscreen,
  onSelectCategory,
}) {
  const ctx = canvas.getContext("2d");
  let allNodes = [];
  let allEdges = [];
  let visibleNodes = [];
  let visibleEdges = [];
  let filterCatId = null;
  let rafId = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 800;
  let height = 500;

  let cam = { x: 0, y: 0, scale: 1 };
  let dragNode = null;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };
  let pointerDownPos = { x: 0, y: 0 };
  let hoverNode = null;
  let alpha = 1;

  const isDark = () => document.documentElement.dataset.mode !== "light";

  function buildData(state) {
    const nodes = [];
    const edges = [];
    const rootId = "root:edgenav";
    const brandName = state?.brand?.name || "EdgeNav";
    nodes.push({
      id: rootId,
      kind: "root",
      title: brandName,
      depth: 0,
      degree: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      r: 22,
    });

    const groups = Array.isArray(state?.groups) ? state.groups : [];
    const groupIds = new Set(groups.map((g) => g.id));

    groups.forEach((g, gi) => {
      const gid = `cat:${g.id}`;
      const hasParent = g.parentId && groupIds.has(g.parentId);
      const parentNodeId = hasParent ? `cat:${g.parentId}` : rootId;
      const angle = (gi / Math.max(1, groups.length)) * Math.PI * 2;
      const dist = hasParent ? 190 : 120;
      nodes.push({
        id: gid,
        rawId: g.id,
        kind: "category",
        title: g.title || "未命名分组",
        parentId: hasParent ? `cat:${g.parentId}` : null,
        depth: hasParent ? 2 : 1,
        degree: (g.items || []).length + 1,
        x: Math.cos(angle) * dist + (Math.random() - 0.5) * 20,
        y: Math.sin(angle) * dist + (Math.random() - 0.5) * 20,
        vx: 0,
        vy: 0,
        r: Math.min(18, 10 + Math.sqrt((g.items || []).length) * 1.6),
      });
      edges.push({ source: parentNodeId, target: gid });

      (g.items || []).forEach((it, ii) => {
        const sid = `site:${g.id}:${it.id}`;
        const subAngle = angle + ((ii - (g.items.length - 1) / 2) * 0.32);
        const subDist = dist + 95 + (ii % 3) * 18;
        nodes.push({
          id: sid,
          kind: "site",
          title: it.name || it.url,
          url: it.url,
          tag: it.tag || "",
          catId: gid,
          depth: hasParent ? 3 : 2,
          degree: 1,
          x: Math.cos(subAngle) * subDist + (Math.random() - 0.5) * 16,
          y: Math.sin(subAngle) * subDist + (Math.random() - 0.5) * 16,
          vx: 0,
          vy: 0,
          r: it.pinned ? 7.5 : 5.5,
          pinned: Boolean(it.pinned),
        });
        edges.push({ source: gid, target: sid });
      });
    });

    allNodes = nodes;
    allEdges = edges;
    applyFilter(filterCatId);
  }

  function getSubtreeCategoryIds(catId) {
    const set = new Set([catId]);
    let added = true;
    while (added) {
      added = false;
      for (const n of allNodes) {
        if (n.kind === "category" && n.parentId && set.has(n.parentId) && !set.has(n.id)) {
          set.add(n.id);
          added = true;
        }
      }
    }
    return set;
  }

  function applyFilter(catId) {
    filterCatId = catId || null;
    if (!filterCatId) {
      visibleNodes = allNodes;
      visibleEdges = allEdges;
    } else {
      const catSet = getSubtreeCategoryIds(filterCatId);
      const nodeIdSet = new Set(catSet);
      for (const n of allNodes) {
        if (n.kind === "site" && catSet.has(n.catId)) nodeIdSet.add(n.id);
      }
      visibleNodes = allNodes.filter((n) => nodeIdSet.has(n.id));
      visibleEdges = allEdges.filter((e) => nodeIdSet.has(e.source) && nodeIdSet.has(e.target));
    }

    alpha = 0.9;
    updateUI();
    fitView();
  }

  function updateUI() {
    const catCount = visibleNodes.filter((n) => n.kind === "category").length;
    const siteCount = visibleNodes.filter((n) => n.kind === "site").length;
    const curNode = filterCatId ? allNodes.find((n) => n.id === filterCatId) : null;
    if (statsScope) statsScope.textContent = curNode ? curNode.title : "全部图谱";
    if (statsCounts) statsCounts.textContent = `${catCount} 分类 · ${siteCount} 书签`;
    if (btnBack) btnBack.hidden = !filterCatId;
    if (btnUp) btnUp.hidden = !filterCatId;
  }

  function resize() {
    if (!canvas || !container) return;
    const rect = container.getBoundingClientRect();
    width = Math.max(300, Math.floor(rect.width));
    height = Math.max(260, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  function fitView() {
    if (!visibleNodes.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of visibleNodes) {
      minX = Math.min(minX, n.x - n.r - 30);
      maxX = Math.max(maxX, n.x + n.r + 30);
      minY = Math.min(minY, n.y - n.r - 30);
      maxY = Math.max(maxY, n.y + n.r + 30);
    }
    const bw = Math.max(120, maxX - minX);
    const bh = Math.max(120, maxY - minY);
    const scale = Math.max(0.28, Math.min(1.6, Math.min(width / bw, height / bh) * 0.86));
    cam.scale = scale;
    cam.x = width / 2 - ((minX + maxX) / 2) * scale;
    cam.y = height / 2 - ((minY + maxY) / 2) * scale;
  }

  function screenToWorld(sx, sy) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (sx - rect.left - cam.x) / cam.scale,
      y: (sy - rect.top - cam.y) / cam.scale,
    };
  }

  function hitTest(wx, wy) {
    for (let i = visibleNodes.length - 1; i >= 0; i--) {
      const n = visibleNodes[i];
      const dx = wx - n.x;
      const dy = wy - n.y;
      if (dx * dx + dy * dy <= (n.r + 6) * (n.r + 6)) return n;
    }
    return null;
  }

  function stepPhysics() {
    if (alpha < 0.01 && !dragNode) return;
    const nodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
    const nLen = visibleNodes.length;

    // Repulsion
    for (let i = 0; i < nLen; i++) {
      const a = visibleNodes[i];
      for (let j = i + 1; j < nLen; j++) {
        const b = visibleNodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 4) {
          dx = (Math.random() - 0.5) * 4;
          dy = (Math.random() - 0.5) * 4;
          d2 = 16;
        }
        const d = Math.sqrt(d2);
        const rep = (a.kind === "site" && b.kind === "site" ? 420 : 1100) * alpha;
        const f = rep / d2;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        if (a !== dragNode) { a.vx -= fx; a.vy -= fy; }
        if (b !== dragNode) { b.vx += fx; b.vy += fy; }
      }
    }

    // Spring edges
    for (const e of visibleEdges) {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (!s || !t) continue;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = s.kind === "root" ? 130 : t.kind === "category" ? 110 : 72;
      const force = (d - targetLen) * 0.045 * alpha;
      const fx = (dx / d) * force;
      const fy = (dy / d) * force;
      if (s !== dragNode) { s.vx += fx; s.vy += fy; }
      if (t !== dragNode) { t.vx -= fx; t.vy -= fy; }
    }

    // Center gravity + integrate
    for (const n of visibleNodes) {
      if (n === dragNode) continue;
      n.vx += -n.x * 0.008 * alpha;
      n.vy += -n.y * 0.008 * alpha;
      n.vx *= 0.82;
      n.vy *= 0.82;
      n.x += n.vx;
      n.y += n.vy;
    }

    alpha = Math.max(0.005, alpha * 0.985);
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const dark = isDark();
    const nodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim() || "#3b82f6";

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.scale, cam.scale);

    // Draw edges
    for (const e of visibleEdges) {
      const s = nodeMap.get(e.source);
      const t = nodeMap.get(e.target);
      if (!s || !t) continue;
      const isHighlight = hoverNode && (hoverNode.id === s.id || hoverNode.id === t.id);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.strokeStyle = isHighlight
        ? accent
        : dark
        ? "rgba(255,255,255,0.14)"
        : "rgba(15,23,42,0.13)";
      ctx.lineWidth = isHighlight ? 1.8 : 1;
      ctx.stroke();
    }

    // Draw nodes
    for (const n of visibleNodes) {
      const isHover = hoverNode && hoverNode.id === n.id;
      ctx.beginPath();
      ctx.arc(n.x, n.y, isHover ? n.r + 2.5 : n.r, 0, Math.PI * 2);

      if (n.kind === "root") {
        ctx.fillStyle = accent;
      } else if (n.kind === "category") {
        ctx.fillStyle = n.depth === 1 ? "#8b5cf6" : "#06b6d4";
      } else {
        ctx.fillStyle = n.pinned ? "#f59e0b" : dark ? "#60a5fa" : "#2563eb";
      }
      ctx.fill();

      ctx.lineWidth = isHover ? 2.5 : 1.2;
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.95)";
      ctx.stroke();

      // Labels
      if (n.kind !== "site" || cam.scale > 0.72 || isHover) {
        ctx.font = n.kind === "root"
          ? "700 12px 'PingFang SC', sans-serif"
          : n.kind === "category"
          ? "600 11px 'PingFang SC', sans-serif"
          : "500 10px 'PingFang SC', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = dark ? "rgba(241,245,249,0.92)" : "rgba(15,23,42,0.88)";
        const label = n.title.length > 14 ? `${n.title.slice(0, 13)}…` : n.title;
        ctx.fillText(label, n.x, n.y + n.r + 5);
      }
    }

    ctx.restore();
  }

  function loop() {
    stepPhysics();
    draw();
    rafId = requestAnimationFrame(loop);
  }

  function setTooltip(node) {
    if (!tooltip) return;
    if (!node) {
      tooltip.hidden = true;
      return;
    }
    tooltip.hidden = false;
    tooltip.textContent =
      node.kind === "category"
        ? `${node.title}（双击进入该分类）`
        : node.kind === "site"
        ? `${node.title}（双击打开链接）`
        : node.title;
  }

  function bindEvents() {
    canvas.addEventListener("pointerdown", (e) => {
      const rect = canvas.getBoundingClientRect();
      pointerDownPos = { x: e.clientX, y: e.clientY };
      const w = screenToWorld(e.clientX, e.clientY);
      const hit = hitTest(w.x, w.y);
      if (hit) {
        dragNode = hit;
        alpha = Math.max(alpha, 0.35);
      } else {
        isPanning = true;
        panStart = { x: e.clientX - rect.left - cam.x, y: e.clientY - rect.top - cam.y };
      }
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      if (dragNode) {
        const w = screenToWorld(e.clientX, e.clientY);
        dragNode.x = w.x;
        dragNode.y = w.y;
        dragNode.vx = 0;
        dragNode.vy = 0;
        return;
      }
      if (isPanning) {
        cam.x = e.clientX - rect.left - panStart.x;
        cam.y = e.clientY - rect.top - panStart.y;
        return;
      }
      const w = screenToWorld(e.clientX, e.clientY);
      hoverNode = hitTest(w.x, w.y);
      canvas.style.cursor = hoverNode ? "pointer" : "grab";
      setTooltip(hoverNode);
    });

    canvas.addEventListener("pointerup", () => {
      dragNode = null;
      isPanning = false;
    });

    canvas.addEventListener("dblclick", (e) => {
      const w = screenToWorld(e.clientX, e.clientY);
      const hit = hitTest(w.x, w.y);
      if (!hit) return;
      if (hit.kind === "category") {
        applyFilter(hit.id);
        if (onSelectCategory) onSelectCategory(hit.rawId);
      } else if (hit.kind === "root") {
        applyFilter(null);
        if (onSelectCategory) onSelectCategory("ALL");
      } else if (hit.kind === "site" && /^https?:\/\//i.test(hit.url)) {
        window.open(hit.url, "_blank", "noopener,noreferrer");
      }
    });

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextScale = Math.max(0.25, Math.min(3.0, cam.scale * factor));
        cam.x = mx - ((mx - cam.x) / cam.scale) * nextScale;
        cam.y = my - ((my - cam.y) / cam.scale) * nextScale;
        cam.scale = nextScale;
      },
      { passive: false }
    );
  }

  bindEvents();

  return {
    start(state, initialCatId = null) {
      resize();
      filterCatId = initialCatId && initialCatId !== "ALL" ? `cat:${initialCatId}` : null;
      buildData(state);
      if (!rafId) rafId = requestAnimationFrame(loop);
    },
    stop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    resize,
    fitView,
    zoomBy(factor) {
      const mx = width / 2;
      const my = height / 2;
      const nextScale = Math.max(0.25, Math.min(3.0, cam.scale * factor));
      cam.x = mx - ((mx - cam.x) / cam.scale) * nextScale;
      cam.y = my - ((my - cam.y) / cam.scale) * nextScale;
      cam.scale = nextScale;
    },
    resetFilter() {
      applyFilter(null);
      if (onSelectCategory) onSelectCategory("ALL");
    },
    goUp() {
      if (!filterCatId) return;
      const cur = allNodes.find((n) => n.id === filterCatId);
      const parent = cur?.parentId || null;
      applyFilter(parent);
      const parentNode = parent ? allNodes.find((n) => n.id === parent) : null;
      if (onSelectCategory) onSelectCategory(parentNode ? parentNode.rawId : "ALL");
    },
    toggleFullscreen() {
      if (!container) return;
      if (document.fullscreenElement === container) {
        document.exitFullscreen?.();
      } else {
        container.requestFullscreen?.().catch(() => {
          container.classList.toggle("is-fallback-fullscreen");
          resize();
          fitView();
        });
      }
      setTimeout(() => {
        resize();
        fitView();
      }, 120);
    },
  };
}
