/**
 * Zero-dependency Markdown-to-HTML renderer for the Jiku documentation site.
 * Supports GFM tables, fenced code blocks, inline Mermaid SVG rendering,
 * heading TOC extraction, and relative `.md` link rewriting.
 */
import { posix } from "node:path";
import { EXAMPLE_ENTRIES } from "./examples-catalog";
import { DOC_ITEMS, localePath, type Locale } from "./i18n";
import { highlightJikuInlineHtml } from "./jiku-highlight";
import { renderMermaidSourceToSvgTemplate } from "./mermaid-svg";

export type TocHeading = {
  level: 2 | 3;
  id: string;
  text: string;
};

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function githubSlug(heading: string, seen: Map<string, number>): string {
  const base = heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, "")
    .replace(/ /g, "-");
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

const docRouteBySource = new Map<string, { slug: string; locale: Locale }>();
for (const locale of ["ja", "en"] as const) {
  for (const item of DOC_ITEMS[locale]) {
    docRouteBySource.set(item.sourceFile, { slug: item.slug, locale });
    const base = item.sourceFile.replace(/\.(jp|en)\.md$/, ".md");
    if (!docRouteBySource.has(base)) {
      docRouteBySource.set(base, { slug: item.slug, locale });
    }
  }
}

const exampleRouteBySource = new Map<string, string>(
  EXAMPLE_ENTRIES.map((e) => [e.sourcePath, `/examples/${e.id}.html`]),
);

function rewriteHref(href: string, sourceFile: string, locale: Locale): string {
  if (/^(?:https?:|mailto:|#)/i.test(href)) return href;
  const [rawPath, hash] = href.split("#") as [string, string | undefined];
  const suffix = hash ? `#${hash}` : "";
  const dir = posix.dirname(sourceFile);
  const resolved = posix.normalize(posix.join(dir, rawPath));
  if (resolved.startsWith("examples/spec-catalog/README")) {
    return `${localePath(locale, "/examples/")}#spec-catalog`;
  }
  const exRoute = exampleRouteBySource.get(resolved);
  if (exRoute) return `${exRoute}${suffix}`;
  const docRoute = docRouteBySource.get(resolved);
  if (docRoute) return `${localePath(locale, `/docs/${docRoute.slug}/`)}${suffix}`;
  if (resolved.endsWith(".md")) {
    const slug = posix.basename(resolved).replace(/\.(jp|en)?\.md$/, "").toLowerCase();
    const match = DOC_ITEMS[locale].find((d) => d.slug === slug);
    if (match) return `${localePath(locale, `/docs/${match.slug}/`)}${suffix}`;
    return `https://github.com/Accel-Hack/jiku/blob/main/${resolved}${suffix}`;
  }
  return `https://github.com/Accel-Hack/jiku/blob/main/${resolved}${suffix}`;
}

function renderInline(raw: string, sourceFile: string, locale: Locale): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    const key = `\u0000${tokens.length}\u0000`;
    tokens.push(html);
    return key;
  };
  let text = raw.replace(/`([^`]+)`/g, (_, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) =>
    stash(
      `<a href="${escapeHtml(rewriteHref(href, sourceFile, locale))}">${renderInline(label, sourceFile, locale)}</a>`,
    ),
  );
  text = escapeHtml(text);
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  return text.replace(/\u0000(\d+)\u0000/g, (_, idx: string) => tokens[Number(idx)] ?? "");
}

function isTableDivider(line: string): boolean {
  return /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function renderMarkdownDocument(
  markdown: string,
  sourceFile: string,
  locale: Locale,
): { html: string; toc: TocHeading[] } {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const toc: TocHeading[] = [];
  const seenSlugs = new Map<string, number>();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code / Mermaid block
    const fenceMatch = /^(`{3,}|~{3,})\s*([A-Za-z0-9_-]*)/.exec(line.trim());
    if (fenceMatch) {
      const fence = fenceMatch[1]!;
      const lang = (fenceMatch[2] ?? "").toLowerCase();
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence)) {
        bodyLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      const body = bodyLines.join("\n");
      if (lang === "mermaid") {
        const svg = renderMermaidSourceToSvgTemplate(body);
        out.push(
          `<figure class="doc-diagram-figure" data-doc-mermaid="svg">${svg || `<pre class="code-block"><code>${escapeHtml(body)}</code></pre>`}</figure>`,
        );
      } else {
        const label = lang || "text";
        const copyLabel = locale === "ja" ? "コピー" : "Copy";
        const copiedLabel = locale === "ja" ? "コピー済み" : "Copied";
        const codeInner =
          label === "jiku" ? highlightJikuInlineHtml(body) : escapeHtml(body);
        out.push(
          `<div class="code-frame"><div class="code-frame-head"><span class="code-frame-label">${escapeHtml(label)}</span><button type="button" class="copy-btn" data-copy-text="${escapeHtml(body)}" data-copied-label="${escapeHtml(copiedLabel)}"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="1.6"/><path d="M13 7V5.6A1.6 1.6 0 0 0 11.4 4H5.6A1.6 1.6 0 0 0 4 5.6v5.8A1.6 1.6 0 0 0 5.6 13H7"/></svg><span>${escapeHtml(copyLabel)}</span></button></div><pre class="code-block"><code class="language-${escapeHtml(label)}">${codeInner}</code></pre></div>`,
        );
      }
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const rawText = headingMatch[2]!.trim();
      const cleanText = rawText.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/`/g, "");
      const id = githubSlug(cleanText, seenSlugs);
      if (level === 2 || level === 3) {
        toc.push({ level, id, text: cleanText });
      }
      out.push(
        `<h${level} id="${escapeHtml(id)}">${renderInline(rawText, sourceFile, locale)}</h${level}>`,
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      out.push("<hr/>");
      i += 1;
      continue;
    }

    // GFM table
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1]!)) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim().length > 0) {
        rows.push(splitTableRow(lines[i]!));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h, sourceFile, locale)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${headers.map((_, idx) => `<td>${renderInline(r[idx] ?? "", sourceFile, locale)}</td>`).join("")}</tr>`,
        )
        .join("")}</tbody>`;
      out.push(`<div class="table-wrap"><table class="doc-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith(">")) {
      const bq: string[] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith(">")) {
        bq.push(lines[i]!.replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote><p>${renderInline(bq.join(" "), sourceFile, locale)}</p></blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      out.push(
        `<ul>${items.map((it) => `<li>${renderInline(it, sourceFile, locale)}</li>`).join("")}</ul>`,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      out.push(
        `<ol>${items.map((it) => `<li>${renderInline(it, sourceFile, locale)}</li>`).join("")}</ol>`,
      );
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim().length > 0 &&
      !/^(#{1,6}\s|```|~~~|>\s?|[-*+]\s|\d+\.\s|---+$)/.test(lines[i]!.trim()) &&
      !(lines[i]!.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1]!))
    ) {
      para.push(lines[i]!.trim());
      i += 1;
    }
    if (para.length > 0) {
      out.push(`<p>${renderInline(para.join(" "), sourceFile, locale)}</p>`);
    } else {
      i += 1;
    }
  }

  return { html: out.join("\n"), toc };
}
