// Universal 3-layer diagram inspector (hover summary, connected spotlight, stacked drawer)
// and in-place spec:// Hover Peek shared by Web SPA, Shared Reader, and standalone HTML.
(() => {
  if (
    typeof document === "undefined" ||
    typeof window === "undefined" ||
    typeof document.addEventListener !== "function" ||
    typeof window.addEventListener !== "function" ||
    window.__jikuInspectorBound
  )
    return;
  window.__jikuInspectorBound = true;

  const HOVER_GAP = 12;
  const HOVER_CLOSE_DELAY = 160;
  let hoverCard = null;
  let hoverTimer = null;
  let activeHoverEl = null;
  let activeDiagramSvg = null;
  let drawerBackdrop = null;
  let drawerEl = null;
  let drawerStack = [];
  let lastTriggerEl = null;
  const REMOTE_PEEK_CACHE_MAX = 200;
  const remotePeekCache = new Map();

  function clearPeekCache() {
    remotePeekCache.clear();
  }

  function parseJsonScript(el) {
    if (!el) return null;
    try {
      return JSON.parse(el.textContent || "");
    } catch {
      return null;
    }
  }

  const scopePeekIndexCache = new WeakMap();

  function readDocumentPeekIndex(root) {
    const scope = root?.closest?.(".spec-document") ?? document;
    const scripts = scope.querySelectorAll(
      'script[type="application/json"][data-doc-peek-index]',
    );
    const cached = scopePeekIndexCache.get(scope);
    if (cached && cached.scripts.length === scripts.length) {
      let same = true;
      for (let i = 0; i < scripts.length; i++) {
        if (
          cached.scripts[i] !== scripts[i] ||
          cached.texts[i] !== scripts[i].textContent
        ) {
          same = false;
          break;
        }
      }
      if (same) return cached.merged;
    }
    const merged = {};
    const scriptList = [];
    const textList = [];
    for (const script of scripts) {
      const text = script.textContent || "";
      scriptList.push(script);
      textList.push(text);
      let parsed =
        script.__jikuPeekCacheText === text ? script.__jikuPeekCache : undefined;
      if (parsed === undefined) {
        parsed = parseJsonScript(script);
        script.__jikuPeekCache = parsed;
        script.__jikuPeekCacheText = text;
      }
      if (parsed && typeof parsed === "object") {
        for (const [key, item] of Object.entries(parsed)) {
          merged[key] = item;
          const hashIdx = key.indexOf("#");
          if (hashIdx > 0 && key.startsWith("spec://")) {
            const shortKey = key.slice(hashIdx);
            if (!(shortKey in merged)) merged[shortKey] = item;
          }
        }
      }
    }
    scopePeekIndexCache.set(scope, {
      scripts: scriptList,
      texts: textList,
      merged,
    });
    return merged;
  }

  function readDiagramPayload(figure) {
    if (!figure) return null;
    if (figure.__jikuPayloadCache !== undefined) {
      return figure.__jikuPayloadCache;
    }
    const script = figure.querySelector(
      'script[type="application/json"][data-diagram-inspector]',
    );
    const parsed = parseJsonScript(script);
    figure.__jikuPayloadCache = parsed;
    return parsed;
  }

  function lookupNodeItem(figure, nodeEl) {
    const id = nodeEl.getAttribute("data-diagram-node") ?? "";
    const label = nodeEl.getAttribute("data-diagram-label") ?? id;
    const payload = readDiagramPayload(figure);
    if (payload?.nodes?.[id]) return payload.nodes[id];
    const stateName = nodeEl.getAttribute("data-state-name");
    if (stateName && payload?.nodes) {
      for (const item of Object.values(payload.nodes)) {
        if (item.title === stateName) return item;
      }
    }
    if (!id && !label) return null;
    const kind = nodeEl.getAttribute("data-diagram-kind") ?? "要素";
    const status = nodeEl.getAttribute("data-component-status");
    const lane = nodeEl.getAttribute("data-diagram-lane");
    const fields = [];
    if (id && id !== label) fields.push({ label: "ID", value: id, code: true });
    if (status) fields.push({ label: "状態", value: status });
    if (lane) fields.push({ label: "担当レーン", value: lane });
    return {
      key: `inline:node:${id}`,
      kind,
      title: label,
      summary: `${payload?.blockTitle ?? "図"} の要素`,
      fields: fields.length ? fields : undefined,
    };
  }

  function lookupEdgeItem(figure, edgeEl) {
    const edgeIdx =
      edgeEl.getAttribute("data-diagram-edge") ??
      edgeEl.getAttribute("data-diagram-edge-label") ??
      "";
    const from = edgeEl.getAttribute("data-from") ?? "";
    const to = edgeEl.getAttribute("data-to") ?? "";
    const label = edgeEl.getAttribute("data-diagram-label") ?? "";
    const payload = readDiagramPayload(figure);
    if (payload?.edges) {
      if (payload.edges[edgeIdx]) return payload.edges[edgeIdx];
      const arrowKey = `${from}->${to}`;
      if (payload.edges[arrowKey]) return payload.edges[arrowKey];
    }
    if (!from && !to && !label) return null;
    const onDelete = edgeEl.getAttribute("data-on-delete");
    const order = edgeEl.getAttribute("data-order");
    const fields = [];
    if (from) fields.push({ label: "起点", value: from, code: true });
    if (to) fields.push({ label: "終点", value: to, code: true });
    if (onDelete)
      fields.push({ label: "ON DELETE", value: onDelete, code: true });
    if (order) fields.push({ label: "順序", value: order });
    return {
      key: `inline:edge:${edgeIdx || `${from}->${to}`}`,
      kind: "接続・関係",
      title: label || `${from} → ${to}`,
      badge: onDelete ? `ON DELETE ${onDelete}` : undefined,
      summary: `${from} から ${to} への接続`,
      fields: fields.length ? fields : undefined,
    };
  }

  function clearSpotlight(svg) {
    const target = svg ?? activeDiagramSvg;
    if (!target) return;
    target.classList.remove("has-spotlight");
    for (const el of target.querySelectorAll(".is-spotlight, .is-dimmed")) {
      el.classList.remove("is-spotlight", "is-dimmed");
    }
    if (target === activeDiagramSvg) activeDiagramSvg = null;
  }

  function applyNodeSpotlight(svg, nodeId) {
    clearSpotlight(svg);
    activeDiagramSvg = svg;
    const connectedNodes = new Set([nodeId]);
    const edges = svg.querySelectorAll(
      "[data-diagram-edge], [data-diagram-edge-label]",
    );
    for (const edge of edges) {
      const from = edge.getAttribute("data-from");
      const to = edge.getAttribute("data-to");
      const hit = from === nodeId || to === nodeId;
      edge.classList.toggle("is-spotlight", hit);
      edge.classList.toggle("is-dimmed", !hit);
      if (hit) {
        if (from) connectedNodes.add(from);
        if (to) connectedNodes.add(to);
      }
    }
    for (const node of svg.querySelectorAll("[data-diagram-node]")) {
      const id = node.getAttribute("data-diagram-node");
      const hit = id !== null && connectedNodes.has(id);
      node.classList.toggle("is-spotlight", hit);
      node.classList.toggle("is-dimmed", !hit);
    }
    svg.classList.add("has-spotlight");
  }

  function applyEdgeSpotlight(svg, edgeEl) {
    clearSpotlight(svg);
    activeDiagramSvg = svg;
    const edgeIdx =
      edgeEl.getAttribute("data-diagram-edge") ??
      edgeEl.getAttribute("data-diagram-edge-label");
    const from = edgeEl.getAttribute("data-from");
    const to = edgeEl.getAttribute("data-to");
    for (const edge of svg.querySelectorAll(
      "[data-diagram-edge], [data-diagram-edge-label]",
    )) {
      const idx =
        edge.getAttribute("data-diagram-edge") ??
        edge.getAttribute("data-diagram-edge-label");
      const hit = idx === edgeIdx;
      edge.classList.toggle("is-spotlight", hit);
      edge.classList.toggle("is-dimmed", !hit);
    }
    for (const node of svg.querySelectorAll("[data-diagram-node]")) {
      const id = node.getAttribute("data-diagram-node");
      const hit = id === from || id === to;
      node.classList.toggle("is-spotlight", hit);
      node.classList.toggle("is-dimmed", !hit);
    }
    svg.classList.add("has-spotlight");
  }

  function ensureHoverCard() {
    if (hoverCard && hoverCard.isConnected) return hoverCard;
    hoverCard = document.createElement("div");
    hoverCard.className = "spec-hover-card";
    hoverCard.setAttribute("data-spec-hover-card", "");
    hoverCard.hidden = true;
    document.body.append(hoverCard);
    return hoverCard;
  }

  function restoreHoverTitle(el) {
    if (
      el instanceof Element &&
      el.hasAttribute("data-inspector-saved-title")
    ) {
      const saved = el.getAttribute("data-inspector-saved-title") ?? "";
      el.removeAttribute("data-inspector-saved-title");
      if (saved) el.setAttribute("title", saved);
    }
  }

  let repositionRaf = 0;

  function hideHoverCard() {
    clearTimeout(hoverTimer);
    if (repositionRaf) {
      cancelAnimationFrame(repositionRaf);
      repositionRaf = 0;
    }
    if (hoverCard) hoverCard.hidden = true;
    restoreHoverTitle(activeHoverEl);
    activeHoverEl = null;
  }

  function positionHoverCard(rect) {
    if (!hoverCard || hoverCard.hidden || !rect) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = hoverCard.offsetWidth;
    const h = hoverCard.offsetHeight;
    let left = rect.left;
    if (left + w + HOVER_GAP > vw)
      left = Math.max(HOVER_GAP, vw - w - HOVER_GAP);
    if (left < HOVER_GAP) left = HOVER_GAP;
    let top = rect.bottom + HOVER_GAP;
    if (top + h + HOVER_GAP > vh) {
      top = Math.max(HOVER_GAP, rect.top - h - HOVER_GAP);
    }
    hoverCard.style.left = `${Math.round(left)}px`;
    hoverCard.style.top = `${Math.round(top)}px`;
  }

  function showHoverCard(anchorEl, item, hintFooter) {
    clearTimeout(hoverTimer);
    if (!item) return;
    if (activeHoverEl && activeHoverEl !== anchorEl) {
      restoreHoverTitle(activeHoverEl);
    }
    if (
      anchorEl instanceof Element &&
      anchorEl.hasAttribute("title") &&
      !anchorEl.hasAttribute("data-inspector-saved-title")
    ) {
      anchorEl.setAttribute(
        "data-inspector-saved-title",
        anchorEl.getAttribute("title") ?? "",
      );
      anchorEl.removeAttribute("title");
    }
    const card = ensureHoverCard();
    card.replaceChildren();

    const head = document.createElement("div");
    head.className = "spec-hover-card-head";
    const kind = document.createElement("span");
    kind.className = "spec-hover-card-kind";
    kind.textContent = item.kind;
    head.append(kind);
    if (item.badge) {
      const badge = document.createElement("span");
      badge.className = "spec-hover-card-badge";
      badge.textContent = item.badge;
      head.append(badge);
    }
    card.append(head);

    const title = document.createElement("strong");
    title.className = "spec-hover-card-title";
    title.textContent = item.title;
    card.append(title);

    if (item.summary) {
      const summary = document.createElement("p");
      summary.className = "spec-hover-card-summary";
      summary.textContent = item.summary;
      card.append(summary);
    }

    if (hintFooter) {
      const foot = document.createElement("span");
      foot.className = "spec-hover-card-foot";
      foot.textContent = hintFooter;
      card.append(foot);
    }

    card.hidden = false;
    activeHoverEl = anchorEl;
    positionHoverCard(anchorEl.getBoundingClientRect());
  }

  function ensureDrawer() {
    if (drawerEl && drawerEl.isConnected) return drawerEl;
    drawerBackdrop = document.createElement("div");
    drawerBackdrop.className = "spec-inspector-backdrop";
    drawerBackdrop.hidden = true;
    drawerBackdrop.addEventListener("click", closeDrawer);

    drawerEl = document.createElement("aside");
    drawerEl.className = "spec-inspector-drawer";
    drawerEl.setAttribute("role", "dialog");
    drawerEl.setAttribute("aria-modal", "false");
    drawerEl.setAttribute("aria-label", "仕様詳細インスペクター");
    drawerEl.hidden = true;

    const header = document.createElement("header");
    header.className = "spec-inspector-header";
    const navWrap = document.createElement("div");
    navWrap.className = "spec-inspector-nav";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "spec-inspector-back";
    backBtn.textContent = "← 戻る";
    backBtn.hidden = true;
    backBtn.addEventListener("click", () => {
      if (drawerStack.length > 1) {
        drawerStack.pop();
        renderDrawer();
      }
    });
    const crumbs = document.createElement("span");
    crumbs.className = "spec-inspector-crumbs";
    navWrap.append(backBtn, crumbs);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "spec-inspector-close";
    closeBtn.setAttribute("aria-label", "インスペクターを閉じる");
    closeBtn.textContent = "閉じる";
    closeBtn.addEventListener("click", closeDrawer);
    header.append(navWrap, closeBtn);

    const body = document.createElement("div");
    body.className = "spec-inspector-body";
    drawerEl.append(header, body);

    document.body.append(drawerBackdrop, drawerEl);
    return drawerEl;
  }

  function closeDrawer() {
    if (!drawerEl || drawerEl.hidden) return;
    drawerEl.hidden = true;
    if (drawerBackdrop) drawerBackdrop.hidden = true;
    drawerStack = [];
    if (
      lastTriggerEl instanceof HTMLElement &&
      lastTriggerEl.isConnected &&
      typeof lastTriggerEl.focus === "function"
    ) {
      lastTriggerEl.focus({ preventScroll: true });
    }
    lastTriggerEl = null;
  }

  async function resolveSpecPeekItem(specRef, contextRoot) {
    const local = readDocumentPeekIndex(contextRoot);
    if (local[specRef]) return local[specRef];
    if (remotePeekCache.has(specRef)) {
      const hit = remotePeekCache.get(specRef);
      remotePeekCache.delete(specRef);
      remotePeekCache.set(specRef, hit);
      return hit;
    }
    const resolver = globalThis.__jikuResolvePeekTarget;
    if (typeof resolver === "function") {
      try {
        const fetched = await resolver(specRef);
        if (fetched) {
          if (remotePeekCache.size >= REMOTE_PEEK_CACHE_MAX) {
            const oldestKey = remotePeekCache.keys().next().value;
            if (oldestKey !== undefined) remotePeekCache.delete(oldestKey);
          }
          remotePeekCache.set(specRef, fetched);
          return fetched;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  function renderDrawer() {
    const drawer = ensureDrawer();
    const entry = drawerStack[drawerStack.length - 1];
    if (!entry) return;
    const { item, figure } = entry;
    const backBtn = drawer.querySelector(".spec-inspector-back");
    const crumbs = drawer.querySelector(".spec-inspector-crumbs");
    const body = drawer.querySelector(".spec-inspector-body");
    if (backBtn) backBtn.hidden = drawerStack.length <= 1;
    if (crumbs) {
      crumbs.textContent = drawerStack.map((e) => e.item.title).join(" › ");
    }
    body.replaceChildren();

    const metaBar = document.createElement("div");
    metaBar.className = "spec-inspector-meta";
    const kind = document.createElement("span");
    kind.className = "spec-badge";
    kind.textContent = item.kind;
    metaBar.append(kind);
    if (item.badge) {
      const badge = document.createElement("span");
      badge.className = "spec-badge subtle";
      badge.textContent = item.badge;
      metaBar.append(badge);
    }
    body.append(metaBar);

    const h = document.createElement("h3");
    h.className = "spec-inspector-title";
    h.textContent = item.title;
    body.append(h);

    if (item.subtitle) {
      const sub = document.createElement("p");
      sub.className = "spec-inspector-subtitle";
      const code = document.createElement("code");
      code.textContent = item.subtitle;
      sub.append(code);
      body.append(sub);
    }

    if (
      typeof item.imageUrl === "string" &&
      /^(?:https?:\/\/|\/|\.\.?\/|data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml);base64,)/i.test(
        item.imageUrl,
      )
    ) {
      const fig = document.createElement("figure");
      fig.className = "spec-inspector-media";
      const img = document.createElement("img");
      img.src = item.imageUrl;
      img.alt = item.imageAlt || item.title;
      img.loading = "lazy";
      fig.append(img);
      body.append(fig);
    }

    if (item.summary) {
      const summary = document.createElement("p");
      summary.className = "spec-inspector-summary";
      summary.textContent = item.summary;
      body.append(summary);
    }

    if (item.details) {
      const details = document.createElement("div");
      details.className = "spec-inspector-details";
      details.textContent = item.details;
      body.append(details);
    }

    if (item.fields?.length) {
      const dl = document.createElement("dl");
      dl.className = "spec-inspector-dl";
      for (const f of item.fields) {
        const row = document.createElement("div");
        const dt = document.createElement("dt");
        dt.textContent = f.label;
        const dd = document.createElement("dd");
        if (f.code) {
          const code = document.createElement("code");
          code.textContent = f.value;
          dd.append(code);
        } else {
          dd.textContent = f.value;
        }
        row.append(dt, dd);
        dl.append(row);
      }
      body.append(dl);
    }

    if (item.tables?.length) {
      for (const tbl of item.tables) {
        const sec = document.createElement("section");
        sec.className = "spec-inspector-section";
        const heading = document.createElement("h4");
        heading.textContent = tbl.title;
        sec.append(heading);
        const scroll = document.createElement("div");
        scroll.className = "scroll";
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const trHead = document.createElement("tr");
        for (const col of tbl.columns) {
          const th = document.createElement("th");
          th.scope = "col";
          th.textContent = col;
          trHead.append(th);
        }
        thead.append(trHead);
        table.append(thead);
        const tbody = document.createElement("tbody");
        for (const r of tbl.rows) {
          const tr = document.createElement("tr");
          for (const cell of r) {
            const td = document.createElement("td");
            td.textContent = cell;
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(tbody);
        scroll.append(table);
        sec.append(scroll);
        body.append(sec);
      }
    }

    if (item.links?.length) {
      const sec = document.createElement("section");
      sec.className = "spec-inspector-section";
      const heading = document.createElement("h4");
      heading.textContent = "関連する要素・仕様";
      sec.append(heading);
      const list = document.createElement("div");
      list.className = "spec-inspector-links";
      for (const link of item.links) {
        if (link.actionType === "node" && link.nodeKey && figure) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "spec-inspector-chip";
          btn.textContent = `${link.label} →`;
          btn.addEventListener("click", () => {
            const payload = readDiagramPayload(figure);
            const next = payload?.nodes?.[link.nodeKey];
            if (next) openItem(next, { figure, push: true });
          });
          list.append(btn);
        } else if (link.actionType === "screen" && link.nodeKey) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "spec-inspector-chip spec-inspector-chip-primary";
          btn.textContent = `${link.label} →`;
          btn.addEventListener("click", () => {
            document.dispatchEvent(
              new CustomEvent("jiku:screen-flow-goto", {
                detail: { screenId: link.nodeKey, href: link.href },
              }),
            );
          });
          list.append(btn);
        } else if (link.specRef) {
          const wrap = document.createElement("div");
          wrap.className = "spec-inspector-link-row";
          const peekBtn = document.createElement("button");
          peekBtn.type = "button";
          peekBtn.className = "spec-inspector-chip";
          peekBtn.textContent = `${link.label}（ドロワーで開く）`;
          peekBtn.addEventListener("click", async () => {
            const target = await resolveSpecPeekItem(link.specRef, figure);
            if (target) {
              openItem(target, { figure, push: true });
            } else if (link.href) {
              closeDrawer();
              window.location.href = link.href;
            }
          });
          const navLink = document.createElement("a");
          navLink.className = "spec-inspector-open-page";
          navLink.href = link.href;
          navLink.textContent = "ページ移動 ↗";
          navLink.addEventListener("click", () => closeDrawer());
          wrap.append(peekBtn, navLink);
          list.append(wrap);
        } else if (link.actionType === "ref") {
          const trimmedHref =
            typeof link.href === "string" ? link.href.trim() : "";
          const safeHref =
            trimmedHref.length > 0 &&
            !/[\u0000-\u001f\u007f]/.test(trimmedHref) &&
            /^(?:https?:\/\/|\/(?![/\\])|\.\.?\/|#)/i.test(trimmedHref)
              ? trimmedHref
              : "";
          if (safeHref) {
            const a = document.createElement("a");
            a.className = "spec-inspector-chip";
            a.href = safeHref;
            if (link.externalRef) {
              a.setAttribute("data-external-ref", link.externalRef);
            }
            if (/^https?:\/\//i.test(safeHref)) {
              a.target = "_blank";
              a.rel = "noopener noreferrer";
            } else {
              a.addEventListener("click", () => closeDrawer());
            }
            a.textContent = `${link.label} ↗`;
            list.append(a);
          } else {
            const span = document.createElement("span");
            span.className = "spec-inspector-chip spec-inspector-chip-plain";
            if (link.externalRef) {
              span.setAttribute("data-external-ref", link.externalRef);
            }
            span.textContent = link.label;
            list.append(span);
          }
        } else {
          const a = document.createElement("a");
          a.className = "spec-inspector-chip";
          a.href = link.href;
          if (link.actionType === "external") {
            a.target = "_blank";
            a.rel = "noopener noreferrer";
          }
          a.textContent = `${link.label} ↗`;
          list.append(a);
        }
      }
      sec.append(list);
      body.append(sec);
    }

    drawer.hidden = false;
    if (drawerBackdrop) drawerBackdrop.hidden = false;
  }

  function openItem(item, options = {}) {
    if (!item) return;
    hideHoverCard();
    if (!options.push) {
      if (document.activeElement instanceof HTMLElement) {
        lastTriggerEl = document.activeElement;
      }
      drawerStack = [{ item, figure: options.figure ?? null }];
    } else {
      const top = drawerStack[drawerStack.length - 1];
      if (!top || top.item.key !== item.key) {
        drawerStack.push({
          item,
          figure: options.figure ?? top?.figure ?? null,
        });
      }
    }
    renderDrawer();
    const closeBtn = drawerEl?.querySelector(".spec-inspector-close");
    if (closeBtn instanceof HTMLElement)
      closeBtn.focus({ preventScroll: true });
  }

  async function openSpecRef(specRef, options = {}) {
    const target = await resolveSpecPeekItem(specRef, options.contextRoot);
    if (target) {
      openItem(target, { figure: options.figure, push: Boolean(options.push) });
      return true;
    }
    return false;
  }

  function decorateInlineSvg(svg) {
    if (!svg || svg.dataset.inspectorBound === "1") return;
    svg.dataset.inspectorBound = "1";
    for (const node of svg.querySelectorAll("[data-diagram-node]")) {
      node.setAttribute("tabindex", "0");
      node.setAttribute("role", "button");
      const label =
        node.getAttribute("data-diagram-label") ??
        node.getAttribute("data-diagram-node") ??
        "図の要素";
      node.setAttribute("aria-label", `${label} の詳細を表示`);
    }
    for (const edge of svg.querySelectorAll(
      "[data-diagram-edge], [data-diagram-edge-label]",
    )) {
      edge.setAttribute("tabindex", "0");
      edge.setAttribute("role", "button");
      const label =
        edge.getAttribute("data-diagram-label") ??
        `${edge.getAttribute("data-from") ?? ""} から ${edge.getAttribute("data-to") ?? ""}`;
      edge.setAttribute("aria-label", `${label} の接続詳細を表示`);
    }
  }

  function scanDiagrams() {
    for (const svg of document.querySelectorAll(
      ".spec-document .diagram svg.diagram-svg",
    )) {
      decorateInlineSvg(svg);
    }
  }

  document.addEventListener("jiku:diagram-rendered", (event) => {
    const figure =
      event.target instanceof Element ? event.target.closest(".diagram") : null;
    if (figure) {
      delete figure.__jikuPayloadCache;
      const svg = figure.querySelector("svg.diagram-svg");
      if (svg) decorateInlineSvg(svg);
    }
  });

  document.addEventListener("pointerover", (event) => {
    if (
      event.pointerType === "touch" ||
      !(event.target instanceof Element) ||
      event.target.closest("[data-jiku-annotation-mode]")
    )
      return;
    const node = event.target.closest(
      ".spec-document .diagram svg.diagram-svg [data-diagram-node]",
    );
    if (node) {
      const svg = node.closest("svg.diagram-svg");
      if (node === activeHoverEl && hoverCard && !hoverCard.hidden) {
        clearTimeout(hoverTimer);
        if (svg && activeDiagramSvg !== svg) {
          const nodeId = node.getAttribute("data-diagram-node");
          if (nodeId) applyNodeSpotlight(svg, nodeId);
        }
        return;
      }
      const figure = node.closest(".diagram");
      if (svg && figure) {
        const nodeId = node.getAttribute("data-diagram-node");
        if (nodeId) applyNodeSpotlight(svg, nodeId);
        const item = lookupNodeItem(figure, node);
        showHoverCard(node, item, "クリックで詳細ドロワーを開く →");
      }
      return;
    }
    const edge = event.target.closest(
      ".spec-document .diagram svg.diagram-svg [data-diagram-edge], .spec-document .diagram svg.diagram-svg [data-diagram-edge-label]",
    );
    if (edge) {
      const svg = edge.closest("svg.diagram-svg");
      if (edge === activeHoverEl && hoverCard && !hoverCard.hidden) {
        clearTimeout(hoverTimer);
        if (svg && activeDiagramSvg !== svg) {
          applyEdgeSpotlight(svg, edge);
        }
        return;
      }
      const figure = edge.closest(".diagram");
      if (svg && figure) {
        applyEdgeSpotlight(svg, edge);
        const item = lookupEdgeItem(figure, edge);
        showHoverCard(edge, item, "クリックで接続詳細を開く →");
      }
      return;
    }
    const specLink = event.target.closest(
      ".spec-document a[data-spec-ref]:not([data-reader-hint])",
    );
    if (specLink) {
      if (specLink === activeHoverEl && hoverCard && !hoverCard.hidden) {
        clearTimeout(hoverTimer);
        return;
      }
      const specRef = specLink.getAttribute("data-spec-ref");
      if (!specRef) return;
      void resolveSpecPeekItem(specRef, specLink).then((item) => {
        if (
          item &&
          specLink.matches(":hover") &&
          !specLink.closest("[data-jiku-annotation-mode]")
        ) {
          showHoverCard(
            specLink,
            item,
            "Alt+クリックでドロワー表示 / クリックで移動",
          );
        }
      });
    }
  });

  document.addEventListener("pointerout", (event) => {
    if (!(event.target instanceof Element)) return;
    const interactive = event.target.closest(
      "[data-diagram-node], [data-diagram-edge], [data-diagram-edge-label], a[data-spec-ref]",
    );
    if (!interactive) return;
    const next = event.relatedTarget;
    if (next instanceof Element && interactive.contains(next)) return;
    if (interactive.closest("svg.diagram-svg")) {
      clearSpotlight(interactive.closest("svg.diagram-svg"));
    }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(hideHoverCard, HOVER_CLOSE_DELAY);
  });

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const node = event.target.closest(
      ".spec-document .diagram svg.diagram-svg [data-diagram-node]",
    );
    if (node) {
      const figure = node.closest(".diagram");
      const item = lookupNodeItem(figure, node);
      if (item) {
        event.preventDefault();
        openItem(item, { figure, push: false });
      }
      return;
    }
    const edge = event.target.closest(
      ".spec-document .diagram svg.diagram-svg [data-diagram-edge], .spec-document .diagram svg.diagram-svg [data-diagram-edge-label]",
    );
    if (edge) {
      const figure = edge.closest(".diagram");
      const item = lookupEdgeItem(figure, edge);
      if (item) {
        event.preventDefault();
        openItem(item, { figure, push: false });
      }
      return;
    }
    const specLink = event.target.closest(".spec-document a[data-spec-ref]");
    if (specLink && event.altKey) {
      const specRef = specLink.getAttribute("data-spec-ref");
      if (specRef) {
        event.preventDefault();
        void openSpecRef(specRef, { contextRoot: specLink, push: false });
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hideHoverCard();
      closeDrawer();
      return;
    }
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target instanceof Element
    ) {
      const target = event.target.closest(
        ".spec-document .diagram svg.diagram-svg [data-diagram-node], .spec-document .diagram svg.diagram-svg [data-diagram-edge], .spec-document .diagram svg.diagram-svg [data-diagram-edge-label]",
      );
      if (target) {
        event.preventDefault();
        const figure = target.closest(".diagram");
        const item = target.hasAttribute("data-diagram-node")
          ? lookupNodeItem(figure, target)
          : lookupEdgeItem(figure, target);
        if (item) openItem(item, { figure, push: false });
      }
    }
  });

  function repositionOnScroll() {
    if (!activeHoverEl || !hoverCard || hoverCard.hidden) return;
    if (!activeHoverEl.isConnected) {
      hideHoverCard();
      return;
    }
    const rect = activeHoverEl.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      hideHoverCard();
      return;
    }
    positionHoverCard(rect);
  }

  function scheduleReposition() {
    if (!activeHoverEl || !hoverCard || hoverCard.hidden) return;
    if (repositionRaf) return;
    repositionRaf = requestAnimationFrame(() => {
      repositionRaf = 0;
      repositionOnScroll();
    });
  }

  window.addEventListener("scroll", scheduleReposition, {
    capture: true,
    passive: true,
  });
  window.addEventListener("resize", scheduleReposition);

  globalThis.__jikuClearPeekCache = clearPeekCache;
  globalThis.__jikuInspector = {
    openItem,
    openSpecRef,
    showHoverCard,
    hideHoverCard,
    close: closeDrawer,
    clearPeekCache,
    getStack: () => drawerStack.map((e) => e.item),
    isOpen: () => Boolean(drawerEl && !drawerEl.hidden),
    scanDiagrams,
  };

  scanDiagrams();
})();
