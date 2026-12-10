import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import {
  collectSpecImageAssets,
  specAssetContentTypeForFilename,
} from "@jiku-lang/jiku/asset";
import {
  hasReferenceTarget,
  isHttpReference,
  parseExternalReference,
  parseSpecReference,
  type SpecReference,
} from "@jiku-lang/jiku/spec-link";
import { stripInlineMarkdown } from "@jiku-lang/jiku/inline-markdown";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { formatBlockJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import {
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
} from "@jiku-lang/jiku/catalog-helpers";
import {
  parseSpecDocument,
  type SpecDocument,
} from "@jiku-lang/jiku/document";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import {
  DocumentView,
  documentNeedsInteractiveBlocks,
  documentNeedsMermaid,
  documentNeedsScreenFlow,
} from "@jiku-lang/jiku/renderer";

import type { ComponentType, ReactNode } from "react";

type HtmlShellProps = {
  title: string;
  policy: string;
  styleText: string;
  iconHref?: string;
  children: ReactNode;
};

function StandaloneDocument({ title, policy, styleText, iconHref, children }: HtmlShellProps) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta httpEquiv="Content-Security-Policy" content={policy} />
        <title>{title}</title>
        {iconHref && <link rel="icon" href={iconHref} />}
        <style>{styleText}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}

const DOCUMENT_END_MARKER = "</body></html>";

function isSafeExternalSpecLinkTarget(target: string): boolean {
  if (!target || /[\p{Cc}\p{Cf}\s]/u.test(target)) return false;
  if (isHttpReference(target)) return true;
  if (target.startsWith("#")) return target.length > 1;
  if (target.startsWith("./") || target.startsWith("../")) return true;
  return (
    target.startsWith("/") &&
    !target.startsWith("//") &&
    !target.startsWith("/\\")
  );
}

function assertSafeExternalSpecLinks(
  externalSpecLinks?: Readonly<Record<string, string>>,
) {
  if (!externalSpecLinks) return;
  for (const [key, target] of Object.entries(externalSpecLinks)) {
    if (!isSafeExternalSpecLinkTarget(target)) {
      throw new Error(`外部仕様リンクの遷移先が不正です（${key}）: ${target}`);
    }
  }
}

function assertInternalReferenceTarget(ref: SpecReference, doc: SpecDocument) {
  if (ref.key === doc.spec_key && !hasReferenceTarget(ref, doc)) {
    throw new Error(`ページ内の参照先がありません: ${ref.anchor}`);
  }
}

function exportLink(
  href: string,
  doc: SpecDocument,
  externalSpecLinks?: Readonly<Record<string, string>>,
) {
  if (parseExternalReference(href)) return "";
  const ref = parseSpecReference(href);
  if (!ref) return href;
  assertInternalReferenceTarget(ref, doc);
  const { key, anchor } = ref;
  const mapped =
    key !== doc.spec_key &&
    externalSpecLinks &&
    Object.hasOwn(externalSpecLinks, key)
      ? externalSpecLinks[key]
      : undefined;
  if (mapped !== undefined) {
    return anchor && !mapped.includes("#") ? `${mapped}#${anchor}` : mapped;
  }
  return (
    (key === doc.spec_key ? "" : `./${key}.html`) +
    (anchor ? `#${anchor}` : key === doc.spec_key ? "#" : "")
  );
}

async function loadEmbeddedImages(
  input: string,
  spec: SpecDocument,
): Promise<Map<string, string>> {
  const images = new Map<string, string>();
  let assetsDir: string | undefined;
  for (const asset of collectSpecImageAssets(spec)) {
    if (images.has(asset)) continue;
    assetsDir ??= await realpath(join(dirname(input), "assets"));
    const file = await realpath(join(assetsDir, asset));
    if (dirname(file) !== assetsDir) {
      throw new Error(
        "画像は Jiku ファイルと同じ階層の assets 内に置いてください。",
      );
    }
    const contentType = specAssetContentTypeForFilename(asset);
    if (!contentType) {
      throw new Error(`未対応の画像形式です: ${asset}`);
    }
    const bytes = await readFile(file);
    images.set(asset, `data:${contentType};base64,${bytes.toString("base64")}`);
  }
  return images;
}

const runtimeAssetCache = new Map<string, Promise<string>>();

function readCachedAsset(
  key: string,
  loader: () => Promise<string>,
): Promise<string> {
  const existing = runtimeAssetCache.get(key);
  if (existing) return existing;
  const pending = loader().catch((error) => {
    runtimeAssetCache.delete(key);
    throw error;
  });
  runtimeAssetCache.set(key, pending);
  return pending;
}

async function readResolvedText(specifier: string): Promise<string> {
  return readCachedAsset(`text:${specifier}`, () =>
    readFile(import.meta.resolveSync(specifier), "utf8"),
  );
}

async function bundleRuntimeScript(specifier: string): Promise<string> {
  return readCachedAsset(`bundle:${specifier}`, async () => {
    const result = await Bun.build({
      entrypoints: [import.meta.resolveSync(specifier)],
      target: "browser",
      format: "iife",
      minify: true,
    });
    const script = result.outputs[0];
    if (!result.success || !script) throw new Error(result.logs.join("\n"));
    const text = await script.text();
    return text.replaceAll(/<\/script/gi, "<\\/script");
  });
}

function hasUnrenderedMermaidPre(html: string): boolean {
  let pos = 0;
  while (pos < html.length) {
    const idx = html.indexOf("<pre", pos);
    if (idx === -1) return false;
    const nextChar = html[idx + 4];
    if (
      nextChar !== " " &&
      nextChar !== "\t" &&
      nextChar !== "\n" &&
      nextChar !== "\r" &&
      nextChar !== ">"
    ) {
      pos = idx + 4;
      continue;
    }
    let end = idx + 4;
    let quote: string | null = null;
    while (end < html.length) {
      const ch = html[end];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      end += 1;
    }
    const tag = html.slice(idx, end + 1);
    if (/\sdata-mermaid(?:=|\s|>)/.test(tag)) {
      if (!/\sdata-diagram-svg="[^"]+"/.test(tag)) return true;
    }
    pos = end + 1;
  }
  return false;
}

async function loadRuntimeScripts(
  spec: SpecDocument,
  pageScript: string,
  needsMermaidRuntime: boolean,
  needsLensesRuntime: boolean,
): Promise<string[]> {
  const hasDiagram = documentNeedsMermaid(spec) || needsMermaidRuntime;
  const [
    hints,
    inspectorScript,
    lensesScript,
    printScript,
    flowScript,
    interactiveScript,
    rawMermaid,
    bootstrap,
  ] = await Promise.all([
    bundleRuntimeScript("@jiku-lang/jiku/renderer/reader-hints.js"),
    bundleRuntimeScript("@jiku-lang/jiku/renderer/spec-inspector.js"),
    needsLensesRuntime
      ? bundleRuntimeScript("@jiku-lang/jiku/renderer/document-lenses.js")
      : "",
    bundleRuntimeScript("@jiku-lang/jiku/renderer/print.js"),
    documentNeedsScreenFlow(spec)
      ? bundleRuntimeScript("@jiku-lang/jiku/renderer/screen-flow.js")
      : "",
    documentNeedsInteractiveBlocks(spec)
      ? bundleRuntimeScript("@jiku-lang/jiku/renderer/interactive-blocks.js")
      : "",
    needsMermaidRuntime ? readResolvedText("@mermaid-js/tiny") : "",
    hasDiagram
      ? bundleRuntimeScript("@jiku-lang/jiku/renderer/diagrams.js")
      : "",
  ]);
  const mermaidRuntime = rawMermaid
    ? rawMermaid.replaceAll(/<\/script/gi, "<\\/script")
    : "";
  return [
    hints,
    inspectorScript,
    lensesScript,
    printScript,
    pageScript,
    flowScript,
    interactiveScript,
    mermaidRuntime,
    bootstrap,
  ].filter(Boolean);
}

function buildCspPolicy(
  scripts: readonly string[],
  allowHostedStyles: boolean,
): string {
  const hashes = scripts
    .map(
      (script) =>
        `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
    )
    .join(" ");
  return `default-src 'none'; style-src 'unsafe-inline'${allowHostedStyles ? " 'self'" : ""}; img-src data:; frame-src about:; script-src ${hashes}; base-uri 'none'; form-action 'none'`;
}

export async function renderFile(
  input: string,
  output: string,
  {
    allowHostedStyles = false,
    HtmlShell = StandaloneDocument,
    logoSource,
    brandName,
    diagramTonePrefix,
    showSource = false,
    diagramStyle = defaultDiagramStyle,
    View = DocumentView,
    coverActions,
    extraStyles = "",
    themeCss = "",
    pageScript = "",
    renderBlockFooter,
    externalSpecLinks,
  }: {
    allowHostedStyles?: boolean;
    HtmlShell?: ComponentType<HtmlShellProps>;
    logoSource?: string;
    brandName?: string;
    diagramTonePrefix?: string;
    showSource?: boolean;
    diagramStyle?: DiagramStyle;
    View?: ComponentType<ComponentProps<typeof DocumentView>>;
    coverActions?: ComponentProps<typeof DocumentView>["coverActions"];
    extraStyles?: string;
    themeCss?: string;
    pageScript?: string;
    renderBlockFooter?: ComponentProps<
      typeof DocumentView
    >["renderBlockFooter"];
    externalSpecLinks?: Readonly<Record<string, string>>;
  } = {},
) {
  if (
    resolve(input) === resolve(output) ||
    extname(output).toLowerCase() !== ".html"
  )
    throw new Error("出力には別の .html ファイルを指定してください。");
  if (
    diagramTonePrefix !== undefined &&
    (diagramTonePrefix.length === 0 ||
      diagramTonePrefix.length > diagramTonePrefixMaxLength ||
      !diagramTonePrefixPattern.test(diagramTonePrefix))
  ) {
    throw new Error(
      `diagramTonePrefix は英字で始まる英数字・ハイフン・下線（${diagramTonePrefixMaxLength} 文字以内）で指定してください: ${diagramTonePrefix}`,
    );
  }
  assertSafeExternalSpecLinks(externalSpecLinks);
  const rawInput = await readFile(input, "utf8");
  const inputExt = extname(input).toLowerCase();
  const spec =
    inputExt === ".json"
      ? parseSpecDocument(JSON.parse(rawInput))
      : parseSpecJiku(rawInput);
  for (const ref of collectSpecReferences(spec)) {
    assertInternalReferenceTarget(ref, spec);
  }
  const [controlsCss, typographyCss, images, stylesheet] = await Promise.all([
    readResolvedText("@jiku-lang/jiku/ui/controls.css"),
    readResolvedText("@jiku-lang/jiku/renderer/typography.css"),
    loadEmbeddedImages(input, spec),
    readResolvedText("@jiku-lang/jiku/renderer/document.css"),
  ]);
  const bodyHtml = renderToStaticMarkup(
    <View
      coverActions={coverActions}
      spec={spec}
      diagramStyle={diagramStyle}
      renderBlockFooter={renderBlockFooter}
      blockSource={showSource ? formatBlockJiku : undefined}
      resources={{
        logoSource,
        brandName,
        diagramTonePrefix,
        imageSource(asset) {
          const src = images.get(asset);
          if (!src) throw new Error(`画像がありません: ${asset}`);
          return src;
        },
        linkTarget: (href) => exportLink(href, spec, externalSpecLinks),
      }}
    />,
  );
  const needsMermaidRuntime = hasUnrenderedMermaidPre(bodyHtml);
  const needsLensesRuntime = bodyHtml.includes('data-doc-lenses=""');
  const runtimeScripts = await loadRuntimeScripts(
    spec,
    pageScript,
    needsMermaidRuntime,
    needsLensesRuntime,
  );
  const policy = buildCspPolicy(runtimeScripts, allowHostedStyles);
  const bodyPlaceholder = "__JIKU_RENDER_BODY_SLOT__";
  const shellHtml = renderToStaticMarkup(
    <HtmlShell
      title={stripInlineMarkdown(spec.title).trim() || spec.spec_key}
      policy={policy}
      styleText={`body{margin:0}${controlsCss}\n${typographyCss}${themeCss}${stylesheet}${extraStyles}`}
      iconHref={logoSource}
    >
      {bodyPlaceholder}
    </HtmlShell>,
  );
  const scripts = runtimeScripts
    .map((script) => `<script>${script}</script>`)
    .join("");
  if (!shellHtml.endsWith(DOCUMENT_END_MARKER)) {
    throw new Error("HtmlShell は body と html の終了タグで閉じてください。");
  }
  const slotIdx = shellHtml.lastIndexOf(bodyPlaceholder);
  if (slotIdx === -1) {
    throw new Error("HtmlShell は children を描画してください。");
  }
  const view =
    shellHtml.slice(0, slotIdx) +
    bodyHtml +
    shellHtml.slice(slotIdx + bodyPlaceholder.length);
  // Slice at the document boundary so user content cannot select the insertion point.
  await writeFile(
    output,
    `<!doctype html>${view.slice(0, -DOCUMENT_END_MARKER.length)}${scripts}${DOCUMENT_END_MARKER}`,
    "utf8",
  );
  return { policy };
}

function parseCliOptions(options: readonly string[]): {
  showSource: boolean;
  diagramTonePrefix?: string;
} | null {
  let showSource = false;
  let diagramTonePrefix: string | undefined;
  for (let i = 0; i < options.length; i += 1) {
    const option = options[i];
    if (option === "--show-source") {
      showSource = true;
    } else if (option === "--tone-prefix") {
      const next = options[i + 1];
      if (next === undefined || diagramTonePrefix !== undefined) return null;
      diagramTonePrefix = next;
      i += 1;
    } else if (option?.startsWith("--tone-prefix=")) {
      if (diagramTonePrefix !== undefined) return null;
      diagramTonePrefix = option.slice("--tone-prefix=".length);
    } else {
      return null;
    }
  }
  return { showSource, diagramTonePrefix };
}

if (import.meta.main) {
  const [input, output, ...options] = Bun.argv.slice(2);
  const parsed = input && output ? parseCliOptions(options) : null;
  if (!input || !output || !parsed) {
    console.error(
      "bun run render:spec <input.jiku> <output.html> [--show-source] [--tone-prefix <prefix>]",
    );
    process.exit(2);
  }
  try {
    await renderFile(input, output, parsed);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
