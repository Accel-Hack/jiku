import { JikuLoader } from "@jiku-lang/jiku/ui";
import { SITE_COPY, type Locale } from "../i18n";
import { SiteLayout, type AssetManifest } from "./layout";

export function PlaygroundPage({
  locale,
  assets,
}: {
  locale: Locale;
  assets: AssetManifest;
}) {
  const copy = SITE_COPY[locale].playground;
  return (
    <SiteLayout
      locale={locale}
      pagePath="/playground/"
      title={copy.title}
      description={copy.lead}
      activeNav="playground"
      assets={assets}
      includePreviewCss
      includePlaygroundScript
      bodyClass="is-playground-page"
    >
      <section className="playground-header-strip">
        <div className="container playground-header-inner">
          <div>
            <h1>{copy.title}</h1>
            <p>{copy.lead}</p>
          </div>
        </div>
      </section>

      <div
        id="jiku-playground-root"
        className="playground-mount"
        data-locale={locale}
      >
        <div className="playground-loading">
          <JikuLoader
            variant="full"
            size={84}
            label={copy.loadingMessage}
            phases={copy.loadingPhases}
          />
        </div>
      </div>
    </SiteLayout>
  );
}
