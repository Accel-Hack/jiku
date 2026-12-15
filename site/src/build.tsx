import { importMarkdownToSpec } from "@jiku-lang/jiku/importers/markdown";
import { renderFile } from "@jiku-lang/jiku/render";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, posix, resolve } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DocArticlePage,
  docSpecKey,
  DocsIndexPage,
} from "./components/docs-page";
import { ExamplesPage, type ExampleStats } from "./components/examples-page";
import { HomePage } from "./components/home-page";
import type { AssetManifest } from "./components/layout";
import { NotFoundPage } from "./components/not-found-page";
import { PlaygroundPage } from "./components/playground-page";
import { EXAMPLE_ENTRIES } from "./examples-catalog";
import { DOC_ITEMS, GITHUB_REPO_URL, localePath, SITE_ORIGIN } from "./i18n";
import { renderSpecMarkdown } from "./markdown-docs";
import { HERO_SHOWCASE_TABS, PLAYGROUND_PRESETS } from "./playground-presets";

const SITE_ROOT = resolve(import.meta.dir, "..");
const REPO_ROOT = resolve(SITE_ROOT, "..");
const DIST_DIR = join(SITE_ROOT, "dist");

const JIKU_COBALT_THEME_CSS = `
:root, .spec-document {
  --theme-cover: #152b69;
  --theme-cover-glow: rgba(153, 180, 255, 0.35);
  --theme-ink: #25334f;
  --theme-ink-strong: #0e172a;
  --theme-ink-inverse: #e4ecff;
  --theme-text-muted: #566582;
  --theme-border: #dce4f0;
  --theme-border-strong: #b9c9e4;
  --theme-border-accent: #8fa9db;
  --theme-link: #2449b9;
  --theme-accent: #2449b9;
  --theme-accent-strong: #1b3896;
  --theme-accent-muted: #5c7bc9;
  --theme-surface: #f4f7fc;
  --theme-surface-tinted: #eef3fb;
  --theme-surface-subtle: #f8faff;
  --theme-surface-selected: #e8efff;
  --theme-surface-emphasis: #dce6ff;
}
`;

function hash8(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 8);
}

function renderHtml(element: ReactElement): string {
  return `<!DOCTYPE html>${renderToStaticMarkup(element)}`;
}

async function writePage(outDir: string, routePath: string, html: string) {
  const clean = routePath.replace(/^\/+/, "");
  const filePath = clean.endsWith(".html")
    ? join(outDir, clean)
    : join(outDir, clean, "index.html");
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, html, "utf8");
}

function validateEmbeddedSnippets() {
  for (const tab of HERO_SHOWCASE_TABS) {
    for (const locale of ["ja", "en"] as const) {
      parseSpecJiku(tab.source[locale]);
      if (tab.altSource) {
        parseSpecJiku(tab.altSource[locale]);
      }
    }
  }
  for (const preset of PLAYGROUND_PRESETS) {
    for (const locale of ["ja", "en"] as const) {
      const res = validateSpecJiku(preset.source[locale], { allowTbd: true });
      if (!res.valid || !res.document) {
        throw new Error(
          `Invalid playground preset ${preset.id} (${locale}): ${res.diagnostics.map((d) => d.message).join("; ")}`,
        );
      }
    }
  }
}

async function buildBundle(
  entrypoint: string,
  versionedDir: string,
  prefix: string,
): Promise<string> {
  const result = await Bun.build({
    entrypoints: [entrypoint],
    target: "browser",
    format: "iife",
    minify: true,
    define: {
      "process.env.NODE_ENV": '"production"',
    },
  });
  const output = result.outputs[0];
  if (!result.success || !output) {
    throw new Error(
      `Failed to bundle ${entrypoint}:\n${result.logs.map(String).join("\n")}`,
    );
  }
  const code = await output.text();
  const filename = `${prefix}.${hash8(code)}.js`;
  await writeFile(join(versionedDir, filename), code, "utf8");
  return `/assets/v/${filename}`;
}

async function writeCssAsset(
  css: string,
  versionedDir: string,
  prefix: string,
): Promise<string> {
  const filename = `${prefix}.${hash8(css)}.css`;
  await writeFile(join(versionedDir, filename), css, "utf8");
  return `/assets/v/${filename}`;
}

export async function buildSite(outDir = DIST_DIR): Promise<{
  pageCount: number;
  exampleCount: number;
}> {
  const started = performance.now();
  validateEmbeddedSnippets();

  const assetsDir = join(outDir, "assets");
  const versionedDir = join(assetsDir, "v");
  const examplesAssetsDir = join(outDir, "examples-assets");

  await rm(outDir, { recursive: true, force: true });
  await mkdir(versionedDir, { recursive: true });
  await mkdir(examplesAssetsDir, { recursive: true });

  // 1. Copy brand logos & example images
  await Promise.all([
    copyFile(
      join(REPO_ROOT, "assets", "jiku-logo.svg"),
      join(assetsDir, "jiku-logo.svg"),
    ),
    copyFile(
      join(REPO_ROOT, "assets", "jiku-logo-dark.svg"),
      join(assetsDir, "jiku-logo-dark.svg"),
    ),
    copyFile(
      join(REPO_ROOT, "assets", "jiku-icon.svg"),
      join(assetsDir, "jiku-icon.svg"),
    ),
  ]);

  const rawExampleAssets = join(REPO_ROOT, "examples", "assets");
  for (const file of await readdir(rawExampleAssets)) {
    await copyFile(join(rawExampleAssets, file), join(examplesAssetsDir, file));
  }

  const iconSvgBytes = await readFile(join(REPO_ROOT, "assets", "jiku-icon.svg"));
  const iconDataUri = `data:image/svg+xml;base64,${iconSvgBytes.toString("base64")}`;

  // 2. Build CSS & JS assets
  const [siteCssRaw, controlsCss, typographyCss, documentCss] = await Promise.all([
    readFile(join(SITE_ROOT, "src", "site.css"), "utf8"),
    readFile(join(REPO_ROOT, "src", "ui", "controls.css"), "utf8"),
    readFile(join(REPO_ROOT, "src", "renderer", "typography.css"), "utf8"),
    readFile(join(REPO_ROOT, "src", "renderer", "document.css"), "utf8"),
  ]);

  const loaderMarker = "/* @jiku-loader:start */";
  const loaderStart = controlsCss.indexOf(loaderMarker);
  if (loaderStart < 0) {
    throw new Error(`Missing ${loaderMarker} marker in src/ui/controls.css`);
  }
  const siteCss = [controlsCss.slice(loaderStart), siteCssRaw].join("\n");
  const jikuPreviewCss = [controlsCss, typographyCss, documentCss].join("\n");

  const [siteCssHref, jikuPreviewCssHref, siteJsHref, playgroundJsHref] =
    await Promise.all([
      writeCssAsset(siteCss, versionedDir, "site"),
      writeCssAsset(jikuPreviewCss, versionedDir, "jiku-preview"),
      buildBundle(join(SITE_ROOT, "src", "site-client.ts"), versionedDir, "site"),
      buildBundle(
        join(SITE_ROOT, "src", "playground-client.tsx"),
        versionedDir,
        "playground",
      ),
    ]);

  const rootPkg = JSON.parse(
    await readFile(join(REPO_ROOT, "package.json"), "utf8"),
  ) as { version: string };

  const assets: AssetManifest = {
    siteCssHref,
    jikuPreviewCssHref,
    siteJsHref,
    playgroundJsHref,
    logoHref: "/assets/jiku-logo.svg",
    logoDarkHref: "/assets/jiku-logo-dark.svg",
    iconHref: "/assets/jiku-icon.svg",
    jikuVersion: rootPkg.version,
  };

  // 3. Render every real `.jiku` example via `@jiku-lang/jiku/render` + publish raw source
  const statsById = new Map<string, ExampleStats>();
  for (const entry of EXAMPLE_ENTRIES) {
    const inputPath = join(REPO_ROOT, entry.sourcePath);
    const rawSource = await readFile(inputPath, "utf8");
    const parsed = parseSpecJiku(rawSource);
    statsById.set(entry.id, {
      specKey: parsed.spec_key,
      blockCount: parsed.blocks.length,
    });

    const rawOutPath = join(outDir, "examples-source", `${entry.id}.jiku`);
    await mkdir(dirname(rawOutPath), { recursive: true });
    await writeFile(rawOutPath, rawSource, "utf8");

    const htmlOutPath = join(outDir, "examples", `${entry.id}.html`);
    await mkdir(dirname(htmlOutPath), { recursive: true });
    await renderFile(inputPath, htmlOutPath, {
      brandName: "Jiku",
      logoSource: iconDataUri,
      showSource: entry.showSource ?? false,
      themeCss: JIKU_COBALT_THEME_CSS,
      coverActions: (
        <>
          <a href="/examples/">← Examples</a>
          <a href={`/playground/?example=${encodeURIComponent(entry.id)}`}>
            Edit in Playground
          </a>
          <a
            href={`${GITHUB_REPO_URL}/blob/main/${entry.sourcePath}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub (.jiku)
          </a>
        </>
      ),
    });
  }

  // 4. Render bilingual site pages
  const sitemapUrls: string[] = [];
  const registerPage = async (routePath: string, element: ReactElement) => {
    await writePage(outDir, routePath, renderHtml(element));
    if (routePath !== "/404.html") {
      sitemapUrls.push(routePath);
    }
  };

  for (const locale of ["ja", "en"] as const) {
    await registerPage(
      localePath(locale, "/"),
      <HomePage locale={locale} assets={assets} />,
    );
    await registerPage(
      localePath(locale, "/playground/"),
      <PlaygroundPage locale={locale} assets={assets} />,
    );
    await registerPage(
      localePath(locale, "/examples/"),
      <ExamplesPage locale={locale} assets={assets} statsById={statsById} />,
    );
    await registerPage(
      localePath(locale, "/docs/"),
      <DocsIndexPage locale={locale} assets={assets} />,
    );

    for (const item of DOC_ITEMS[locale]) {
      const mdPath = join(REPO_ROOT, item.sourceFile);
      const mdText = await readFile(mdPath, "utf8");
      const rendered = renderSpecMarkdown(
        mdText,
        item.sourceFile,
        locale,
        item.title,
      );

      // Build relative-link map so cross-document Markdown links lower to `spec://SPEC-...`
      const linkMap: Record<string, string> = {};
      const fromDir = posix.dirname(item.sourceFile);
      for (const other of DOC_ITEMS[locale]) {
        const key = docSpecKey(other.slug);
        const rel = posix.relative(fromDir, other.sourceFile);
        linkMap[rel] = key;
        linkMap[`./${rel}`] = key;
        linkMap[basename(other.sourceFile)] = key;
        const canonical = rel.replace(/\.(?:jp|en)\.md$/, ".md");
        linkMap[canonical] = key;
        linkMap[`./${canonical}`] = key;
      }

      const cleanedMd = mdText.replace(
        /^\[English\]\([^)]+\)\s*·\s*\[日本語\]\([^)]+\)\s*\n?/m,
        "",
      );
      const imported = importMarkdownToSpec(cleanedMd, {
        specKey: docSpecKey(item.slug),
        title: rendered.title,
        linkMap,
      });
      const jikuDoc = imported.document;
      const jikuSource = formatSpecJiku(jikuDoc);

      const docSourceOut = join(outDir, "docs-source", locale, `${item.slug}.jiku`);
      await mkdir(dirname(docSourceOut), { recursive: true });
      await writeFile(docSourceOut, jikuSource, "utf8");

      await registerPage(
        localePath(locale, `/docs/${item.slug}/`),
        <DocArticlePage
          locale={locale}
          assets={assets}
          item={item}
          doc={rendered}
          jikuDoc={jikuDoc}
          jikuSource={jikuSource}
        />,
      );
    }
  }

  await registerPage("/404.html", <NotFoundPage locale="ja" assets={assets} />);

  // 5. Cloudflare Workers Static Assets _headers, _redirects, robots.txt, sitemap.xml
  const headersFile = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/v/*
  Cache-Control: public, max-age=31536000, immutable

/assets/*
  Cache-Control: public, max-age=86400

/examples-source/*
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=3600

/docs-source/*
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=3600
`;

  const redirectsFile = `/ja / 301
/ja/* /:splat 301
/spec /docs/ 301
/spec/* /docs/:splat 301
/en/spec /en/docs/ 301
/en/spec/* /en/docs/:splat 301
/docs/CHANGELOG /docs/changelog/ 301
/en/docs/CHANGELOG /en/docs/changelog/ 301
`;

  const robotsTxt = `User-agent: *
Allow: /
Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;

  const allExampleUrls = EXAMPLE_ENTRIES.map((e) => `/examples/${e.id}.html`);
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...sitemapUrls, ...allExampleUrls]
  .map((path) => `  <url><loc>${SITE_ORIGIN}${path}</loc></url>`)
  .join("\n")}
</urlset>
`;

  await Promise.all([
    writeFile(join(outDir, "_headers"), headersFile, "utf8"),
    writeFile(join(outDir, "_redirects"), redirectsFile, "utf8"),
    writeFile(join(outDir, "robots.txt"), robotsTxt, "utf8"),
    writeFile(join(outDir, "sitemap.xml"), sitemapXml, "utf8"),
  ]);

  const elapsedMs = Math.round(performance.now() - started);
  console.log(
    `[jiku-site] Built ${sitemapUrls.length + 1} pages + ${EXAMPLE_ENTRIES.length} rendered examples into ${outDir} in ${elapsedMs}ms`,
  );

  return {
    pageCount: sitemapUrls.length + 1,
    exampleCount: EXAMPLE_ENTRIES.length,
  };
}

if (import.meta.main) {
  await buildSite();
}
