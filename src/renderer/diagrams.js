import { isSafeSvgImageHref } from "./diagram-renderer/image-href";
// The standalone HTML exporter embeds this script and the pinned Mermaid runtime.
(() => {
  let nextDiagramId = 0;
  let activeDraw = Promise.resolve();
  const canvasObservers = new WeakMap();
  const canvasSvgCache = new WeakMap();

  const diagramToneNames = [
    "info",
    "success",
    "warning",
    "danger",
    "muted",
    "accent",
  ];

  // Mermaid measures labels before rendering and may split a numeric escape
  // between SVG tspans. Give reserved punctuation a single glyph during layout.
  function protectGeneratedLabels(source) {
    const characters = new Map();
    const tokens = new Map();
    const used = new Set(source);
    let next = 0xe000;
    const input = source.replace(/#(\d{1,3});/g, (_, code) => {
      if (!tokens.has(code)) {
        while (used.has(String.fromCodePoint(next))) next++;
        const token = String.fromCodePoint(next++);
        tokens.set(code, token);
        characters.set(token, String.fromCharCode(Number(code)));
      }
      return tokens.get(code);
    });
    return { input, characters };
  }

  function parseRgbChannels(raw) {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
    if (hex) {
      const digits = hex[1];
      if (digits.length === 3) {
        return [
          Number.parseInt(digits[0] + digits[0], 16),
          Number.parseInt(digits[1] + digits[1], 16),
          Number.parseInt(digits[2] + digits[2], 16),
        ];
      }
      return [
        Number.parseInt(digits.slice(0, 2), 16),
        Number.parseInt(digits.slice(2, 4), 16),
        Number.parseInt(digits.slice(4, 6), 16),
      ];
    }
    const rgb =
      /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i.exec(
        trimmed,
      );
    if (rgb) {
      const r = Number(rgb[1]);
      const g = Number(rgb[2]);
      const b = Number(rgb[3]);
      if (r <= 255 && g <= 255 && b <= 255) return [r, g, b];
    }
    return null;
  }

  function isDarkColor(raw) {
    const channels = parseRgbChannels(raw);
    if (!channels) return false;
    const luminance =
      (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]) /
      255;
    return luminance < 0.45;
  }

  function sanitizeCssToken(value, fallback) {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (
      !trimmed ||
      /[{};<>\\\r\n]/.test(trimmed) ||
      trimmed.includes("/*") ||
      trimmed.includes("*/")
    ) {
      return fallback;
    }
    return trimmed;
  }

  const defaultDiagramTonePrefix = "jiku";
  const diagramTonePrefixPattern = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

  function sanitizeTonePrefix(value) {
    if (typeof value !== "string") return defaultDiagramTonePrefix;
    const trimmed = value.trim().replace(/^["']|["']$/g, "");
    return diagramTonePrefixPattern.test(trimmed)
      ? trimmed
      : defaultDiagramTonePrefix;
  }

  function readDiagramPalette(styles, tonePrefix) {
    const read = (name, fallback) =>
      sanitizeCssToken(styles.getPropertyValue(name), fallback);
    const bg = read("--diagram-bg", "#ffffff");
    const ink = read("--diagram-ink", read("--ink", "#163e33"));
    const accent = read("--diagram-accent", read("--accent", "#206347"));
    const stroke = read("--diagram-stroke", "#527961");
    const node = read("--diagram-node", "#e2eee4");
    const paper = read("--paper", "#f6f7f1");
    const label = read("--diagram-label", "#faf1d9");
    const surfaceOdd = read("--diagram-surface-odd", bg);
    const surfaceEven = read("--diagram-surface-even", paper);
    const clusterBg = read("--diagram-cluster-bg", paper);
    const noteBg = read("--diagram-note-bg", label);
    const noteBorder = read("--diagram-note-border", stroke);
    const fontFamily = sanitizeCssToken(
      styles.fontFamily,
      "system-ui, sans-serif",
    );
    const resolvedTonePrefix = sanitizeTonePrefix(
      tonePrefix || styles.getPropertyValue("--diagram-tone-prefix"),
    );
    const tones = {};
    for (const tone of diagramToneNames) {
      tones[tone] = {
        bg: read(`--diagram-tone-${tone}-bg`, node),
        border: read(`--diagram-tone-${tone}-border`, stroke),
        ink: read(`--diagram-tone-${tone}-ink`, ink),
      };
    }
    const darkMode = isDarkColor(bg);
    return {
      bg,
      ink,
      accent,
      stroke,
      node,
      paper,
      label,
      surfaceOdd,
      surfaceEven,
      clusterBg,
      noteBg,
      noteBorder,
      fontFamily,
      darkMode,
      tonePrefix: resolvedTonePrefix,
      tones,
    };
  }

  function buildDiagramThemeCss(palette, tonePrefix) {
    const prefix = sanitizeTonePrefix(tonePrefix ?? palette?.tonePrefix);
    const rules = [];
    for (const tone of diagramToneNames) {
      const t = palette.tones?.[tone];
      if (!t) continue;
      const cls = `.${prefix}-${tone}`;
      rules.push(
        `${cls} > rect, ${cls} > polygon, ${cls} > circle, ${cls} > ellipse, ${cls} > path, ${cls} .basic.label-container, ${cls} .label-container { fill: ${t.bg} !important; stroke: ${t.border} !important; }`,
        `${cls} text, ${cls} tspan, ${cls} .nodeLabel, ${cls} span { fill: ${t.ink} !important; color: ${t.ink} !important; }`,
      );
    }
    return rules.join("\n");
  }

  function buildMermaidConfig(palette, tonePrefix) {
    return {
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: "base",
      themeCSS: buildDiagramThemeCss(palette, tonePrefix),
      themeVariables: {
        darkMode: palette.darkMode,
        background: palette.bg,
        fontFamily: palette.fontFamily,
        primaryColor: palette.node,
        primaryTextColor: palette.ink,
        primaryBorderColor: palette.stroke,
        secondaryColor: palette.label,
        secondaryTextColor: palette.ink,
        secondaryBorderColor: palette.stroke,
        tertiaryColor: palette.clusterBg,
        tertiaryTextColor: palette.ink,
        tertiaryBorderColor: palette.stroke,
        mainBkg: palette.node,
        nodeBorder: palette.stroke,
        clusterBkg: palette.clusterBg,
        clusterBorder: palette.stroke,
        titleColor: palette.ink,
        lineColor: palette.accent,
        textColor: palette.ink,
        edgeLabelBackground: palette.label,
        actorBkg: palette.node,
        actorBorder: palette.stroke,
        actorTextColor: palette.ink,
        actorLineColor: palette.stroke,
        signalColor: palette.accent,
        signalTextColor: palette.ink,
        labelBoxBkgColor: palette.label,
        labelBoxBorderColor: palette.stroke,
        labelTextColor: palette.ink,
        noteBkgColor: palette.noteBg,
        noteTextColor: palette.ink,
        noteBorderColor: palette.noteBorder,
        activationBkgColor: palette.node,
        activationBorderColor: palette.stroke,
        attributeBackgroundColorOdd: palette.surfaceOdd,
        attributeBackgroundColorEven: palette.surfaceEven,
        taskBkgColor: palette.node,
        taskBorderColor: palette.stroke,
        taskTextColor: palette.ink,
        taskTextOutsideColor: palette.ink,
        activeTaskBkgColor: palette.node,
        activeTaskBorderColor: palette.accent,
        doneTaskBkgColor: palette.surfaceEven,
        doneTaskBorderColor: palette.stroke,
        excludeBkgColor: palette.clusterBg,
        sectionBkgColor: palette.surfaceEven,
        altSectionBkgColor: palette.surfaceOdd,
        gridColor: palette.stroke,
        classText: palette.ink,
        stateBkg: palette.node,
        stateLabelColor: palette.ink,
      },
      flowchart: { nodeSpacing: 32, rankSpacing: 42, padding: 14 },
      gantt: {
        useWidth: 760,
        fontSize: 14,
        sectionFontSize: 14,
        barHeight: 26,
      },
    };
  }

  function syncThemeButton(diagram, darkMode) {
    const button = diagram.querySelector(".diagram-theme");
    if (!button) return;
    button.hidden = false;
    button.setAttribute("aria-pressed", String(darkMode));
  }

  function mountSequencePlayer(diagram, canvas) {
    if (diagram.dataset.diagramKind !== "sequenceDiagram") return;
    const svg = canvas.querySelector("svg.diagram-svg");
    const steps = svg ? [...svg.querySelectorAll("[data-seq-step]")] : [];
    const existingBar = diagram.querySelector("[data-seq-player]");
    if (steps.length < 2) {
      if (existingBar) existingBar.remove();
      return;
    }

    const hasErrorSteps = steps.some(
      (s) => s.getAttribute("data-seq-tone") === "error",
    );
    let currentStep = -1; // -1 means all visible
    let abnormalOnly = false;

    const applySeqState = (statusEl, errBtn, clearBtn) => {
      const liveSvg = canvas.querySelector("svg.diagram-svg");
      const liveSteps = liveSvg
        ? [...liveSvg.querySelectorAll("[data-seq-step]")]
        : [];
      for (const [idx, el] of liveSteps.entries()) {
        const isErr = el.getAttribute("data-seq-tone") === "error";
        let dim = false;
        if (abnormalOnly && !isErr) dim = true;
        if (currentStep >= 0 && idx > currentStep) dim = true;
        el.classList.toggle("is-seq-dim", dim);
        el.classList.toggle("is-seq-current", currentStep === idx);
      }
      if (statusEl) {
        statusEl.textContent =
          currentStep >= 0
            ? `ステップ ${currentStep + 1} / ${liveSteps.length}`
            : abnormalOnly
              ? "異常系を強調中"
              : "";
      }
      if (clearBtn) clearBtn.hidden = currentStep < 0 && !abnormalOnly;
      if (errBtn) errBtn.setAttribute("aria-pressed", String(abnormalOnly));
    };

    if (existingBar) {
      return;
    }

    const actions = diagram.querySelector(".diagram-actions");
    if (!actions) return;

    const bar = document.createElement("div");
    bar.className = "seq-player-bar";
    bar.setAttribute("data-seq-player", "");

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "diagram-size seq-player-btn";
    prevBtn.setAttribute("data-seq-prev", "");
    prevBtn.textContent = "◀";
    prevBtn.setAttribute("aria-label", "前のメッセージへ");

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "diagram-size seq-player-btn";
    nextBtn.setAttribute("data-seq-next", "");
    nextBtn.textContent = "ステップ再生 ▶";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "diagram-size seq-player-btn";
    clearBtn.setAttribute("data-seq-clear", "");
    clearBtn.textContent = "全表示";
    clearBtn.hidden = true;

    let errBtn = null;
    if (hasErrorSteps) {
      errBtn = document.createElement("button");
      errBtn.type = "button";
      errBtn.className = "diagram-size seq-player-btn";
      errBtn.setAttribute("data-seq-abnormal", "");
      errBtn.setAttribute("aria-pressed", "false");
      errBtn.textContent = "異常系のみ";
    }

    const statusEl = document.createElement("span");
    statusEl.className = "seq-player-status";
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    statusEl.setAttribute("data-seq-status", "");

    prevBtn.addEventListener("click", () => {
      const count = canvas.querySelectorAll(
        "svg.diagram-svg [data-seq-step]",
      ).length;
      if (!count) return;
      currentStep = currentStep <= 0 ? count - 1 : currentStep - 1;
      applySeqState(statusEl, errBtn, clearBtn);
    });
    nextBtn.addEventListener("click", () => {
      const count = canvas.querySelectorAll(
        "svg.diagram-svg [data-seq-step]",
      ).length;
      if (!count) return;
      currentStep =
        currentStep < 0 || currentStep >= count - 1 ? 0 : currentStep + 1;
      applySeqState(statusEl, errBtn, clearBtn);
    });
    clearBtn.addEventListener("click", () => {
      currentStep = -1;
      abnormalOnly = false;
      applySeqState(statusEl, errBtn, clearBtn);
    });
    if (errBtn) {
      errBtn.addEventListener("click", () => {
        abnormalOnly = !abnormalOnly;
        applySeqState(statusEl, errBtn, clearBtn);
      });
    }

    bar.append(prevBtn, nextBtn);
    if (errBtn) bar.append(errBtn);
    bar.append(clearBtn, statusEl);
    actions.prepend(bar);
  }

  function bindDiagramControls(diagram, canvas) {
    mountSequencePlayer(diagram, canvas);
    if (diagram.dataset.diagramControlsBound === "1") return;
    diagram.dataset.diagramControlsBound = "1";
    const size = diagram.querySelector(".diagram-size");
    if (size) {
      size.addEventListener("click", () => {
        const next = size.getAttribute("aria-pressed") === "false";
        canvas.classList.toggle("original-size", next);
        if (next) canvas.tabIndex = 0;
        else canvas.removeAttribute("tabindex");
        size.setAttribute("aria-pressed", String(next));
      });
    }
    const themeBtn = diagram.querySelector(".diagram-theme");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const currentlyDark = isDarkColor(
          getComputedStyle(diagram).getPropertyValue("--diagram-bg"),
        );
        const nextDark = !currentlyDark;
        diagram.dataset.diagramTheme = nextDark ? "dark" : "light";
        themeBtn.setAttribute("aria-pressed", String(nextDark));
        void queueDiagrams({ elements: [diagram] });
      });
    }
  }

  function attachSizeObserver(canvas, size, width) {
    const prev = canvasObservers.get(canvas);
    if (prev) prev.disconnect();
    if (!(width > 0) || !size) return;
    const setOriginal = (original) => {
      canvas.classList.toggle("original-size", original);
      if (original) canvas.tabIndex = 0;
      else canvas.removeAttribute("tabindex");
      size.setAttribute("aria-pressed", String(original));
    };
    const observer = new ResizeObserver(([entry]) => {
      if (!canvas.isConnected) return observer.disconnect();
      size.hidden = Math.ceil(width) <= entry.contentRect.width;
      if (size.hidden) setOriginal(false);
    });
    observer.observe(canvas);
    canvasObservers.set(canvas, observer);
  }

  function escapeXmlAttr(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function resolveSvgTemplate(template, diagramEl, palette) {
    const styles = getComputedStyle(diagramEl);
    const pick = (names, fallback) => {
      for (const name of names) {
        const value = styles.getPropertyValue(name).trim();
        if (value) return escapeXmlAttr(value);
      }
      return escapeXmlAttr(fallback);
    };
    const dark = Boolean(palette.darkMode);
    const tokens = dark
      ? {
          __JIKU_C_FONT__: escapeXmlAttr(
            styles.fontFamily ||
              '"Hiragino Sans", "Yu Gothic", system-ui, sans-serif',
          ),
          __JIKU_C_CARD_BG__: escapeXmlAttr(palette.node),
          __JIKU_C_INK__: escapeXmlAttr(palette.ink),
          __JIKU_C_TEXT__: escapeXmlAttr(palette.ink),
          __JIKU_C_MUTED__: escapeXmlAttr(
            palette.tones?.muted?.ink ?? "#d4dfe6",
          ),
          __JIKU_C_ACCENT__: escapeXmlAttr(palette.accent),
          __JIKU_C_ACCENT_MUTED__: escapeXmlAttr(palette.stroke),
          __JIKU_C_BORDER__: pick(["--diagram-border"], "#2c4150"),
          __JIKU_C_BORDER_STRONG__: escapeXmlAttr(palette.stroke),
          __JIKU_C_BORDER_ACCENT__: escapeXmlAttr(palette.accent),
          __JIKU_C_SURFACE__: escapeXmlAttr(palette.clusterBg),
          __JIKU_C_SURFACE_SUBTLE__: escapeXmlAttr(palette.bg),
          __JIKU_C_SURFACE_TINTED__: escapeXmlAttr(palette.surfaceEven),
          __JIKU_C_SURFACE_SELECTED__: escapeXmlAttr(palette.node),
          __JIKU_C_OK_BG__: escapeXmlAttr(
            palette.tones?.success?.bg ?? "#143326",
          ),
          __JIKU_C_OK_BORDER__: escapeXmlAttr(
            palette.tones?.success?.border ?? "#52b788",
          ),
          __JIKU_C_OK_TEXT__: escapeXmlAttr(
            palette.tones?.success?.ink ?? "#daf5e6",
          ),
          __JIKU_C_OK_ACCENT__: escapeXmlAttr(
            palette.tones?.success?.border ?? "#52b788",
          ),
          __JIKU_C_WARN_BG__: escapeXmlAttr(
            palette.tones?.warning?.bg ?? "#362a11",
          ),
          __JIKU_C_WARN_BORDER__: escapeXmlAttr(
            palette.tones?.warning?.border ?? "#e3b341",
          ),
          __JIKU_C_WARN_TEXT__: escapeXmlAttr(
            palette.tones?.warning?.ink ?? "#fdf0cc",
          ),
          __JIKU_C_WARN_ACCENT__: escapeXmlAttr(
            palette.tones?.warning?.border ?? "#e3b341",
          ),
          __JIKU_C_WARM_PAPER__: escapeXmlAttr(palette.clusterBg),
          __JIKU_C_WARM_SAND__: escapeXmlAttr(palette.surfaceEven),
          __JIKU_C_WARM_CREAM__: escapeXmlAttr(palette.noteBg),
          __JIKU_C_WARM_WARN_PILL__: escapeXmlAttr(
            palette.tones?.warning?.bg ?? "#362a11",
          ),
          __JIKU_C_WARM_INK__: escapeXmlAttr(palette.ink),
          __JIKU_C_WARM_STROKE__: escapeXmlAttr(palette.stroke),
          __JIKU_C_WARM_BORDER__: pick(["--diagram-border"], "#2c4150"),
        }
      : {
          __JIKU_C_FONT__: escapeXmlAttr(
            styles.fontFamily ||
              '"Hiragino Sans", "Yu Gothic", system-ui, sans-serif',
          ),
          __JIKU_C_CARD_BG__: "#ffffff",
          __JIKU_C_INK__: pick(["--theme-ink-strong", "--ink"], "#163e33"),
          __JIKU_C_TEXT__: pick(["--theme-ink"], "#243a34"),
          __JIKU_C_MUTED__: pick(["--theme-text-muted", "--quiet"], "#52665c"),
          __JIKU_C_ACCENT__: pick(["--theme-link", "--accent"], "#206347"),
          __JIKU_C_ACCENT_MUTED__: pick(
            ["--theme-accent-muted", "--diagram-stroke"],
            "#527961",
          ),
          __JIKU_C_BORDER__: pick(["--theme-border", "--line"], "#d6dfd7"),
          __JIKU_C_BORDER_STRONG__: pick(["--theme-border-strong"], "#a9bcb0"),
          __JIKU_C_BORDER_ACCENT__: pick(["--theme-border-accent"], "#84ab94"),
          __JIKU_C_SURFACE__: pick(["--theme-surface", "--paper"], "#f6f7f1"),
          __JIKU_C_SURFACE_SUBTLE__: pick(
            ["--theme-surface-subtle"],
            "#fcfdf9",
          ),
          __JIKU_C_SURFACE_TINTED__: pick(
            ["--theme-surface-tinted"],
            "#eef4ef",
          ),
          __JIKU_C_SURFACE_SELECTED__: pick(
            ["--theme-surface-selected", "--diagram-node"],
            "#e2eee4",
          ),
          __JIKU_C_OK_BG__: "#ecfdf5",
          __JIKU_C_OK_BORDER__: "#6ee7b7",
          __JIKU_C_OK_TEXT__: "#065f46",
          __JIKU_C_OK_ACCENT__: "#10b981",
          __JIKU_C_WARN_BG__: "#fffbeb",
          __JIKU_C_WARN_BORDER__: "#fcd34d",
          __JIKU_C_WARN_TEXT__: "#92400e",
          __JIKU_C_WARN_ACCENT__: "#d97706",
          __JIKU_C_WARM_PAPER__: "#fdfbf7",
          __JIKU_C_WARM_SAND__: "#f5efe6",
          __JIKU_C_WARM_CREAM__: "#fef9c3",
          __JIKU_C_WARM_WARN_PILL__: "#fef3c7",
          __JIKU_C_WARM_INK__: "#1e293b",
          __JIKU_C_WARM_STROKE__: "#334155",
          __JIKU_C_WARM_BORDER__: "#64748b",
        };
    return template.replace(
      /__JIKU_C_[A-Z_]+__/g,
      (token) => tokens[token] ?? token,
    );
  }

  function scopeSvgIds(root, suffix) {
    const idMap = new Map();
    for (const el of root.querySelectorAll("[id]")) {
      const oldId = el.getAttribute("id");
      if (!oldId) continue;
      const nextId = `${oldId}${suffix}`;
      idMap.set(oldId, nextId);
      el.setAttribute("id", nextId);
    }
    if (idMap.size === 0) return;
    const urlAttrs = [
      "clip-path",
      "filter",
      "marker-start",
      "marker-mid",
      "marker-end",
      "fill",
      "stroke",
      "mask",
    ];
    for (const el of root.querySelectorAll("*")) {
      for (const attr of urlAttrs) {
        const val = el.getAttribute(attr);
        if (!val || !val.includes("url(#")) continue;
        el.setAttribute(
          attr,
          val.replace(/url\(#([^)]+)\)/g, (full, id) =>
            idMap.has(id) ? `url(#${idMap.get(id)})` : full,
          ),
        );
      }
      for (const hrefAttr of ["href", "xlink:href"]) {
        const val = el.getAttribute(hrefAttr);
        if (val?.startsWith("#")) {
          const id = val.slice(1);
          if (idMap.has(id)) el.setAttribute(hrefAttr, `#${idMap.get(id)}`);
        }
      }
    }
  }

  function buildInlineSvgElement(svgText, alt, width, scopeSuffix) {
    const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
    const root = parsed.documentElement;
    if (
      !root ||
      root.localName !== "svg" ||
      parsed.querySelector("parsererror")
    ) {
      throw new Error("Invalid SVG diagram template");
    }
    // Strip any unexpected executable/HTML elements defensively.
    for (const bad of root.querySelectorAll("script, foreignObject")) {
      bad.remove();
    }
    for (const img of root.querySelectorAll("image")) {
      const href = img.getAttribute("href");
      const xlinkHref =
        img.getAttribute("xlink:href") ??
        img.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      const hasValidHref = isSafeSvgImageHref(href);
      const hasValidXlink = isSafeSvgImageHref(xlinkHref);
      if (href !== null && !hasValidHref) img.removeAttribute("href");
      if (xlinkHref !== null && !hasValidXlink) {
        img.removeAttribute("xlink:href");
        img.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
      }
      if (!hasValidHref && !hasValidXlink) img.remove();
    }
    scopeSvgIds(root, scopeSuffix);
    const imported = document.importNode(root, true);
    imported.setAttribute("class", "diagram-svg");
    imported.setAttribute("role", "img");
    if (alt) imported.setAttribute("aria-label", alt);
    if (width > 0) imported.setAttribute("width", String(width));
    imported.removeAttribute("height");
    return imported;
  }

  function renderSvgTemplateEntry(template, diagramEl, palette, paletteKey) {
    const svg = resolveSvgTemplate(template, diagramEl, palette);
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = doc.documentElement;
    if (!root || root.localName !== "svg" || doc.querySelector("parsererror")) {
      throw new Error("Invalid SVG diagram template");
    }
    const width = root.viewBox?.baseVal.width ?? 0;
    const roundedWidth = width > 0 ? Math.ceil(width) : 0;
    return {
      source: template,
      svg,
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      width: roundedWidth,
      paletteKey,
      inline: true,
    };
  }

  function getCanvasCache(canvas) {
    let cache = canvasSvgCache.get(canvas);
    if (!cache) {
      cache = new Map();
      canvasSvgCache.set(canvas, cache);
    }
    return cache;
  }

  function mountDiagramVisual(diagram, canvas, entry, alt, replaceTarget) {
    const scopeSuffix =
      canvas.dataset.diagramScopeSuffix ?? `__d${++nextDiagramId}`;
    canvas.dataset.diagramScopeSuffix = scopeSuffix;
    if (entry.inline && entry.svg) {
      const svgEl = buildInlineSvgElement(
        entry.svg,
        alt,
        entry.width,
        scopeSuffix,
      );
      if (replaceTarget) replaceTarget.replaceWith(svgEl);
      else canvas.append(svgEl);
      diagram.dispatchEvent(
        new CustomEvent("jiku:diagram-rendered", { bubbles: true }),
      );
      return true;
    }
    const image = document.createElement("img");
    image.alt = alt;
    if (entry.width > 0) image.width = entry.width;
    image.src = entry.src;
    if (replaceTarget) replaceTarget.replaceWith(image);
    else canvas.append(image);
    diagram.dispatchEvent(
      new CustomEvent("jiku:diagram-rendered", { bubbles: true }),
    );
    return true;
  }

  function applyCachedSvg(diagram, canvas, entry, darkMode) {
    const existing = canvas.querySelector("svg.diagram-svg, img");
    if (!existing) return false;
    const alt = canvas.dataset.mermaidAlt ?? "";
    if (entry.inline && entry.svg) {
      mountDiagramVisual(diagram, canvas, entry, alt, existing);
    } else if (existing instanceof HTMLImageElement) {
      existing.src = entry.src;
      if (entry.width > 0) existing.width = entry.width;
    } else {
      mountDiagramVisual(diagram, canvas, entry, alt, existing);
    }
    canvas.dataset.mermaidPaletteKey = entry.paletteKey;
    syncThemeButton(diagram, darkMode);
    return true;
  }

  function showDiagramSyntaxError(sourceEl) {
    if (!sourceEl?.isConnected) return;
    sourceEl.removeAttribute("data-mermaid");
    const message = document.createElement("p");
    message.textContent = "図の記法を確認してください。";
    sourceEl.before(message);
  }

  function mountRenderedDiagram({
    diagram,
    canvas,
    sourceEl,
    alt,
    rawSource,
    generatedLabels,
    svgTemplate,
    palette,
    paletteKey,
    entry,
    measuredWidth,
  }) {
    if (svgTemplate !== undefined) {
      canvas.dataset.diagramSvgTemplate = svgTemplate;
    }
    if (rawSource !== undefined) canvas.dataset.mermaidSource = rawSource;
    canvas.dataset.mermaidAlt = alt;
    if (generatedLabels) canvas.dataset.generatedLabels = "1";
    else delete canvas.dataset.generatedLabels;
    canvas.dataset.mermaidPaletteKey = paletteKey;

    const cache = getCanvasCache(canvas);
    cache.set(paletteKey, entry);
    if (!palette.darkMode) cache.set(`__light__:${palette.tonePrefix}`, entry);

    const existing = sourceEl ?? canvas.querySelector("svg.diagram-svg, img");
    mountDiagramVisual(diagram, canvas, entry, alt, existing);

    bindDiagramControls(diagram, canvas);
    syncThemeButton(diagram, palette.darkMode);
    const size = diagram.querySelector(".diagram-size");
    attachSizeObserver(canvas, size, measuredWidth);
  }

  let drawGeneration = 0;
  let lazyObserver = null;
  const pendingLazyDiagrams = new Set();

  function ensureLazyObserver() {
    if (
      lazyObserver ||
      typeof IntersectionObserver === "undefined" ||
      typeof document === "undefined"
    ) {
      return lazyObserver;
    }
    lazyObserver = new IntersectionObserver(
      (entries) => {
        const visible = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          lazyObserver.unobserve(el);
          pendingLazyDiagrams.delete(el);
          visible.push(el);
        }
        if (visible.length > 0) {
          void queueDiagrams({ elements: visible });
        }
      },
      { rootMargin: "400px 0px" },
    );
    return lazyObserver;
  }

  function flushLazyDiagrams() {
    if (pendingLazyDiagrams.size === 0) return;
    const elements = [...pendingLazyDiagrams];
    for (const el of elements) {
      lazyObserver?.unobserve(el);
    }
    pendingLazyDiagrams.clear();
    void queueDiagrams({ elements, lazy: false });
  }

  function resolvePassPalette(diagram, passCache, docThemeKey) {
    const inlineStyle = diagram.getAttribute("style");
    const canReuse = !inlineStyle;
    const key = canReuse
      ? `${docThemeKey}\0${diagram.dataset.diagramTheme ?? ""}\0${diagram.dataset.tonePrefix ?? ""}`
      : null;
    if (key !== null && passCache.has(key)) {
      return passCache.get(key);
    }
    const palette = readDiagramPalette(
      getComputedStyle(diagram),
      diagram.dataset.tonePrefix,
    );
    const entry = { palette, paletteKey: JSON.stringify(palette) };
    if (key !== null) passCache.set(key, entry);
    return entry;
  }

  async function drawDiagrams(options, generation) {
    const force = Boolean(options?.force);
    const lazy = Boolean(options?.lazy) && !force;
    const rootNode =
      options?.root && typeof options.root.querySelectorAll === "function"
        ? options.root
        : document;
    const selector =
      typeof options?.selector === "string" && options.selector.trim()
        ? options.selector
        : ".diagram";
    const diagrams = Array.isArray(options?.elements)
      ? options.elements
      : rootNode.querySelectorAll(selector);
    if (!diagrams.length) return;

    const docEl = document.documentElement;
    const docThemeKey = `${docEl?.dataset?.theme ?? ""}\0${docEl?.dataset?.colorScheme ?? ""}`;
    const passPaletteCache = new Map();
    const observer = lazy ? ensureLazyObserver() : null;
    let activePaletteKey = "";

    for (const diagram of diagrams) {
      if (generation !== drawGeneration && !Array.isArray(options?.elements)) {
        return;
      }
      if (!diagram.isConnected) continue;
      const canvas = diagram.querySelector(".diagram-canvas");
      if (!canvas) continue;
      const sourceEl = canvas.querySelector("[data-mermaid]");
      let rawSource = canvas.dataset.mermaidSource;
      let alt = canvas.dataset.mermaidAlt ?? "";
      let generatedLabels = canvas.dataset.generatedLabels === "1";
      let svgTemplate = canvas.dataset.diagramSvgTemplate;

      if (sourceEl) {
        rawSource = sourceEl.textContent ?? "";
        alt = sourceEl.dataset.alt ?? "";
        generatedLabels = sourceEl.hasAttribute("data-generated-labels");
        svgTemplate = sourceEl.dataset.diagramSvg || undefined;
      }
      if (svgTemplate === undefined && rawSource === undefined) continue;

      if (
        observer &&
        !svgTemplate &&
        sourceEl &&
        typeof diagram.getBoundingClientRect === "function"
      ) {
        const rect = diagram.getBoundingClientRect();
        const vh = globalThis.innerHeight || 900;
        if (rect.top > vh + 400 || rect.bottom < -400) {
          if (!pendingLazyDiagrams.has(diagram)) {
            pendingLazyDiagrams.add(diagram);
            observer.observe(diagram);
          }
          continue;
        }
      }

      const { palette, paletteKey } = resolvePassPalette(
        diagram,
        passPaletteCache,
        docThemeKey,
      );
      const cacheKeySource = svgTemplate ?? rawSource;

      if (
        !sourceEl &&
        !force &&
        canvas.dataset.mermaidPaletteKey === paletteKey
      ) {
        syncThemeButton(diagram, palette.darkMode);
        continue;
      }

      if (!sourceEl && !force) {
        const cached = canvasSvgCache.get(canvas)?.get(paletteKey);
        if (
          cached &&
          cached.source === cacheKeySource &&
          applyCachedSvg(diagram, canvas, cached, palette.darkMode)
        ) {
          continue;
        }
      }

      if (svgTemplate) {
        try {
          const entry = renderSvgTemplateEntry(
            svgTemplate,
            diagram,
            palette,
            paletteKey,
          );
          if (!diagram.isConnected || !canvas.isConnected) continue;

          mountRenderedDiagram({
            diagram,
            canvas,
            sourceEl,
            alt,
            rawSource,
            generatedLabels,
            svgTemplate,
            palette,
            paletteKey,
            entry,
            measuredWidth: entry.width,
          });
          continue;
        } catch {
          if (!globalThis.mermaid) {
            showDiagramSyntaxError(sourceEl);
            continue;
          }
          delete canvas.dataset.diagramSvgTemplate;
        }
      }

      if (!globalThis.mermaid || rawSource === undefined) continue;

      if (paletteKey !== activePaletteKey) {
        globalThis.mermaid.initialize(buildMermaidConfig(palette));
        activePaletteKey = paletteKey;
      }

      try {
        const labels = generatedLabels
          ? protectGeneratedLabels(rawSource)
          : undefined;
        const { svg } = await globalThis.mermaid.render(
          `mermaid-preview-${++nextDiagramId}`,
          labels?.input ?? rawSource,
        );
        if (
          (generation !== drawGeneration &&
            !Array.isArray(options?.elements)) ||
          !diagram.isConnected ||
          !canvas.isConnected
        ) {
          continue;
        }

        // Mermaid SVGs may use percentage widths. Keep compact diagrams at their
        // own size when displayed as an image outside the SVG document.
        const root = new DOMParser().parseFromString(
          svg,
          "image/svg+xml",
        ).documentElement;
        const width = root.viewBox?.baseVal.width;
        const roundedWidth = width > 0 ? Math.ceil(width) : 0;

        let imageSvg = svg;
        if (labels?.characters.size) {
          for (const el of root.querySelectorAll("text")) {
            const walker = root.ownerDocument.createTreeWalker(
              el,
              NodeFilter.SHOW_TEXT,
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              node.nodeValue = Array.from(
                node.nodeValue,
                (c) => labels.characters.get(c) ?? c,
              ).join("");
            }
          }
          imageSvg = new XMLSerializer().serializeToString(root);
        }

        // Preserve source metadata and rendered SVGs so theme toggles and print
        // snapshots can switch immediately without losing authored source.
        mountRenderedDiagram({
          diagram,
          canvas,
          sourceEl,
          alt,
          rawSource,
          generatedLabels,
          palette,
          paletteKey,
          entry: {
            source: rawSource,
            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(imageSvg)}`,
            width: roundedWidth,
            paletteKey,
          },
          measuredWidth: width,
        });
      } catch {
        showDiagramSyntaxError(sourceEl);
      }
    }
  }

  function queueDiagrams(options) {
    const isFullPass =
      !Array.isArray(options?.elements) && !options?.selector && !options?.root;
    const generation = isFullPass ? ++drawGeneration : drawGeneration;
    activeDraw = activeDraw
      .catch(() => {})
      .then(() => drawDiagrams(options, generation));
    return activeDraw;
  }

  function syncDiagramSnapshot(el, canvas, forceLight) {
    const expectedSource =
      canvas.dataset.diagramSvgTemplate ?? canvas.dataset.mermaidSource;
    if (expectedSource === undefined) return;
    const palette = readDiagramPalette(
      getComputedStyle(el),
      el.dataset.tonePrefix,
    );
    const paletteKey = JSON.stringify(palette);
    const cache = canvasSvgCache.get(canvas);
    const cached = forceLight
      ? cache?.get(`__light__:${palette.tonePrefix}`)
      : cache?.get(paletteKey);
    if (
      cached &&
      cached.source === expectedSource &&
      canvas.dataset.mermaidPaletteKey !== cached.paletteKey
    ) {
      applyCachedSvg(el, canvas, cached, forceLight ? false : palette.darkMode);
      return;
    }
    const template = canvas.dataset.diagramSvgTemplate;
    if (template) {
      try {
        const entry = renderSvgTemplateEntry(template, el, palette, paletteKey);
        const nextCache = getCanvasCache(canvas);
        nextCache.set(paletteKey, entry);
        if (!palette.darkMode)
          nextCache.set(`__light__:${palette.tonePrefix}`, entry);
        applyCachedSvg(el, canvas, entry, palette.darkMode);
      } catch {
        // Keep the existing rendered diagram if synchronous snapshot fails.
      }
    }
  }

  function ensureThemeObservers() {
    if (
      globalThis.__jikuDiagramObserversBound ||
      typeof document === "undefined"
    )
      return;
    globalThis.__jikuDiagramObserversBound = true;

    if (typeof MutationObserver !== "undefined" && document.documentElement) {
      const observer = new MutationObserver((records) => {
        const relevant = records.some(
          (record) =>
            (record.target === document.documentElement &&
              (record.attributeName === "data-theme" ||
                record.attributeName === "data-color-scheme")) ||
            ((record.attributeName === "data-diagram-theme" ||
              record.attributeName === "data-tone-prefix") &&
              record.target instanceof Element &&
              record.target.classList.contains("diagram")),
        );
        if (relevant) void queueDiagrams();
      });
      observer.observe(document.documentElement, {
        attributes: true,
        subtree: true,
        attributeFilter: [
          "data-theme",
          "data-color-scheme",
          "data-diagram-theme",
          "data-tone-prefix",
        ],
      });
    }

    let printing = false;
    const printMedia =
      typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia("print")
        : null;

    const enterPrintMode = () => {
      flushLazyDiagrams();
      for (const el of document.querySelectorAll(".diagram")) {
        const computedDark = isDarkColor(
          getComputedStyle(el).getPropertyValue("--diagram-bg"),
        );
        const explicitDark = el.dataset.diagramTheme === "dark";
        const canvas = el.querySelector(".diagram-canvas");
        const alreadySaved = el.dataset.restoreDiagramTheme !== undefined;
        if (computedDark || explicitDark) {
          if (!alreadySaved) {
            el.dataset.restoreDiagramTheme =
              el.dataset.diagramTheme ?? "__auto__";
          }
          el.dataset.diagramTheme = "light";
        }
        // Synchronously swap to light SVG so window.print() / page.pdf()
        // captures light diagrams immediately before beforeprint returns.
        if (canvas) syncDiagramSnapshot(el, canvas, true);
      }
      void queueDiagrams();
    };

    const exitPrintModeIfDone = () => {
      if (printing || printMedia?.matches) return;
      for (const el of document.querySelectorAll(
        ".diagram[data-restore-diagram-theme]",
      )) {
        const previous = el.dataset.restoreDiagramTheme;
        if (previous === "__auto__") delete el.dataset.diagramTheme;
        else if (previous) el.dataset.diagramTheme = previous;
        delete el.dataset.restoreDiagramTheme;
        const canvas = el.querySelector(".diagram-canvas");
        if (canvas) syncDiagramSnapshot(el, canvas, false);
      }
      void queueDiagrams();
    };

    if (typeof globalThis.addEventListener === "function") {
      globalThis.addEventListener("beforeprint", () => {
        printing = true;
        enterPrintMode();
      });
      globalThis.addEventListener("afterprint", () => {
        printing = false;
        exitPrintModeIfDone();
      });
    }
    if (printMedia) {
      printMedia.addEventListener("change", (event) => {
        if (event.matches) enterPrintMode();
        else exitPrintModeIfDone();
      });
      if (printMedia.matches) enterPrintMode();
    }
  }

  globalThis.__jikuDiagramTheme = {
    isDarkColor,
    sanitizeCssToken,
    readDiagramPalette,
    buildDiagramThemeCss,
    buildMermaidConfig,
    protectGeneratedLabels,
  };
  globalThis.__jikuDrawDiagrams = queueDiagrams;

  if (typeof document !== "undefined") {
    ensureThemeObservers();
    void queueDiagrams();
  }
})();
