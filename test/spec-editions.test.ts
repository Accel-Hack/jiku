/**
 * The English editions (`spec/<name>.en.md`) may condense the Japanese
 * editions (`spec/<name>.jp.md`), but the facts that implementations and
 * conformance reports cite must not drift between them (i18n.md section 1).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { specBlockTypes } from "@jiku-lang/jiku/document-json-schema";
import { specDocumentNames } from "../scripts/spec-index";

const specDir = resolve(import.meta.dir, "../spec");
const read = (file: string) => readFileSync(resolve(specDir, file), "utf8");

/** Text outside fenced code blocks. */
function prose(text: string): string {
  let fence: string | null = null;
  return text
    .split("\n")
    .filter((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) {
        if (fence === null) fence = marker;
        else if (marker.startsWith(fence)) fence = null;
        return false;
      }
      return fence === null;
    })
    .join("\n");
}

const requirementIds = (text: string) =>
  [...new Set([...text.matchAll(/\*\*([RTIL]-\d+)\b/g)].map((m) => m[1]!))].sort();
const diagnosticCodes = (text: string) =>
  [...new Set([...text.matchAll(/\bJIKU_[A-Z0-9_]*[A-Z0-9]\b/g)].map((m) => m[0]))].sort();
const sectionNumbers = (text: string) =>
  [...prose(text).matchAll(/^## (\d+)\./gm)].map((m) => m[1]!);
/** Relative link targets, without the fragment. */
const linkTargets = (text: string) =>
  [...prose(text).matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g)]
    .map((m) => m[1]!)
    .filter((target) => !/^[a-z]+:/i.test(target));

const names = specDocumentNames();

test("every spec document has both editions", () => {
  expect(names.length).toBeGreaterThan(5);
});

describe.each(names)("%s", (name) => {
  const jp = read(`${name}.jp.md`);
  const en = read(`${name}.en.md`);

  test("both editions start with the language switcher", () => {
    const switcher = `[English](${name}.en.md) · [日本語](${name}.jp.md)`;
    expect(jp.split("\n")[2]?.startsWith(switcher)).toBe(true);
    expect(en.split("\n")[2]?.startsWith(switcher)).toBe(true);
  });

  test("requirement IDs match", () => {
    expect(requirementIds(en)).toEqual(requirementIds(jp));
  });

  test("diagnostic codes match", () => {
    expect(diagnosticCodes(en)).toEqual(diagnosticCodes(jp));
  });

  test("numbered top-level sections match", () => {
    expect(sectionNumbers(en)).toEqual(sectionNumbers(jp));
  });

  test("each edition links to documents of its own language", () => {
    const body = (text: string) => text.split("\n").slice(3).join("\n");
    expect(linkTargets(body(en)).filter((t) => t.endsWith(".jp.md"))).toEqual([]);
    expect(linkTargets(body(jp)).filter((t) => t.endsWith(".en.md"))).toEqual([]);
  });
});

test("both editions of the block guide cover every standard block type", () => {
  for (const file of ["blocks.jp.md", "blocks.en.md"]) {
    const text = read(file);
    const missing = specBlockTypes.filter((type) => !text.includes(`\`${type}\``));
    expect([file, missing]).toEqual([file, []]);
  }
});
