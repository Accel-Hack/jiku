import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseJikuCore } from "@jiku-lang/jiku/core";
import {
  diffJikuWasm,
  formatJikuWasm,
  initJikuWasm,
  initJikuWasmSync,
  isJikuWasmReady,
  renderSvgWasm,
  validateJikuWasm,
  validateMarkdownJikuWasm,
} from "@jiku-lang/jiku/wasm";

const root = resolve(import.meta.dir, "..");

const SAMPLE_JIKU = `[spec WASM-1] "WASM Single Source of Truth"
version = 1

[[decision_table #fee]] "Shipping"
hit_policy = unique
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |
`;

const SAMPLE_MD = `# Shipping Spec

\`\`\`jiku
[[decision_table #fee]] "Shipping"
hit_policy = unique
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
\`\`\`
`;

describe("Rust+WASM single source of truth", () => {
  test("initializes WASM runtime (sync WebAssembly.Module and async) and exposes direct Rust engine entry points", async () => {
    const wasmBytes = readFileSync(resolve(root, "wasm", "jiku_wasm.wasm"));
    initJikuWasmSync(new WebAssembly.Module(wasmBytes));
    await initJikuWasm();
    expect(isJikuWasmReady()).toBe(true);

    const parsed = parseJikuCore(SAMPLE_JIKU);
    expect(parsed.diagnostics).toEqual([]);

    const validated = validateJikuWasm(SAMPLE_JIKU, false);
    expect(validated.valid).toBe(true);
    expect(validated.diagnostics).toEqual([]);

    const mdValidated = validateMarkdownJikuWasm(SAMPLE_MD, false);
    expect(mdValidated.valid).toBe(true);

    const formatted = formatJikuWasm(SAMPLE_JIKU);
    expect(formatted.ok).toBe(true);
    expect(formatted.formatted).toContain("[spec WASM-1]");

    const diffed = diffJikuWasm(SAMPLE_JIKU, SAMPLE_JIKU);
    expect(diffed.has_changes).toBe(false);

    const svgs = renderSvgWasm(SAMPLE_JIKU);
    expect(svgs).toHaveLength(1);
    expect(svgs[0]?.svg).toContain("<svg");
  });

  test("TypeScript core and logic modules remain thin WASM wrappers without duplicated engines", () => {
    const thinWrappers: Array<[string, number]> = [
      ["src/core/lexer.ts", 80],
      ["src/core/parser.ts", 20],
      ["src/core/formatter.ts", 70],
      ["src/core/comments.ts", 90],
      ["src/core/diff.ts", 130],
      ["src/core/markdown-embed.ts", 110],
      ["src/specs/json-schema-check.ts", 30],
    ];
    for (const [rel, maxLines] of thinWrappers) {
      const content = readFileSync(resolve(root, rel), "utf8");
      const lines = content.split("\n").length;
      expect(lines, `${rel} exceeded thin-wrapper line budget (${lines} > ${maxLines})`).toBeLessThanOrEqual(maxLines);
      expect(content).toContain("wasm-runtime");
    }
    const logicContent = readFileSync(resolve(root, "src/specs/logic.ts"), "utf8");
    expect(logicContent).toContain("wasm-runtime");
    expect(logicContent.split("\n").length).toBeLessThan(600);
  });
});
