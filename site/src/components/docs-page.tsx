import {
  DOC_ITEMS,
  GITHUB_REPO_URL,
  localePath,
  SITE_COPY,
  type DocNavItem,
  type Locale,
} from "../i18n";
import type { RenderedDoc } from "../markdown-docs";
import { ArrowRightIcon, ExternalLinkIcon } from "./icons";
import { SiteLayout, type AssetManifest } from "./layout";

const GROUPS: readonly DocNavItem["group"][] = [
  "core",
  "catalog",
  "operations",
  "implementation",
];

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
    <aside className="docs-sidebar" aria-label="Specification navigation">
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
}: {
  locale: Locale;
  assets: AssetManifest;
  item: DocNavItem;
  doc: RenderedDoc;
}) {
  const copy = SITE_COPY[locale].docsPage;
  const items = DOC_ITEMS[locale];
  const index = items.findIndex((i) => i.slug === item.slug);
  const prev = index > 0 ? items[index - 1] : undefined;
  const next = index >= 0 && index + 1 < items.length ? items[index + 1] : undefined;

  return (
    <SiteLayout
      locale={locale}
      pagePath={`/docs/${item.slug}/`}
      title={doc.title}
      description={item.description}
      activeNav="docs"
      assets={assets}
    >
      <div className="container docs-shell">
        <DocsSidebar locale={locale} activeSlug={item.slug} />

        <article className="doc-article">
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
            </div>
          </header>

          <div
            className="doc-prose"
            // Rendered from repository-owned Markdown via mdast without raw HTML pass-through.
            dangerouslySetInnerHTML={{ __html: doc.html }}
          />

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

        {doc.toc.length > 0 && (
          <aside className="doc-toc" aria-label={copy.tocTitle}>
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
