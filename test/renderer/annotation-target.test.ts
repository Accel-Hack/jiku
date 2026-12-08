import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  annotationExcludedSelector,
  annotationFocusableSelector,
  annotationNodeAttributes,
  annotationTextSelector,
} from "../../src/renderer/annotation-target";

const cssPath = resolve(import.meta.dir, "../../src/renderer/document.css");
const css = readFileSync(cssPath, "utf8");

function extractAnnotationSelectorPrelude(): string {
  const match = css.match(
    /(\.spec-document\[data-jiku-annotation-mode\]\s*:is\([\s\S]*?\))\s*\{/,
  );
  if (!match?.[1]) {
    throw new Error("Annotation mode hover rule not found in document.css");
  }
  return match[1];
}

function splitSelectorTokens(raw: string): Set<string> {
  return new Set(
    raw
      .split(/[,()\s]+/)
      .map((t) => t.trim())
      .filter(Boolean),
  );
}

describe("annotation target selector SSOT", () => {
  test("document.css selector prelude includes every exact text target token from annotationTextSelector", () => {
    const prelude = extractAnnotationSelectorPrelude();
    const cssTokens = splitSelectorTokens(prelude.split(":not(")[0] ?? "");
    const textTokens = splitSelectorTokens(annotationTextSelector);
    const focusTokens = splitSelectorTokens(annotationFocusableSelector);
    for (const token of [
      "[data-jiku-annotation]",
      "h1",
      ".lead",
      ".section-heading",
      "p",
      "li",
      "th",
      "td",
      "pre",
      "dt",
      "dd",
      "h3",
      "h4",
      "blockquote",
    ]) {
      expect(textTokens.has(token)).toBe(true);
      expect(focusTokens.has(token)).toBe(true);
      expect(cssTokens.has(token)).toBe(true);
    }
    expect(prelude).toContain(":focus-visible");
    expect(prelude).toContain(":hover");
  });

  test("document.css hover/focus outline covers every diagram attribute from annotationNodeAttributes", () => {
    const prelude = extractAnnotationSelectorPrelude();
    const cssTokens = splitSelectorTokens(prelude.split(":not(")[0] ?? "");
    const focusTokens = splitSelectorTokens(annotationFocusableSelector);
    for (const attr of annotationNodeAttributes) {
      expect(cssTokens.has(`[${attr}]`)).toBe(true);
      expect(focusTokens.has(`[${attr}]`)).toBe(true);
    }
  });

  test("document.css excludes both self and descendants matching annotationExcludedSelector", () => {
    const prelude = extractAnnotationSelectorPrelude();
    const notClause = prelude.split(":not(")[1] ?? "";
    const excludedTsTokens = splitSelectorTokens(annotationExcludedSelector);
    for (const container of [
      ".cover-actions",
      ".cover-meta",
      ".diagram-actions",
      ".doc-lens-bar",
      ".diagram-toolbar",
      ".block-comments",
      "[data-annotation-ui]",
      "input",
      "textarea",
      "select",
    ]) {
      expect(excludedTsTokens.has(container)).toBe(true);
      expect(notClause).toContain(container);
    }
    // Both self `:is(...)` and descendant `:is(...) *` must be present.
    expect(notClause).toMatch(/\),\s*:is\([\s\S]*\)\s*\*/);
  });

  test("document.css styles selected annotation targets distinctly", () => {
    expect(css).toContain(".spec-document [data-jiku-annotation-selected]");
  });
});
