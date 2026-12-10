// Both the hosted reader and the standalone HTML upgrade the same static map.
if (!customElements.get("jiku-screen-flow")) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ZOOM_STEPS = [0.15, 0.25, 0.35, 0.5, 0.65, 0.8, 1, 1.2, 1.4];
  const TONE_LABELS = {
    normal: "通常遷移",
    error: "エラー・異常系",
    secondary: "補助・戻り",
  };
  const HOTSPOT_COLORS = [
    "#2563eb",
    "#059669",
    "#7c3aed",
    "#0284c7",
    "#d97706",
    "#db2777",
  ];
  const TRIGGER_STYLES = {
    auto: { label: "自動・認可ガード", color: "#d97706", dash: "6 4" },
    timer: { label: "タイマー・失効", color: "#0284c7", dash: "3 4" },
    system: { label: "システム・エラー", color: "#dc2626", dash: "6 3" },
    external: { label: "外部・通知・リンク", color: "#7c3aed", dash: "2 4" },
    browser: { label: "ブラウザ・URL", color: "#475569", dash: "5 4" },
  };

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (v === true) node.setAttribute(k, "");
      else node.setAttribute(k, String(v));
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      node.append(
        typeof child === "string" ? document.createTextNode(child) : child,
      );
    }
    return node;
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function createArrowDefs(markerId) {
    const defs = svgEl("defs");
    const marker = svgEl("marker", {
      id: markerId,
      viewBox: "0 0 8 8",
      refX: "8",
      refY: "4",
      markerWidth: "6",
      markerHeight: "6",
      orient: "auto",
    });
    marker.append(
      svgEl("path", { d: "M0 0 L8 4 L0 8 Z", fill: "context-stroke" }),
    );
    defs.append(marker);
    return defs;
  }

  function isOverlayKind(kind) {
    return kind === "modal" || kind === "drawer" || kind === "dialog";
  }

  function hasControlChars(value) {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return true;
    }
    return false;
  }

  let flowInstanceSeq = 0;

  function isSafeHref(url) {
    return (
      typeof url === "string" &&
      url.length > 0 &&
      !hasControlChars(url) &&
      /^(?:https?:\/\/|\/(?![/\\])|\.\.?\/|#)/i.test(url)
    );
  }

  function isSafeHttpHref(url) {
    return (
      typeof url === "string" &&
      !hasControlChars(url) &&
      /^https?:\/\//i.test(url)
    );
  }

  function isSafeImageSrc(url) {
    return (
      typeof url === "string" &&
      !hasControlChars(url) &&
      /^(?:https?:\/\/|\/(?![/\\])|\.\.?\/|data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml);base64,)/i.test(
        url,
      )
    );
  }

  customElements.define(
    "jiku-screen-flow",
    class extends HTMLElement {
      instanceId = ++flowInstanceSeq;
      currentView = "interactive";
      activeArea = "";
      renderedMapKey = "";
      selectedScreenId = "";
      focusTrail = [];
      zoomScale = 1;
      overviewZoomMode = "fit";
      activeJourneyId = null;
      journeyStepIndex = -1;
      journeyTimer = null;
      flowData = null;
      printMedia = null;
      isPrinting = false;
      focusArrowRaf = 0;

      connectedCallback() {
        this.flowData = this.readFlowData();
        this.printMedia =
          typeof window.matchMedia === "function"
            ? window.matchMedia("print")
            : null;
        this.currentView = this.normalizeView(
          this.dataset.defaultView || "interactive",
        );
        this.activeArea =
          this.dataset.initialArea || this.flowData?.initialArea || "";
        this.selectedScreenId =
          this.dataset.initial || this.flowData?.initial || "";
        if (this.flowData?.hasAreas && this.activeArea) {
          this.renderedMapKey = `area:${this.activeArea}`;
        }

        const toolbar = this.querySelector("[data-flow-toolbar]");
        if (toolbar) toolbar.hidden = false;
        const journeyBar = this.querySelector("[data-flow-journey-bar]");
        if (journeyBar) {
          journeyBar.hidden = false;
          this.activeJourneyId = this.flowData?.journeys?.[0]?.id ?? null;
        }

        const hashScreen = this.screenIdFromHash(location.hash);
        if (hashScreen) {
          this.selectedScreenId = hashScreen;
          const screen = this.flowData?.screens?.[hashScreen];
          if (screen?.area && this.flowData?.hasAreas) {
            this.activeArea = screen.area;
          }
          if (this.currentView === "overview") {
            this.currentView = "interactive";
          }
        }
        if (this.selectedScreenId) {
          this.focusTrail = [this.selectedScreenId];
        }

        this.applyView(this.currentView);
        this.syncSelection();
        this.applyFilters();

        this.resize = new ResizeObserver(() => {
          this.revealSelected();
          this.resizeOverview();
          if (this.currentView === "focus") {
            this.scheduleFocusArrows();
          }
        });
        const viewport = this.querySelector(".flow-viewport");
        if (viewport) this.resize.observe(viewport);
        const ovViewport = this.querySelector("[data-flow-overview-viewport]");
        if (ovViewport) {
          this.resize.observe(ovViewport);
          window.addEventListener("resize", this.resizeOverview);
        }
        const focusView = this.querySelector("[data-flow-focus]");
        if (focusView) this.resize.observe(focusView);
        this.printMedia?.addEventListener?.("change", this.handlePrintChange);
        window.addEventListener("beforeprint", this.handlePrintChange);
        window.addEventListener("afterprint", this.handlePrintChange);
        window.addEventListener("hashchange", this.syncSelection);
        window.addEventListener("popstate", this.syncSelection);
        document.addEventListener("jiku:screen-flow-goto", this.handleGoto);
        document.addEventListener("click", this.handleDocumentClick);
        this.addEventListener("click", this.handleClick);
        this.addEventListener("change", this.handleChange);
        this.addEventListener("input", this.handleInput);
        this.addEventListener("keydown", this.handleKeyDown);
        this.addEventListener("pointerover", this.handlePointerOver);
        this.addEventListener("pointerout", this.handlePointerOut);
        this.addEventListener("focusin", this.handleFocusIn);
        this.addEventListener("focusout", this.handleFocusOut);
      }

      disconnectedCallback() {
        this.stopJourney();
        if (this.focusArrowRaf) {
          cancelAnimationFrame(this.focusArrowRaf);
          this.focusArrowRaf = 0;
        }
        this.resize?.disconnect();
        window.removeEventListener("resize", this.resizeOverview);
        this.printMedia?.removeEventListener?.(
          "change",
          this.handlePrintChange,
        );
        window.removeEventListener("beforeprint", this.handlePrintChange);
        window.removeEventListener("afterprint", this.handlePrintChange);
        window.removeEventListener("hashchange", this.syncSelection);
        window.removeEventListener("popstate", this.syncSelection);
        document.removeEventListener("jiku:screen-flow-goto", this.handleGoto);
        document.removeEventListener("click", this.handleDocumentClick);
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("change", this.handleChange);
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("keydown", this.handleKeyDown);
        this.removeEventListener("pointerover", this.handlePointerOver);
        this.removeEventListener("pointerout", this.handlePointerOut);
        this.removeEventListener("focusin", this.handleFocusIn);
        this.removeEventListener("focusout", this.handleFocusOut);
      }

      handlePrintChange = (event) => {
        if (event?.type === "beforeprint") this.isPrinting = true;
        else if (event?.type === "afterprint") this.isPrinting = false;
        else if (typeof event?.matches === "boolean")
          this.isPrinting = event.matches;
        this.updateOverviewFilters(this.isPrinting);
        this.applyOverviewZoom(this.isPrinting);
      };

      readFlowData() {
        const script = this.querySelector(
          'script[type="application/json"][data-screen-flow-data]',
        );
        if (!script) return null;
        try {
          return JSON.parse(script.textContent || "");
        } catch {
          return null;
        }
      }

      normalizeView(view) {
        const hasAreas = Boolean(this.flowData?.hasAreas);
        if (view === "overview") return hasAreas ? "overview" : "interactive";
        if (view === "focus" || view === "matrix" || view === "interactive") {
          return view;
        }
        return "interactive";
      }

      screenIdFromHash(hash) {
        const raw = (hash || "").replace(/^#/, "");
        const prefix = this.flowData?.anchorPrefix;
        if (!raw || !prefix || !raw.startsWith(prefix)) return null;
        const candidate = raw.slice(prefix.length);
        return this.flowData?.screens?.[candidate] ? candidate : null;
      }

      anchorIdForScreen(screenId) {
        return `${this.flowData?.anchorPrefix || `screen:${this.dataset.prefix || ""}:`}${screenId}`;
      }

      getFilterState() {
        return {
          hideErrors: Boolean(
            this.querySelector("[data-flow-hide-errors]")?.checked,
          ),
          hideOverlays: Boolean(
            this.querySelector("[data-flow-hide-overlays]")?.checked,
          ),
          hideHubs: Boolean(
            this.querySelector("[data-flow-hide-hubs]")?.checked,
          ),
          showCross:
            this.querySelector("[data-flow-show-cross]")?.checked !== false,
          search: (this.querySelector("[data-flow-search]")?.value || "")
            .trim()
            .toLowerCase(),
        };
      }

      isScreenHiddenByFilter(screenId, filters) {
        const screen = this.flowData?.screens?.[screenId];
        if (!screen) return false;
        if (filters.hideOverlays && isOverlayKind(screen.kind)) return true;
        if (filters.hideHubs && screen.scope === "shared") return true;
        return false;
      }

      isTransitionHiddenByFilter(tr, filters) {
        if (filters.hideErrors && tr.tone === "error") return true;
        if (this.isScreenHiddenByFilter(tr.from, filters)) return true;
        if (tr.to && this.isScreenHiddenByFilter(tr.to, filters)) return true;
        return false;
      }

      pushFocusTrail(screenId) {
        if (!screenId) return;
        const last = this.focusTrail[this.focusTrail.length - 1];
        if (last !== screenId) {
          this.focusTrail.push(screenId);
          if (this.focusTrail.length > 40) {
            this.focusTrail = this.focusTrail.slice(-40);
          }
        }
      }

      syncFocusTrailTo(screenId) {
        if (!screenId) return;
        const len = this.focusTrail.length;
        if (len > 0 && this.focusTrail[len - 1] === screenId) return;
        if (len >= 2 && this.focusTrail[len - 2] === screenId) {
          this.focusTrail.pop();
          return;
        }
        this.pushFocusTrail(screenId);
      }

      focusSelectedNodeOrArea() {
        const node = this.selectedScreenId
          ? this.querySelector(
              `a.flow-node[data-screen="${CSS.escape(this.selectedScreenId)}"]`,
            )
          : null;
        if (node && !node.closest("[hidden]")) {
          node.focus({ preventScroll: true });
          return;
        }
        const areaBtn = this.querySelector(
          '[data-flow-area][aria-pressed="true"]',
        );
        if (areaBtn && !areaBtn.closest("[hidden]")) {
          areaBtn.focus({ preventScroll: true });
        }
      }

      resolveSameDocumentHistoryUrl(screenHref, targetHash) {
        if (screenHref && isSafeHref(screenHref)) {
          try {
            const resolved = new URL(screenHref, location.href);
            if (
              resolved.origin === location.origin &&
              resolved.pathname === location.pathname &&
              resolved.search === location.search &&
              resolved.hash
            ) {
              return `${resolved.pathname}${resolved.search}${resolved.hash}`;
            }
          } catch {
            // Fall back to fragment-only URL below.
          }
        }
        return targetHash;
      }

      pushHistoryForScreen(screenId) {
        const screen = this.flowData?.screens?.[screenId];
        if (!screen) return;
        const anchorId = this.anchorIdForScreen(screenId);
        const targetHash = `#${anchorId}`;
        if (location.hash === targetHash) return;
        const selections = {};
        for (const map of document.querySelectorAll("jiku-screen-flow")) {
          const active =
            map.querySelector("[aria-current=step]")?.id ||
            (map.selectedScreenId && map.anchorIdForScreen
              ? map.anchorIdForScreen(map.selectedScreenId)
              : "");
          if (active) selections[map.dataset.historyKey] = active;
        }
        selections[this.dataset.historyKey] = anchorId;
        history.pushState(
          { ...history.state, screenFlows: selections },
          "",
          this.resolveSameDocumentHistoryUrl(screen.href, targetHash),
        );
      }

      selectScreenById(screenId, options = {}) {
        const screen = this.flowData?.screens?.[screenId];
        if (!screen) return false;
        this.selectedScreenId = screenId;

        if (options.recordTrail !== false) {
          this.pushFocusTrail(screenId);
        }

        if (
          this.flowData?.hasAreas &&
          this.currentView === "interactive" &&
          this.activeArea !== "__all__" &&
          screen.area &&
          screen.area !== this.activeArea &&
          options.switchArea !== false
        ) {
          this.setActiveArea(screen.area, { preserveSelection: true });
        }

        if (options.pushHistory !== false) {
          this.pushHistoryForScreen(screenId);
        }

        this.syncSelection(screenId, {
          moveFocusCenter: Boolean(options.focusCenter),
        });
        const node = this.querySelector(
          `a.flow-node[data-screen="${CSS.escape(screenId)}"]`,
        );
        if (options.focus && node && !node.closest("[hidden]")) {
          node.focus({ preventScroll: true });
        }
        if (
          options.openDrawer ||
          (options.syncDrawer && globalThis.__jikuInspector?.isOpen?.())
        ) {
          this.openScreenDrawer(screenId, Boolean(options.pushDrawer));
        }
        return true;
      }

      openScreenDrawer(screenId, push = false) {
        const item = this.flowData?.inspector?.nodes?.[screenId];
        if (item && globalThis.__jikuInspector?.openItem) {
          globalThis.__jikuInspector.openItem(item, { push });
        }
      }

      openAreaEdgeDrawer(edgeKey) {
        const item = this.flowData?.areaEdgeInspectors?.[edgeKey];
        if (item && globalThis.__jikuInspector?.openItem) {
          globalThis.__jikuInspector.openItem(item, { push: false });
        }
      }

      handleGoto = (event) => {
        const screenId = event?.detail?.screenId;
        const href = event?.detail?.href || "";
        if (!screenId) return;
        if (href) {
          const hashIdx = href.indexOf("#");
          if (hashIdx !== -1) {
            const hashPart = href.slice(hashIdx + 1);
            const prefix = this.flowData?.anchorPrefix;
            if (
              prefix &&
              hashPart.startsWith("screen:") &&
              !hashPart.startsWith(prefix)
            ) {
              return;
            }
          }
        }
        const targetScreen = this.flowData?.screens?.[screenId];
        if (!targetScreen) return;
        if (this.currentView === "overview" || this.currentView === "matrix") {
          if (
            targetScreen.area &&
            this.flowData?.hasAreas &&
            this.activeArea !== "__all__"
          ) {
            this.activeArea = targetScreen.area;
          }
          this.applyView("interactive");
        }
        const matched = this.selectScreenById(screenId, {
          pushHistory: true,
          focus: false,
          syncDrawer: true,
          pushDrawer: true,
        });
        if (matched && event?.detail?.scrollIntoView) {
          this.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      };

      applyView(view, options = {}) {
        const normalized = this.normalizeView(view);
        this.currentView = normalized;
        this.dataset.view = normalized;
        for (const btn of this.querySelectorAll("[data-flow-view]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.flowView === normalized),
          );
        }

        const overview = this.querySelector("[data-flow-overview]");
        const viewport = this.querySelector("[data-flow-viewport]");
        const focus = this.querySelector("[data-flow-focus]");
        const matrix = this.querySelector("[data-flow-matrix]");
        const mapChrome = this.querySelectorAll("[data-flow-map-chrome]");

        if (overview) overview.hidden = normalized !== "overview";
        if (viewport) viewport.hidden = normalized !== "interactive";
        for (const chrome of mapChrome) {
          chrome.hidden = normalized !== "interactive";
        }
        if (focus) focus.hidden = normalized !== "focus";
        if (normalized !== "focus") {
          const arrowSvg = this.querySelector("[data-focus-arrows]");
          if (arrowSvg) arrowSvg.replaceChildren();
        }
        if (matrix) matrix.hidden = normalized !== "matrix";

        if (normalized === "interactive") {
          if (this.flowData?.hasAreas) {
            this.ensureAreaCanvasRendered();
          }
          this.syncSelection(this.selectedScreenId);
          this.applyFilters();
          this.revealSelected();
        } else if (normalized === "focus") {
          this.renderFocusView({ moveFocus: Boolean(options.focusCenter) });
        } else if (normalized === "overview") {
          this.updateOverviewFilters();
          this.applyOverviewZoom();
        } else if (normalized === "matrix") {
          this.applyFilters();
        }
      }

      setActiveArea(areaId, options = {}) {
        if (!this.flowData?.hasAreas) return;
        const valid =
          areaId === "__all__" ||
          Boolean(this.flowData?.layouts?.byArea?.[areaId]);
        if (!valid) return;
        this.activeArea = areaId;
        for (const btn of this.querySelectorAll("[data-flow-area]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.flowArea === areaId),
          );
        }
        const crossWrap = this.querySelector("[data-flow-cross-toggle-wrap]");
        if (crossWrap) crossWrap.hidden = areaId !== "__all__";

        this.renderAreaCanvas(areaId);

        if (areaId === "__all__") {
          this.fitZoomToViewport(0.15);
        } else {
          this.fitZoomToViewport(0.68);
        }

        if (!options.preserveSelection && areaId !== "__all__") {
          const areaObj = this.flowData.areas?.find((a) => a.id === areaId);
          const currentScreen = this.flowData.screens?.[this.selectedScreenId];
          if (areaObj?.screenIds?.length && currentScreen?.area !== areaId) {
            this.selectedScreenId = areaObj.screenIds[0];
            this.pushFocusTrail(this.selectedScreenId);
            if (options.pushHistory) {
              this.pushHistoryForScreen(this.selectedScreenId);
            }
          }
        }
        this.syncSelection(this.selectedScreenId);
        this.applyFilters();
        this.revealSelected();
      }

      ensureAreaCanvasRendered() {
        if (!this.flowData?.hasAreas) return;
        const areaId =
          this.activeArea || this.flowData.areas?.[0]?.id || "__all__";
        const key = areaId === "__all__" ? "__all__" : `area:${areaId}`;
        for (const btn of this.querySelectorAll("[data-flow-area]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.flowArea === areaId),
          );
        }
        const crossWrap = this.querySelector("[data-flow-cross-toggle-wrap]");
        if (crossWrap) crossWrap.hidden = areaId !== "__all__";

        if (this.renderedMapKey !== key) {
          this.renderAreaCanvas(areaId);
          if (areaId === "__all__") {
            this.fitZoomToViewport(0.15);
          } else {
            this.fitZoomToViewport(0.68);
          }
        }
      }

      createScreenNodeElement(pos, screen) {
        const fallbackHref = `#${this.anchorIdForScreen(screen.id)}`;
        const node = el("a", {
          id: this.anchorIdForScreen(screen.id),
          class: "flow-node",
          href: isSafeHref(screen.href) ? screen.href : fallbackHref,
          "data-screen": screen.id,
          "data-screen-area": screen.area,
          "data-area-color":
            screen.areaColorIndex !== undefined
              ? String(screen.areaColorIndex)
              : undefined,
          "data-screen-kind": screen.kind,
          "data-screen-scope": screen.scope || "local",
          "data-progress": screen.progress,
          "data-roles": screen.roles?.join(","),
          title: screen.path
            ? `${screen.title} (${screen.path})`
            : screen.title,
        });
        node.style.left = `${pos.x}px`;
        node.style.top = `${pos.y}px`;
        node.style.width = `${pos.width}px`;
        node.style.height = `${pos.height}px`;

        const head = el("span", { class: "flow-node-head" });
        head.append(
          el(
            "small",
            {},
            screen.kindLabel ? `${screen.id} · ${screen.kindLabel}` : screen.id,
          ),
        );
        if (screen.scope === "shared") {
          head.append(el("span", { class: "flow-hub-tag" }, "共通ハブ"));
        }
        if (screen.progress && screen.progressLabel) {
          head.append(
            el(
              "span",
              {
                class: `flow-progress-dot progress-${screen.progress}`,
                title: screen.progressLabel,
              },
              screen.progressLabel,
            ),
          );
        }
        node.append(head, el("strong", {}, screen.title));
        if (screen.path) {
          node.append(el("code", { class: "flow-path" }, screen.path));
        }
        return node;
      }

      createPortalElement(portal) {
        let pNode;
        if (portal.kind === "area") {
          pNode = el(
            "button",
            {
              type: "button",
              class: `flow-portal-node flow-portal-${portal.direction}`,
              "data-portal-key": portal.key,
              "data-portal-area": portal.targetAreaId,
              "data-portal-screen": portal.targetScreenId,
              "data-area-color":
                portal.colorIndex !== undefined
                  ? String(portal.colorIndex)
                  : undefined,
            },
            el(
              "small",
              {},
              portal.direction === "in"
                ? `← ${portal.count}件の遷移元`
                : `→ ${portal.count}件の遷移先`,
            ),
            el("strong", {}, portal.title),
          );
        } else if (isSafeHref(portal.href)) {
          const isHttpPortal = isSafeHttpHref(portal.href);
          const kindCaption = isHttpPortal ? "外部リンク" : "外部仕様";
          pNode = el(
            "a",
            {
              class: "flow-portal-node flow-portal-external",
              "data-portal-key": portal.key,
              href: portal.href,
              target: isHttpPortal ? "_blank" : undefined,
              rel: isHttpPortal ? "noopener noreferrer" : undefined,
              "data-spec-ref": portal.ref?.startsWith("spec://")
                ? portal.ref
                : undefined,
            },
            el("small", {}, `${kindCaption} ↗ (${portal.count}件)`),
            el("strong", {}, portal.title),
          );
        } else {
          pNode = el(
            "div",
            {
              class: "flow-portal-node flow-portal-external",
              "data-portal-key": portal.key,
            },
            el("small", {}, `コード参照 (${portal.count}件)`),
            el("strong", {}, portal.title),
          );
        }
        pNode.style.left = `${portal.x}px`;
        pNode.style.top = `${portal.y}px`;
        pNode.style.width = `${portal.width}px`;
        pNode.style.height = `${portal.height}px`;
        return pNode;
      }

      renderAreaCanvas(areaId) {
        const viewport = this.querySelector("[data-flow-viewport]");
        const layouts = this.flowData?.layouts;
        if (!viewport || !layouts) return;

        const markerId = `arrow-dyn-${this.instanceId}`;
        if (areaId === "__all__") {
          const full = layouts.clusteredFull;
          if (!full) return;
          this.renderedMapKey = "__all__";
          const stage = el("div", {
            class: "flow-zoom-stage",
            "data-flow-zoom-stage": "",
          });
          stage.style.width = `${full.width}px`;
          stage.style.height = `${full.height}px`;

          const graph = el("div", {
            class: "flow-graph flow-cluster-graph",
            "data-flow-graph": "",
            "data-base-width": String(full.width),
            "data-base-height": String(full.height),
          });
          graph.style.width = `${full.width}px`;
          graph.style.height = `${full.height}px`;

          // Area cluster frames behind nodes
          for (const frame of full.clusters) {
            const box = el("div", {
              class: "flow-cluster-frame",
              "data-cluster-area": frame.areaId,
              "data-area-color": String(frame.colorIndex),
            });
            box.style.left = `${frame.x}px`;
            box.style.top = `${frame.y}px`;
            box.style.width = `${frame.width}px`;
            box.style.height = `${frame.height}px`;
            const headerBtn = el(
              "button",
              {
                type: "button",
                class: "flow-cluster-header",
                "data-cluster-drill": frame.areaId,
                title: `${frame.title} 領域のみに絞り込む`,
              },
              el("strong", {}, frame.title),
              el(
                "span",
                { class: "flow-cluster-count" },
                `${frame.screenCount}画面 · 絞り込む →`,
              ),
            );
            box.append(headerBtn);
            graph.append(box);
          }

          const svg = svgEl("svg", {
            "aria-hidden": "true",
            width: full.width,
            height: full.height,
            viewBox: `0 0 ${full.width} ${full.height}`,
          });
          svg.append(createArrowDefs(markerId));

          for (const e of full.crossEdges) {
            const dx = e.x2 - e.x1;
            const dy = e.y2 - e.y1;
            const cx1 = e.x1 + dx * 0.35;
            const cy1 = e.y1 + dy * 0.08 - 18;
            const cx2 = e.x2 - dx * 0.35;
            const cy2 = e.y2 - dy * 0.08 - 18;
            svg.append(
              svgEl("path", {
                class: "flow-cross-edge",
                "data-edge-index": String(e.index),
                "data-from": e.from,
                "data-to": e.to || "",
                "data-portal-key": e.portalKey,
                "data-tone": e.tone,
                "data-cross-edge": "true",
                d: `M ${e.x1} ${e.y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${e.x2} ${e.y2}`,
                "marker-end": `url(#${markerId})`,
              }),
            );
          }

          for (const e of full.intraEdges) {
            svg.append(
              svgEl("polyline", {
                "data-edge-index": String(e.index),
                "data-from": e.from,
                "data-to": e.to,
                "data-tone": e.tone,
                points: e.points.map((p) => `${p.x},${p.y}`).join(" "),
                "marker-end": `url(#${markerId})`,
              }),
            );
          }

          graph.append(svg);

          for (const pos of full.nodes) {
            const screen = this.flowData.screens?.[pos.id];
            if (!screen) continue;
            graph.append(this.createScreenNodeElement(pos, screen));
          }

          for (const portal of full.portals || []) {
            graph.append(this.createPortalElement(portal));
          }

          stage.append(graph);
          viewport.replaceChildren(stage);
          viewport.dispatchEvent(
            new CustomEvent("jiku:sync-role-lens", { bubbles: true }),
          );
          return;
        }

        const sub = layouts.byArea?.[areaId];
        if (!sub) return;
        this.renderedMapKey = `area:${areaId}`;

        const stage = el("div", {
          class: "flow-zoom-stage",
          "data-flow-zoom-stage": "",
        });
        stage.style.width = `${sub.width}px`;
        stage.style.height = `${sub.height}px`;

        const graph = el("div", {
          class: "flow-graph flow-area-graph",
          "data-flow-graph": "",
          "data-base-width": String(sub.width),
          "data-base-height": String(sub.height),
        });
        graph.style.width = `${sub.width}px`;
        graph.style.height = `${sub.height}px`;

        const svg = svgEl("svg", {
          "aria-hidden": "true",
          width: sub.width,
          height: sub.height,
          viewBox: `0 0 ${sub.width} ${sub.height}`,
        });
        svg.append(createArrowDefs(markerId));

        for (const e of sub.edges) {
          svg.append(
            svgEl("polyline", {
              "data-edge-index": String(e.index),
              "data-from": e.from,
              "data-to": e.to || "",
              "data-portal-key": e.portalKey,
              "data-portal-dir": e.portalDirection,
              "data-tone": e.tone,
              points: e.points.map((p) => `${p.x},${p.y}`).join(" "),
              "marker-end": `url(#${markerId})`,
            }),
          );
        }
        graph.append(svg);

        for (const pos of sub.nodes) {
          const screen = this.flowData.screens?.[pos.id];
          if (!screen) continue;
          graph.append(this.createScreenNodeElement(pos, screen));
        }

        for (const portal of sub.portals) {
          graph.append(this.createPortalElement(portal));
        }

        stage.append(graph);
        viewport.replaceChildren(stage);
        viewport.dispatchEvent(
          new CustomEvent("jiku:sync-role-lens", { bubbles: true }),
        );
      }

      resizeOverview = () => {
        if (
          this.currentView === "overview" ||
          this.isPrinting ||
          this.printMedia?.matches
        ) {
          this.applyOverviewZoom(this.isPrinting);
        }
      };

      applyOverviewZoom(forcePrint = false) {
        const viewport = this.querySelector("[data-flow-overview-viewport]");
        const stage = this.querySelector("[data-flow-overview-stage]");
        const graph = this.querySelector("[data-flow-overview-graph]");
        if (!viewport || !stage || !graph) return;
        const baseW = Number(graph.dataset.baseWidth || 0);
        const baseH = Number(graph.dataset.baseHeight || 0);
        if (!baseW || !baseH) return;
        const isPrint = forcePrint || Boolean(this.printMedia?.matches);
        let scale = 1;
        if (
          (isPrint || this.overviewZoomMode === "fit") &&
          viewport.clientWidth > 0
        ) {
          scale = Math.min(1, viewport.clientWidth / baseW);
          if (!isPrint) {
            scale = Math.min(scale, (window.innerHeight * 0.8) / baseH);
          }
        }
        stage.style.width = `${Math.ceil(baseW * scale)}px`;
        stage.style.height = `${Math.ceil(baseH * scale)}px`;
        if (scale === 1) {
          graph.style.transform = "";
        } else {
          graph.style.transform = `scale(${scale})`;
          graph.style.transformOrigin = "0 0";
        }
        for (const btn of this.querySelectorAll("[data-overview-zoom]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.overviewZoom === this.overviewZoomMode),
          );
        }
      }

      setZoom(scale) {
        const clamped = Math.max(
          0.15,
          Math.min(1.4, Math.round(scale * 100) / 100),
        );
        this.zoomScale = clamped;
        const graph = this.querySelector("[data-flow-graph]");
        const stage = this.querySelector("[data-flow-zoom-stage]");
        const label = this.querySelector("[data-flow-zoom-label]");
        if (label) label.textContent = `${Math.round(clamped * 100)}%`;
        if (!graph || !stage) return;
        const baseW = Number(graph.dataset.baseWidth || 0);
        const baseH = Number(graph.dataset.baseHeight || 0);
        if (!baseW || !baseH) return;
        stage.style.width = `${Math.ceil(baseW * clamped)}px`;
        stage.style.height = `${Math.ceil(baseH * clamped)}px`;
        if (clamped === 1) {
          graph.style.transform = "";
        } else {
          graph.style.transform = `scale(${clamped})`;
          graph.style.transformOrigin = "0 0";
        }
      }

      fitZoomToViewport(minScale = 0.15) {
        const viewport = this.querySelector("[data-flow-viewport]");
        const graph = this.querySelector("[data-flow-graph]");
        if (!viewport || !graph) return;
        const baseW = Number(graph.dataset.baseWidth || 0);
        const availW = viewport.clientWidth - 20;
        if (!baseW || availW <= 0) {
          this.setZoom(1);
          return;
        }
        const ratio = Math.min(1, Math.max(minScale, availW / baseW));
        this.setZoom(ratio);
      }

      stepZoom(direction) {
        const cur = this.zoomScale;
        if (direction === "in") {
          const next = ZOOM_STEPS.find((s) => s > cur + 0.02);
          this.setZoom(next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]);
        } else {
          const prev = [...ZOOM_STEPS].reverse().find((s) => s < cur - 0.02);
          this.setZoom(prev ?? ZOOM_STEPS[0]);
        }
      }

      createFocusInteractiveTrigger(tr, attrs, children) {
        if (tr.isExternal) {
          const safeHref = isSafeHref(tr.toHref) ? tr.toHref : null;
          if (safeHref) {
            const isHttp = isSafeHttpHref(safeHref);
            return el(
              "a",
              {
                ...attrs,
                href: safeHref,
                target: isHttp ? "_blank" : undefined,
                rel: isHttp ? "noopener noreferrer" : undefined,
                "data-spec-ref": tr.toRef?.startsWith("spec://")
                  ? tr.toRef
                  : undefined,
              },
              ...children,
            );
          }
          return el("div", attrs, ...children);
        }
        return el(
          "button",
          {
            type: "button",
            ...attrs,
            "data-focus-goto": tr.to,
          },
          ...children,
        );
      }

      renderFocusView(options = {}) {
        const container = this.querySelector("[data-flow-focus]");
        if (!container || !this.flowData) return;
        const screenId =
          this.selectedScreenId ||
          this.flowData.initial ||
          this.flowData.screenOrder?.[0];
        const screen = this.flowData.screens?.[screenId];
        if (!screen) return;

        this.syncFocusTrailTo(screenId);

        const filters = this.getFilterState();
        const allIncoming = (this.flowData.transitions || []).filter(
          (t) => t.to === screenId,
        );
        const allOutgoing = (this.flowData.transitions || []).filter(
          (t) => t.from === screenId,
        );
        const isCurrentHub = screen.scope === "shared";
        const isCurrentOverlay = isOverlayKind(screen.kind);

        const incoming = allIncoming.filter((t) => {
          if (filters.hideErrors && t.tone === "error") return false;
          const src = this.flowData.screens?.[t.from];
          if (!src) return false;
          if (
            filters.hideOverlays &&
            !isCurrentOverlay &&
            isOverlayKind(src.kind)
          )
            return false;
          if (filters.hideHubs && !isCurrentHub && src.scope === "shared")
            return false;
          return true;
        });

        const outgoing = allOutgoing.filter((t) => {
          if (filters.hideErrors && t.tone === "error") return false;
          if (t.to) {
            const dst = this.flowData.screens?.[t.to];
            if (!dst) return false;
            if (
              filters.hideOverlays &&
              !isCurrentOverlay &&
              isOverlayKind(dst.kind)
            )
              return false;
            if (filters.hideHubs && !isCurrentHub && dst.scope === "shared")
              return false;
          }
          return true;
        });

        const uiOutgoing = outgoing.filter(
          (t) => !t.trigger || t.trigger === "ui",
        );
        const nonUiOutgoing = outgoing.filter(
          (t) => t.trigger && t.trigger !== "ui",
        );

        // Trail bar
        const trailBar = el("div", {
          class: "flow-focus-trail",
          "data-flow-focus-trail": "",
        });
        const backBtn = el(
          "button",
          {
            type: "button",
            class: "filter-pill",
            "data-focus-back": "",
            disabled: this.focusTrail.length <= 1,
          },
          "← 戻る",
        );
        const crumbs = el("div", {
          class: "flow-trail-crumbs",
          "data-focus-crumbs": "",
        });
        const trail = this.focusTrail.length ? this.focusTrail : [screenId];
        const startIdx = Math.max(0, trail.length - 8);
        if (startIdx > 0) {
          crumbs.append(el("span", { class: "flow-trail-sep" }, "… ›"));
        }
        for (let i = startIdx; i < trail.length; i++) {
          const tid = trail[i];
          const tScreen = this.flowData.screens?.[tid];
          if (i > startIdx) {
            crumbs.append(el("span", { class: "flow-trail-sep" }, "›"));
          }
          if (i === trail.length - 1) {
            crumbs.append(
              el(
                "span",
                { class: "flow-trail-current" },
                tScreen?.title || tid,
              ),
            );
          } else {
            crumbs.append(
              el(
                "button",
                {
                  type: "button",
                  class: "flow-trail-chip",
                  "data-focus-trail-index": String(i),
                },
                tScreen?.title || tid,
              ),
            );
          }
        }
        const countsText = `遷移元 ${incoming.length}件 · 画面操作 ${uiOutgoing.length}件${nonUiOutgoing.length > 0 ? ` · 画面外トリガー ${nonUiOutgoing.length}件` : ""}`;
        const counts = el("span", { class: "flow-focus-counts" }, countsText);
        trailBar.append(backBtn, crumbs, counts);

        // Left column: Incoming
        const inCol = el("section", {
          class: "flow-focus-col",
          "aria-label": "遷移元の画面",
        });
        const hiddenInCount = allIncoming.length - incoming.length;
        inCol.append(
          el(
            "h4",
            { class: "flow-focus-col-title" },
            `遷移元（${incoming.length}件${hiddenInCount > 0 ? ` / 絞込除外 ${hiddenInCount}` : ""}）`,
          ),
        );
        if (incoming.length === 0) {
          inCol.append(
            el(
              "p",
              { class: "flow-focus-empty" },
              hiddenInCount > 0
                ? "フィルタ条件により遷移元が非表示になっています。"
                : "この画面への遷移元はありません。",
            ),
          );
        } else {
          const cards = el("div", { class: "flow-focus-cards" });
          for (const tr of incoming) {
            const src = this.flowData.screens?.[tr.from];
            if (!src) continue;
            const crossArea =
              this.flowData.hasAreas && src.area && src.area !== screen.area;
            const top = el(
              "span",
              { class: "flow-focus-edge-top" },
              el("strong", {}, src.title),
            );
            if (tr.trigger && tr.trigger !== "ui") {
              top.append(
                el(
                  "span",
                  {
                    class: "flow-trigger-badge",
                    "data-trigger": tr.trigger,
                  },
                  tr.triggerLabel ||
                    TRIGGER_STYLES[tr.trigger]?.label ||
                    tr.trigger,
                ),
              );
            }
            if (crossArea && src.areaTitle) {
              top.append(
                el(
                  "span",
                  {
                    class: "flow-area-chip",
                    "data-area-color": String(src.areaColorIndex ?? 0),
                  },
                  src.areaTitle,
                ),
              );
            }
            if (tr.tone !== "normal") {
              top.append(
                el(
                  "span",
                  {
                    class: `spec-badge ${tr.tone === "error" ? "warning" : "subtle"}`,
                  },
                  TONE_LABELS[tr.tone] || tr.tone,
                ),
              );
            }
            cards.append(
              el(
                "button",
                {
                  type: "button",
                  class: `flow-focus-edge-card tone-${tr.tone}`,
                  "data-focus-goto": src.id,
                },
                top,
                el(
                  "span",
                  { class: "flow-focus-edge-cond" },
                  tr.action ? `${tr.action} — ${tr.condition}` : tr.condition,
                ),
                el("span", { class: "flow-focus-edge-id" }, src.id),
              ),
            );
          }
          inCol.append(cards);
        }

        // Center visual screen card
        const center = el("article", {
          class: "flow-focus-center",
          "data-focus-center": "",
          tabindex: "-1",
          "data-area-color":
            screen.areaColorIndex !== undefined
              ? String(screen.areaColorIndex)
              : undefined,
        });
        const headBar = el("div", { class: "flow-focus-head-bar" });
        const badges = el("div", { class: "flow-focus-badges" });
        if (screen.areaTitle) {
          badges.append(
            el(
              "button",
              {
                type: "button",
                class: "flow-area-chip",
                "data-area-color": String(screen.areaColorIndex ?? 0),
                "data-focus-open-area": screen.area,
                title: `${screen.areaTitle} 領域のマップを開く`,
              },
              screen.areaTitle,
            ),
          );
        }
        if (screen.scope === "shared") {
          badges.append(el("span", { class: "flow-hub-tag" }, "共通ハブ"));
        }
        if (screen.kindLabel) {
          badges.append(
            el("span", { class: "spec-badge subtle" }, screen.kindLabel),
          );
        }
        if (screen.progress && screen.progressLabel) {
          badges.append(
            el(
              "span",
              { class: `spec-badge progress-${screen.progress}` },
              screen.progressLabel,
            ),
          );
        }
        const idRow = el(
          "div",
          { class: "flow-focus-id-row" },
          el("code", {}, screen.id),
        );
        if (screen.roles?.length) {
          for (const r of screen.roles) {
            idRow.append(el("span", { class: "spec-badge subtle" }, r));
          }
        }
        headBar.append(badges, idRow);
        center.append(headBar);

        // Browser-chrome screen mockup / image frame
        const frame = el("div", { class: "flow-focus-screen-frame" });
        const chrome = el(
          "div",
          { class: "flow-focus-chrome" },
          el(
            "span",
            { class: "flow-focus-dots", "aria-hidden": "true" },
            el("i"),
            el("i"),
            el("i"),
          ),
          el(
            "code",
            { class: "flow-focus-url" },
            screen.path || `/${screen.id}`,
          ),
          screen.kindLabel
            ? el("span", { class: "flow-focus-kind-pill" }, screen.kindLabel)
            : null,
        );
        frame.append(chrome);

        const hasSafeImage = isSafeImageSrc(screen.imageUrl);
        if (hasSafeImage) {
          const imgBody = el("div", { class: "flow-focus-img-body" });
          const imgStage = el("div", { class: "flow-focus-img-stage" });
          const imgNode = el("img", {
            src: screen.imageUrl,
            alt: screen.imageAlt || screen.title,
            loading: "lazy",
          });
          imgNode.addEventListener("load", () => this.scheduleFocusArrows());
          imgNode.addEventListener("error", () => this.scheduleFocusArrows());
          imgStage.append(imgNode);

          const pinned = uiOutgoing.filter((t) => Boolean(t.hotspot));
          const unpinned = uiOutgoing.filter((t) => !t.hotspot);
          for (const tr of pinned) {
            const numIdx = uiOutgoing.indexOf(tr);
            const colorIdx = String(numIdx % 6);
            const hs = tr.hotspot;
            const label = hs.label || tr.action || tr.condition;
            const isZone = hs.width !== undefined && hs.height !== undefined;
            const hotspotAria = `${numIdx + 1}. ${label} → ${tr.toLabel}`;
            const triggerEl = this.createFocusInteractiveTrigger(
              tr,
              {
                class: isZone ? "flow-hotspot-zone" : "flow-hotspot-pin",
                "data-focus-src-key": `ui-${tr.index}`,
                "data-hotspot-color": colorIdx,
                title: hotspotAria,
                "aria-label": hotspotAria,
              },
              [
                el(
                  "span",
                  { class: "flow-hotspot-pin-num" },
                  String(numIdx + 1),
                ),
                !isZone
                  ? el("span", { class: "flow-hotspot-pin-label" }, label)
                  : null,
              ],
            );
            triggerEl.style.left = `${hs.x}%`;
            triggerEl.style.top = `${hs.y}%`;
            if (isZone) {
              triggerEl.style.width = `${hs.width}%`;
              triggerEl.style.height = `${hs.height}%`;
            }
            imgStage.append(triggerEl);
          }
          imgBody.append(imgStage);

          if (unpinned.length > 0) {
            const rowsWrap = el(
              "div",
              { class: "flow-mock-rows" },
              el(
                "span",
                { class: "flow-mock-rows-caption" },
                "その他の画面操作（クリックで遷移）",
              ),
            );
            for (const tr of unpinned) {
              const numIdx = uiOutgoing.indexOf(tr);
              const colorIdx = String(numIdx % 6);
              const label = tr.action || tr.condition;
              const arrowLabel = tr.isExternal
                ? isSafeHref(tr.toHref)
                  ? "外部 ↗"
                  : "参照"
                : "クリック →";
              rowsWrap.append(
                this.createFocusInteractiveTrigger(
                  tr,
                  {
                    class: "flow-mock-row-btn flow-mock-btn",
                    "data-focus-src-key": `ui-${tr.index}`,
                    "data-hotspot-color": colorIdx,
                  },
                  [
                    el(
                      "span",
                      {
                        class: "flow-hotspot-num",
                        "data-hotspot-color": colorIdx,
                      },
                      String(numIdx + 1),
                    ),
                    el("span", { class: "flow-mock-row-label" }, label),
                    el("span", { class: "flow-mock-row-arrow" }, arrowLabel),
                  ],
                ),
              );
            }
            imgBody.append(rowsWrap);
          }
          frame.append(imgBody);
        } else {
          const wire = el("div", { class: "flow-mock-wireframe" });
          const wireHead = el("div", { class: "flow-mock-wire-head" });
          const wireTitle = el("div", { class: "flow-mock-wire-title" });
          if (screen.areaTitle) {
            wireTitle.append(
              el("span", { class: "flow-mock-wire-kicker" }, screen.areaTitle),
            );
          }
          wireTitle.append(
            el("h4", { class: "flow-focus-title" }, screen.title),
          );
          if (screen.summary || screen.preview?.heading) {
            wireTitle.append(
              el(
                "p",
                { class: "flow-focus-summary" },
                screen.summary || screen.preview?.heading || "",
              ),
            );
          }
          wireHead.append(wireTitle);

          const headerUi = uiOutgoing.slice(0, 2);
          const bodyUi = uiOutgoing.slice(2);
          if (headerUi.length > 0) {
            const ctaStack = el("div", { class: "flow-mock-actions-stack" });
            headerUi.forEach((tr, idx) => {
              const colorIdx = String(idx % 6);
              const label = tr.hotspot?.label || tr.action || tr.condition;
              ctaStack.append(
                this.createFocusInteractiveTrigger(
                  tr,
                  {
                    class: `flow-mock-cta flow-mock-btn ${idx === 0 ? "is-primary" : "is-secondary"}`,
                    "data-focus-src-key": `ui-${tr.index}`,
                    "data-hotspot-color": colorIdx,
                  },
                  [
                    el(
                      "span",
                      {
                        class: "flow-hotspot-num",
                        "data-hotspot-color": colorIdx,
                      },
                      String(idx + 1),
                    ),
                    el("span", {}, label),
                  ],
                ),
              );
            });
            wireHead.append(ctaStack);
          }
          wire.append(wireHead);

          if (screen.preview) {
            wire.append(
              el(
                "div",
                { class: "flow-focus-preview" },
                el("strong", {}, screen.preview.heading),
                el("p", {}, screen.preview.body),
              ),
            );
          }

          if (bodyUi.length > 0) {
            const rowsWrap = el(
              "div",
              { class: "flow-mock-rows" },
              el(
                "span",
                { class: "flow-mock-rows-caption" },
                "画面内の操作要素（クリックで遷移）",
              ),
            );
            bodyUi.forEach((tr, idx) => {
              const numIdx = idx + headerUi.length;
              const colorIdx = String(numIdx % 6);
              const label = tr.hotspot?.label || tr.action || tr.condition;
              rowsWrap.append(
                this.createFocusInteractiveTrigger(
                  tr,
                  {
                    class: "flow-mock-row-btn flow-mock-btn",
                    "data-focus-src-key": `ui-${tr.index}`,
                    "data-hotspot-color": colorIdx,
                  },
                  [
                    el(
                      "span",
                      {
                        class: "flow-hotspot-num",
                        "data-hotspot-color": colorIdx,
                      },
                      String(numIdx + 1),
                    ),
                    el("span", { class: "flow-mock-row-label" }, label),
                    el("span", { class: "flow-mock-row-arrow" }, "クリック →"),
                  ],
                ),
              );
            });
            wire.append(rowsWrap);
          }

          const coveredTargets = new Set(
            uiOutgoing.map((t) => t.to).filter(Boolean),
          );
          const extraMocks = (screen.mockActions || []).filter(
            (ma) => !coveredTargets.has(ma.goto),
          );
          if (extraMocks.length > 0) {
            const extraWrap = el(
              "div",
              { class: "flow-mock-rows" },
              el(
                "span",
                { class: "flow-mock-rows-caption" },
                "モック操作（クリックで遷移）",
              ),
            );
            for (const ma of extraMocks) {
              extraWrap.append(
                el(
                  "button",
                  {
                    type: "button",
                    class: "flow-mock-row-btn flow-mock-btn",
                    "data-focus-goto": ma.goto,
                  },
                  el("span", { class: "flow-mock-row-label" }, ma.label),
                  el("span", { class: "flow-mock-row-arrow" }, "クリック →"),
                ),
              );
            }
            wire.append(extraWrap);
          }

          if (uiOutgoing.length === 0 && extraMocks.length === 0) {
            wire.append(
              el(
                "div",
                { class: "flow-mock-wire-empty" },
                "画面内の操作による直接遷移は定義されていません",
              ),
            );
          }
          frame.append(wire);
        }
        center.append(frame);

        // Dedicated separated Non-UI Trigger panel below the screen frame
        if (nonUiOutgoing.length > 0) {
          const nonUiPanel = el("section", {
            class: "flow-nonui-panel",
            "aria-label": "画面外トリガーによる遷移",
          });
          nonUiPanel.append(
            el(
              "div",
              { class: "flow-nonui-head" },
              el("strong", {}, "画面外トリガー（画面クリック以外の遷移）"),
              el("span", {}, "自動・タイマー・システム・外部・ブラウザ"),
            ),
          );
          const list = el("div", { class: "flow-nonui-list" });
          for (const tr of nonUiOutgoing) {
            list.append(
              this.createFocusInteractiveTrigger(
                tr,
                {
                  class: "flow-nonui-chip",
                  "data-focus-src-key": `nonui-${tr.index}`,
                  "data-trigger": tr.trigger,
                },
                [
                  el(
                    "span",
                    {
                      class: "flow-trigger-badge",
                      "data-trigger": tr.trigger,
                    },
                    tr.triggerLabel ||
                      TRIGGER_STYLES[tr.trigger]?.label ||
                      tr.trigger,
                  ),
                  el("span", { class: "flow-nonui-cond" }, tr.condition),
                  el(
                    "span",
                    { class: "flow-nonui-arrow", "aria-hidden": "true" },
                    "→",
                  ),
                ],
              ),
            );
          }
          nonUiPanel.append(list);
          center.append(nonUiPanel);
        }

        const footer = el(
          "div",
          { class: "flow-focus-footer-actions" },
          el(
            "button",
            {
              type: "button",
              class: "filter-pill",
              "data-focus-show-map": screen.id,
            },
            "マップで表示",
          ),
          el(
            "button",
            {
              type: "button",
              class: "filter-pill",
              "data-focus-open-drawer": screen.id,
            },
            "右ドロワー詳細",
          ),
        );
        if (isSafeHref(screen.refHref)) {
          const isHttpRef = isSafeHttpHref(screen.refHref);
          footer.append(
            el(
              "a",
              {
                class: "flow-focus-spec-link",
                href: screen.refHref,
                target: isHttpRef ? "_blank" : undefined,
                rel: isHttpRef ? "noopener noreferrer" : undefined,
                "data-spec-ref": screen.ref?.startsWith("spec://")
                  ? screen.ref
                  : undefined,
              },
              `${isHttpRef ? "外部リンク" : "詳細仕様"}: ${screen.refLabel || screen.ref} ↗`,
            ),
          );
        } else if (screen.refLabel) {
          footer.append(
            el(
              "span",
              { class: "flow-focus-code-ref" },
              "実装参照: ",
              el("code", {}, screen.refLabel),
            ),
          );
        }
        center.append(footer);

        // Right column: Outgoing grouped by UI vs Non-UI trigger
        const outCol = el("section", {
          class: "flow-focus-col flow-focus-out-col",
          "aria-label": "遷移先の画面",
        });
        const hiddenOutCount = allOutgoing.length - outgoing.length;

        const buildOutgoingCard = (tr, keyAttr, numIdx) => {
          const isNonUi = Boolean(tr.trigger && tr.trigger !== "ui");
          const colorIdx = numIdx !== null ? String(numIdx % 6) : undefined;
          const prefixNodes = [];
          if (numIdx !== null) {
            prefixNodes.push(
              el(
                "span",
                { class: "flow-hotspot-num", "data-hotspot-color": colorIdx },
                String(numIdx + 1),
              ),
            );
          }
          if (isNonUi) {
            prefixNodes.push(
              el(
                "span",
                { class: "flow-trigger-badge", "data-trigger": tr.trigger },
                tr.triggerLabel ||
                  TRIGGER_STYLES[tr.trigger]?.label ||
                  tr.trigger,
              ),
            );
          }

          if (tr.isExternal) {
            const safeToHref = isSafeHref(tr.toHref) ? tr.toHref : null;
            const isHttpTarget = Boolean(
              safeToHref && isSafeHttpHref(safeToHref),
            );
            const badgeLabel = safeToHref
              ? isHttpTarget
                ? "外部リンク"
                : "外部仕様"
              : "コード参照";
            const top = el(
              "span",
              { class: "flow-focus-edge-top" },
              ...prefixNodes,
              el("strong", {}, safeToHref ? `${tr.toLabel} ↗` : tr.toLabel),
              el("span", { class: "spec-badge subtle" }, badgeLabel),
            );
            const condEl = el(
              "span",
              { class: "flow-focus-edge-cond" },
              tr.action ? `${tr.action} — ${tr.condition}` : tr.condition,
            );
            const baseAttrs = {
              class: `flow-focus-edge-card flow-focus-external tone-${tr.tone}${isNonUi ? " is-nonui" : ""}`,
              "data-focus-target-key": keyAttr,
              "data-hotspot-color": colorIdx,
              "data-trigger": isNonUi ? tr.trigger : undefined,
            };
            return safeToHref
              ? el(
                  "a",
                  {
                    ...baseAttrs,
                    href: safeToHref,
                    target: isHttpTarget ? "_blank" : undefined,
                    rel: isHttpTarget ? "noopener noreferrer" : undefined,
                    "data-spec-ref": tr.toRef?.startsWith("spec://")
                      ? tr.toRef
                      : undefined,
                  },
                  top,
                  condEl,
                )
              : el("div", baseAttrs, top, condEl);
          }

          const dst = tr.to ? this.flowData.screens?.[tr.to] : null;
          if (!dst) return null;
          const crossArea =
            this.flowData.hasAreas && dst.area && dst.area !== screen.area;
          const top = el(
            "span",
            { class: "flow-focus-edge-top" },
            ...prefixNodes,
            el("strong", {}, `${dst.title} →`),
          );
          if (crossArea && dst.areaTitle) {
            top.append(
              el(
                "span",
                {
                  class: "flow-area-chip",
                  "data-area-color": String(dst.areaColorIndex ?? 0),
                },
                dst.areaTitle,
              ),
            );
          }
          if (tr.tone !== "normal") {
            top.append(
              el(
                "span",
                {
                  class: `spec-badge ${tr.tone === "error" ? "warning" : "subtle"}`,
                },
                TONE_LABELS[tr.tone] || tr.tone,
              ),
            );
          }
          return el(
            "button",
            {
              type: "button",
              class: `flow-focus-edge-card tone-${tr.tone}${isNonUi ? " is-nonui" : ""}`,
              "data-focus-goto": dst.id,
              "data-focus-target-key": keyAttr,
              "data-hotspot-color": colorIdx,
              "data-trigger": isNonUi ? tr.trigger : undefined,
            },
            top,
            el(
              "span",
              { class: "flow-focus-edge-cond" },
              tr.action ? `${tr.action} — ${tr.condition}` : tr.condition,
            ),
            el("span", { class: "flow-focus-edge-id" }, dst.id),
          );
        };

        if (outgoing.length === 0) {
          outCol.append(
            el(
              "h4",
              { class: "flow-focus-col-title" },
              `遷移先（0件${hiddenOutCount > 0 ? ` / 絞込除外 ${hiddenOutCount}` : ""}）`,
            ),
            el(
              "p",
              { class: "flow-focus-empty" },
              hiddenOutCount > 0
                ? "フィルタ条件により遷移先が非表示になっています。"
                : "この画面からの遷移先はありません。",
            ),
          );
        } else {
          if (uiOutgoing.length > 0) {
            const grp = el("div", { class: "flow-focus-out-group" });
            grp.append(
              el(
                "h4",
                { class: "flow-focus-col-title" },
                `画面操作による遷移先（${uiOutgoing.length}件${hiddenOutCount > 0 && nonUiOutgoing.length === 0 ? ` / 絞込除外 ${hiddenOutCount}` : ""}）`,
              ),
            );
            const cards = el("div", { class: "flow-focus-cards" });
            uiOutgoing.forEach((tr, idx) => {
              const card = buildOutgoingCard(tr, `ui-${tr.index}`, idx);
              if (card) cards.append(card);
            });
            grp.append(cards);
            outCol.append(grp);
          }
          if (nonUiOutgoing.length > 0) {
            const grp = el("div", { class: "flow-focus-out-group" });
            grp.append(
              el(
                "h4",
                { class: "flow-focus-col-title" },
                `画面外トリガーによる遷移先（${nonUiOutgoing.length}件${hiddenOutCount > 0 ? ` / 絞込除外 ${hiddenOutCount}` : ""}）`,
              ),
            );
            const cards = el("div", { class: "flow-focus-cards" });
            for (const tr of nonUiOutgoing) {
              const card = buildOutgoingCard(tr, `nonui-${tr.index}`, null);
              if (card) cards.append(card);
            }
            grp.append(cards);
            outCol.append(grp);
          }
        }

        const arrowSvg = svgEl("svg", {
          class: "flow-focus-arrows",
          "data-focus-arrows": "",
          "aria-hidden": "true",
        });
        const stage = el(
          "div",
          { class: "flow-focus-stage", "data-flow-focus-stage": "" },
          arrowSvg,
          inCol,
          center,
          outCol,
        );
        container.replaceChildren(trailBar, stage);
        if (options.moveFocus && !container.hidden) {
          center.focus({ preventScroll: true });
        }
        this.scheduleFocusArrows();
      }

      scheduleFocusArrows() {
        if (this.focusArrowRaf) cancelAnimationFrame(this.focusArrowRaf);
        this.focusArrowRaf = requestAnimationFrame(() => {
          this.focusArrowRaf = 0;
          this.drawFocusArrows();
        });
      }

      drawFocusArrows() {
        const stage = this.querySelector("[data-flow-focus-stage]");
        const svg = stage?.querySelector("[data-focus-arrows]");
        if (!stage || !svg) return;
        const container = this.querySelector("[data-flow-focus]");
        if (!container || container.hidden) {
          svg.replaceChildren();
          return;
        }
        const stageRect = stage.getBoundingClientRect();
        if (stageRect.width < 720 || stageRect.height < 40) {
          svg.replaceChildren();
          return;
        }
        const w = Math.ceil(stageRect.width);
        const h = Math.ceil(stageRect.height);

        const targets = new Map();
        for (const elNode of stage.querySelectorAll(
          "[data-focus-target-key]",
        )) {
          targets.set(elNode.dataset.focusTargetKey, elNode);
        }
        const centerRect = stage
          .querySelector("[data-focus-center]")
          ?.getBoundingClientRect();
        const imgStageRect = stage
          .querySelector(".flow-focus-img-stage")
          ?.getBoundingClientRect();

        const measuredPairs = [];
        for (const srcEl of stage.querySelectorAll("[data-focus-src-key]")) {
          const key = srcEl.dataset.focusSrcKey;
          const dstEl = key ? targets.get(key) : null;
          if (!dstEl) continue;
          const sr = srcEl.getBoundingClientRect();
          const dr = dstEl.getBoundingClientRect();
          if (sr.width === 0 || dr.width === 0) continue;
          measuredPairs.push({ key, srcEl, sr, dr });
        }

        svg.setAttribute("width", String(w));
        svg.setAttribute("height", String(h));
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

        const markerPrefix = `farr-${this.instanceId}`;
        const defs = svgEl("defs");
        const createdMarkers = new Set();
        const ensureMarker = (id, color) => {
          if (createdMarkers.has(id)) return id;
          createdMarkers.add(id);
          const m = svgEl("marker", {
            id,
            viewBox: "0 0 8 8",
            refX: "7",
            refY: "4",
            markerWidth: "6",
            markerHeight: "6",
            orient: "auto",
          });
          m.append(svgEl("path", { d: "M0 0.6 L7.5 4 L0 7.4 Z", fill: color }));
          defs.append(m);
          return id;
        };

        const group = svgEl("g");
        for (const { key, srcEl, sr, dr } of measuredPairs) {
          const clippedRight =
            imgStageRect && srcEl.closest(".flow-focus-img-stage")
              ? Math.min(sr.right, imgStageRect.right)
              : sr.right;
          // Only draw when target sits to the right of source (3-column layout)
          if (dr.left <= clippedRight - 6) continue;

          const x1 = Math.round((clippedRight - stageRect.left + 2) * 10) / 10;
          const y1 =
            Math.round((sr.top + sr.height / 2 - stageRect.top) * 10) / 10;
          const x2 = Math.round((dr.left - stageRect.left - 3) * 10) / 10;
          const y2 =
            Math.round((dr.top + dr.height / 2 - stageRect.top) * 10) / 10;

          const isNonUi = key.startsWith("nonui-");
          const trig = (srcEl.dataset.trigger || "").replace(
            /[^a-z0-9_-]/gi,
            "",
          );
          const colorIdx = Number(srcEl.dataset.hotspotColor || 0);
          const color = isNonUi
            ? TRIGGER_STYLES[trig]?.color || "#64748b"
            : HOTSPOT_COLORS[colorIdx % HOTSPOT_COLORS.length];
          const dash = isNonUi ? TRIGGER_STYLES[trig]?.dash || "5 4" : null;
          const markerId = ensureMarker(
            `${markerPrefix}-${isNonUi ? trig || "nonui" : `c${colorIdx % 6}`}`,
            color,
          );

          // Gently route through the dedicated gutter between center frame and right column
          const gutterLeft = centerRect
            ? centerRect.right - stageRect.left
            : (x1 + x2) / 2;
          const gap = Math.max(24, x2 - x1);
          const cx1 =
            x1 < gutterLeft - 12
              ? Math.round((gutterLeft + (x2 - gutterLeft) * 0.25) * 10) / 10
              : Math.round((x1 + gap * 0.48) * 10) / 10;
          const cx2 = Math.round((x2 - Math.min(gap * 0.45, 42)) * 10) / 10;
          const d = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;

          const path = svgEl("path", {
            class: `flow-focus-arrow-path${isNonUi ? " is-nonui" : ""}`,
            "data-focus-arrow-key": key,
            d,
            fill: "none",
            stroke: color,
            "stroke-width": isNonUi ? "1.8" : "2.1",
            "stroke-dasharray": dash || undefined,
            "marker-end": `url(#${markerId})`,
          });
          const dot = svgEl("circle", {
            class: "flow-focus-arrow-dot",
            "data-focus-arrow-key": key,
            cx: x1,
            cy: y1,
            r: "3",
            fill: color,
          });
          group.append(path, dot);
        }
        svg.replaceChildren(defs, group);
      }

      spotlightFocusKey(activeKey) {
        const stage = this.querySelector("[data-flow-focus-stage]");
        if (!stage) return;
        for (const elNode of stage.querySelectorAll(
          "[data-focus-arrow-key], [data-focus-src-key], [data-focus-target-key]",
        )) {
          const k =
            elNode.dataset.focusArrowKey ||
            elNode.dataset.focusSrcKey ||
            elNode.dataset.focusTargetKey;
          if (!activeKey) {
            elNode.dataset.focusState = "";
          } else {
            elNode.dataset.focusState = k === activeKey ? "active" : "dim";
          }
        }
      }

      updateOverviewFilters(forcePrint = false) {
        if (!this.flowData?.hasAreas) return;
        const isPrint = forcePrint || Boolean(this.printMedia?.matches);
        const filters = this.getFilterState();
        const areaEdges = this.flowData.areaEdges || [];
        const visibleByKey = new Map();
        for (const edge of areaEdges) {
          if (isPrint) {
            visibleByKey.set(edge.key, edge.count);
            continue;
          }
          let visibleCount = 0;
          for (const tr of edge.transitions) {
            if (filters.hideErrors && tr.tone === "error") continue;
            if (filters.hideHubs && tr.isHub) continue;
            if (filters.hideOverlays && tr.isOverlay) continue;
            visibleCount += 1;
          }
          visibleByKey.set(edge.key, visibleCount);
        }
        for (const line of this.querySelectorAll("polyline[data-area-edge]")) {
          const count = visibleByKey.get(line.dataset.areaEdge) ?? 0;
          line.dataset.hiddenByFilter =
            !isPrint && count === 0 ? "true" : "false";
        }
        for (const btn of this.querySelectorAll("[data-area-edge-btn]")) {
          const count = visibleByKey.get(btn.dataset.areaEdgeBtn) ?? 0;
          btn.dataset.hiddenByFilter =
            !isPrint && count === 0 ? "true" : "false";
          btn.textContent = `${count}件`;
          const fromTitle = btn.dataset.fromTitle || btn.dataset.fromArea || "";
          const toTitle = btn.dataset.toTitle || btn.dataset.toArea || "";
          if (fromTitle && toTitle) {
            const desc = `${fromTitle} → ${toTitle}（${count}件の遷移）`;
            btn.title = desc;
            btn.setAttribute("aria-label", desc);
          }
        }
      }

      applyFilters = () => {
        const filters = this.getFilterState();
        const hiddenScreens = new Set();

        for (const node of this.querySelectorAll("a.flow-node[data-screen]")) {
          const sid = node.dataset.screen;
          const hidden = sid
            ? this.isScreenHiddenByFilter(sid, filters)
            : false;
          node.dataset.hiddenByFilter = hidden ? "true" : "false";
          if (hidden && sid) hiddenScreens.add(sid);
        }

        const activePortals = new Set();
        const activeExtNodes = new Set();
        for (const line of this.querySelectorAll(
          ".flow-graph polyline[data-from], .flow-graph path[data-from]",
        )) {
          const isError = line.dataset.tone === "error";
          const fromHidden =
            hiddenScreens.has(line.dataset.from) ||
            this.isScreenHiddenByFilter(line.dataset.from, filters);
          const toHidden =
            Boolean(line.dataset.to) &&
            (hiddenScreens.has(line.dataset.to) ||
              this.isScreenHiddenByFilter(line.dataset.to, filters));
          const filteredOut =
            (filters.hideErrors && isError) || fromHidden || toHidden;
          const isCross = line.dataset.crossEdge === "true";
          const crossSuppressed =
            isCross && !filters.showCross && !line.dataset.relation;
          line.dataset.hiddenByFilter =
            filteredOut || crossSuppressed ? "true" : "false";
          if (!filteredOut) {
            if (line.dataset.portalKey) {
              activePortals.add(line.dataset.portalKey);
            }
            if (line.dataset.extTo) {
              activeExtNodes.add(line.dataset.extTo);
            }
          }
        }

        for (const portal of this.querySelectorAll(
          ".flow-portal-node[data-portal-key]",
        )) {
          const key = portal.dataset.portalKey;
          portal.dataset.hiddenByFilter =
            key && !activePortals.has(key) ? "true" : "false";
        }
        for (const extNode of this.querySelectorAll(
          ".flow-portal-node[data-ext-node]",
        )) {
          const key = extNode.dataset.extNode;
          extNode.dataset.hiddenByFilter =
            key && !activeExtNodes.has(key) ? "true" : "false";
        }

        // Update matrix rows
        for (const row of this.querySelectorAll("tr[data-matrix-screen]")) {
          const sid = row.dataset.matrixScreen;
          const screen = sid ? this.flowData?.screens?.[sid] : null;
          let visible = !sid || !this.isScreenHiddenByFilter(sid, filters);
          if (visible && filters.search && screen) {
            const hay =
              `${screen.id} ${screen.title} ${screen.path || ""} ${screen.areaTitle || ""} ${screen.summary || ""}`.toLowerCase();
            visible = hay.includes(filters.search);
          }
          row.hidden = !visible;
        }
        for (const row of this.querySelectorAll("tr[data-matrix-edge]")) {
          const idx = Number(row.dataset.matrixEdge);
          const tr = this.flowData?.transitions?.[idx];
          let visible = !tr || !this.isTransitionHiddenByFilter(tr, filters);
          if (visible && filters.search && tr) {
            const src = this.flowData?.screens?.[tr.from];
            const hay =
              `${tr.from} ${src?.title || ""} ${tr.to || ""} ${tr.toLabel || ""} ${tr.condition} ${tr.action || ""} ${tr.triggerLabel || ""}`.toLowerCase();
            visible = hay.includes(filters.search);
          }
          row.hidden = !visible;
        }

        if (this.currentView === "overview") {
          this.updateOverviewFilters();
        } else if (this.currentView === "focus") {
          this.renderFocusView();
        }
      };

      updateSearchDropdown() {
        const resultsEl = this.querySelector("[data-flow-search-results]");
        const input = this.querySelector("[data-flow-search]");
        if (!resultsEl || !input || !this.flowData) return;
        const q = input.value.trim().toLowerCase();
        if (!q) {
          resultsEl.hidden = true;
          resultsEl.replaceChildren();
          return;
        }
        const scored = [];
        for (const id of this.flowData.screenOrder || []) {
          const s = this.flowData.screens?.[id];
          if (!s) continue;
          const titleL = s.title.toLowerCase();
          const idL = s.id.toLowerCase();
          const pathL = (s.path || "").toLowerCase();
          const areaL = (s.areaTitle || "").toLowerCase();
          const sumL = (s.summary || "").toLowerCase();
          let score = 0;
          if (idL === q || titleL === q) score = 100;
          else if (titleL.startsWith(q) || idL.startsWith(q)) score = 70;
          else if (titleL.includes(q) || idL.includes(q)) score = 50;
          else if (pathL.includes(q)) score = 40;
          else if (areaL.includes(q)) score = 30;
          else if (sumL.includes(q)) score = 20;
          if (score > 0) scored.push({ screen: s, score });
        }
        scored.sort((a, b) => b.score - a.score);
        const top = scored.slice(0, 12);

        resultsEl.replaceChildren();
        if (top.length === 0) {
          resultsEl.append(
            el(
              "p",
              { class: "flow-search-empty", role: "status" },
              "該当する画面がありません",
            ),
          );
        } else {
          const list = el("ul", { class: "flow-search-list" });
          for (const { screen } of top) {
            const row = el("li", { class: "flow-search-item" });
            const mainBtn = el(
              "button",
              {
                type: "button",
                class: "flow-search-pick",
                "data-search-pick": screen.id,
              },
              el(
                "span",
                { class: "flow-search-pick-head" },
                el("strong", {}, screen.title),
                screen.areaTitle
                  ? el(
                      "span",
                      {
                        class: "flow-area-chip",
                        "data-area-color": String(screen.areaColorIndex ?? 0),
                      },
                      screen.areaTitle,
                    )
                  : null,
              ),
              el(
                "span",
                { class: "flow-search-pick-meta" },
                screen.path ? `${screen.id} · ${screen.path}` : screen.id,
              ),
            );
            const focusBtn = el(
              "button",
              {
                type: "button",
                class: "flow-search-focus-btn",
                "data-search-focus": screen.id,
                title: "紙芝居モードで開く",
                "aria-label": `${screen.title} を紙芝居モードで開く`,
              },
              "紙芝居",
            );
            row.append(mainBtn, focusBtn);
            list.append(row);
          }
          resultsEl.append(list);
          if (scored.length > top.length) {
            resultsEl.append(
              el(
                "p",
                { class: "flow-search-more", role: "status" },
                `他 ${scored.length - top.length} 件一致`,
              ),
            );
          }
        }
        resultsEl.hidden = false;
      }

      closeSearchDropdown() {
        const resultsEl = this.querySelector("[data-flow-search-results]");
        if (resultsEl) resultsEl.hidden = true;
      }

      clearJourneyHighlight() {
        for (const elNode of this.querySelectorAll(".flow-journey-active")) {
          elNode.classList.remove("flow-journey-active");
        }
      }

      stopJourney() {
        if (this.journeyTimer) {
          clearInterval(this.journeyTimer);
          this.journeyTimer = null;
        }
        this.journeyStepIndex = -1;
        this.clearJourneyHighlight();
        const playBtn = this.querySelector("[data-journey-play]");
        if (playBtn) playBtn.textContent = "▶ 再生";
        const status = this.querySelector("[data-journey-status]");
        if (status) status.textContent = "";
      }

      advanceJourneyStep() {
        const journey = this.flowData?.journeys?.find(
          (j) => j.id === this.activeJourneyId,
        );
        if (!journey?.steps.length) return;
        this.journeyStepIndex =
          (this.journeyStepIndex + 1) % journey.steps.length;
        const step = journey.steps[this.journeyStepIndex];
        this.selectScreenById(step.screenId, {
          pushHistory: false,
          focus: false,
          syncDrawer: true,
        });
        this.clearJourneyHighlight();
        for (let i = 0; i <= this.journeyStepIndex; i++) {
          const s = journey.steps[i];
          const node = this.querySelector(
            `a.flow-node[data-screen="${CSS.escape(s.screenId)}"]`,
          );
          if (node) node.classList.add("flow-journey-active");
          if (s.edgeIndex !== null && s.edgeIndex !== undefined) {
            const line = this.querySelector(
              `[data-edge-index="${s.edgeIndex}"]`,
            );
            if (line) line.classList.add("flow-journey-active");
          }
        }
        const status = this.querySelector("[data-journey-status]");
        if (status) {
          const cond = step.condition ? `（${step.condition}）` : "";
          status.textContent = `${this.journeyStepIndex + 1} / ${journey.steps.length}: ${step.screenTitle}${cond}`;
        }
      }

      toggleJourneyPlay() {
        if (this.journeyTimer) {
          clearInterval(this.journeyTimer);
          this.journeyTimer = null;
          const playBtn = this.querySelector("[data-journey-play]");
          if (playBtn) playBtn.textContent = "▶ 再生";
          return;
        }
        if (this.currentView === "matrix" || this.currentView === "overview") {
          this.applyView("interactive");
        }
        const playBtn = this.querySelector("[data-journey-play]");
        if (playBtn) playBtn.textContent = "⏸ 一時停止";
        this.advanceJourneyStep();
        this.journeyTimer = setInterval(() => {
          const journey = this.flowData?.journeys?.find(
            (j) => j.id === this.activeJourneyId,
          );
          if (!journey || this.journeyStepIndex + 1 >= journey.steps.length) {
            clearInterval(this.journeyTimer);
            this.journeyTimer = null;
            if (playBtn) playBtn.textContent = "▶ 再生";
            return;
          }
          this.advanceJourneyStep();
        }, 1600);
      }

      handleDocumentClick = (event) => {
        if (
          event.target instanceof Node &&
          !this.querySelector("[data-flow-search-wrap]")?.contains(event.target)
        ) {
          this.closeSearchDropdown();
        }
      };

      handleChange = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        this.applyFilters();
      };

      handleInput = (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches("[data-flow-search]")) {
          this.updateSearchDropdown();
          if (this.currentView === "matrix") {
            this.applyFilters();
          }
        }
      };

      handleKeyDown = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const searchWrap = this.querySelector("[data-flow-search-wrap]");
        if (searchWrap?.contains(target) && event.key === "Escape") {
          const resultsEl = this.querySelector("[data-flow-search-results]");
          if (resultsEl && !resultsEl.hidden) {
            event.preventDefault();
            this.closeSearchDropdown();
            this.querySelector("[data-flow-search]")?.focus();
          }
          return;
        }
        if (target.matches("[data-flow-search]") && event.key === "Enter") {
          const first = this.querySelector("[data-search-pick]");
          if (first) {
            event.preventDefault();
            first.click();
          }
        }
      };

      handlePointerOver = (event) => {
        if (event.pointerType === "touch" || !(event.target instanceof Element))
          return;
        const node = event.target.closest("a.flow-node[data-screen]");
        if (node) {
          const screenId = node.dataset.screen;
          const item = this.flowData?.inspector?.nodes?.[screenId];
          if (item && globalThis.__jikuInspector?.showHoverCard) {
            globalThis.__jikuInspector.showHoverCard(
              node,
              item,
              "クリックで右ドロワーに詳細表示",
            );
          }
          return;
        }
        const areaCard = event.target.closest("[data-overview-area]");
        if (areaCard && this.contains(areaCard)) {
          this.spotlightOverviewArea(areaCard.dataset.overviewArea);
          return;
        }
        const focusEl = event.target.closest(
          "[data-focus-src-key], [data-focus-target-key]",
        );
        if (focusEl && this.contains(focusEl)) {
          const key =
            focusEl.dataset.focusSrcKey || focusEl.dataset.focusTargetKey;
          if (key) this.spotlightFocusKey(key);
        }
      };

      handlePointerOut = (event) => {
        if (!(event.target instanceof Element)) return;
        const node = event.target.closest("a.flow-node[data-screen]");
        if (node && this.contains(node)) {
          const next = event.relatedTarget;
          if (next instanceof Element && node.contains(next)) return;
          globalThis.__jikuInspector?.hideHoverCard?.();
          return;
        }
        const areaCard = event.target.closest("[data-overview-area]");
        if (areaCard && this.contains(areaCard)) {
          const next = event.relatedTarget;
          if (next instanceof Element && areaCard.contains(next)) return;
          this.spotlightOverviewArea(null);
          return;
        }
        const focusEl = event.target.closest(
          "[data-focus-src-key], [data-focus-target-key]",
        );
        if (focusEl && this.contains(focusEl)) {
          const next = event.relatedTarget;
          if (next instanceof Element && focusEl.contains(next)) return;
          this.spotlightFocusKey(null);
        }
      };

      handleFocusIn = (event) => {
        if (!(event.target instanceof Element)) return;
        const focusEl = event.target.closest(
          "[data-focus-src-key], [data-focus-target-key]",
        );
        if (focusEl && this.contains(focusEl)) {
          const key =
            focusEl.dataset.focusSrcKey || focusEl.dataset.focusTargetKey;
          if (key) this.spotlightFocusKey(key);
        }
      };

      handleFocusOut = (event) => {
        if (!(event.target instanceof Element)) return;
        const focusEl = event.target.closest(
          "[data-focus-src-key], [data-focus-target-key]",
        );
        if (focusEl && this.contains(focusEl)) {
          const next = event.relatedTarget;
          if (
            next instanceof Element &&
            next.closest("[data-focus-src-key], [data-focus-target-key]")
          ) {
            return;
          }
          this.spotlightFocusKey(null);
        }
      };

      spotlightOverviewArea(areaId) {
        const container = this.querySelector("[data-flow-overview]");
        if (!container) return;
        for (const line of container.querySelectorAll(
          "polyline[data-area-edge]",
        )) {
          if (!areaId) {
            line.dataset.relation = "";
          } else if (line.dataset.fromArea === areaId) {
            line.dataset.relation = "to";
          } else if (line.dataset.toArea === areaId) {
            line.dataset.relation = "from";
          } else {
            line.dataset.relation = "dim";
          }
        }
        for (const badge of container.querySelectorAll(
          "[data-area-edge-btn]",
        )) {
          if (!areaId) {
            badge.dataset.relation = "";
          } else if (badge.dataset.fromArea === areaId) {
            badge.dataset.relation = "to";
          } else if (badge.dataset.toArea === areaId) {
            badge.dataset.relation = "from";
          } else {
            badge.dataset.relation = "dim";
          }
        }
      }

      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        const viewBtn = target.closest("[data-flow-view]");
        if (viewBtn && this.contains(viewBtn)) {
          this.applyView(viewBtn.dataset.flowView || "interactive");
          return;
        }

        const overviewArea = target.closest("[data-overview-area]");
        if (overviewArea && this.contains(overviewArea)) {
          const areaId = overviewArea.dataset.overviewArea;
          if (areaId) {
            this.activeArea = areaId;
            const areaObj = this.flowData?.areas?.find((a) => a.id === areaId);
            const firstScreenId = areaObj?.screenIds?.[0];
            if (firstScreenId) {
              this.selectedScreenId = firstScreenId;
              this.pushFocusTrail(firstScreenId);
            }
            this.applyView("interactive");
            if (firstScreenId) {
              this.pushHistoryForScreen(firstScreenId);
            }
            this.focusSelectedNodeOrArea();
          }
          return;
        }

        const areaEdgeBtn = target.closest("[data-area-edge-btn]");
        if (areaEdgeBtn && this.contains(areaEdgeBtn)) {
          const key = areaEdgeBtn.dataset.areaEdgeBtn;
          if (key) this.openAreaEdgeDrawer(key);
          return;
        }

        const areaScopeBtn = target.closest("[data-flow-area]");
        if (areaScopeBtn && this.contains(areaScopeBtn)) {
          const areaId = areaScopeBtn.dataset.flowArea;
          if (areaId) this.setActiveArea(areaId, { pushHistory: true });
          return;
        }

        const clusterDrill = target.closest("[data-cluster-drill]");
        if (clusterDrill && this.contains(clusterDrill)) {
          const areaId = clusterDrill.dataset.clusterDrill;
          if (areaId) {
            this.setActiveArea(areaId, { pushHistory: true });
            this.focusSelectedNodeOrArea();
          }
          return;
        }

        const portalBtn = target.closest("[data-portal-area]");
        if (portalBtn && this.contains(portalBtn)) {
          const areaId = portalBtn.dataset.portalArea;
          const targetScreen = portalBtn.dataset.portalScreen;
          if (areaId) {
            this.setActiveArea(areaId, { preserveSelection: true });
            if (targetScreen) {
              this.selectScreenById(targetScreen, {
                pushHistory: true,
                focus: true,
                openDrawer: false,
              });
            } else {
              this.focusSelectedNodeOrArea();
            }
          }
          return;
        }

        const overviewZoomBtn = target.closest("[data-overview-zoom]");
        if (overviewZoomBtn && this.contains(overviewZoomBtn)) {
          this.overviewZoomMode =
            overviewZoomBtn.dataset.overviewZoom === "actual"
              ? "actual"
              : "fit";
          this.applyOverviewZoom();
          return;
        }

        const zoomBtn = target.closest("[data-flow-zoom]");
        if (zoomBtn && this.contains(zoomBtn)) {
          const action = zoomBtn.dataset.flowZoom;
          if (action === "fit") this.fitZoomToViewport(0.15);
          else if (action === "in" || action === "out") this.stepZoom(action);
          return;
        }

        const searchPick = target.closest("[data-search-pick]");
        if (searchPick && this.contains(searchPick)) {
          const sid = searchPick.dataset.searchPick;
          this.closeSearchDropdown();
          const input = this.querySelector("[data-flow-search]");
          if (input) input.value = "";
          if (sid) {
            if (
              this.currentView === "overview" ||
              this.currentView === "matrix"
            ) {
              const targetScreen = this.flowData?.screens?.[sid];
              if (
                targetScreen?.area &&
                this.flowData?.hasAreas &&
                this.activeArea !== "__all__"
              ) {
                this.activeArea = targetScreen.area;
              }
              this.applyView("interactive");
            }
            this.selectScreenById(sid, {
              pushHistory: true,
              focus: this.currentView === "interactive",
              focusCenter: this.currentView === "focus",
              openDrawer: this.currentView === "interactive",
            });
          }
          return;
        }

        const searchFocus = target.closest("[data-search-focus]");
        if (searchFocus && this.contains(searchFocus)) {
          const sid = searchFocus.dataset.searchFocus;
          this.closeSearchDropdown();
          const input = this.querySelector("[data-flow-search]");
          if (input) input.value = "";
          if (sid) {
            if (this.currentView === "focus") {
              this.selectScreenById(sid, {
                pushHistory: true,
                switchArea: false,
                focus: false,
                focusCenter: true,
                openDrawer: false,
              });
            } else {
              this.selectScreenById(sid, {
                pushHistory: true,
                switchArea: false,
                focus: false,
                openDrawer: false,
              });
              this.applyView("focus", { focusCenter: true });
            }
          }
          return;
        }

        const focusGoto = target.closest("[data-focus-goto]");
        if (focusGoto && this.contains(focusGoto)) {
          const sid = focusGoto.dataset.focusGoto;
          if (sid) {
            this.selectScreenById(sid, {
              pushHistory: true,
              focus: false,
              focusCenter: true,
              openDrawer: false,
            });
          }
          return;
        }

        const focusBack = target.closest("[data-focus-back]");
        if (focusBack && this.contains(focusBack)) {
          if (this.focusTrail.length > 1) {
            this.focusTrail.pop();
            const prev = this.focusTrail[this.focusTrail.length - 1];
            if (prev) {
              this.selectScreenById(prev, {
                pushHistory: true,
                recordTrail: false,
                focus: false,
                focusCenter: true,
                openDrawer: false,
              });
            }
          }
          return;
        }

        const trailChip = target.closest("[data-focus-trail-index]");
        if (trailChip && this.contains(trailChip)) {
          const idx = Number(trailChip.dataset.focusTrailIndex);
          if (
            Number.isInteger(idx) &&
            idx >= 0 &&
            idx < this.focusTrail.length
          ) {
            this.focusTrail = this.focusTrail.slice(0, idx + 1);
            const targetId = this.focusTrail[idx];
            if (targetId) {
              this.selectScreenById(targetId, {
                pushHistory: true,
                recordTrail: false,
                focus: false,
                focusCenter: true,
                openDrawer: false,
              });
            }
          }
          return;
        }

        const focusOpenArea = target.closest("[data-focus-open-area]");
        if (focusOpenArea && this.contains(focusOpenArea)) {
          const areaId = focusOpenArea.dataset.focusOpenArea;
          if (areaId) {
            this.activeArea = areaId;
            this.applyView("interactive");
            this.focusSelectedNodeOrArea();
          }
          return;
        }

        const focusShowMap = target.closest("[data-focus-show-map]");
        if (focusShowMap && this.contains(focusShowMap)) {
          const sid = focusShowMap.dataset.focusShowMap;
          const screen = sid ? this.flowData?.screens?.[sid] : null;
          if (screen?.area && this.flowData?.hasAreas) {
            this.activeArea = screen.area;
          }
          if (sid) {
            this.selectedScreenId = sid;
          }
          this.applyView("interactive");
          this.focusSelectedNodeOrArea();
          return;
        }

        const focusDrawer = target.closest("[data-focus-open-drawer]");
        if (focusDrawer && this.contains(focusDrawer)) {
          const sid = focusDrawer.dataset.focusOpenDrawer;
          if (sid) this.openScreenDrawer(sid, false);
          return;
        }

        const journeySelect = target.closest("[data-journey-select]");
        if (journeySelect && this.contains(journeySelect)) {
          this.stopJourney();
          this.activeJourneyId = journeySelect.dataset.journeySelect;
          for (const btn of this.querySelectorAll("[data-journey-select]")) {
            btn.setAttribute("aria-pressed", String(btn === journeySelect));
          }
          return;
        }

        const journeyPlay = target.closest("[data-journey-play]");
        if (journeyPlay && this.contains(journeyPlay)) {
          this.toggleJourneyPlay();
          return;
        }

        const journeyStep = target.closest("[data-journey-step]");
        if (journeyStep && this.contains(journeyStep)) {
          if (
            this.currentView === "matrix" ||
            this.currentView === "overview"
          ) {
            this.applyView("interactive");
          }
          this.advanceJourneyStep();
          return;
        }

        const journeyStop = target.closest("[data-journey-stop]");
        if (journeyStop && this.contains(journeyStop)) {
          this.stopJourney();
          return;
        }

        this.navigate(event);
      };

      navigate = (event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const link = event.target.closest("a[href]");
        if (
          !link ||
          link.pathname !== location.pathname ||
          link.search !== location.search
        )
          return;
        const hashId = link.hash.slice(1);
        const screenFromHash = this.screenIdFromHash(link.hash);
        const domNode = hashId ? document.getElementById(hashId) : null;
        const screenId =
          screenFromHash ||
          (domNode && this.contains(domNode) ? domNode.dataset.screen : null);
        if (!screenId) return;

        event.preventDefault();
        if (this.currentView === "matrix" || this.currentView === "overview") {
          const targetScreen = this.flowData?.screens?.[screenId];
          if (
            targetScreen?.area &&
            this.flowData?.hasAreas &&
            this.activeArea !== "__all__"
          ) {
            this.activeArea = targetScreen.area;
          }
          this.applyView("interactive");
        }
        this.selectScreenById(screenId, {
          pushHistory: true,
          focus: true,
          openDrawer: true,
          pushDrawer: Boolean(globalThis.__jikuInspector?.isOpen?.()),
        });
      };

      revealSelected() {
        const node = this.querySelector("[aria-current=step]");
        const viewport = this.querySelector(".flow-viewport");
        if (!node || !viewport || viewport.hidden) return;
        const box = node.getBoundingClientRect();
        const visible = viewport.getBoundingClientRect();
        if (box.left < visible.left || box.right > visible.right) {
          viewport.scrollLeft +=
            (box.left + box.right - visible.left - visible.right) / 2;
        }
        if (box.top < visible.top || box.bottom > visible.bottom) {
          viewport.scrollTop +=
            (box.top + box.bottom - visible.top - visible.bottom) / 2;
        }
      }

      syncSelection = (forcedScreenId, options = {}) => {
        const isExternalNav = forcedScreenId instanceof Event;
        const hashScreen = this.screenIdFromHash(location.hash);
        const target = location.hash
          ? document.getElementById(location.hash.slice(1))
          : null;
        const saved = history.state?.screenFlows?.[this.dataset.historyKey];
        const savedScreen =
          saved &&
          this.flowData?.anchorPrefix &&
          saved.startsWith(this.flowData.anchorPrefix)
            ? saved.slice(this.flowData.anchorPrefix.length)
            : null;
        const previous = saved ? document.getElementById(saved) : null;
        const selected =
          (typeof forcedScreenId === "string" && forcedScreenId) ||
          hashScreen ||
          (this.contains(target) && target?.dataset.screen) ||
          (savedScreen && this.flowData?.screens?.[savedScreen]
            ? savedScreen
            : null) ||
          (this.contains(previous) && previous?.dataset.screen) ||
          this.dataset.initial;

        this.selectedScreenId = selected;
        this.syncFocusTrailTo(selected);

        if (
          isExternalNav &&
          hashScreen &&
          (this.currentView === "overview" || this.currentView === "matrix")
        ) {
          const selScreen = this.flowData?.screens?.[selected];
          if (
            selScreen?.area &&
            this.flowData?.hasAreas &&
            this.activeArea !== "__all__"
          ) {
            this.activeArea = selScreen.area;
          }
          this.applyView("interactive");
          return;
        }

        let areaCanvasRebuilt = false;
        if (
          this.flowData?.hasAreas &&
          this.currentView === "interactive" &&
          this.activeArea !== "__all__"
        ) {
          const selScreen = this.flowData.screens?.[selected];
          if (selScreen?.area && selScreen.area !== this.activeArea) {
            this.activeArea = selScreen.area;
            for (const btn of this.querySelectorAll("[data-flow-area]")) {
              btn.setAttribute(
                "aria-pressed",
                String(btn.dataset.flowArea === selScreen.area),
              );
            }
            this.renderAreaCanvas(selScreen.area);
            this.fitZoomToViewport(0.68);
            areaCanvasRebuilt = true;
          }
        }

        const incoming = new Set();
        const outgoing = new Set();
        const portalRelations = new Map();
        const extRelations = new Map();
        for (const line of this.querySelectorAll(
          ".flow-graph polyline[data-from], .flow-graph path[data-from]",
        )) {
          const { from, to, portalKey, extTo } = line.dataset;
          if (from === selected && to) outgoing.add(to);
          if (to === selected && from) incoming.add(from);
          const rel = from === selected ? "to" : to === selected ? "from" : "";
          line.dataset.relation = rel;
          if (portalKey && rel) {
            portalRelations.set(portalKey, rel);
          }
          if (extTo && rel) {
            extRelations.set(extTo, rel);
          }
        }
        for (const node of this.querySelectorAll("a.flow-node[data-screen]")) {
          const id = node.dataset.screen;
          if (id === selected) node.setAttribute("aria-current", "step");
          else node.removeAttribute("aria-current");
          node.dataset.relation = incoming.has(id)
            ? "from"
            : outgoing.has(id)
              ? "to"
              : "";
        }
        for (const portal of this.querySelectorAll(
          ".flow-portal-node[data-portal-key]",
        )) {
          portal.dataset.relation =
            portalRelations.get(portal.dataset.portalKey) || "";
        }
        for (const extNode of this.querySelectorAll(
          ".flow-portal-node[data-ext-node]",
        )) {
          extNode.dataset.relation =
            extRelations.get(extNode.dataset.extNode) || "";
        }
        if (this.activeArea === "__all__" || areaCanvasRebuilt) {
          this.applyFilters();
        }
        if (this.currentView === "focus") {
          this.renderFocusView({
            moveFocus: Boolean(options?.moveFocusCenter),
          });
        }
        this.revealSelected();
      };
    },
  );
}
