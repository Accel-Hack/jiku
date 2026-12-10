// Executed by the browser E2E suite in headless Chrome to verify Wave 3
// runtime DOM optimizations and fail-closed behavior end-to-end.
import "../../src/renderer/diagrams.js";
import "../../src/renderer/spec-inspector.js";
import "../../src/renderer/document-lenses.js";
import "../../src/renderer/screen-flow.js";

function nextFrame(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

export async function verifyWave3Runtime() {
  // 1. diagrams.js: single-parse inline SVG template, unique scoped defs IDs,
  //    and scoped MutationObserver redraw (only the mutated .diagram redraws).
  const svgTemplate =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" width="120" height="60">' +
    '<defs><marker id="arr" viewBox="0 0 10 10"><path d="M0 0 L10 5 L0 10 z" fill="var(--diagram-line)"/></marker></defs>' +
    '<rect width="120" height="60" fill="var(--diagram-bg)"/>' +
    '<line x1="10" y1="30" x2="110" y2="30" stroke="var(--diagram-line)" marker-end="url(#arr)"/>' +
    "</svg>";

  document.body.innerHTML = `<style>
    .diagram { --diagram-bg: #ffffff; --diagram-ink: #163e33; }
    .diagram[data-diagram-theme="dark"] { --diagram-bg: #0f172a; --diagram-ink: #e2e8f0; }
  </style><main class="spec-document">
    <section id="sec-1" data-block-type="diagram">
      <figure id="fig-1" class="diagram" data-diagram-theme="light">
        <div class="diagram-canvas"><pre data-mermaid="" data-diagram-svg=""></pre></div>
      </figure>
    </section>
    <section id="sec-2" data-block-type="diagram">
      <figure id="fig-2" class="diagram" data-diagram-theme="light">
        <div class="diagram-canvas"><pre data-mermaid="" data-diagram-svg=""></pre></div>
      </figure>
    </section>
  </main>`;

  for (const pre of document.querySelectorAll<HTMLElement>("[data-diagram-svg]")) {
    pre.dataset.diagramSvg = svgTemplate;
  }

  const drawDiagrams = (
    globalThis as unknown as {
      __jikuDrawDiagrams?: (opts?: unknown) => Promise<void>;
    }
  ).__jikuDrawDiagrams;
  if (typeof drawDiagrams !== "function") {
    throw new Error("__jikuDrawDiagrams is not registered");
  }
  await drawDiagrams();
  await nextFrame();

  const fig1 = document.getElementById("fig-1")!;
  const fig2 = document.getElementById("fig-2")!;
  const svg1 = fig1.querySelector("svg.diagram-svg");
  const svg2 = fig2.querySelector("svg.diagram-svg");
  if (!svg1 || !svg2) {
    throw new Error("Inline SVG templates did not render");
  }
  const marker1 = svg1.querySelector("marker")?.id;
  const marker2 = svg2.querySelector("marker")?.id;
  if (!marker1 || !marker2 || marker1 === marker2) {
    throw new Error(`Scoped SVG marker IDs collided: ${marker1} vs ${marker2}`);
  }

  const renderedFigures: string[] = [];
  const onRendered = (event: Event) => {
    const fig =
      event.target instanceof Element ? event.target.closest(".diagram") : null;
    if (fig?.id) renderedFigures.push(fig.id);
  };
  document.addEventListener("jiku:diagram-rendered", onRendered);
  try {
    fig1.dataset.diagramTheme = "dark";
    await nextFrame();
    await nextFrame();
  } finally {
    document.removeEventListener("jiku:diagram-rendered", onRendered);
  }
  if (!renderedFigures.includes("fig-1")) {
    throw new Error("Mutated diagram fig-1 did not redraw on data-diagram-theme change");
  }
  if (renderedFigures.includes("fig-2")) {
    throw new Error("Unchanged sibling diagram fig-2 was redundantly redrawn");
  }

  // 2. spec-inspector.js: ref:// links render safe <a> when resolved and fail-closed <span> when unresolved/unsafe/control-char.
  const inspector = (
    globalThis as unknown as {
      __jikuInspector?: {
        openItem: (item: unknown) => void;
        close: () => void;
      };
    }
  ).__jikuInspector;
  if (!inspector) throw new Error("__jikuInspector is not registered");

  inspector.openItem({
    key: "test:ref",
    kind: "フローノード",
    title: "外部参照ノード",
    links: [
      {
        label: "内部資料",
        href: "/references/internal-doc",
        externalRef: "ref://internal-doc",
        actionType: "ref",
      },
      {
        label: "外部資料",
        href: "https://example.com/vendor-spec",
        externalRef: "ref://vendor-spec",
        actionType: "ref",
      },
      {
        label: "未解決資料",
        href: "",
        externalRef: "ref://missing-doc",
        actionType: "ref",
      },
      {
        label: "危険URL資料",
        href: "javascript:alert(1)",
        externalRef: "ref://xss-doc",
        actionType: "ref",
      },
      {
        label: "制御文字URL資料",
        href: "/references/line\nbreak",
        externalRef: "ref://ctrl-doc",
        actionType: "ref",
      },
    ],
  });

  const drawer = document.querySelector(".spec-inspector-drawer");
  if (!drawer) throw new Error("Inspector drawer did not mount");
  const internalLink = drawer.querySelector<HTMLAnchorElement>(
    'a[data-external-ref="ref://internal-doc"]',
  );
  if (!internalLink || !internalLink.getAttribute("href")?.endsWith("/references/internal-doc")) {
    throw new Error("Resolved internal ref:// did not render as safe <a>");
  }
  const externalLink = drawer.querySelector<HTMLAnchorElement>(
    'a[data-external-ref="ref://vendor-spec"]',
  );
  if (
    !externalLink ||
    externalLink.target !== "_blank" ||
    externalLink.rel !== "noopener noreferrer"
  ) {
    throw new Error("Resolved https ref:// missing target=_blank rel=noopener noreferrer");
  }
  for (const ref of ["ref://missing-doc", "ref://xss-doc", "ref://ctrl-doc"]) {
    const plain = drawer.querySelector(
      `span.spec-inspector-chip-plain[data-external-ref="${ref}"]`,
    );
    if (!plain || drawer.querySelector(`a[data-external-ref="${ref}"]`)) {
      throw new Error(`Unsafe or unresolved ${ref} did not fail closed as plain <span>`);
    }
  }
  inspector.close();

  // 3. document-lenses.js: marks data-jiku-js="1" and exits presentation mode cleanly when lens bar or docRoot is detached.
  if (document.documentElement.getAttribute("data-jiku-js") !== "1") {
    throw new Error("document-lenses.js did not set data-jiku-js=1 on documentElement");
  }
  document.body.innerHTML = `<main class="spec-document" id="spa-doc">
    <div data-doc-lenses="" id="spa-bar" hidden>
      <script type="application/json" data-doc-lens-meta="">{"roles":[],"totals":{"screensWithProgress":0,"todoTotal":0}}</script>
      <button type="button" data-doc-present-toggle="" aria-pressed="false">プレゼン</button>
    </div>
    <section id="s1" data-block-type="markdown"><h2>第1節</h2><p>本文1</p></section>
    <section id="s2" data-block-type="markdown"><h2>第2節</h2><p>本文2</p></section>
  </main>`;
  await nextFrame();

  const toggleBtn = document.querySelector<HTMLButtonElement>("[data-doc-present-toggle]");
  if (!toggleBtn) throw new Error("Presentation toggle button missing");
  toggleBtn.click();
  await nextFrame();

  if (!document.querySelector(".doc-present-bar")) {
    throw new Error("Presentation mode nav bar did not mount");
  }

  // Simulate detaching only the lens bar under a persistent docRoot
  document.getElementById("spa-bar")?.remove();
  await nextFrame();

  if (document.querySelector(".doc-present-bar")) {
    throw new Error("Presentation mode nav bar leaked after lens bar was detached");
  }

  // 4. screen-flow.js: Focus view drawFocusArrows renders SVG arrows without throwing ReferenceError.
  const screenFlowPayload = {
    blockId: "sf-test",
    initial: "login",
    screens: {
      login: { id: "login", title: "ログイン", kind: "page", roles: [] },
      home: { id: "home", title: "ホーム", kind: "page", roles: [] },
      expired: { id: "expired", title: "期限切れ", kind: "page", roles: [] },
    },
    transitions: [
      {
        index: 0,
        from: "login",
        to: "home",
        trigger: "ui",
        condition: "ログイン実行",
      },
      {
        index: 1,
        from: "login",
        to: "expired",
        trigger: "auto",
        condition: "セッション失効",
      },
    ],
    journeys: [],
    roles: [],
  };
  document.body.innerHTML = `<style>
    .flow-focus-stage { position: relative; display: grid; grid-template-columns: 200px 300px 260px; gap: 32px; width: 900px; }
    .flow-focus-arrows { position: absolute; inset: 0; pointer-events: none; }
  </style><main class="spec-document" style="width: 960px">
    <section id="sf-test" data-block-type="screen_flow">
      <jiku-screen-flow data-default-view="focus" data-initial="login">
        <script type="application/json" data-screen-flow-data="">${JSON.stringify(screenFlowPayload)}</script>
        <div data-flow-focus=""></div>
      </jiku-screen-flow>
    </section>
  </main>`;
  await nextFrame();
  await nextFrame();

  const focusPaths = document.querySelectorAll("[data-focus-arrows] path");
  if (focusPaths.length < 2) {
    throw new Error(
      `screen-flow Focus view expected >=2 transition arrows, got ${focusPaths.length}`,
    );
  }
}
