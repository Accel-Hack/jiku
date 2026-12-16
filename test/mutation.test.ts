import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mutants, rustMutants } from "../scripts/mutation";

test.each([...mutants, ...rustMutants].map((m) => [m.id, m] as const))(
  "mutant %s still targets one snippet",
  (_id, mutant) => {
    const text = readFileSync(resolve(import.meta.dir, "..", mutant.file), "utf8");
    expect(text.split(mutant.from).length - 1).toBe(1);
    expect(mutant.to).not.toBe(mutant.from);
  },
);
