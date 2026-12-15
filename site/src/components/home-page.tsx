import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import { blockManifest } from "@jiku-lang/jiku/block-manifest";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { diffSpecBehavior } from "@jiku-lang/jiku/logic";
import {
  documentNeedsMermaid,
  DocumentSections,
} from "@jiku-lang/jiku/renderer";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { JikuLoader } from "@jiku-lang/jiku/ui";
import { EXAMPLE_ENTRIES } from "../examples-catalog";
import {
  BLOCK_EN_LABELS,
  GITHUB_REPO_URL,
  localePath,
  SITE_COPY,
  type Locale,
} from "../i18n";
import { JikuCodeBlock } from "../jiku-highlight";
import { renderScopedMermaidSvg } from "../markdown-docs";
import { HERO_SHOWCASE_TABS } from "../playground-presets";
import {
  ArrowRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  GitHubIcon,
  PlayIcon,
} from "./icons";
import { SiteLayout, type AssetManifest } from "./layout";

function encodeBase64Url(text: string): string {
  return Buffer.from(text, "utf8")
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

const PREVIEW_RESOURCES = {
  imageSource: (asset: string) => asset,
  linkTarget: (href: string) => (href.startsWith("#") ? href : "#"),
};

type ParsedSpec = ReturnType<typeof parseSpecJiku>;

function RenderedJikuPreview({ doc }: { doc: ParsedSpec }) {
  return (
    <div className="spec-document jiku-embed-surface">
      <DocumentSections spec={doc} resources={PREVIEW_RESOURCES} />
    </div>
  );
}

function summarizeBehaviorDelta(
  beforeDoc: ParsedSpec,
  afterDoc: ParsedSpec,
  locale: Locale,
): string | null {
  const diff = diffSpecBehavior(beforeDoc, afterDoc);
  const parts: string[] = [];
  for (const st of diff.stateMachines) {
    if (st.addedTransitions.length > 0) {
      parts.push(
        locale === "ja"
          ? `到達可能遷移 +${st.addedTransitions.length}`
          : `+${st.addedTransitions.length} reachable transition`,
      );
    }
    if (st.resolvedDeadlocks.length > 0) {
      parts.push(
        locale === "ja"
          ? `デッドロック解消 -${st.resolvedDeadlocks.length}`
          : `deadlocks resolved -${st.resolvedDeadlocks.length}`,
      );
    }
    if (st.newlyDeadlocked.length > 0) {
      parts.push(
        locale === "ja"
          ? `新規デッドロック +${st.newlyDeadlocked.length}`
          : `+${st.newlyDeadlocked.length} new deadlock`,
      );
    }
    if (st.resolvedInvariantViolations.length > 0) {
      parts.push(
        locale === "ja"
          ? `不変条件違反を解消 -${st.resolvedInvariantViolations.length}`
          : `invariant violations fixed -${st.resolvedInvariantViolations.length}`,
      );
    }
    if (st.newlyViolatedInvariants.length > 0) {
      parts.push(
        locale === "ja"
          ? `新規不変条件違反 +${st.newlyViolatedInvariants.length}`
          : `+${st.newlyViolatedInvariants.length} invariant violation`,
      );
    }
  }
  for (const dt of diff.decisionTables) {
    if (dt.changedOutcomes.length > 0) {
      parts.push(
        locale === "ja"
          ? `判定結果変更 ${dt.changedOutcomes.length} 件`
          : `${dt.changedOutcomes.length} outcome change(s)`,
      );
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function ShowcaseVerifyStrip({
  doc,
  altDoc,
  variant,
  locale,
}: {
  doc: ParsedSpec;
  altDoc?: ParsedSpec;
  variant: "before" | "after";
  locale: Locale;
}) {
  const warnings = collectSpecLintWarnings(doc);
  const delta =
    variant === "after" && altDoc
      ? summarizeBehaviorDelta(altDoc, doc, locale)
      : null;

  return (
    <div
      className={
        warnings.length > 0
          ? "showcase-verify-bar is-warn"
          : "showcase-verify-bar is-clean"
      }
      data-showcase-verify={variant}
    >
      <span className="showcase-verify-pill">
        {warnings.length > 0
          ? locale === "ja"
            ? `0-Token 検証: 警告 ${warnings.length} 件 (${warnings[0]!.rule})`
            : `0-Token Check: ${warnings.length} issue (${warnings[0]!.rule})`
          : locale === "ja"
            ? "0-Token 検証済 · 警告 0 件"
            : "0-Token Verified · 0 warnings"}
      </span>
      {warnings.length > 0 ? (
        <span className="showcase-verify-detail">{warnings[0]!.message}</span>
      ) : delta ? (
        <span className="showcase-verify-detail">
          {locale === "ja" ? `振る舞い差分: ${delta}` : `Behavioral diff: ${delta}`}
        </span>
      ) : (
        <span className="showcase-verify-detail">
          {locale === "ja"
            ? "下のブロックでシミュレーターや反例再生をそのまま操作できます"
            : "Interact with the live simulator & verification view below"}
        </span>
      )}
    </div>
  );
}

export function HomePage({
  locale,
  assets,
}: {
  locale: Locale;
  assets: AssetManifest;
}) {
  const copy = SITE_COPY[locale];
  const featured = EXAMPLE_ENTRIES.filter((e) => e.featured);

  const installSnippet =
    locale === "ja"
      ? `bun add github:Accel-Hack/jiku\n\n# 既存 Markdown（埋め込み jiku 含む）/ OpenAPI / SQL の取込・0 トークン検証・ビジュアル差分 HTML\nbun x jiku import docs/order-spec.md -o specs/ORDER.jiku\nbun x jiku lint --check-code-refs specs/\nbun x jiku diff --git main..HEAD --format html -o diff.html specs/\nbun x jiku diff --git main..HEAD --format markdown specs/\nbun x jiku tbd --strict specs/\nbun x jiku build --out ./dist specs/`
      : `bun add github:Accel-Hack/jiku\n\n# Import Markdown (with embedded jiku) / OpenAPI / SQL, verify in 0 tokens, and render visual HTML diffs\nbun x jiku import docs/order-spec.md -o specs/ORDER.jiku\nbun x jiku lint --check-code-refs specs/\nbun x jiku diff --git main..HEAD --format html -o diff.html specs/\nbun x jiku diff --git main..HEAD --format markdown specs/\nbun x jiku tbd --strict specs/\nbun x jiku build --out ./dist specs/`;

  const tsSnippet =
    locale === "ja"
      ? `import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";\nimport { extractSpecTestOracle } from "@jiku-lang/jiku/logic";\nimport { assertSpecOraclePassed, runSpecOracleSuite } from "@jiku-lang/jiku/tools/oracle-runner";\nimport { detectOpenApiDrift } from "@jiku-lang/jiku/tools/drift";\n\nconst doc = parseSpecJiku(await Bun.file("specs/rules.jiku").text());\nconst oracle = extractSpecTestOracle(doc);\nassertSpecOraclePassed(runSpecOracleSuite(oracle, { decisionTables: { shipping: calcShipping } }));\nconst drift = detectOpenApiDrift(doc, await Bun.file("openapi.json").text());`
      : `import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";\nimport { extractSpecTestOracle } from "@jiku-lang/jiku/logic";\nimport { assertSpecOraclePassed, runSpecOracleSuite } from "@jiku-lang/jiku/tools/oracle-runner";\nimport { detectOpenApiDrift } from "@jiku-lang/jiku/tools/drift";\n\nconst doc = parseSpecJiku(await Bun.file("specs/rules.jiku").text());\nconst oracle = extractSpecTestOracle(doc);\nassertSpecOraclePassed(runSpecOracleSuite(oracle, { decisionTables: { shipping: calcShipping } }));\nconst drift = detectOpenApiDrift(doc, await Bun.file("openapi.json").text());`;

  const diffStoryLine =
    locale === "ja"
      ? '+ "差し戻し" -> "申請中" : "申請者が修正して再提出"'
      : '+ "Returned" -> "Pending" : "Employee edits and resubmits"';

  const diffStoryBefore =
    locale === "ja"
      ? '  "下書き" -> "申請中" : "申請者が提出"\n  "申請中" -> "承認済み" : "担当者が承認" { guard = "割当担当者かつ本人以外", ref = &RULE-001#approval }\n  "申請中" -> "差し戻し" : "担当者が理由を付けて差し戻す"'
      : '  "Draft" -> "Pending" : "Employee submits"\n  "Pending" -> "Approved" : "Approver approves" { guard = "Assigned & not applicant", ref = &RULE-001#approval }\n  "Pending" -> "Returned" : "Approver returns with reason"';

  return (
    <SiteLayout
      locale={locale}
      pagePath="/"
      title={copy.siteName}
      description={copy.metaDescription}
      activeNav="home"
      assets={assets}
      includePreviewCss
    >
      {/* 1. Hero + Live Rendered Showcase */}
      <section className="hero-section">
        <div className="container">
          <div className="hero-top">
            <h1 className="hero-headline">{copy.hero.headline}</h1>
            <p className="hero-lead">{copy.hero.lead}</p>
            <div className="hero-cta-row">
              <a
                className="btn btn-primary btn-lg"
                href={localePath(locale, "/playground/")}
              >
                <PlayIcon size={15} />
                <span>{copy.hero.ctaPrimary}</span>
              </a>
              <a
                className="btn btn-secondary btn-lg"
                href={localePath(locale, "/examples/")}
              >
                <span>{copy.hero.ctaSecondary}</span>
                <ArrowRightIcon size={16} />
              </a>
              <a
                className="btn btn-ghost btn-lg"
                href={localePath(locale, "/docs/grammar/")}
              >
                <span>{copy.hero.ctaDocs}</span>
              </a>
            </div>
            <dl className="hero-stats">
              {copy.hero.stats.map((stat) => (
                <div className="hero-stat-item" key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Interactive Split Showcase powered by real @jiku-lang/jiku/renderer + logic + lint */}
          <div className="showcase-frame" data-hero-showcase="">
            <div className="showcase-bar">
              <div
                className="showcase-tabs"
                role="tablist"
                aria-label={copy.hero.previewTitle}
              >
                {HERO_SHOWCASE_TABS.map((tab, idx) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`showcase-tab-${tab.id}`}
                    aria-selected={idx === 0 ? "true" : "false"}
                    aria-controls={`showcase-panel-${tab.id}`}
                    className={
                      idx === 0 ? "showcase-tab is-active" : "showcase-tab"
                    }
                    data-showcase-tab={tab.id}
                  >
                    {tab.label[locale]}
                  </button>
                ))}
              </div>
              <div className="showcase-bar-meta">
                <span className="showcase-live-caption">
                  {copy.hero.previewTitle}
                </span>
              </div>
            </div>

            {HERO_SHOWCASE_TABS.map((tab, idx) => {
              const source = tab.source[locale];
              const altSource = tab.altSource?.[locale];
              const doc = parseSpecJiku(source);
              const altDoc = altSource ? parseSpecJiku(altSource) : undefined;
              const hasDiagrams =
                documentNeedsMermaid(doc) ||
                Boolean(altDoc && documentNeedsMermaid(altDoc));
              const playgroundHref = `${localePath(locale, "/playground/")}#code=${encodeBase64Url(source)}`;
              const addedSet = tab.addedLines
                ? new Set(tab.addedLines)
                : undefined;

              return (
                <div
                  key={tab.id}
                  role="tabpanel"
                  id={`showcase-panel-${tab.id}`}
                  aria-labelledby={`showcase-tab-${tab.id}`}
                  className="showcase-panel"
                  data-showcase-panel={tab.id}
                  hidden={idx !== 0}
                >
                  <div className="showcase-split">
                    {/* Left: Jiku Source */}
                    <div className="showcase-source-col">
                      <div className="pane-header pane-header-dark">
                        <span className="pane-file">{tab.filename}</span>
                        <div className="pane-controls">
                          {altSource && (
                            <label className="diff-toggle">
                              <input
                                type="checkbox"
                                defaultChecked
                                data-diff-toggle={tab.id}
                              />
                              <span>
                                {tab.diffLabel?.[locale] ??
                                  copy.hero.previewDiffLabel}
                              </span>
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="showcase-code-scroll">
                        <pre
                          className="jk-pre"
                          data-diff-variant="after"
                          tabIndex={0}
                        >
                          <JikuCodeBlock
                            source={source}
                            highlightAddedLines={addedSet}
                          />
                        </pre>
                        {altSource && (
                          <pre
                            className="jk-pre"
                            data-diff-variant="before"
                            hidden
                            tabIndex={0}
                          >
                            <JikuCodeBlock source={altSource} />
                          </pre>
                        )}
                      </div>
                    </div>

                    {/* Right: Real Jiku Verification + Renderer Output */}
                    <div
                      className="showcase-preview-col"
                      data-showcase-loading={hasDiagrams ? "true" : undefined}
                    >
                      <div className="pane-header pane-header-light">
                        <span className="pane-status-slot">
                          <span className="pane-label">
                            {copy.hero.previewRenderedLabel}
                          </span>
                          {hasDiagrams && (
                            <JikuLoader
                              variant="inline"
                              size={14}
                              label={copy.hero.previewLoadingLabel}
                              className="showcase-pane-loader"
                            />
                          )}
                        </span>
                        <a
                          className="pane-action-link"
                          href={playgroundHref}
                        >
                          <span>{copy.hero.previewOpenPlayground}</span>
                          <ArrowRightIcon size={14} />
                        </a>
                      </div>
                      <div className="showcase-render-body">
                        {hasDiagrams && (
                          <div
                            className="showcase-loading-overlay"
                            aria-hidden="true"
                          >
                            <JikuLoader
                              variant="full"
                              size={68}
                              label={copy.hero.previewLoadingLabel}
                              phases={copy.playground.loadingPhases}
                              aria-hidden="true"
                            />
                          </div>
                        )}
                        <div data-diff-variant="after">
                          <ShowcaseVerifyStrip
                            doc={doc}
                            altDoc={altDoc ?? undefined}
                            variant="after"
                            locale={locale}
                          />
                          <RenderedJikuPreview doc={doc} />
                        </div>
                        {altDoc && (
                          <div data-diff-variant="before" hidden>
                            <ShowcaseVerifyStrip
                              doc={altDoc}
                              variant="before"
                              locale={locale}
                            />
                            <RenderedJikuPreview doc={altDoc} />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Why Jiku: Workflow SVG, 1-Line Diff Story & 4 Architectural Pillars */}
      <section className="section section-tinted" id="why-jiku">
        <div className="container">
          <div className="section-head">
            <p className="section-kicker">{copy.story.kicker}</p>
            <h2>{copy.story.title}</h2>
            <p className="section-lead">{copy.story.lead}</p>
          </div>

          {(() => {
            const workflowSource =
              locale === "ja"
                ? `flowchart LR
  IN1["Markdown<br/>(jiku 埋込対応)"] --> IR
  IN2["AI / チーム編集<br/>(3-Way マージ)"] --> IR
  IN3["OpenAPI / SQL"] --> IR
  IR["Jiku 仕様 IR (.jiku)<br/>40 ブロック・不変 #id"]
  IR --> OUT1["0-Token 検証<br/>デッドロック・矛盾"]
  IR --> OUT2["対話型 HTML 仕様書<br/>反例再生・What-If"]
  IR --> OUT3["ビジュアル差分 HTML<br/>SVG・具体入力・権限"]
  IR --> OUT4["契約出力 & テスト<br/>OpenAPI・SQL・オラクル"]`
                : `flowchart LR
  IN1["Markdown<br/>(embedded jiku)"] --> IR
  IN2["AI / Team Co-Edit<br/>(3-way merge)"] --> IR
  IN3["OpenAPI / SQL"] --> IR
  IR["Jiku Spec IR (.jiku)<br/>40 blocks, immutable #id"]
  IR --> OUT1["0-Token Checks<br/>Deadlocks & conflicts"]
  IR --> OUT2["Interactive HTML Spec<br/>Replay & What-If"]
  IR --> OUT3["Visual Diff HTML<br/>SVG, inputs & roles"]
  IR --> OUT4["Contracts & Tests<br/>OpenAPI, SQL, oracles"]`;
            const svg = renderScopedMermaidSvg(workflowSource, `home-wf-${locale}`);
            return svg ? (
              <figure className="home-diagram-card" data-home-diagram="workflow">
                <figcaption className="home-diagram-head">
                  <span>{copy.story.workflowTitle}</span>
                  <span className="home-diagram-tag">{copy.story.workflowBadge}</span>
                </figcaption>
                <div
                  className="home-diagram-canvas"
                  role="img"
                  aria-label={copy.story.workflowTitle}
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
              </figure>
            ) : null;
          })()}

          <div className="pillars-grid">
            {copy.story.pillars.map((pillar, i) => (
              <article className="pillar-card" key={pillar.tag}>
                <div className="pillar-meta">
                  <span className="pillar-index">0{i + 1}</span>
                  <span className="pillar-tag">{pillar.tag}</span>
                </div>
                <h3>{pillar.title}</h3>
                <p>{pillar.body}</p>
              </article>
            ))}
          </div>

          <figure className="diff-callout" style={{ marginTop: 28, marginBottom: 0 }}>
            <figcaption className="diff-callout-bar">
              <span className="diff-callout-file">{copy.story.diffCaption}</span>
              <a
                className="diff-callout-link"
                href="/examples/spec-catalog/WF-001.html"
              >
                <span>{copy.story.viewExample}</span>
                <ArrowRightIcon size={14} />
              </a>
            </figcaption>
            <pre className="diff-callout-pre" tabIndex={0}>
              <code>
                <span className="diff-ctx">{diffStoryBefore}</span>
                {"\n"}
                <span className="diff-add">{diffStoryLine}</span>
              </code>
            </pre>
            <div className="diff-callout-foot">
              <span>{copy.story.afterNote}</span>
            </div>
          </figure>
        </div>
      </section>

      {/* 3. Format Comparison */}
      <section className="section" id="comparison">
        <div className="container">
          <div className="section-head">
            <p className="section-kicker">{copy.formats.kicker}</p>
            <h2>{copy.formats.title}</h2>
            <p className="section-lead">{copy.formats.lead}</p>
          </div>

          <div className="compare-matrix-wrap">
            <table className="compare-matrix">
              <thead>
                <tr>
                  {copy.formats.matrixHeaders.map((header) => (
                    <th key={header}>{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {copy.formats.matrixRows.map((row) => (
                  <tr
                    key={row.format}
                    className={row.highlight ? "is-jiku-row" : undefined}
                  >
                    <td>{row.format}</td>
                    {row.cells.map((cell, idx) => (
                      <td key={`${row.format}-${idx}`}>
                        <span className={`matrix-badge is-${cell.tone}`}>
                          {cell.label}
                        </span>
                      </td>
                    ))}
                    <td>{row.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="format-grid">
            {copy.formats.items.map((item) => {
              const isExternal = item.specHref.startsWith("http");
              return (
                <article
                  key={item.id}
                  className={
                    item.highlight
                      ? "format-card format-card-featured"
                      : "format-card"
                  }
                >
                  <div className="format-card-head">
                    <div>
                      <h3>{item.name}</h3>
                      <p className="format-usecase">{item.useCase}</p>
                    </div>
                    <a
                      className="format-spec-link"
                      href={item.specHref}
                      target={isExternal ? "_blank" : undefined}
                      rel={isExternal ? "noopener noreferrer" : undefined}
                    >
                      <span>{item.specLabel}</span>
                      {isExternal && <ExternalLinkIcon size={12} />}
                    </a>
                  </div>
                  <pre className="format-snippet" tabIndex={0}>
                    {item.lang === "jiku" ? (
                      <JikuCodeBlock
                        source={item.snippet}
                        showLineNumbers={false}
                      />
                    ) : (
                      <code>{item.snippet}</code>
                    )}
                  </pre>
                  <p className="format-summary">{item.summary}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. 4-Layer Architecture & 40-Block Manifest Explorer */}
      <section className="section section-tinted" id="architecture">
        <div className="container">
          <div className="section-head">
            <p className="section-kicker">{copy.architecture.kicker}</p>
            <h2>{copy.architecture.title}</h2>
            <p className="section-lead">{copy.architecture.lead}</p>
          </div>

          {(() => {
            const layersSource =
              locale === "ja"
                ? `flowchart LR
  L1["L1: Core Syntax<br/>4汎用文・TS & Pure Rust"]
  L2["L2: Document Protocol<br/>封筒・URI・x-拡張"]
  REG["Registry<br/>クラウド語彙 60種"]
  L3["L3: Standard Catalog<br/>base 15 / software 24 / embedded 1"]
  L4["L4: Tools & Renderer<br/>CLI・LSP・HTML/SVG・差分描画"]
  L3 --> L2
  L3 --> REG
  L4 --> L3
  L4 --> L1`
                : `flowchart LR
  L1["L1: Core Syntax<br/>4 primitives, TS & Pure Rust"]
  L2["L2: Document Protocol<br/>Envelope, URIs, x-*"]
  REG["Registry<br/>60 cloud services"]
  L3["L3: Standard Catalog<br/>base 15 / software 24 / embedded 1"]
  L4["L4: Tools & Renderer<br/>CLI, LSP, HTML/SVG, Visual Diff"]
  L3 --> L2
  L3 --> REG
  L4 --> L3
  L4 --> L1`;
            const svg = renderScopedMermaidSvg(layersSource, `home-layers-${locale}`);
            return svg ? (
              <figure className="home-diagram-card" data-home-diagram="layers">
                <figcaption className="home-diagram-head">
                  <span>{copy.architecture.diagramTitle}</span>
                  <span className="home-diagram-tag">{copy.architecture.diagramBadge}</span>
                </figcaption>
                <div
                  className="home-diagram-canvas"
                  role="img"
                  aria-label={copy.architecture.diagramTitle}
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
              </figure>
            ) : null;
          })()}

          <div className="layers-grid">
            {copy.architecture.layers.map((layer) => (
              <a
                key={layer.number}
                href={localePath(locale, `/docs/${layer.docSlug}/`)}
                className="layer-card"
              >
                <div className="layer-card-top">
                  <span className="layer-badge-num">{layer.number}</span>
                  <span className="layer-badge-sub">{layer.badge}</span>
                </div>
                <h3>{layer.name}</h3>
                <p>{layer.summary}</p>
                <ul className="layer-chips">
                  {layer.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </a>
            ))}
          </div>

          {/* 40-Block Explorer driven straight from blockManifest */}
          <div className="catalog-explorer" data-block-explorer="">
            <div className="catalog-explorer-head">
              <div>
                <h3>{copy.architecture.catalogTitle}</h3>
                <p>{copy.architecture.catalogLead}</p>
              </div>
              <a
                className="btn btn-secondary"
                href="/examples/authoring-catalog.html"
              >
                <span>{copy.architecture.viewCatalogLink}</span>
                <ArrowRightIcon size={15} />
              </a>
            </div>

            <div className="catalog-controls">
              <div
                className="filter-group"
                role="group"
                aria-label="Filter by pack"
              >
                <button
                  type="button"
                  className="filter-btn is-active"
                  data-pack-filter="all"
                >
                  {copy.architecture.filterAll} ({blockManifest.length})
                </button>
                <button
                  type="button"
                  className="filter-btn"
                  data-pack-filter="base"
                >
                  {copy.architecture.packLabels.base}
                </button>
                <button
                  type="button"
                  className="filter-btn"
                  data-pack-filter="software"
                >
                  {copy.architecture.packLabels.software}
                </button>
                <button
                  type="button"
                  className="filter-btn"
                  data-pack-filter="embedded"
                >
                  {copy.architecture.packLabels.embedded}
                </button>
              </div>

              <input
                type="search"
                className="catalog-search"
                data-block-search=""
                placeholder={
                  locale === "ja"
                    ? "ブロック名で絞り込み（例: state, data_model, 判定表）"
                    : "Filter blocks (e.g. state, data_model, table)"
                }
                aria-label={
                  locale === "ja" ? "ブロック検索" : "Search blocks"
                }
              />
            </div>

            <div className="block-manifest-grid" data-block-grid="">
              {blockManifest.map((entry) => {
                const label =
                  locale === "ja"
                    ? blockSearchTypeLabels[entry.type]
                    : (BLOCK_EN_LABELS[entry.type] ?? entry.type);
                const variants = "variants" in entry ? entry.variants : undefined;
                const searchText = `${entry.type} ${label} ${entry.pack} ${entry.loweringCategory} ${(variants ?? []).join(" ")}`.toLowerCase();
                return (
                  <a
                    key={entry.type}
                    href={`${localePath(locale, "/docs/blocks/")}#${entry.type}`}
                    className="block-chip-card"
                    data-pack={entry.pack}
                    data-search={searchText}
                  >
                    <div className="block-chip-top">
                      <code className="block-chip-type">{entry.type}</code>
                      <span className={`pack-tag pack-${entry.pack}`}>
                        {entry.pack}
                      </span>
                    </div>
                    <div className="block-chip-label">{label}</div>
                    <div className="block-chip-meta">
                      <span>{entry.loweringCategory}</span>
                      {variants && (
                        <span>
                          {variants.length}{" "}
                          {locale === "ja" ? "モード" : "modes"}
                        </span>
                      )}
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 5. Quick Start & Tooling Ecosystem */}
      <section className="section" id="quickstart">
        <div className="container">
          <div className="section-head">
            <p className="section-kicker">{copy.quickstart.kicker}</p>
            <h2>{copy.quickstart.title}</h2>
            <p className="section-lead">{copy.quickstart.lead}</p>
          </div>

          <div className="quickstart-split">
            <div className="code-panel">
              <div className="code-panel-head">
                <span>{copy.quickstart.installTitle}</span>
                <button
                  type="button"
                  className="copy-code-btn"
                  data-copy-target="next"
                  data-copied-label={copy.quickstart.copiedLabel}
                >
                  <CopyIcon size={14} />
                  <span>{copy.quickstart.copyLabel}</span>
                </button>
              </div>
              <pre className="code-panel-pre" tabIndex={0}>
                <code>{installSnippet}</code>
              </pre>
            </div>

            <div className="code-panel">
              <div className="code-panel-head">
                <span>{copy.quickstart.codeTitle}</span>
                <button
                  type="button"
                  className="copy-code-btn"
                  data-copy-target="next"
                  data-copied-label={copy.quickstart.copiedLabel}
                >
                  <CopyIcon size={14} />
                  <span>{copy.quickstart.copyLabel}</span>
                </button>
              </div>
              <pre className="code-panel-pre" tabIndex={0}>
                <code>{tsSnippet}</code>
              </pre>
            </div>
          </div>

          <div className="tooling-grid">
            {copy.quickstart.toolingCards.map((card) => (
              <article className="tooling-card" key={card.entry}>
                <code className="tooling-entry">{card.entry}</code>
                <h3>{card.title}</h3>
                <p>{card.description}</p>
                <pre className="tooling-mini-code">
                  <code>{card.code}</code>
                </pre>
                <a
                  className="inline-arrow-link"
                  href={localePath(locale, `/docs/${card.docSlug}/`)}
                >
                  <span>{locale === "ja" ? "仕様を見る" : "Read spec"}</span>
                  <ArrowRightIcon size={14} />
                </a>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Featured Live Rendered Examples */}
      <section className="section section-tinted" id="examples">
        <div className="container">
          <div className="section-head-row">
            <div className="section-head">
              <p className="section-kicker">{copy.featuredExamples.kicker}</p>
              <h2>{copy.featuredExamples.title}</h2>
              <p className="section-lead">{copy.featuredExamples.lead}</p>
            </div>
            <a
              className="btn btn-secondary"
              href={localePath(locale, "/examples/")}
            >
              <span>{copy.featuredExamples.viewAll}</span>
              <ArrowRightIcon size={15} />
            </a>
          </div>

          <div className="examples-grid">
            {featured.map((ex) => (
              <article className="example-card" key={ex.id}>
                <div className="example-card-tags">
                  {ex.tags.slice(0, 3).map((tag) => (
                    <code key={tag}>{tag}</code>
                  ))}
                </div>
                <h3>{ex.title[locale]}</h3>
                <p>{ex.summary[locale]}</p>
                <div className="example-card-actions">
                  <a
                    className="btn btn-primary btn-sm"
                    href={`/examples/${ex.id}.html`}
                  >
                    <span>{copy.featuredExamples.openHtml}</span>
                    <ArrowRightIcon size={14} />
                  </a>
                  <a
                    className="btn btn-ghost btn-sm"
                    href={`${localePath(locale, "/playground/")}?example=${encodeURIComponent(ex.id)}`}
                  >
                    {copy.featuredExamples.editInPlayground}
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Bottom CTA Band */}
      <section className="cta-band">
        <div className="container cta-band-inner">
          <div>
            <h2>{copy.cta.title}</h2>
            <p>{copy.cta.lead}</p>
          </div>
          <div className="cta-band-actions">
            <a
              className="btn btn-inverse btn-lg"
              href={localePath(locale, "/playground/")}
            >
              <PlayIcon size={15} />
              <span>{copy.cta.primary}</span>
            </a>
            <a
              className="btn btn-outline-inverse btn-lg"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <GitHubIcon size={17} />
              <span>{copy.cta.secondary}</span>
            </a>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
