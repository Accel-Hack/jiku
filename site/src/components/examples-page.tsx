import {
  EXAMPLE_ENTRIES,
  type ExampleEntry,
} from "../examples-catalog";
import {
  GITHUB_REPO_URL,
  localePath,
  SITE_COPY,
  type Locale,
} from "../i18n";
import { ArrowRightIcon, ExternalLinkIcon } from "./icons";
import { SiteLayout, type AssetManifest } from "./layout";

export type ExampleStats = {
  specKey: string;
  blockCount: number;
};

function ExampleCard({
  entry,
  stats,
  locale,
}: {
  entry: ExampleEntry;
  stats: ExampleStats | undefined;
  locale: Locale;
}) {
  const copy = SITE_COPY[locale].examplesPage;
  return (
    <article className="example-card">
      <div className="example-card-meta-row">
        {stats && <span className="spec-key-badge">{stats.specKey}</span>}
        {stats && (
          <span className="block-count-badge">
            {stats.blockCount} {copy.blocksUnit}
          </span>
        )}
      </div>
      <h3>{entry.title[locale]}</h3>
      <p>{entry.summary[locale]}</p>
      <div className="example-card-tags">
        {entry.tags.map((tag) => (
          <code key={tag}>{tag}</code>
        ))}
      </div>
      <div className="example-card-actions">
        <a
          className="btn btn-primary btn-sm"
          href={`/examples/${entry.id}.html`}
        >
          <span>{copy.openHtml}</span>
          <ArrowRightIcon size={14} />
        </a>
        <a
          className="btn btn-secondary btn-sm"
          href={`${localePath(locale, "/playground/")}?example=${encodeURIComponent(entry.id)}`}
        >
          {copy.editInPlayground}
        </a>
        <a
          className="example-source-link"
          href={`${GITHUB_REPO_URL}/blob/main/${entry.sourcePath}`}
          target="_blank"
          rel="noopener noreferrer"
          title={copy.viewSource}
        >
          <span>.jiku</span>
          <ExternalLinkIcon size={12} />
        </a>
      </div>
    </article>
  );
}

export function ExamplesPage({
  locale,
  assets,
  statsById,
}: {
  locale: Locale;
  assets: AssetManifest;
  statsById: ReadonlyMap<string, ExampleStats>;
}) {
  const copy = SITE_COPY[locale].examplesPage;
  const showcase = EXAMPLE_ENTRIES.filter((e) => e.category === "showcase");
  const large = EXAMPLE_ENTRIES.filter((e) => e.category === "large");
  const catalog = EXAMPLE_ENTRIES.filter((e) => e.category === "catalog");

  return (
    <SiteLayout
      locale={locale}
      pagePath="/examples/"
      title={copy.title}
      description={copy.lead}
      activeNav="examples"
      assets={assets}
    >
      <section className="page-hero">
        <div className="container">
          <p className="section-kicker">EXAMPLES GALLERY</p>
          <h1>{copy.title}</h1>
          <p className="page-hero-lead">{copy.lead}</p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="gallery-group">
            <h2 className="gallery-heading">
              {locale === "ja"
                ? "代表ショーケース・基本作例"
                : "Featured Showcases & Essentials"}
            </h2>
            <div className="examples-grid">
              {showcase.map((entry) => (
                <ExampleCard
                  key={entry.id}
                  entry={entry}
                  stats={statsById.get(entry.id)}
                  locale={locale}
                />
              ))}
            </div>
          </div>

          <div className="gallery-group" id="large-scale">
            <h2 className="gallery-heading">
              {locale === "ja"
                ? "大規模設計図・実践仕様書"
                : "Large-Scale Diagrams & Real-World Specs"}
            </h2>
            <div className="examples-grid">
              {large.map((entry) => (
                <ExampleCard
                  key={entry.id}
                  entry={entry}
                  stats={statsById.get(entry.id)}
                  locale={locale}
                />
              ))}
            </div>
          </div>

          <div className="gallery-group" id="spec-catalog">
            <div className="catalog-banner">
              <div>
                <h2>{copy.catalogBannerTitle}</h2>
                <p>{copy.catalogBannerBody}</p>
              </div>
              <a
                className="btn btn-primary"
                href="/examples/spec-catalog/CATALOG.html"
              >
                <span>{copy.catalogOpenBtn}</span>
                <ArrowRightIcon size={15} />
              </a>
            </div>
            <div className="examples-grid examples-grid-compact">
              {catalog.map((entry) => (
                <ExampleCard
                  key={entry.id}
                  entry={entry}
                  stats={statsById.get(entry.id)}
                  locale={locale}
                />
              ))}
            </div>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
