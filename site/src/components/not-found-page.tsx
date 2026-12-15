import { localePath, SITE_COPY, type Locale } from "../i18n";
import { ArrowRightIcon, PlayIcon } from "./icons";
import { SiteLayout, type AssetManifest } from "./layout";

export function NotFoundPage({
  locale,
  assets,
}: {
  locale: Locale;
  assets: AssetManifest;
}) {
  const copy = SITE_COPY[locale].notFound;
  return (
    <SiteLayout
      locale={locale}
      pagePath="/"
      title={copy.title}
      description={copy.lead}
      activeNav="none"
      assets={assets}
    >
      <section className="not-found-section">
        <div className="container not-found-inner">
          <p className="not-found-code">{copy.code}</p>
          <h1>{copy.title}</h1>
          <p className="not-found-lead">{copy.lead}</p>
          <div className="hero-cta-row">
            <a
              className="btn btn-primary btn-lg"
              href={localePath(locale, "/")}
            >
              <span>{copy.backHome}</span>
              <ArrowRightIcon size={16} />
            </a>
            <a
              className="btn btn-secondary btn-lg"
              href={localePath(locale, "/playground/")}
            >
              <PlayIcon size={15} />
              <span>{copy.openPlayground}</span>
            </a>
            <a
              className="btn btn-ghost btn-lg"
              href={localePath(locale, "/docs/")}
            >
              <span>{copy.openDocs}</span>
            </a>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
