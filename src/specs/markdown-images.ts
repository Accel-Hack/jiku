import { supportedImageExtensions } from "./image-types";
import { parseSpecMarkdown } from "./markdown-parser";

export const specAssetMaxFilenameLength = 128;
export const markdownAssetScheme = "asset:";

function caseInsensitivePattern(literal: string): string {
  return [...literal]
    .map((ch) => `[${ch.toLowerCase()}${ch.toUpperCase()}]`)
    .join("");
}

/** Raster formats shared with icons, plus SVG (inspected on upload). */
export const specAssetExtensions: readonly string[] = [
  ...supportedImageExtensions,
  "svg",
];

export const specAssetFilenamePattern = new RegExp(
  `^[a-zA-Z0-9][\\w.-]*\\.(?:${specAssetExtensions.map(caseInsensitivePattern).join("|")})$`,
);

export type MarkdownImageIssue = {
  url: string;
  alt: string;
  reason: "invalid_url" | "empty_alt";
};

export function parseMarkdownAssetUrl(url: string): string | null {
  if (!url.startsWith(markdownAssetScheme)) return null;
  const filename = url.slice(markdownAssetScheme.length);
  if (
    filename.length === 0 ||
    filename.length > specAssetMaxFilenameLength ||
    !specAssetFilenamePattern.test(filename)
  ) {
    return null;
  }
  return filename;
}

type MarkdownImageEvent =
  | { kind: "image"; url: string; alt: string }
  | { kind: "imageReference"; identifier: string; alt: string };

export function inspectMarkdownImages(body: string): {
  assets: string[];
  issues: MarkdownImageIssue[];
} {
  // Fast path: Markdown images always contain `![` before parsing AST.
  if (!body.includes("![")) return { assets: [], issues: [] };
  const tree = parseSpecMarkdown(body);
  const stack = [...tree.children].reverse();
  const events: MarkdownImageEvent[] = [];
  const definitions = new Map<string, string>();

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) break;
    if (node.type === "image") {
      events.push({ kind: "image", url: node.url, alt: node.alt ?? "" });
    } else if (node.type === "imageReference") {
      events.push({
        kind: "imageReference",
        identifier: node.identifier,
        alt: node.alt ?? "",
      });
    } else if (
      node.type === "definition" &&
      !definitions.has(node.identifier)
    ) {
      definitions.set(node.identifier, node.url);
    }
    if ("children" in node) {
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        const child = node.children[i];
        if (child) stack.push(child);
      }
    }
  }

  const assets: string[] = [];
  const seen = new Set<string>();
  const issues: MarkdownImageIssue[] = [];

  for (const event of events) {
    const url =
      event.kind === "image" ? event.url : definitions.get(event.identifier);
    if (url === undefined) continue;
    const asset = parseMarkdownAssetUrl(url);
    if (!asset) {
      issues.push({ url, alt: event.alt, reason: "invalid_url" });
      continue;
    }
    if (event.alt.trim().length === 0) {
      issues.push({ url, alt: event.alt, reason: "empty_alt" });
      continue;
    }
    if (!seen.has(asset)) {
      seen.add(asset);
      assets.push(asset);
    }
  }

  return { assets, issues };
}

export function extractMarkdownImageAssets(body: string): string[] {
  return inspectMarkdownImages(body).assets;
}

export function hasOnlyValidMarkdownImages(body: string): boolean {
  return inspectMarkdownImages(body).issues.length === 0;
}
