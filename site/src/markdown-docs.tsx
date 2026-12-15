import { renderMermaidSourceToSvgTemplate } from "@jiku-lang/jiku/renderer";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { dirname, posix } from "node:path";
import { EXAMPLE_ENTRIES } from "./examples-catalog";
import { DOC_ITEMS, GITHUB_REPO_URL, localePath, type Locale } from "./i18n";
import { highlightJikuHtml } from "./jiku-highlight";

function scopeSvgIds(svg: string, prefix: string): string {
  const ids = new Set<string>();
  for (const match of svg.matchAll(/\bid="([^"]+)"/g)) {
    if (match[1]) ids.add(match[1]);
  }
  if (ids.size === 0) return svg;
  let scoped = svg;
  for (const id of ids) {
    const next = `${prefix}-${id}`;
    scoped = scoped
      .replaceAll(`id="${id}"`, `id="${next}"`)
      .replaceAll(`url(#${id})`, `url(#${next})`)
      .replaceAll(`href="#${id}"`, `href="#${next}"`);
  }
  return scoped;
}

const SITE_DIAGRAM_TOKENS: Readonly<Record<string, string>> = {
  __JIKU_C_FONT__:
    "'Plus Jakarta Sans', 'Noto Sans JP', system-ui, -apple-system, sans-serif",
  __JIKU_C_CARD_BG__: "#ffffff",
  __JIKU_C_INK__: "#0e172a",
  __JIKU_C_TEXT__: "#25334f",
  __JIKU_C_MUTED__: "#566582",
  __JIKU_C_ACCENT__: "#2449b9",
  __JIKU_C_ACCENT_MUTED__: "#5c7bc9",
  __JIKU_C_BORDER__: "#dce4f0",
  __JIKU_C_BORDER_STRONG__: "#b9c9e4",
  __JIKU_C_BORDER_ACCENT__: "#8fa9db",
  __JIKU_C_SURFACE__: "#f4f7fc",
  __JIKU_C_SURFACE_SUBTLE__: "#f8faff",
  __JIKU_C_SURFACE_TINTED__: "#eef3fb",
  __JIKU_C_SURFACE_SELECTED__: "#e8efff",
  __JIKU_C_OK_BG__: "#ecfdf5",
  __JIKU_C_OK_BORDER__: "#6ee7b7",
  __JIKU_C_OK_TEXT__: "#065f46",
  __JIKU_C_OK_ACCENT__: "#10b981",
  __JIKU_C_WARN_BG__: "#fffbeb",
  __JIKU_C_WARN_BORDER__: "#fcd34d",
  __JIKU_C_WARN_TEXT__: "#92400e",
  __JIKU_C_WARN_ACCENT__: "#d97706",
  __JIKU_C_WARM_PAPER__: "#fdfbf7",
  __JIKU_C_WARM_SAND__: "#f5efe6",
  __JIKU_C_WARM_CREAM__: "#fef9c3",
  __JIKU_C_WARM_WARN_PILL__: "#fef3c7",
  __JIKU_C_WARM_INK__: "#1e293b",
  __JIKU_C_WARM_STROKE__: "#334155",
  __JIKU_C_WARM_BORDER__: "#64748b",
};

function resolveSiteDiagramTokens(svg: string): string {
  return svg.replace(
    /__JIKU_C_[A-Z_]+__/g,
    (token) => SITE_DIAGRAM_TOKENS[token] ?? "#2449b9",
  );
}

/**
 * Renders Mermaid diagram source to an inline SVG using Jiku's built-in
 * editorial renderer, resolving color tokens to the site's cobalt palette and
 * scoping internal `<defs>` IDs so multiple diagrams and hidden view tabs on
 * the same page never collide.
 */
export function renderScopedMermaidSvg(
  source: string,
  scopePrefix: string,
): string | undefined {
  const raw = renderMermaidSourceToSvgTemplate(source, "editorial");
  if (!raw) return undefined;
  return resolveSiteDiagramTokens(scopeSvgIds(raw, scopePrefix));
}

export type TocEntry = {
  level: 2 | 3;
  id: string;
  text: string;
};

export type RenderedDoc = {
  title: string;
  html: string;
  toc: TocEntry[];
};

type MdastNode = {
  type: string;
  value?: string;
  depth?: number;
  url?: string;
  title?: string | null;
  alt?: string | null;
  lang?: string | null;
  ordered?: boolean;
  start?: number | null;
  checked?: boolean | null;
  align?: Array<"left" | "right" | "center" | null>;
  children?: MdastNode[];
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function plainText(node: MdastNode): string {
  if (typeof node.value === "string") return node.value;
  if (!node.children) return "";
  return node.children.map(plainText).join("");
}

/** GitHub-compatible heading slugifier supporting Unicode / Japanese headings. */
function slugifyHeading(text: string, seen: Map<string, number>): string {
  const base =
    text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

const DOC_BY_FILE = new Map<string, { locale: Locale; slug: string }>();
for (const locale of ["ja", "en"] as const) {
  for (const item of DOC_ITEMS[locale]) {
    DOC_BY_FILE.set(item.sourceFile, { locale, slug: item.slug });
    // Also map canonical `.md` fallback filenames to English/Japanese based on current doc
    if (item.sourceFile.endsWith(".en.md")) {
      const canonical = item.sourceFile.replace(/\.en\.md$/, ".md");
      if (!DOC_BY_FILE.has(canonical)) {
        DOC_BY_FILE.set(canonical, { locale: "en", slug: item.slug });
      }
    }
  }
}

const EXAMPLE_BY_SOURCE = new Map<string, string>(
  EXAMPLE_ENTRIES.map((e) => [e.sourcePath, `/examples/${e.id}.html`]),
);

function rewriteHref(
  rawUrl: string,
  sourceFile: string,
  locale: Locale,
): { href: string; external: boolean } {
  if (
    !rawUrl ||
    rawUrl.startsWith("#") ||
    rawUrl.startsWith("mailto:") ||
    rawUrl.startsWith("http://") ||
    rawUrl.startsWith("https://")
  ) {
    return {
      href: rawUrl,
      external: rawUrl.startsWith("http://") || rawUrl.startsWith("https://"),
    };
  }

  const hashIndex = rawUrl.indexOf("#");
  const pathPart = hashIndex === -1 ? rawUrl : rawUrl.slice(0, hashIndex);
  const hashPart = hashIndex === -1 ? "" : rawUrl.slice(hashIndex);

  const resolved = posix.normalize(posix.join(dirname(sourceFile), pathPart));

  // Direct match to a doc in either locale
  const direct = DOC_BY_FILE.get(resolved);
  if (direct) {
    const targetLocale =
      resolved.endsWith(".jp.md")
        ? "ja"
        : resolved.endsWith(".en.md")
          ? "en"
          : locale;
    return {
      href: `${localePath(targetLocale, `/docs/${direct.slug}/`)}${hashPart}`,
      external: false,
    };
  }

  // Match canonical `.md` in spec/ or docs/
  if (resolved.endsWith(".md")) {
    const localizedCandidate = resolved.replace(
      /\.md$/,
      locale === "ja" ? ".jp.md" : ".en.md",
    );
    const localized = DOC_BY_FILE.get(localizedCandidate);
    if (localized) {
      return {
        href: `${localePath(locale, `/docs/${localized.slug}/`)}${hashPart}`,
        external: false,
      };
    }
  }

  // Match rendered example HTML
  const exampleHtml = EXAMPLE_BY_SOURCE.get(resolved);
  if (exampleHtml) {
    return { href: exampleHtml, external: false };
  }

  // Match example catalog README -> examples page
  if (resolved.startsWith("examples/spec-catalog/README")) {
    return {
      href: `${localePath(locale, "/examples/")}#spec-catalog`,
      external: false,
    };
  }

  // Fallback to GitHub blob/tree on main branch
  const cleaned = resolved.replace(/^\.\//, "").replace(/\/$/, "");
  const isDir = pathPart.endsWith("/") || !cleaned.includes(".");
  const kind = isDir ? "tree" : "blob";
  return {
    href: `${GITHUB_REPO_URL}/${kind}/main/${cleaned}${hashPart}`,
    external: true,
  };
}

function isRedundantLocaleBanner(node: MdastNode): boolean {
  if (node.type !== "paragraph" || !node.children) return false;
  const text = plainText(node).trim();
  return text === "English · 日本語" || text === "日本語 · English";
}

function highlightDiffHtml(source: string): string {
  return source
    .split("\n")
    .map((line) => {
      const escaped = escapeHtml(line);
      if (line.startsWith("+") && !line.startsWith("+++")) {
        return `<span class="diff-add">${escaped}</span>`;
      }
      if (line.startsWith("-") && !line.startsWith("---")) {
        return `<span class="diff-del">${escaped}</span>`;
      }
      return escaped;
    })
    .join("\n");
}

export function renderSpecMarkdown(
  markdown: string,
  sourceFile: string,
  locale: Locale,
  fallbackTitle: string,
): RenderedDoc {
  const tree = fromMarkdown(markdown, {
    extensions: [gfmTable(), gfmAutolinkLiteral(), gfmTaskListItem()],
    mdastExtensions: [
      gfmTableFromMarkdown(),
      gfmAutolinkLiteralFromMarkdown(),
      gfmTaskListItemFromMarkdown(),
    ],
  }) as unknown as MdastNode;

  const seenSlugs = new Map<string, number>();
  const toc: TocEntry[] = [];
  let extractedTitle = fallbackTitle;
  let skippedFirstH1 = false;
  let diagramIndex = 0;

  const renderChildren = (nodes?: MdastNode[]): string =>
    (nodes ?? []).map(renderNode).join("");

  const renderNode = (node: MdastNode): string => {
    switch (node.type) {
      case "root":
        return renderChildren(node.children);

      case "heading": {
        const depth = Math.min(6, Math.max(1, node.depth ?? 2));
        const text = plainText(node).trim();
        if (depth === 1 && !skippedFirstH1) {
          extractedTitle = text || fallbackTitle;
          skippedFirstH1 = true;
          return "";
        }
        const id = slugifyHeading(text, seenSlugs);
        if (depth === 2 || depth === 3) {
          toc.push({ level: depth, id, text });
        }
        const inner = renderChildren(node.children);
        return `<h${depth} id="${escapeHtml(id)}" class="doc-h${depth}">${inner}<a class="doc-anchor" href="#${escapeHtml(id)}" aria-label="${escapeHtml(text)}">#</a></h${depth}>\n`;
      }

      case "paragraph": {
        if (isRedundantLocaleBanner(node)) return "";
        return `<p>${renderChildren(node.children)}</p>\n`;
      }

      case "text":
        return escapeHtml(node.value ?? "");

      case "emphasis":
        return `<em>${renderChildren(node.children)}</em>`;

      case "strong":
        return `<strong>${renderChildren(node.children)}</strong>`;

      case "delete":
        return `<del>${renderChildren(node.children)}</del>`;

      case "inlineCode":
        return `<code>${escapeHtml(node.value ?? "")}</code>`;

      case "break":
        return "<br />";

      case "thematicBreak":
        return "<hr />\n";

      case "blockquote":
        return `<blockquote>\n${renderChildren(node.children)}</blockquote>\n`;

      case "list": {
        const tag = node.ordered ? "ol" : "ul";
        const startAttr =
          node.ordered && node.start && node.start !== 1
            ? ` start="${node.start}"`
            : "";
        return `<${tag}${startAttr}>\n${renderChildren(node.children)}</${tag}>\n`;
      }

      case "listItem": {
        const checkPrefix =
          typeof node.checked === "boolean"
            ? `<input type="checkbox" disabled${node.checked ? " checked" : ""} /> `
            : "";
        return `<li>${checkPrefix}${renderChildren(node.children)}</li>\n`;
      }

      case "link": {
        const { href, external } = rewriteHref(
          node.url ?? "",
          sourceFile,
          locale,
        );
        const target = external
          ? ' target="_blank" rel="noopener noreferrer"'
          : "";
        const titleAttr = node.title
          ? ` title="${escapeHtml(node.title)}"`
          : "";
        return `<a href="${escapeHtml(href)}"${titleAttr}${target}>${renderChildren(node.children)}</a>`;
      }

      case "image": {
        const src = node.url ?? "";
        const alt = node.alt ?? "";
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />`;
      }

      case "code": {
        const lang = (node.lang ?? "").trim().toLowerCase();
        const raw = node.value ?? "";
        if (lang === "mermaid") {
          const svg = renderScopedMermaidSvg(
            raw,
            `doc-mmd-${++diagramIndex}`,
          );
          if (svg) {
            const ariaLabel =
              locale === "ja" ? "フロー図・構成図" : "Flowchart diagram";
            const summaryLabel =
              locale === "ja" ? "Mermaid ソースを見る" : "View Mermaid source";
            return (
              `<figure class="doc-diagram-figure" data-doc-mermaid="svg">` +
              `<div class="doc-diagram-canvas" role="img" aria-label="${escapeHtml(ariaLabel)}">${svg}</div>` +
              `<details class="doc-diagram-source"><summary>${escapeHtml(summaryLabel)}</summary>` +
              `<pre class="doc-pre" tabindex="0"><code>${escapeHtml(raw)}</code></pre>` +
              `</details></figure>\n`
            );
          }
        }
        let codeHtml: string;
        if (lang === "jiku") {
          codeHtml = highlightJikuHtml(raw);
        } else if (lang === "diff") {
          codeHtml = highlightDiffHtml(raw);
        } else {
          codeHtml = escapeHtml(raw);
        }
        const badge = lang
          ? `<div class="doc-code-head"><span class="doc-code-lang">${escapeHtml(lang)}</span><button type="button" class="copy-code-btn" data-copy-target="next">${locale === "ja" ? "コピー" : "Copy"}</button></div>`
          : `<div class="doc-code-head"><span class="doc-code-lang">text</span><button type="button" class="copy-code-btn" data-copy-target="next">${locale === "ja" ? "コピー" : "Copy"}</button></div>`;
        return `<div class="doc-code-wrap">${badge}<pre class="doc-pre" tabindex="0"><code class="${lang === "jiku" ? "jk-code" : ""}">${codeHtml}</code></pre></div>\n`;
      }

      case "table": {
        const rows = node.children ?? [];
        const align = node.align ?? [];
        const [headRow, ...bodyRows] = rows;
        const renderCells = (row: MdastNode, tag: "th" | "td") =>
          (row.children ?? [])
            .map((cell, idx) => {
              const a = align[idx];
              const style = a ? ` style="text-align:${a}"` : "";
              return `<${tag}${style}>${renderChildren(cell.children)}</${tag}>`;
            })
            .join("");
        const thead = headRow
          ? `<thead><tr>${renderCells(headRow, "th")}</tr></thead>`
          : "";
        const tbody = bodyRows.length
          ? `<tbody>${bodyRows.map((r) => `<tr>${renderCells(r, "td")}</tr>`).join("")}</tbody>`
          : "";
        return `<div class="doc-table-wrap"><table>${thead}${tbody}</table></div>\n`;
      }

      case "html":
        // Do not emit raw arbitrary HTML from markdown; keep text safe.
        return "";

      default:
        return renderChildren(node.children);
    }
  };

  const html = renderNode(tree);
  return { title: extractedTitle, html, toc };
}
