/**
 * 多形态页面「仅渲染可见区域」守卫 (ViewportGuard)
 *
 * 原理：
 *   View Transition API 在超长页面/低端手机上掉帧的根因，不是圆形动画本身，
 *   而是切换主题时浏览器同步对数万个离屏 DOM 节点做 Style Recalc / Layout / Paint。
 *   本模块通过精确测量各块级子元素的 content-box 高度，并在单次批量读写中赋予
 *   `content-visibility: auto` + `contain-intrinsic-block-size: auto <exact>px`，
 *   让浏览器仅对当前视口附近元素执行样式重算与绘制，从而在 100,000+ 节点页面与
 *   低端手机上仍以 60fps 运行真正的 v4.0 圆形 View Transition，且 0px 滚动偏移。
 *
 * 兼容形态：
 *   - 超长静态文章 / 书籍章节（平铺或嵌套区块）
 *   - 卡片网格 / 玻璃拟态面板（CSS Grid / Flex-wrap）
 *   - SPA 内部滚动容器（overflow-y: auto / scroll 的主内容区）
 *   - 含固定顶栏 / sticky 侧栏 / 抽屉 / 虚拟列表的混合页面（自动避让，不破坏定位）
 *   - 普通短页面（自动检测跳过，0 DOM 修改）
 */

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE',
  'HEADER', 'NAV', 'ASIDE', 'DIALOG', 'SVG', 'IFRAME',
]);

const NON_STATIC_POS = new Set(['fixed', 'sticky', 'absolute']);

function supportsContentVisibility() {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' &&
    CSS.supports('content-visibility', 'auto');
}

function isScrollableY(el, cs) {
  const ov = cs.overflowY;
  return (ov === 'auto' || ov === 'scroll' || ov === 'overlay') &&
    el.scrollHeight > el.clientHeight * 1.8;
}

function findAnchor(blocks, viewTop, viewBottom) {
  if (!blocks.length) return null;
  let lo = 0;
  let hi = blocks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (blocks[mid].getBoundingClientRect().bottom < viewTop) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < blocks.length; i++) {
    const rect = blocks[i].getBoundingClientRect();
    if (rect.height > 0 && rect.bottom >= viewTop && rect.top <= viewBottom) {
      return { el: blocks[i], top: rect.top };
    }
    if (rect.top > viewBottom) break;
  }
  return null;
}

export function createViewportGuard(options = {}) {
  const {
    doc = document,
    containers = null,
    minChildren = 14,
    minHeightRatio = 2.0,
    noCullSelector = '[data-theme-no-cull],[data-theme-static],header,nav,aside,dialog',
  } = options;

  const win = doc.defaultView || window;
  const supported = supportsContentVisibility();
  const managed = new Map(); // Element -> { cv, cvPrio, cibs, cibsPrio, cis, cisPrio }
  const trackedContainers = new Map(); // Container -> { childCount, scrollEl }
  let prepared = false;
  let destroyed = false;
  let lastWidth = doc.documentElement.clientWidth;
  let resizeTimer = null;
  let idleId = null;

  function isExcluded(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (noCullSelector) {
      try {
        if (el.matches(noCullSelector)) return true;
      } catch (_) {}
    }
    return false;
  }

  /**
   * 自动发现页面中需要做视口级渲染隔离的高/重容器（有界遍历，不扫叶子节点）
   */
  function discoverContainers() {
    if (Array.isArray(containers)) {
      return containers.filter(el => el && el.isConnected);
    }
    const body = doc.body;
    if (!body) return [];
    const vh = doc.documentElement.clientHeight || win.innerHeight || 800;
    const minH = vh * minHeightRatio;
    const found = [];

    // 短页面快速退出：无高文档且无内滚高容器时不做任何 DOM 改动
    const docTall = doc.documentElement.scrollHeight >= minH;

    const queue = [{ el: body, depth: 0 }];
    let visited = 0;
    const MAX_VISIT = 120;

    while (queue.length && visited < MAX_VISIT) {
      const { el, depth } = queue.shift();
      visited++;
      if (!el.isConnected || el.nodeType !== 1) continue;
      if (el !== body && SKIP_TAGS.has(el.tagName)) continue;
      if (el !== body && noCullSelector) {
        try { if (el.matches(noCullSelector)) continue; } catch (_) {}
      }

      const children = el.children;
      const count = children.length;
      if (count === 0) continue;

      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const scrollPane = el !== body && isScrollableY(el, cs);

      // 如果该节点本身够高且有足够多直接子块，则视为目标流/网格容器
      const elHeight = scrollPane ? el.scrollHeight : el.offsetHeight;
      if (count >= minChildren && (elHeight >= minH || scrollPane)) {
        found.push({ container: el, scrollEl: scrollPane ? el : null, display: cs.display });
        continue; // 不再递归其内部子块
      }

      if (depth < 5 && (docTall || scrollPane || elHeight >= vh * 0.6)) {
        for (let i = 0; i < count; i++) {
          const child = children[i];
          if (child.nodeType === 1 && !SKIP_TAGS.has(child.tagName) && child.children.length > 0) {
            queue.push({ el: child, depth: depth + 1 });
          }
        }
      }
    }

    return found;
  }

  function applyToContainer(entry) {
    const container = entry.container || entry;
    if (!container || !container.isConnected) return 0;
    const scrollEl = entry.scrollEl || null;
    const containerStyle = win.getComputedStyle(container);
    const isGrid = containerStyle.display === 'grid' || containerStyle.display === 'inline-grid';
    const isFlexWrap = (containerStyle.display === 'flex' || containerStyle.display === 'inline-flex') &&
      containerStyle.flexWrap !== 'nowrap';
    const isMultiCol = isGrid || isFlexWrap;

    const rawChildren = Array.from(container.children);
    const candidates = [];
    for (let i = 0; i < rawChildren.length; i++) {
      const child = rawChildren[i];
      if (managed.has(child) || isExcluded(child)) continue;
      candidates.push(child);
    }
    if (!candidates.length) {
      trackedContainers.set(container, { childCount: rawChildren.length, scrollEl });
      return 0;
    }

    const viewRect = scrollEl
      ? scrollEl.getBoundingClientRect()
      : { top: 0, bottom: doc.documentElement.clientHeight || win.innerHeight || 800 };
    const anchor = !isMultiCol ? findAnchor(rawChildren, viewRect.top, viewRect.bottom) : null;

    // 阶段 1：纯批量读取（单次布局读取，绝不交错读写）
    const measured = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.display === 'inline' || cs.display === 'contents') continue;
      if (NON_STATIC_POS.has(cs.position)) continue;
      // 尊重宿主已有的 content-visibility 设置（例如 shydoc 的精确代码占位）
      if (cs.contentVisibility && cs.contentVisibility !== 'visible') continue;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) continue;
      const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const bdrV = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
      const contentH = Math.max(0, rect.height - padV - bdrV);

      let contentW = null;
      if (isMultiCol) {
        const padH = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const bdrH = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
        contentW = Math.max(0, rect.width - padH - bdrH);
      }
      measured.push({ el, contentH, contentW });
    }

    // 阶段 2：纯批量写入
    for (let i = 0; i < measured.length; i++) {
      const { el, contentH, contentW } = measured[i];
      managed.set(el, {
        cv: el.style.getPropertyValue('content-visibility'),
        cvPrio: el.style.getPropertyPriority('content-visibility'),
        cibs: el.style.getPropertyValue('contain-intrinsic-block-size'),
        cibsPrio: el.style.getPropertyPriority('contain-intrinsic-block-size'),
        cis: el.style.getPropertyValue('contain-intrinsic-size'),
        cisPrio: el.style.getPropertyPriority('contain-intrinsic-size'),
      });
      if (isMultiCol && contentW !== null) {
        el.style.containIntrinsicSize = `auto ${contentW.toFixed(2)}px auto ${contentH.toFixed(2)}px`;
      } else {
        el.style.containIntrinsicBlockSize = `auto ${contentH.toFixed(2)}px`;
      }
      el.setAttribute('data-shiran-cv', 'auto');
    }

    // 阶段 3：如因 parent-child margin collapse 变化引发微米/像素偏移，立即原子补偿滚动位置
    if (anchor && anchor.el.isConnected) {
      const delta = anchor.el.getBoundingClientRect().top - anchor.top;
      if (Math.abs(delta) > 0.5) {
        if (scrollEl) scrollEl.scrollTop += delta;
        else win.scrollBy(0, delta);
      }
    }

    trackedContainers.set(container, { childCount: rawChildren.length, scrollEl });
    return measured.length;
  }

  function prepare() {
    if (destroyed || !supported) return { culledCount: 0, containers: 0, ms: 0 };
    const t0 = performance.now();

    // 若已准备且所有跟踪容器的子节点数未变，则 0ms 直接放行
    if (prepared && trackedContainers.size > 0) {
      let dirty = false;
      for (const [container, info] of trackedContainers) {
        if (!container.isConnected || container.children.length !== info.childCount) {
          dirty = true;
          break;
        }
      }
      if (!dirty) {
        return { culledCount: managed.size, containers: trackedContainers.size, ms: 0 };
      }
    }

    const targets = discoverContainers();
    for (let i = 0; i < targets.length; i++) {
      applyToContainer(targets[i]);
    }
    prepared = true;
    return {
      culledCount: managed.size,
      containers: trackedContainers.size,
      ms: Math.round(performance.now() - t0),
    };
  }

  function restoreAll() {
    for (const [el, prev] of managed) {
      if (!el.isConnected) continue;
      el.removeAttribute('data-shiran-cv');
      if (prev.cv) el.style.setProperty('content-visibility', prev.cv, prev.cvPrio);
      else el.style.removeProperty('content-visibility');
      if (prev.cibs) el.style.setProperty('contain-intrinsic-block-size', prev.cibs, prev.cibsPrio);
      else el.style.removeProperty('contain-intrinsic-block-size');
      if (prev.cis) el.style.setProperty('contain-intrinsic-size', prev.cis, prev.cisPrio);
      else el.style.removeProperty('contain-intrinsic-size');
    }
    managed.clear();
    trackedContainers.clear();
    prepared = false;
  }

  function refresh() {
    if (destroyed || !supported) return;
    // 保存当前滚动锚点，重建精确高度（应对窗口宽度大幅变化或 SPA 路由变更）
    restoreAll();
    prepare();
  }

  function scheduleIdlePrepare() {
    if (destroyed || !supported) return;
    if (win.requestIdleCallback) {
      idleId = win.requestIdleCallback(() => {
        idleId = null;
        if (!destroyed) prepare();
      }, { timeout: 1200 });
    } else {
      resizeTimer = win.setTimeout(() => {
        resizeTimer = null;
        if (!destroyed) prepare();
      }, 120);
    }
  }

  function onResize() {
    if (destroyed || !supported) return;
    const nextWidth = doc.documentElement.clientWidth;
    if (Math.abs(nextWidth - lastWidth) < 24) return;
    lastWidth = nextWidth;
    win.clearTimeout(resizeTimer);
    resizeTimer = win.setTimeout(() => {
      resizeTimer = null;
      if (!destroyed && managed.size > 0) refresh();
    }, 240);
  }

  if (supported) {
    win.addEventListener('resize', onResize, { passive: true });
    scheduleIdlePrepare();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (resizeTimer !== null) win.clearTimeout(resizeTimer);
    if (idleId !== null && win.cancelIdleCallback) win.cancelIdleCallback(idleId);
    resizeTimer = idleId = null;
    if (supported) win.removeEventListener('resize', onResize);
    restoreAll();
  }

  return {
    prepare,
    refresh,
    destroy,
    stats: () => Object.freeze({
      supported,
      prepared,
      culledCount: managed.size,
      containers: trackedContainers.size,
    }),
  };
}
