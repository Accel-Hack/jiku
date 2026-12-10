// Shared by the SPA and the offline HTML export. Links also work without JavaScript.
(() => {
  const TOOLTIP_GAP_PX = 4;
  const TOOLTIP_CLOSE_DELAY_MS = 200;
  if (window.__jikuReaderHintsBound) return;
  window.__jikuReaderHintsBound = true;
  let anchor;
  let activeRectIndex = 0;
  let anchorMultiLine = false;
  let bubble;
  let bubbleWidth = 0;
  let bubbleHeight = 0;
  let closeTimer;
  let positionRaf = 0;
  function nonEmptyRects(el) {
    return Array.from(el.getClientRects()).filter(
      (r) => r.width > 0 && r.height > 0,
    );
  }
  function pickRectIndex(el, point) {
    const rects = nonEmptyRects(el);
    anchorMultiLine = rects.length > 1;
    if (rects.length <= 1 || !point) return 0;
    const hit = rects.findIndex(
      (r) =>
        point.x >= r.left &&
        point.x <= r.right &&
        point.y >= r.top &&
        point.y <= r.bottom,
    );
    if (hit !== -1) return hit;
    let bestIndex = 0;
    let bestDist = Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const dx = Math.max(r.left - point.x, 0, point.x - r.right);
      const dy = Math.max(r.top - point.y, 0, point.y - r.bottom);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = i;
      }
    }
    return bestIndex;
  }
  function anchorRect() {
    if (!anchor.isConnected) return null;
    const rects = nonEmptyRects(anchor);
    if (rects.length === 0) return null;
    anchorMultiLine = rects.length > 1;
    return rects[activeRectIndex] ?? rects[0];
  }
  function hintKind(link) {
    if (
      link.classList.contains("glossary-term") ||
      link.getAttribute("href")?.startsWith("#term:")
    ) {
      return "term";
    }
    if (
      link.target === "_blank" ||
      /^https?:\/\//i.test(link.getAttribute("href") ?? "")
    ) {
      return "external";
    }
    return "link";
  }
  function buildBubbleContent(link, kind) {
    const hintText = link.dataset.readerHint ?? "";
    const head = document.createElement("span");
    head.className = "reader-hint-head";
    const badge = document.createElement("span");
    badge.className = "reader-hint-badge";
    badge.textContent =
      kind === "term"
        ? "用語"
        : kind === "external"
          ? "外部リンク"
          : "リンク先";
    head.append(badge);
    if (kind === "term") {
      const termLabel = (link.textContent ?? "").trim();
      if (termLabel && termLabel !== hintText) {
        const term = document.createElement("strong");
        term.className = "reader-hint-term";
        term.textContent = termLabel;
        head.append(term);
      }
    }
    const body = document.createElement("span");
    body.className = "reader-hint-body";
    const text = document.createElement("span");
    text.textContent = hintText;
    body.append(text);
    if (kind !== "term") {
      const arrow = document.createElement("span");
      arrow.className = "reader-hint-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = kind === "external" ? "↗" : "→";
      body.append(arrow);
    }
    return [head, body];
  }
  let pendingRemeasure = false;
  function hide() {
    clearTimeout(closeTimer);
    if (positionRaf) {
      cancelAnimationFrame(positionRaf);
      positionRaf = 0;
    }
    pendingRemeasure = false;
    if (!anchor) return;
    anchor.title = anchor.dataset.readerHint;
    anchor.removeAttribute("aria-describedby");
    bubble.remove();
    anchor = bubble = undefined;
    activeRectIndex = 0;
    anchorMultiLine = false;
    bubbleWidth = 0;
    bubbleHeight = 0;
  }
  function show(link, point) {
    clearTimeout(closeTimer);
    if (link === anchor) {
      if (point && anchorMultiLine) {
        const nextIndex = pickRectIndex(link, point);
        if (nextIndex !== activeRectIndex) {
          activeRectIndex = nextIndex;
          position();
        }
      }
      return;
    }
    hide();
    anchor = link;
    activeRectIndex = pickRectIndex(link, point);
    const kind = hintKind(link);
    bubble = document.createElement("span");
    bubble.className = "reader-hint";
    bubble.id = "jiku:reader-hint";
    bubble.dataset.hintKind = kind;
    bubble.setAttribute("role", "tooltip");
    bubble.style.left = `${TOOLTIP_GAP_PX}px`;
    bubble.style.top = `${TOOLTIP_GAP_PX}px`;
    bubble.append(...buildBubbleContent(link, kind));
    link.removeAttribute("title");
    link.setAttribute("aria-describedby", bubble.id);
    link.closest(".spec-document").append(bubble);
    bubbleWidth = bubble.offsetWidth;
    bubbleHeight = bubble.offsetHeight;
    position();
  }
  function position(remeasure = false) {
    if (!anchor || !bubble) return;
    const rect = anchorRect();
    if (!rect || rect.bottom < 0 || rect.top > innerHeight) return hide();
    if (remeasure || bubbleWidth === 0 || bubbleHeight === 0) {
      bubble.style.left = `${TOOLTIP_GAP_PX}px`;
      bubble.style.top = `${TOOLTIP_GAP_PX}px`;
      bubbleWidth = bubble.offsetWidth;
      bubbleHeight = bubble.offsetHeight;
    }
    const vw = document.documentElement.clientWidth;
    const left = Math.max(
      TOOLTIP_GAP_PX,
      Math.min(rect.left, vw - bubbleWidth - TOOLTIP_GAP_PX),
    );
    const top =
      rect.bottom + bubbleHeight + TOOLTIP_GAP_PX <= innerHeight
        ? rect.bottom + TOOLTIP_GAP_PX
        : Math.max(TOOLTIP_GAP_PX, rect.top - bubbleHeight - TOOLTIP_GAP_PX);
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  }
  function schedulePosition(remeasure = false) {
    if (!anchor) return;
    if (remeasure) pendingRemeasure = true;
    if (positionRaf) return;
    positionRaf = requestAnimationFrame(() => {
      positionRaf = 0;
      const shouldRemeasure = pendingRemeasure;
      pendingRemeasure = false;
      position(shouldRemeasure);
    });
  }
  const linkAt = (target) =>
    target instanceof Element &&
    target.closest(".spec-document a[data-reader-hint]");
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const link = linkAt(event.target);
    if (link) show(link, { x: event.clientX, y: event.clientY });
    else if (bubble?.contains(event.target)) clearTimeout(closeTimer);
  });
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || !anchor || !anchorMultiLine) return;
    if (!anchor.contains(event.target)) return;
    const nextIndex = pickRectIndex(anchor, {
      x: event.clientX,
      y: event.clientY,
    });
    if (nextIndex !== activeRectIndex) {
      activeRectIndex = nextIndex;
      position();
    }
  });
  document.addEventListener("pointerout", (event) => {
    if (
      !anchor ||
      (!anchor.contains(event.target) && !bubble.contains(event.target))
    )
      return;
    clearTimeout(closeTimer);
    if (anchor !== document.activeElement)
      closeTimer = setTimeout(hide, TOOLTIP_CLOSE_DELAY_MS);
  });
  document.addEventListener("focusin", (event) => {
    const link = linkAt(event.target);
    if (link) show(link);
    else hide();
  });
  document.addEventListener("focusout", (event) => {
    if (anchor === event.target) hide();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });
  document.addEventListener("click", hide);
  const onResize = () => schedulePosition(true);
  const onScroll = () => schedulePosition(false);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });
})();
