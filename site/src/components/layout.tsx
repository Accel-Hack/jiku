import { JikuLoader } from "@jiku-lang/jiku/ui";
import type { ReactNode } from "react";
import {
  alternateLocalePath,
  GITHUB_REPO_URL,
  localePath,
  SITE_COPY,
  SITE_ORIGIN,
  type Locale,
} from "../i18n";
import { ExternalLinkIcon, GitHubIcon, GlobeIcon, MenuIcon } from "./icons";

export type AssetManifest = {
  siteCssHref: string;
  jikuPreviewCssHref: string;
  siteJsHref: string;
  playgroundJsHref: string;
  logoHref: string;
  logoDarkHref: string;
  iconHref: string;
  jikuVersion: string;
};

export type ActiveNav = "home" | "playground" | "examples" | "docs" | "none";

export function SiteLayout({
  locale,
  pagePath,
  title,
  description,
  activeNav,
  assets,
  includePreviewCss = false,
  includePlaygroundScript = false,
  bodyClass,
  children,
}: {
  locale: Locale;
  /** Locale-neutral path starting with `/`, e.g. `/`, `/playground/`, `/docs/grammar/`. */
  pagePath: string;
  title: string;
  description: string;
  activeNav: ActiveNav;
  assets: AssetManifest;
  includePreviewCss?: boolean;
  includePlaygroundScript?: boolean;
  bodyClass?: string;
  children: ReactNode;
}) {
  const copy = SITE_COPY[locale];
  const fullTitle =
    pagePath === "/" ? `${copy.siteName} — ${copy.tagline}` : `${title} | ${copy.siteName}`;
  const currentHref = localePath(locale, pagePath);
  const canonicalUrl = `${SITE_ORIGIN}${currentHref}`;
  const jaHref = localePath("ja", pagePath);
  const enHref = localePath("en", pagePath);
  const switchHref = alternateLocalePath(locale, pagePath);

  return (
    <html lang={locale}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{fullTitle}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Jiku" />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:title" content={fullTitle} />
        <meta property="og:description" content={description} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={fullTitle} />
        <meta name="twitter:description" content={description} />
        <meta name="theme-color" content="#2449B9" />
        <link rel="icon" type="image/svg+xml" href={assets.iconHref} />
        <link rel="alternate" hrefLang="ja" href={`${SITE_ORIGIN}${jaHref}`} />
        <link rel="alternate" hrefLang="en" href={`${SITE_ORIGIN}${enHref}`} />
        <link rel="alternate" hrefLang="x-default" href={`${SITE_ORIGIN}${jaHref}`} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Noto+Sans+JP:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
        />
        <link rel="stylesheet" href={assets.siteCssHref} />
        {includePreviewCss && (
          <link rel="stylesheet" href={assets.jikuPreviewCssHref} />
        )}
        <noscript>
          <style>
            {`.showcase-loading-overlay,.showcase-pane-loader,.site-nav-loader{display:none!important}[data-showcase-loading="true"] .pane-label{display:inline!important}`}
          </style>
        </noscript>
      </head>
      <body className={bodyClass} data-locale={locale}>
        <a className="skip-link" href="#main-content">
          {locale === "ja" ? "本文へスキップ" : "Skip to content"}
        </a>

        <header className="site-header" id="site-header">
          <div className="container header-inner">
            <a
              className="brand-link"
              href={localePath(locale, "/")}
              aria-label="Jiku Home"
            >
              <img
                src={assets.logoHref}
                alt="Jiku"
                width={84}
                height={37}
                decoding="async"
              />
            </a>

            <nav className="desktop-nav" aria-label="Primary">
              <a
                href={localePath(locale, "/")}
                className={activeNav === "home" ? "nav-link is-active" : "nav-link"}
              >
                {copy.nav.overview}
              </a>
              <a
                href={localePath(locale, "/playground/")}
                className={
                  activeNav === "playground" ? "nav-link is-active" : "nav-link"
                }
              >
                {copy.nav.playground}
              </a>
              <a
                href={localePath(locale, "/examples/")}
                className={
                  activeNav === "examples" ? "nav-link is-active" : "nav-link"
                }
              >
                {copy.nav.examples}
              </a>
              <a
                href={localePath(locale, "/docs/")}
                className={activeNav === "docs" ? "nav-link is-active" : "nav-link"}
              >
                {copy.nav.docs}
              </a>
            </nav>

            <div className="header-actions">
              <a
                className="lang-switch"
                href={switchHref}
                hrefLang={locale === "ja" ? "en" : "ja"}
              >
                <GlobeIcon size={14} />
                <span>{copy.nav.switchLangLabel}</span>
              </a>
              <a
                className="gh-link"
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Jiku on GitHub"
              >
                <GitHubIcon size={18} />
                <span className="gh-label">{copy.nav.github}</span>
              </a>
              <button
                type="button"
                className="mobile-menu-btn"
                id="mobile-menu-toggle"
                aria-expanded="false"
                aria-controls="mobile-nav-drawer"
                aria-label={copy.nav.menuOpen}
              >
                <MenuIcon size={20} />
              </button>
            </div>
          </div>

          <div className="mobile-drawer" id="mobile-nav-drawer" hidden>
            <nav className="mobile-nav" aria-label="Mobile navigation">
              <a
                href={localePath(locale, "/")}
                className={activeNav === "home" ? "mobile-link is-active" : "mobile-link"}
              >
                {copy.nav.overview}
              </a>
              <a
                href={localePath(locale, "/playground/")}
                className={
                  activeNav === "playground" ? "mobile-link is-active" : "mobile-link"
                }
              >
                {copy.nav.playground}
              </a>
              <a
                href={localePath(locale, "/examples/")}
                className={
                  activeNav === "examples" ? "mobile-link is-active" : "mobile-link"
                }
              >
                {copy.nav.examples}
              </a>
              <a
                href={localePath(locale, "/docs/")}
                className={activeNav === "docs" ? "mobile-link is-active" : "mobile-link"}
              >
                {copy.nav.docs}
              </a>
              <div className="mobile-drawer-footer">
                <a className="mobile-sub-link" href={switchHref}>
                  <GlobeIcon size={15} />
                  <span>{copy.nav.switchLangLabel}</span>
                </a>
                <a
                  className="mobile-sub-link"
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <GitHubIcon size={16} />
                  <span>GitHub</span>
                </a>
              </div>
            </nav>
          </div>
        </header>

        <main id="main-content">{children}</main>

        <footer className="site-footer">
          <div className="container footer-grid">
            <div className="footer-brand">
              <a href={localePath(locale, "/")} aria-label="Jiku Home">
                <img
                  src={assets.logoHref}
                  alt="Jiku"
                  width={78}
                  height={34}
                  loading="lazy"
                  decoding="async"
                />
              </a>
              <p className="footer-desc">{copy.footer.description}</p>
              <p className="footer-dogfood">{copy.footer.builtWith}</p>
            </div>

            <div className="footer-col">
              <h3>{copy.footer.colLearn}</h3>
              <ul>
                <li>
                  <a href={localePath(locale, "/docs/grammar/")}>
                    {locale === "ja" ? "言語仕様（EBNF）" : "Language Syntax"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/layers/")}>
                    {locale === "ja" ? "4 層レイヤー設計" : "4-Layer Architecture"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/blocks/")}>
                    {locale === "ja" ? "標準 40 ブロック" : "40 Standard Blocks"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/lowering/")}>
                    {locale === "ja" ? "変換・Lint 仕様" : "Lowering & Lint"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/rationale/")}>
                    {locale === "ja" ? "設計判断と非目標" : "Design Rationale"}
                  </a>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h3>{copy.footer.colExplore}</h3>
              <ul>
                <li>
                  <a href={localePath(locale, "/playground/")}>
                    {copy.nav.playground}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/examples/")}>
                    {copy.nav.examples}
                  </a>
                </li>
                <li>
                  <a href="/examples/jiku-showcase.html">
                    {locale === "ja" ? "総合ショーケース" : "Jiku Showcase"}
                  </a>
                </li>
                <li>
                  <a href="/examples/spec-catalog/CATALOG.html">
                    {locale === "ja"
                      ? "経費精算 12 文書カタログ"
                      : "12-Doc Expense Catalog"}
                  </a>
                </li>
                <li>
                  <a href="/examples/authoring-catalog.html">
                    {locale === "ja" ? "全 40 ブロック一覧作例" : "All 40 Blocks Catalog"}
                  </a>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h3>{copy.footer.colProject}</h3>
              <ul>
                <li>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    GitHub <ExternalLinkIcon size={12} />
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/architecture/")}>
                    {locale === "ja" ? "参照実装の構成" : "Architecture"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/tooling/")}>
                    {locale === "ja" ? "CLI / LSP / Rust Core" : "CLI, LSP & Rust Core"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/ci-integration/")}>
                    {locale === "ja" ? "CI/CD 連携ガイド" : "CI/CD Integration"}
                  </a>
                </li>
                <li>
                  <a href={localePath(locale, "/docs/changelog/")}>
                    {locale === "ja" ? "仕様の変更履歴" : "Changelog"}
                  </a>
                </li>
                <li>
                  <a href={switchHref}>{copy.nav.switchLangLabel}</a>
                </li>
              </ul>
            </div>
          </div>

          <div className="container footer-bottom">
            <span>{copy.footer.license}</span>
            <span>@jiku-lang/jiku v{assets.jikuVersion}</span>
          </div>
        </footer>

        <div
          id="site-nav-loader"
          className="site-nav-loader"
          role="status"
          aria-live="polite"
          hidden
        >
          <JikuLoader
            variant="inline"
            size={15}
            label={copy.nav.loadingPage}
            aria-hidden="true"
          />
        </div>

        <script src={assets.siteJsHref} defer />
        {includePlaygroundScript && (
          <script src={assets.playgroundJsHref} defer />
        )}
      </body>
    </html>
  );
}
