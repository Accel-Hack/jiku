import type { SpecDocument } from "@jiku-lang/jiku/document";
import { DocumentSections } from "@jiku-lang/jiku/renderer";
import { parseSpecReference } from "@jiku-lang/jiku/spec-link";
import {
  DOC_ITEMS,
  GITHUB_REPO_URL,
  localePath,
  SITE_COPY,
  type DocNavItem,
  type Locale,
} from "../i18n";
import { JikuCodeBlock } from "../jiku-highlight";
import type { RenderedDoc } from "../markdown-docs";
import {
  ArrowRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  PlayIcon,
  SidebarLeftIcon,
  SidebarRightIcon,
} from "./icons";
import { SiteLayout, type AssetManifest } from "./layout";

const GROUPS: readonly DocNavItem["group"][] = [
  "core",
  "catalog",
  "operations",
  "implementation",
];

export function docSpecKey(slug: string): string {
  return `SPEC-${slug.toUpperCase().replace(/[^A-Z0-9-]/g, "-")}`;
}

const SLUG_BY_SPEC_KEY = new Map<string, string>(
  DOC_ITEMS.ja.map((item) => [docSpecKey(item.slug), item.slug]),
);

function createJikuDocLinkTarget(
  locale: Locale,
  currentSpecKey: string,
): (href: string) => string {
  return (href: string) => {
    if (!href) return "#";
    if (href.startsWith("http://") || href.startsWith("https://")) return href;
    const ref = parseSpecReference(href);
    if (ref) {
      const targetSlug = SLUG_BY_SPEC_KEY.get(ref.key);
      if (ref.key === currentSpecKey) {
        return ref.anchor ? `#${ref.anchor}` : "#";
      }
      if (targetSlug) {
        const base = localePath(locale, `/docs/${targetSlug}/`);
        return ref.anchor ? `${base}?view=jiku#${ref.anchor}` : `${base}?view=jiku`;
      }
    }
    return href;
  };
}

function DocsSidebar({
  locale,
  activeSlug,
}: {
  locale: Locale;
  activeSlug?: string;
}) {
  const copy = SITE_COPY[locale].docsPage;
  const items = DOC_ITEMS[locale];
  return (
    <aside
      className="docs-sidebar"
      id="docs-sidebar"
      aria-label="Specification navigation"
    >
      {GROUPS.map((group) => {
        const groupItems = items.filter((item) => item.group === group);
        return (
          <div className="docs-nav-group" key={group}>
            <h2 className="docs-nav-heading">{copy.groups[group]}</h2>
            <ul>
              {groupItems.map((item) => {
                const isActive = item.slug === activeSlug;
                return (
                  <li key={item.slug}>
                    <a
                      href={localePath(locale, `/docs/${item.slug}/`)}
                      className={
                        isActive ? "docs-nav-link is-active" : "docs-nav-link"
                      }
                      aria-current={isActive ? "page" : undefined}
                    >
                      {item.shortTitle}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </aside>
  );
}

export function DocsIndexPage({
  locale,
  assets,
}: {
  locale: Locale;
  assets: AssetManifest;
}) {
  const copy = SITE_COPY[locale].docsPage;
  const items = DOC_ITEMS[locale];

  return (
    <SiteLayout
      locale={locale}
      pagePath="/docs/"
      title={copy.title}
      description={copy.lead}
      activeNav="docs"
      assets={assets}
    >
      <section className="page-hero">
        <div className="container">
          <p className="section-kicker">SPECIFICATION &amp; GUIDES</p>
          <h1>{copy.title}</h1>
          <p className="page-hero-lead">{copy.lead}</p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          {GROUPS.map((group) => {
            const groupItems = items.filter((item) => item.group === group);
            return (
              <div className="docs-index-group" key={group}>
                <h2 className="gallery-heading">{copy.groups[group]}</h2>
                <div className="docs-cards-grid">
                  {groupItems.map((item) => (
                    <a
                      key={item.slug}
                      className="doc-index-card"
                      href={localePath(locale, `/docs/${item.slug}/`)}
                    >
                      <code className="doc-source-path">{item.sourceFile}</code>
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                      <span className="inline-arrow-link">
                        <span>{copy.readDoc}</span>
                        <ArrowRightIcon size={14} />
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </SiteLayout>
  );
}

export function DocArticlePage({
  locale,
  assets,
  item,
  doc,
  jikuDoc,
  jikuSource,
}: {
  locale: Locale;
  assets: AssetManifest;
  item: DocNavItem;
  doc: RenderedDoc;
  jikuDoc: SpecDocument;
  jikuSource: string;
}) {
  const copy = SITE_COPY[locale].docsPage;
  const items = DOC_ITEMS[locale];
  const index = items.findIndex((i) => i.slug === item.slug);
  const prev = index > 0 ? items[index - 1] : undefined;
  const next =
    index >= 0 && index + 1 < items.length ? items[index + 1] : undefined;

  const hasToc = doc.toc.length > 0;
  const playgroundDocHref = `${localePath(locale, "/playground/")}?doc=${encodeURIComponent(`${locale}/${item.slug}`)}`;
  const jikuResources = {
    imageSource: (asset: string) => asset,
    linkTarget: createJikuDocLinkTarget(locale, jikuDoc.spec_key),
  };

  return (
    <SiteLayout
      locale={locale}
      pagePath={`/docs/${item.slug}/`}
      title={doc.title}
      description={item.description}
      activeNav="docs"
      assets={assets}
      includePreviewCss
    >
      <div
        className={hasToc ? "docs-shell" : "docs-shell docs-shell-no-toc"}
        id="docs-shell"
        data-docs-shell=""
        data-has-toc={hasToc ? "true" : "false"}
      >
        <DocsSidebar locale={locale} activeSlug={item.slug} />

        <article className="doc-article">
          {/* Control bar: collapsible sidebars + Markdown / Jiku / .jiku switcher */}
          <div className="doc-toolbar">
            <div className="doc-toolbar-left">
              <button
                type="button"
                id="doc-toggle-sidebar"
                className="doc-pane-toggle"
                data-toggle-sidebar=""
                aria-controls="docs-sidebar"
                aria-expanded="true"
                title={
                  locale === "ja"
                    ? "左の仕様書一覧を開閉"
                    : "Toggle docs sidebar"
                }
              >
                <SidebarLeftIcon size={15} />
                <span>{locale === "ja" ? "仕様書一覧" : "Docs"}</span>
              </button>

              <div
                className="doc-view-switcher"
                role="tablist"
                aria-label={
                  locale === "ja" ? "表示形式を切り替え" : "Switch document view"
                }
              >
                <button
                  type="button"
                  role="tab"
                  id="doc-view-tab-markdown"
                  className="doc-view-tab is-active"
                  aria-selected="true"
                  data-doc-view-tab="markdown"
                >
                  Markdown
                </button>
                <button
                  type="button"
                  role="tab"
                  id="doc-view-tab-jiku"
                  className="doc-view-tab"
                  aria-selected="false"
                  data-doc-view-tab="jiku"
                >
                  {locale === "ja" ? "Jiku 表示" : "Jiku View"}
                </button>
                <button
                  type="button"
                  role="tab"
                  id="doc-view-tab-source"
                  className="doc-view-tab"
                  aria-selected="false"
                  data-doc-view-tab="source"
                >
                  .jiku
                </button>
              </div>
            </div>

            <div className="doc-toolbar-right">
              {hasToc && (
                <button
                  type="button"
                  id="doc-toggle-toc"
                  className="doc-pane-toggle"
                  data-toggle-toc=""
                  aria-controls="docs-toc"
                  aria-expanded="true"
                  title={
                    locale === "ja"
                      ? "右の目次を開閉"
                      : "Toggle table of contents"
                  }
                >
                  <span>{locale === "ja" ? "目次" : "Outline"}</span>
                  <SidebarRightIcon size={15} />
                </button>
              )}
            </div>
          </div>

          <header className="doc-article-head">
            <div className="doc-breadcrumb">
              <a href={localePath(locale, "/docs/")}>
                {locale === "ja" ? "仕様書" : "Specification"}
              </a>
              <span aria-hidden="true">/</span>
              <span>{copy.groups[item.group]}</span>
            </div>
            <h1>{doc.title}</h1>
            <div className="doc-article-meta">
              <code>{item.sourceFile}</code>
              <a
                href={`${GITHUB_REPO_URL}/blob/main/${item.sourceFile}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{copy.onGitHub}</span>
                <ExternalLinkIcon size={12} />
              </a>
              <a className="doc-meta-playground" href={playgroundDocHref}>
                <PlayIcon size={12} />
                <span>
                  {locale === "ja"
                    ? "Jiku で変換して Playground で開く"
                    : "Open in Playground (.jiku)"}
                </span>
              </a>
            </div>
          </header>

          {/* View 1: Standard Markdown prose view */}
          <div
            className="doc-prose"
            data-doc-view-panel="markdown"
            // Rendered from repository-owned Markdown via mdast without raw HTML pass-through.
            dangerouslySetInnerHTML={{ __html: doc.html }}
          />

          {/* View 2: Rendered with @jiku-lang/jiku/renderer after importMarkdownToSpec */}
          <div
            className="doc-jiku-panel"
            data-doc-view-panel="jiku"
            hidden
          >
            <div className="doc-jiku-banner">
              <div className="doc-jiku-banner-text">
                <span className="spec-key-badge">{jikuDoc.spec_key}</span>
                <span>
                  {locale === "ja"
                    ? `${item.sourceFile} を @jiku-lang/jiku/importers/markdown で .jiku（${jikuDoc.blocks.length} ブロック）へ変換し、Jiku レンダラーで表示しています。`
                    : `Converted from ${item.sourceFile} via @jiku-lang/jiku/importers/markdown (${jikuDoc.blocks.length} blocks) and rendered with the Jiku engine.`}
                </span>
              </div>
              <div className="doc-jiku-banner-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-switch-doc-view="source"
                >
                  {locale === "ja" ? ".jiku ソースを見る" : "View .jiku"}
                </button>
                <a className="btn btn-primary btn-sm" href={playgroundDocHref}>
                  <PlayIcon size={12} />
                  <span>
                    {locale === "ja" ? "Playground で編集" : "Edit in Playground"}
                  </span>
                </a>
              </div>
            </div>
            <div className="spec-document jiku-embed-surface doc-jiku-surface">
              <DocumentSections spec={jikuDoc} resources={jikuResources} />
            </div>
          </div>

          {/* View 3: Canonical `.jiku` source */}
          <div
            className="doc-source-panel"
            data-doc-view-panel="source"
            hidden
          >
            <div className="code-panel">
              <div className="code-panel-head">
                <span>
                  {jikuDoc.spec_key}.jiku ({jikuDoc.blocks.length}{" "}
                  {locale === "ja" ? "ブロック" : "blocks"})
                </span>
                <div className="doc-source-head-actions">
                  <a
                    className="copy-code-btn"
                    href={playgroundDocHref}
                  >
                    <PlayIcon size={12} />
                    <span>
                      {locale === "ja" ? "Playground で開く" : "Playground"}
                    </span>
                  </a>
                  <button
                    type="button"
                    className="copy-code-btn"
                    data-copy-target="next"
                    data-copied-label={
                      locale === "ja" ? "コピー済み" : "Copied"
                    }
                  >
                    <CopyIcon size={14} />
                    <span>{locale === "ja" ? "コピー" : "Copy"}</span>
                  </button>
                </div>
              </div>
              <pre className="jk-pre doc-jiku-source-pre" tabIndex={0}>
                <JikuCodeBlock source={jikuSource} />
              </pre>
            </div>
          </div>

          <nav className="doc-pager" aria-label="Document pagination">
            {prev ? (
              <a
                className="doc-pager-link"
                href={localePath(locale, `/docs/${prev.slug}/`)}
              >
                <span className="doc-pager-dir">← {copy.prevLabel}</span>
                <span className="doc-pager-title">{prev.shortTitle}</span>
              </a>
            ) : (
              <span />
            )}
            {next ? (
              <a
                className="doc-pager-link doc-pager-next"
                href={localePath(locale, `/docs/${next.slug}/`)}
              >
                <span className="doc-pager-dir">{copy.nextLabel} →</span>
                <span className="doc-pager-title">{next.shortTitle}</span>
              </a>
            ) : (
              <span />
            )}
          </nav>
        </article>

        {hasToc && (
          <aside className="doc-toc" id="docs-toc" aria-label={copy.tocTitle}>
            <div className="doc-toc-inner">
              <p className="doc-toc-title">{copy.tocTitle}</p>
              <ul>
                {doc.toc.map((entry) => (
                  <li
                    key={entry.id}
                    className={entry.level === 3 ? "toc-h3" : "toc-h2"}
                  >
                    <a href={`#${entry.id}`}>{entry.text}</a>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>
    </SiteLayout>
  );
}
