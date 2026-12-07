import { expect, test } from "bun:test";
import { parseCodeReference } from "@jiku-lang/jiku/spec-uri";
import { validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";

test("code:// URIs are at most 500 characters (references.md 4)", () => {
  const uri = (length: number) => `code://${"a".repeat(length - "code://".length)}`;
  expect(parseCodeReference(uri(500))).toBeDefined();
  expect(parseCodeReference(uri(501))).toBeUndefined();
});

test("unresolved ? is rejected unless allowTbd is set (lowering.md 2.1)", () => {
  const source = '[spec T-1] "未決"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = ? "あとで"\n';
  const strict = validateSpecJiku(source);
  expect(strict.valid).toBe(false);
  expect(strict.diagnostics.map((d) => d.code)).toContain("JIKU_UNRESOLVED_TBD");
  const draft = validateSpecJiku(source, { allowTbd: true });
  expect(draft.diagnostics.map((d) => d.code)).not.toContain("JIKU_UNRESOLVED_TBD");
  expect(draft.tbdItems).toHaveLength(1);
});
