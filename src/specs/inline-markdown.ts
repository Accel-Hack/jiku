import { fromMarkdown } from "mdast-util-from-markdown";

export type InlineMarkdownNode =
  | { type: "text"; value: string }
  | { type: "strong"; children: InlineMarkdownNode[] }
  | { type: "emphasis"; children: InlineMarkdownNode[] }
  | { type: "code"; value: string }
  | {
      type: "link";
      href: string;
      title?: string;
      children: InlineMarkdownNode[];
    };

const inlineLineSplit = /\r\n|\r|\n/;

const inlineMarkdownExtensions = [
  {
    disable: {
      null: [
        "blockQuote",
        "codeFenced",
        "codeIndented",
        "definition",
        "headingAtx",
        "htmlFlow",
        "list",
        "setextUnderline",
        "thematicBreak",
      ],
    },
  },
];

export function splitInlineLines(source: string): string[] {
  return source.split(inlineLineSplit);
}

/**
 * Parses a single line using CommonMark phrasing constructs only (all block-level
 * constructs disabled), preserving literal `-`, `1.`, `#`, `>`, fences, and
 * indentation while still handling line-leading emphasis (`_em_`, `**[a](b)**`).
 */
export function parseInlineMarkdownLineTree(line: string) {
  return fromMarkdown(line, { extensions: inlineMarkdownExtensions });
}

type MdastNode = ReturnType<typeof fromMarkdown>["children"][number];

function convertPhrasing(nodes: readonly MdastNode[]): InlineMarkdownNode[] {
  const result: InlineMarkdownNode[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "html":
        // Preserve plain text and raw angle-bracket/HTML tokens as inert text.
        if (node.value) result.push({ type: "text", value: node.value });
        break;
      case "inlineCode":
        result.push({ type: "code", value: node.value });
        break;
      case "strong":
        result.push({
          type: "strong",
          children: convertPhrasing(node.children as readonly MdastNode[]),
        });
        break;
      case "emphasis":
        result.push({
          type: "emphasis",
          children: convertPhrasing(node.children as readonly MdastNode[]),
        });
        break;
      case "link":
        result.push({
          type: "link",
          href: node.url,
          ...(node.title ? { title: node.title } : {}),
          children: convertPhrasing(node.children as readonly MdastNode[]),
        });
        break;
      case "image":
        if (node.alt) result.push({ type: "text", value: node.alt });
        break;
    }
  }
  return result;
}

/**
 * Parses a table cell (possibly multi-line, including CR/LF/CRLF) strictly as
 * inline Markdown per line.
 */
export function parseInlineMarkdownLines(
  source: string,
): InlineMarkdownNode[][] {
  if (!source) return [];
  return splitInlineLines(source).map((line) => {
    if (!inlineMarkdownSyntaxHint.test(line)) {
      const trimmed = line.replace(/^[ \t]+|[ \t]+$/g, "");
      return trimmed ? [{ type: "text", value: trimmed }] : [];
    }
    const first = parseInlineMarkdownLineTree(line).children[0];
    if (!first || !("children" in first)) return [];
    return convertPhrasing(first.children as readonly MdastNode[]);
  });
}

// CommonMark links start with a bracket or an angle bracket (autolinks).
export function mayContainMarkdownLink(source: string): boolean {
  return source.includes("[") || source.includes("<");
}

export function inlineMarkdownLinks(source: string): string[] {
  if (!mayContainMarkdownLink(source)) return [];
  const links: string[] = [];
  function walk(nodes: readonly InlineMarkdownNode[]) {
    for (const node of nodes) {
      if (node.type === "link") {
        links.push(node.href);
        walk(node.children);
      } else if (node.type === "strong" || node.type === "emphasis") {
        walk(node.children);
      }
    }
  }
  for (const line of parseInlineMarkdownLines(source)) {
    walk(line);
  }
  return links;
}

const inlineMarkdownSyntaxHint = /[`*_[\]<&\\]/;

function flattenInlineNodes(nodes: readonly InlineMarkdownNode[]): string {
  let out = "";
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "code":
        out += node.value;
        break;
      case "strong":
      case "emphasis":
      case "link":
        out += flattenInlineNodes(node.children);
        break;
      default: {
        node satisfies never;
        break;
      }
    }
  }
  return out;
}

/**
 * Strips inline Markdown formatting into plain text for document titles,
 * breadcrumbs, tooltips, and directory labels.
 */
export function stripInlineMarkdown(source: string): string {
  if (!source || !inlineMarkdownSyntaxHint.test(source)) return source;
  return parseInlineMarkdownLines(source)
    .map((line) => flattenInlineNodes(line))
    .join("\n");
}
