import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mutants, rustMutants, verdict } from "../scripts/mutation";

test.each([...mutants, ...rustMutants].map((m) => [m.id, m] as const))(
  "mutant %s still targets one snippet",
  (_id, mutant) => {
    const text = readFileSync(resolve(import.meta.dir, "..", mutant.file), "utf8");
    expect(text.split(mutant.from).length - 1).toBe(1);
    expect(mutant.to).not.toBe(mutant.from);
  },
);

test("only failing tests count as caught mutants", () => {
  expect(verdict("bun", 0, "2 pass\n0 fail")).toBe("survived");
  expect(verdict("bun", 1, "(fail) example\n1 fail")).toBe("caught");
  expect(verdict("rust", 0, "test result: ok. 2 passed; 0 failed")).toBe("survived");
  expect(verdict("rust", 101, "test result: FAILED. 0 passed; 2 failed")).toBe("caught");
  expect(verdict("rust", 101, "error: could not compile")).toBe("invalid");
  expect(verdict("rust", 0, "test result: ok. 0 passed; 0 failed")).toBe("invalid");
  expect(verdict("bun", 1, "(fail) suite\n1 fail\n1 error")).toBe("invalid");
  expect(verdict("bun", null, "(fail) example\n1 fail")).toBe("invalid");
  expect(verdict("bun", 0, "0 pass")).toBe("invalid");
});
