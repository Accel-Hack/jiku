import { expect, test } from "bun:test";
import { documentJsonSchema } from "@jiku-lang/jiku/document-json-schema";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";

const page = (body: string, title = "拡張") =>
  `[spec EXT-1] "${title}"\nversion = 1\n\n[[x-acme.gantt #plan]] "計画"\n${body}\n`;

test("x- blocks round-trip and report one JIKU_EXTENSION_BLOCK warning", () => {
  const source = page(`scale = "week"\n\n[task #design] "設計"\ndays = 5\n`);
  const result = validateSpecJiku(source);
  expect(result.valid).toBe(true);
  expect(result.diagnostics.map((d) => [d.severity, d.code])).toEqual([
    ["warning", "JIKU_EXTENSION_BLOCK"],
  ]);
  const formatted = formatSpecJiku(parseSpecJiku(source));
  expect(formatted).toContain("[[x-acme.gantt #plan]]");
  expect(parseSpecJiku(formatted)).toEqual(parseSpecJiku(source));
});

test("sections in x- blocks need a kind", () => {
  const result = validateSpecJiku(page(`["only-key"]\nv = 1\n`));
  expect(result.diagnostics.map((d) => d.code)).toContain(
    "JIKU_UNEXPECTED_SECTION",
  );
});

test("the static JSON Schema accepts x- blocks next to the 6 standard variants", () => {
  const items = (
    (documentJsonSchema.properties as Record<string, Record<string, unknown>>)
      .blocks!.items as { oneOf: Array<{ properties: { type: Record<string, unknown> } }> }
  ).oneOf;
  expect(items).toHaveLength(7);
  expect(items.at(-1)?.properties.type.pattern).toBe(
    "^x-[a-z][a-z0-9-]*(?:\\.[a-z][a-z0-9-]*)*$",
  );
});

test("diverging edits to an x- block are a whole-block conflict", () => {
  const doc = (v: number) => parseSpecJiku(page(`v = ${v}\n`));
  const merged = mergeSpecDocuments(doc(0), doc(1), doc(2));
  expect(merged.conflicts).toEqual([{ kind: "block", blockId: "plan" }]);
});
