import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as v from "valibot";
import { blockManifest } from "@jiku-lang/jiku/block-manifest";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import { CONTRACTS_BLOCK_TYPES, contractsPack } from "@jiku-lang/jiku/packs/contracts";
import { CORE_BLOCK_TYPES, corePack } from "@jiku-lang/jiku/packs/core";
import {
  LEGACY_ADETX_BLOCK_TYPES,
  legacyAdetxPack,
} from "@jiku-lang/jiku/packs/legacy-adetx";
import {
  createPackMergeOptions,
  createPackRegistry,
  emitGenericPackBlock,
  type JikuBlockPack,
  lowerGenericPackBlock,
  registerBlockPack,
  validatePackBlock,
} from "@jiku-lang/jiku/plugin";
import {
  diffSpecJiku,
  formatJikuInput,
  formatSpecJikuSource,
  parseJikuInput,
  parseSpecJiku,
  validateJikuInput,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { loadJikuConfig } from "@jiku-lang/jiku/tools/config";
import { diffSpecSources } from "@jiku-lang/jiku/tools/diff";
import { lintSources } from "@jiku-lang/jiku/tools/lint";
import {
  renderDecisionTableSvg,
  renderStateMachineDiffSvg,
  renderStateMachineSvg,
  renderVisualDiffHtml,
  renderVisualDiffMarkdown,
} from "@jiku-lang/jiku/visual";

const root = resolve(import.meta.dir, "..");

type SlaPolicyBlock = {
  type: "sla_policy";
  id: string;
  title: string;
  target_ms: number;
  ref?: string;
  sections?: Array<{
    kind: string;
    id?: string;
    title?: string;
    rate_limit?: number;
  }>;
};

const slaPolicySchema = v.object({
  type: v.literal("sla_policy"),
  id: v.string(),
  title: v.string(),
  target_ms: v.pipe(v.number(), v.minValue(1)),
  ref: v.optional(v.string()),
  sections: v.optional(
    v.array(
      v.object({
        kind: v.literal("tier"),
        id: v.optional(v.string()),
        title: v.optional(v.string()),
        rate_limit: v.optional(v.number()),
      }),
    ),
  ),
});

const acmeSlaPack: JikuBlockPack = {
  name: "@acme/jiku-pack-sla",
  version: "1.0.0",
  blocks: [
    {
      type: "sla_policy",
      schema: slaPolicySchema,
      validate(block: SlaPolicyBlock) {
        if (block.target_ms > 10_000) {
          return [
            {
              severity: "error",
              message: "target_ms must not exceed 10000ms.",
              path: "target_ms",
            },
          ];
        }
        return [];
      },
      lint(block: SlaPolicyBlock) {
        if (block.target_ms > 500) {
          return [
            {
              severity: "warning",
              message: `Latency target ${block.target_ms}ms exceeds recommended 500ms budget.`,
            },
          ];
        }
        return [];
      },
      anchors(block: SlaPolicyBlock) {
        return (block.sections ?? [])
          .filter((s) => Boolean(s.id))
          .map((s) => `${block.id}.${s.id}`);
      },
      references(block: SlaPolicyBlock) {
        if (!block.ref || !block.ref.startsWith("spec://")) return [];
        const rest = block.ref.slice("spec://".length);
        const [key, anchor] = rest.split("#") as [string, string | undefined];
        return [{ key, ...(anchor ? { anchor } : {}), href: block.ref, blockId: block.id }];
      },
      merge(base: SlaPolicyBlock, proposal: SlaPolicyBlock, current: SlaPolicyBlock) {
        // Element-level merge: combine independent target_ms and tier edits cleanly.
        const targetChangedByProp = proposal.target_ms !== base.target_ms;
        const targetChangedByCurr = current.target_ms !== base.target_ms;
        if (
          targetChangedByProp &&
          targetChangedByCurr &&
          proposal.target_ms !== current.target_ms
        ) {
          return { merged: proposal, hasConflict: true, detail: ["target_ms"] };
        }
        const mergedTarget = targetChangedByProp
          ? proposal.target_ms
          : current.target_ms;
        const baseById = new Map((base.sections ?? []).map((s) => [s.id ?? "", s]));
        const currById = new Map((current.sections ?? []).map((s) => [s.id ?? "", s]));
        const mergedSections = [...(current.sections ?? [])];
        for (const sec of proposal.sections ?? []) {
          const id = sec.id ?? "";
          if (!baseById.has(id) && !currById.has(id)) {
            mergedSections.push(sec);
          }
        }
        return {
          merged: {
            ...current,
            target_ms: mergedTarget,
            sections: mergedSections,
          },
          hasConflict: false,
        };
      },
      orderedProperties: [{ sectionKind: "tier", prefix: "quota" }],
    },
    {
      type: "x-acme.slo",
      schema: v.object({
        type: v.literal("x-acme.slo"),
        id: v.string(),
        title: v.string(),
        availability: v.number(),
      }),
    },
  ],
};

describe("Phase 3: JikuBlockPack Plugin API", () => {
  test("validates, formats, lints, and extracts anchors/refs for custom pack blocks in .jiku and Markdown", () => {
    const baseRegistry = createPackRegistry([corePack]);
    const registry = registerBlockPack(baseRegistry, acmeSlaPack);
    expect(registry.has("sla_policy")).toBe(true);
    expect(registry.has("x-acme.slo")).toBe(true);
    expect(registry.listPackNames()).toEqual([
      "@jiku-lang/pack-core",
      "@acme/jiku-pack-sla",
    ]);
    expect(registry.listBlockTypes()).toContain("sla_policy");

    const source = `[spec API-SLA] "API SLA Specification"
version = 1

[[sla_policy #checkout_sla]] "Checkout SLA"
target_ms = 750
ref = &API-SLA#checkout_sla.gold

[tier #gold] "Gold Tier"
rate_limit = 5000

[[x-acme.slo #uptime]] "Uptime SLO"
availability = 99.95
`;

    // Without registry, custom block fails and x- block emits JIKU_EXTENSION_BLOCK warning
    const withoutReg = validateSpecJiku(source);
    expect(withoutReg.valid).toBe(false);

    // With registry, both blocks validate cleanly with zero JIKU_EXTENSION_BLOCK warnings
    const withReg = validateSpecJiku(source, { registry });
    expect(withReg.valid).toBe(true);
    expect(
      withReg.diagnostics.some((d) => d.code === "JIKU_EXTENSION_BLOCK"),
    ).toBe(false);
    expect(withReg.document?.blocks).toHaveLength(2);

    // Format round-trip preserves custom pack block losslessly
    const formatted = formatSpecJikuSource(source, { registry });
    const reparsed = parseSpecJiku(formatted, { registry });
    expect(reparsed.blocks).toHaveLength(2);
    expect((reparsed.blocks[0] as unknown as SlaPolicyBlock).target_ms).toBe(750);

    // Linting runs pack lint hooks, registers custom anchors, validates custom refs, and suppresses extensionBlocks
    const linted = lintSources([{ file: "sla.jiku", source }], { registry });
    expect(linted.errors).toEqual([]);
    expect(
      linted.warnings.some((w) => w.includes("exceeds recommended 500ms budget")),
    ).toBe(true);

    // Broken custom pack reference is caught by cross-ref check
    const brokenRefSource = source.replace(
      "&API-SLA#checkout_sla.gold",
      "&API-SLA#checkout_sla.missing_tier",
    );
    const brokenLint = lintSources(
      [{ file: "sla.jiku", source: brokenRefSource }],
      { registry },
    );
    expect(
      brokenLint.diagnostics.some(
        (d) => d.code === "JIKU_REF_NOT_FOUND" && d.severity === "error",
      ),
    ).toBe(true);

    // Markdown-embedded custom pack block works seamlessly
    const md = `# Checkout SLA

\`\`\`jiku
[[sla_policy #md_sla]] "Checkout SLA"
target_ms = 200

[tier #silver] "Silver"
rate_limit = 1000
\`\`\`
`;
    const mdRes = validateJikuInput(md, { filePath: "sla.md", registry });
    expect(mdRes.valid).toBe(true);
    const mdFmt = formatJikuInput(md, { filePath: "sla.md", registry });
    expect(mdFmt).toContain("# Checkout SLA");
    expect(parseJikuInput(mdFmt, { filePath: "sla.md", registry }).blocks).toHaveLength(1);
  });

  test("reports schema, custom validate, duplicate block ID, and duplicate pack registration errors", () => {
    const registry = createPackRegistry([acmeSlaPack]);

    const badSchema = `[spec ERR-1] "Bad SLA"
version = 1

[[sla_policy #s1]] "Too Fast"
target_ms = 0
`;
    const schemaRes = validateSpecJiku(badSchema, { registry });
    expect(schemaRes.valid).toBe(false);
    expect(schemaRes.diagnostics.some((d) => d.code === "JIKU_SCHEMA_INVALID")).toBe(true);

    const badCustom = `[spec ERR-2] "Too Slow"
version = 1

[[sla_policy #s1]] "Too Slow"
target_ms = 20000
`;
    const customRes = validateSpecJiku(badCustom, { registry });
    expect(customRes.valid).toBe(false);
    expect(
      customRes.diagnostics.some(
        (d) => d.code === "JIKU_EXTENSION_INVALID" && d.message.includes("10000ms"),
      ),
    ).toBe(true);

    const dupIds = `[spec ERR-3] "Dup"
version = 1

[[sla_policy #dup]] "A"
target_ms = 100

[[sla_policy #dup]] "B"
target_ms = 200
`;
    expect(validateSpecJiku(dupIds, { registry }).valid).toBe(false);

    // Duplicate block type across packs throws clearly
    expect(() => registerBlockPack(registry, acmeSlaPack)).toThrow(
      /already registered/,
    );

    // Direct helper exports work as expected
    expect(typeof lowerGenericPackBlock).toBe("function");
    expect(typeof emitGenericPackBlock).toBe("function");
    const directCheck = validatePackBlock(
      acmeSlaPack.blocks[0]!,
      { type: "sla_policy", id: "x", title: "X", target_ms: 150 },
      { specKey: "S", blockIndex: 0, basePath: "blocks.0", spanMap: new Map() },
    );
    expect(directCheck.valid).toBe(true);
    const emitted = emitGenericPackBlock({
      type: "sla_policy",
      id: "x",
      title: "X",
      target_ms: 150,
    });
    expect(emitted.type).toBe("sla_policy");
  });

  test("supports 3-way element merge and orderedProperties diffing for custom pack blocks", () => {
    const registry = createPackRegistry([acmeSlaPack]);
    const baseSrc = `[spec M-1] "Merge SLA"
version = 1

[[sla_policy #sla]] "SLA"
target_ms = 300

[tier #free] "Free"
rate_limit = 100
`;
    const propSrc = `[spec M-1] "Merge SLA"
version = 1

[[sla_policy #sla]] "SLA"
target_ms = 300

[tier #free] "Free"
rate_limit = 100

[tier #pro] "Pro"
rate_limit = 2000
`;
    const currSrc = `[spec M-1] "Merge SLA"
version = 1

[[sla_policy #sla]] "SLA"
target_ms = 250

[tier #free] "Free"
rate_limit = 100
`;
    const baseDoc = parseSpecJiku(baseSrc, { registry });
    const propDoc = parseSpecJiku(propSrc, { registry });
    const currDoc = parseSpecJiku(currSrc, { registry });

    const mergeOpts = createPackMergeOptions(registry);
    const merged = mergeSpecDocuments(baseDoc, propDoc, currDoc, mergeOpts);
    expect(merged.conflicts).toEqual([]);
    const mergedSla = merged.result.blocks[0] as unknown as SlaPolicyBlock;
    expect(mergedSla.target_ms).toBe(250);
    expect(mergedSla.sections?.map((s) => s.id)).toEqual(["free", "pro"]);

    // diffSpecJiku respects pack orderedProperties
    const d = diffSpecJiku(baseSrc, propSrc, { registry });
    expect(d.blockChanges).toHaveLength(1);
  });
});

describe("Phase 3: Internal 3-Pack Split (4 + 2 + 34 = 40)", () => {
  test("partitions all 40 standard manifest blocks disjointly into core, contracts, and legacy-adetx", () => {
    expect(CORE_BLOCK_TYPES).toHaveLength(4);
    expect(CONTRACTS_BLOCK_TYPES).toHaveLength(2);
    expect(LEGACY_ADETX_BLOCK_TYPES).toHaveLength(34);

    const combined = createPackRegistry([
      corePack,
      contractsPack,
      legacyAdetxPack,
    ]);
    const manifestTypes = blockManifest.map((e) => e.type).sort();
    const packTypes = combined.listBlockTypes().sort();
    expect(packTypes).toHaveLength(40);
    expect(packTypes).toEqual(manifestTypes);
  });

  test("jiku.json accepts optional packs array and rejects invalid packs entries", () => {
    const dir = mkdtempSync(join(tmpdir(), "jiku-packs-cfg-"));
    try {
      const validCfgPath = join(dir, "jiku.json");
      writeFileSync(
        validCfgPath,
        JSON.stringify({
          inputs: ["specs"],
          packs: ["@jiku-lang/pack-contracts", "./custom-pack.ts"],
        }),
      );
      const loaded = loadJikuConfig(validCfgPath);
      expect(loaded.config.packs).toEqual([
        "@jiku-lang/pack-contracts",
        "./custom-pack.ts",
      ]);

      const badCfgPath = join(dir, "bad.json");
      writeFileSync(
        badCfgPath,
        JSON.stringify({ inputs: ["specs"], packs: [""] }),
      );
      expect(() => loadJikuConfig(badCfgPath)).toThrow(/packs/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Phase 3: React-free @jiku-lang/jiku/visual module", () => {
  const beforeSpec = `[spec ORDER] "Order Lifecycle & Pricing"
version = 1

[[state_transitions #order_sm]] "Order State Machine"
mode = single
initial = draft
terminal = [completed, cancelled]
draft -> pending : "submit"
pending -> completed : "fulfill"
pending -> cancelled : "cancel"

[[decision_table #discount]] "Discount Policy"
hit_policy = unique
| "tier" | "amount" => "discount" |
| --- | --- => --- |
| "vip" | >= 1000 => "20%" |
| "vip" | < 1000 => "10%" |
| "standard" | "*" => "0%" |
`;

  const afterSpec = `[spec ORDER] "Order Lifecycle & Pricing"
version = 1

[[state_transitions #order_sm]] "Order State Machine"
mode = single
initial = draft
terminal = [completed]
draft -> pending : "submit"
pending -> review : "escalate"
pending -> completed : "fulfill"

[[decision_table #discount]] "Discount Policy"
hit_policy = unique
| "tier" | "amount" => "discount" |
| --- | --- => --- |
| "vip" | >= 500 => "25%" |
| "vip" | < 1000 => "10%" |
| "standard" | "*" => "0%" |
`;

  test("renders state machine SVG, visual diff SVG, decision table SVG, HTML report, and Markdown diff", () => {
    const beforeDoc = parseSpecJiku(beforeSpec);
    const afterDoc = parseSpecJiku(afterSpec);
    const beforeSm = beforeDoc.blocks[0] as BlockOf<"state_transitions">;
    const afterSm = afterDoc.blocks[0] as BlockOf<"state_transitions">;
    const afterDt = afterDoc.blocks[1] as BlockOf<"decision_table">;

    const smSvg = renderStateMachineSvg(afterSm, { theme: "light" });
    expect(smSvg).toContain("<svg");
    expect(smSvg).toContain("Order State Machine");
    expect(smSvg).toContain("DEADLOCK");

    const smDarkSvg = renderStateMachineSvg(beforeSm, { theme: "dark" });
    expect(smDarkSvg).toContain("#0f172a");

    const diffSvg = renderStateMachineDiffSvg(beforeSm, afterSm);
    expect(diffSvg).toContain("<svg");
    expect(diffSvg).toContain("Behavioral Diff");
    expect(diffSvg).toContain("+ escalate");
    expect(diffSvg).toContain("- cancel");
    expect(diffSvg).toContain("DEADLOCK");

    const dtSvg = renderDecisionTableSvg(afterDt);
    expect(dtSvg).toContain("<svg");
    expect(dtSvg).toContain("hit_policy: unique");
    expect(dtSvg).toContain("conflict");
    expect(dtSvg).toContain("&gt;= 500");

    const beforeSources = [{ file: "order.jiku", source: beforeSpec }];
    const afterSources = [{ file: "order.jiku", source: afterSpec }];
    const html = renderVisualDiffHtml(beforeSources, afterSources, {
      title: "PR #99 Behavioral Diff",
    });
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("PR #99 Behavioral Diff");
    expect(html).toContain("<svg");
    expect(html).not.toContain("<script");
    expect(html).toContain("+ escalate");

    const diff = diffSpecSources(beforeSources, afterSources);
    const md = renderVisualDiffMarkdown(diff);
    expect(md).toContain("ORDER");
    expect(md).toContain("escalate");
  });

  test("renders multi-axis state machine SVG cleanly", () => {
    const multiSrc = `[spec MULTI] "Multi-axis"
version = 1

[[state_transitions #multi_sm]] "Order + Payment"
mode = multi

[axis #order] "Order"
initial = open
terminal = [closed]
open -> closed : "finish" { sync = settle }

[axis #payment] "Payment"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay" { sync = settle }
`;
    const doc = parseSpecJiku(multiSrc);
    const sm = doc.blocks[0] as BlockOf<"state_transitions">;
    const svg = renderStateMachineSvg(sm);
    expect(svg).toContain("2 axes");
    expect(svg).toContain("#order");
    expect(svg).toContain("#payment");
    expect(svg).toContain("⇄settle");
  });

  test("src/visual/ has strictly zero imports from React, src/ui, src/renderer, or cloud-services", () => {
    const visualFiles = [...new Bun.Glob("src/visual/**/*.{ts,tsx}").scanSync(root)];
    expect(visualFiles.length).toBeGreaterThanOrEqual(1);
    const forbidden =
      /from\s+["'](?:react|react-dom|react-markdown|@jiku-lang\/jiku\/(?:ui|renderer|cloud-services)|[^"']*(?:\/ui\/|\/renderer\/|cloud-services))["']/;
    for (const file of visualFiles) {
      const content = readFileSync(resolve(root, file), "utf8");
      expect(forbidden.test(content), `${file} must not import React/UI/renderer/cloud-services`).toBe(false);
    }
  });
});
