/**
 * Mechanical guards that lock the Plan A 4-layer (+ Registry) architecture:
 * - L1 Core Syntax freeze (4 statement kinds, 2 edge ops, 10 value kinds, 26 token kinds)
 * - L1 zero domain vocabulary pollution & pure token-stream parser
 * - L1 multi-block reuse rule for non-property statement primitives
 * - L2 protocol & L3+ registry isolation
 * - L3 single-source-of-truth block manifest parity across schemas, adapters, merge,
 *   renderer labels, examples, and specification documents
 * - Schema hygiene (100% snake_case keys, 100% closed fixed objects)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  diffJikuAst,
  formatJikuCore,
  JIKU_EDGE_OPERATORS,
  JIKU_STATEMENT_KINDS,
  JIKU_TOKEN_KINDS,
  JIKU_VALUE_KINDS,
  parseJikuCore,
} from "@jiku-lang/jiku/core";
import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import {
  BLOCK_PACKS,
  type BlockStatementKind,
  blockManifest,
  blockManifestByType,
  blockTypesByPack,
  LOWERING_CATEGORIES,
} from "@jiku-lang/jiku/block-manifest";
import { cloudServiceIds } from "@jiku-lang/jiku/cloud-services";
import {
  documentJsonSchema,
  specBlockTypes,
} from "@jiku-lang/jiku/document-json-schema";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { DocumentView } from "@jiku-lang/jiku/renderer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { layerOf } from "./layer-map";

const root = resolve(import.meta.dir, "..");
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("Layer 1 (Core Syntax) freeze and purity guards", () => {
  test("locks the exact Layer 1 statement, edge operator, value, and token inventories", () => {
    expect(JIKU_STATEMENT_KINDS).toEqual([
      "property",
      "edge",
      "pipe_row",
      "pipe_sep",
    ]);
    expect(JIKU_EDGE_OPERATORS).toEqual(["->", "--"]);
    expect(JIKU_VALUE_KINDS).toEqual([
      "string",
      "number",
      "boolean",
      "null",
      "tbd",
      "ref",
      "symbol",
      "predicate",
      "range",
      "list",
      "tuple",
      "object",
    ]);
    expect(JIKU_TOKEN_KINDS).toEqual([
      "lbracket",
      "rbracket",
      "lbrace",
      "rbrace",
      "lparen",
      "rparen",
      "eq",
      "colon",
      "comma",
      "dot",
      "hash",
      "star",
      "question",
      "amp",
      "pipe",
      "arrow",
      "fat_arrow",
      "dash2",
      "dash3",
      "lt",
      "lte",
      "gt",
      "gte",
      "neq",
      "dotdot",
      "dotdot_lt",
      "string",
      "raw_string",
      "number",
      "ident",
      "ref",
      "newline",
      "eof",
    ]);
  });

  test("src/core contains no domain block names, cloud prefixes, URI schemes, or removed single-block constructs", () => {
    const compoundBlockNames = specBlockTypes.filter((t) => t.includes("_"));
    const blockPattern = new RegExp(`\\b(${compoundBlockNames.join("|")})\\b`, "g");
    const coreFiles = [...new Bun.Glob("src/core/*.ts").scanSync(root)].sort();
    expect(coreFiles.length).toBeGreaterThanOrEqual(6);

    const hits: string[] = [];
    for (const file of coreFiles) {
      const text = read(file);
      for (const m of text.matchAll(blockPattern)) hits.push(`${file}: block ${m[0]}`);
      for (const m of text.matchAll(/\b(?:aws|gcp)\.[a-z0-9_]+/g))
        hits.push(`${file}: cloud ${m[0]}`);
      for (const m of text.matchAll(/\b(?:spec|code):\/\//g))
        hits.push(`${file}: uri ${m[0]}`);
      if (text.includes("normalizedSource"))
        hits.push(`${file}: raw source slicing (normalizedSource)`);
    }
    expect(hits).toEqual([]);

    // Formatter must never re-lex input; AST types must never re-introduce the 8 removed directives.
    const formatter = read("src/core/formatter.ts");
    expect(formatter).not.toMatch(/from\s+["']\.\/lexer["']/);
    const coreTypes = read("src/core/types.ts");
    for (const removed of [
      "perm",
      "crud",
      "state",
      "journey",
      "column",
      "index",
      "fk",
      "relation",
    ]) {
      expect(coreTypes).not.toContain(`kind: "${removed}"`);
    }
  });

  test("every non-property Layer 1 statement primitive is reused by at least 2 standard blocks", () => {
    // Compile-time + runtime check that BlockStatementKind matches JIKU_STATEMENT_KINDS.
    const manifestKinds = new Set<BlockStatementKind>();
    const counts = new Map<string, string[]>();
    for (const kind of JIKU_STATEMENT_KINDS) counts.set(kind, []);
    for (const entry of blockManifest) {
      for (const kind of entry.statements) {
        manifestKinds.add(kind);
        counts.get(kind)?.push(entry.type);
      }
    }
    expect([...manifestKinds].sort()).toEqual([...JIKU_STATEMENT_KINDS].sort());
    for (const kind of JIKU_STATEMENT_KINDS) {
      if (kind === "property") continue;
      const users = counts.get(kind) ?? [];
      expect(
        users.length,
        `statement kind "${kind}" must be shared by >= 2 blocks, got: ${users.join(", ")}`,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(counts.get("edge")?.length).toBe(7);
    expect(counts.get("pipe_row")?.length).toBe(3);
    expect(counts.get("pipe_sep")?.length).toBe(3);
  });

  test("unknown custom and x- blocks using all 4 Layer 1 primitives round-trip and diff cleanly", () => {
    const sample = `[spec CUSTOM-1] "Custom DSL"
version = 1

[[custom_dsl #main]] "Any Domain"
owner = "team"
a -> b : "sends"
a -- c : "linked" { weight = 2 }
| "k" | "v" |
| --- | --- |
| "x" | "1" |

[item #i1] "First"
flag = true

[[x-acme.widget #w1]] "Extension"
mode = preview
`;
    const parsed = parseJikuCore(sample);
    expect(parsed.diagnostics).toEqual([]);
    const formatted = formatJikuCore(parsed.ast);
    const reparsed = parseJikuCore(formatted);
    expect(reparsed.diagnostics).toEqual([]);
    expect(formatJikuCore(reparsed.ast)).toBe(formatted);
    expect(diffJikuAst(parsed.ast, reparsed.ast)).toEqual({
      headerChanged: false,
      headerChanges: [],
      blockOrderChanged: false,
      blockChanges: [],
      tbdChanges: [],
      impactedRefs: [],
    });
  });

  test("spec/grammar normative sections (2-5) do not depend on cloud registry vocabulary", () => {
    for (const file of ["spec/grammar.jp.md", "spec/grammar.en.md"]) {
      const text = read(file);
      const start = text.indexOf("## 2.");
      const end = text.indexOf("## 6.");
      const normative = end === -1 ? text.slice(start) : text.slice(start, end);
      expect(normative).not.toMatch(/\b(?:aws|gcp)\.[a-z0-9_]+/);
    }
  });
});

describe("Layer 2 (Protocol) and Layer 3+ (Registry) isolation guards", () => {
  test("L2 protocol and leaf modules reference zero standard block types or cloud service IDs", () => {
    const compoundBlockNames = specBlockTypes.filter((t) => t.includes("_"));
    const pascalNames = compoundBlockNames.map((t) =>
      t
        .split("_")
        .map((part) => part[0]!.toUpperCase() + part.slice(1))
        .join(""),
    );
    const camelNames = pascalNames.map((p) => p[0]!.toLowerCase() + p.slice(1));
    const snakePattern = new RegExp(`\\b(${compoundBlockNames.join("|")})\\b`, "g");
    const identifierPattern = new RegExp(
      `(?:${pascalNames.join("|")}|(?<![A-Za-z0-9_])(?:${camelNames.join("|")}))`,
      "g",
    );
    const cloudIdPattern = /\b(?:aws|gcp|generic)\.[a-z0-9_]+/g;

    const guardedFiles = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)]
      .sort()
      .filter((file) => {
        const layer = layerOf(file);
        return layer === "leaf" || layer === "protocol";
      });
    expect(guardedFiles).toContain("src/text.ts");
    expect(guardedFiles).toContain("src/diagram-style.ts");
    expect(guardedFiles).toContain("src/specs/block-outline.ts");
    expect(guardedFiles).toContain("src/specs/protocol.ts");
    expect(guardedFiles).toContain("src/specs/block-fields.ts");
    expect(guardedFiles).toContain("src/specs/html-mock-policy.ts");
    for (const file of guardedFiles) {
      const text = read(file);
      expect(
        [
          ...[...text.matchAll(snakePattern)].map((m) => m[0]),
          ...[...text.matchAll(identifierPattern)].map((m) => m[0]),
        ],
        `${file} must not reference L3 standard block types`,
      ).toEqual([]);
      expect(text, `${file} must not reference cloud-services registry`).not.toContain(
        "cloud-services",
      );
      expect(
        [...text.matchAll(cloudIdPattern)].map((m) => m[0]),
        `${file} must not hardcode cloud service IDs`,
      ).toEqual([]);
    }
  });

  test("L3+ cloud-services registry is self-contained and matches spec/lowering section 5", () => {
    const registrySrc = read("src/specs/cloud-services.ts");
    expect(registrySrc).not.toMatch(/^\s*(?:import|export)\b[^"';]*from\s+["']\./m);
    expect(cloudServiceIds.length).toBe(60);

    for (const file of ["spec/lowering.jp.md", "spec/lowering.en.md"]) {
      const text = read(file);
      const s5 = text.slice(text.indexOf("## 5."), text.indexOf("## 6."));
      const documented = [
        ...s5.matchAll(/`((?:aws|gcp|generic)\.[a-z0-9]+)`/g),
      ].map((m) => m[1]!);
      expect(documented.sort()).toEqual([...cloudServiceIds].sort());
    }
  });
});

describe("Layer 3 block manifest single-source-of-truth parity", () => {
  type SchemaNode = Record<string, unknown>;
  const rootProps = documentJsonSchema.properties as SchemaNode;
  const blocksItems = (rootProps.blocks as SchemaNode).items as SchemaNode;
  const allOneOf = blocksItems.oneOf as SchemaNode[];
  const standardVariants = allOneOf.filter((variant) => {
    const props = variant.properties as SchemaNode | undefined;
    return typeof (props?.type as SchemaNode | undefined)?.const === "string" ||
      Array.isArray(variant.oneOf);
  });

  test("manifest matches specBlockTypes, document.schema.json, pack source files, and block labels", () => {
    expect(blockManifest.length).toBe(40);
    expect(blockManifestByType.size).toBe(40);
    expect(standardVariants.length).toBe(40);
    expect(allOneOf.length).toBe(41); // 40 standard + 1 x- extension

    const manifestTypes = blockManifest.map((e) => e.type).sort();
    expect(manifestTypes).toEqual([...specBlockTypes].sort());

    // Pack partition sums to 40 with exact counts.
    const packTotals = BLOCK_PACKS.map((pack) => blockTypesByPack(pack).length);
    expect(packTotals).toEqual([15, 24, 1]);

    // Every schema literal in pack source files belongs to the matching manifest pack.
    const literalsIn = (files: string[]) =>
      files
        .flatMap((f) =>
          [...read(f).matchAll(/type:\s*v\.literal\("([a-z_]+)"\)/g)].map(
            (m) => m[1]!,
          ),
        )
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .sort();
    expect(literalsIn(["src/specs/base-blocks.ts"])).toEqual(
      blockTypesByPack("base").sort(),
    );
    expect(
      literalsIn([
        "src/specs/catalog-blocks.ts",
        "src/specs/contracts.ts",
        "src/specs/design-blocks.ts",
        "src/specs/flow-blocks.ts",
        "src/specs/patterns.ts",
      ]),
    ).toEqual(blockTypesByPack("software").sort());
    expect(
      literalsIn([...new Bun.Glob("src/specs/embedded/*.ts").scanSync(root)]),
    ).toEqual(blockTypesByPack("embedded").sort());

    // Every standard block has a non-empty UI label.
    for (const entry of blockManifest) {
      expect(blockSearchTypeLabels[entry.type]?.trim().length).toBeGreaterThan(0);
    }
  });

  test("manifest discriminators and variant literals match document.schema.json exactly", () => {
    for (const variant of standardVariants) {
      const nested = variant.oneOf as SchemaNode[] | undefined;
      if (Array.isArray(nested)) {
        const firstProps = nested[0]!.properties as SchemaNode;
        const type = (firstProps.type as SchemaNode).const as string;
        const entry = blockManifestByType.get(type as never);
        expect(entry).toBeDefined();
        expect(entry?.discriminator).toBeDefined();
        const key = entry!.discriminator!;
        const schemaLiterals = nested
          .map((n) => ((n.properties as SchemaNode)[key] as SchemaNode).const as string)
          .sort();
        expect([...(entry!.variants ?? [])].sort()).toEqual(schemaLiterals);
      } else {
        const props = variant.properties as SchemaNode;
        const type = (props.type as SchemaNode).const as string;
        const entry = blockManifestByType.get(type as never);
        expect(entry?.discriminator).toBeUndefined();
      }
    }
    const discriminated = blockManifest
      .filter((e) => "discriminator" in e)
      .map((e) => e.type)
      .sort();
    expect(discriminated).toEqual([
      "architecture",
      "data_flow",
      "data_model",
      "embedded_diagram",
      "record_layout",
      "state_transitions",
    ]);
  });

  test("manifest elementMerge matches src/specs/merge/block-merge.ts switch cases", () => {
    const mergeSrc = read("src/specs/merge/block-merge.ts");
    const switchTypes = [
      ...mergeSrc.matchAll(/^\s*case "([a-z_]+)":/gm),
    ]
      .map((m) => m[1]!)
      .sort();
    const manifestMergeTypes = blockManifest
      .filter((e) => e.elementMerge !== "none")
      .map((e) => e.type)
      .sort();
    expect(switchTypes).toEqual(manifestMergeTypes);
    expect(switchTypes.length).toBe(23);
  });

  test("manifest lowering categories match spec/lowering.{jp,en}.md section 4 tables and sum formula", () => {
    const tableTypes = (section: string) =>
      [...section.matchAll(/^\| `([a-z_]+)` \|/gm)]
        .map((m) => m[1]!)
        .filter((name) => name !== "type")
        .sort();

    const sliceBetween = (text: string, start: string, end: string) => {
      const s = text.indexOf(start);
      const e = text.indexOf(end, s + 1);
      expect(s, `missing heading: ${start}`).toBeGreaterThan(-1);
      expect(e, `missing heading: ${end}`).toBeGreaterThan(s);
      return text.slice(s, e);
    };

    const jp = read("spec/lowering.jp.md");
    const jpRanges = [
      ["flat", sliceBetween(jp, "### 4.1", "### 4.2")],
      ["item_list", sliceBetween(jp, "### 4.2", "### 4.3")],
      ["nested_map", sliceBetween(jp, "### 4.3", "### 4.4")],
      ["diagram_matrix", sliceBetween(jp, "### 4.4", "### 4.5")],
    ] as const;

    const en = read("spec/lowering.en.md");
    const enRanges = [
      ["flat", sliceBetween(en, "### Blocks without child sections", "### Single-list blocks")],
      ["item_list", sliceBetween(en, "### Single-list blocks", "### Nested sections, maps, and tables")],
      ["nested_map", sliceBetween(en, "### Nested sections, maps, and tables", "### Diagrams, matrices, and decision tables")],
      ["diagram_matrix", sliceBetween(en, "### Diagrams, matrices, and decision tables", "### Extension blocks")],
    ] as const;

    const counts: number[] = [];
    for (let i = 0; i < LOWERING_CATEGORIES.length; i++) {
      const cat = LOWERING_CATEGORIES[i]!;
      const expected = blockManifest
        .filter((e) => e.loweringCategory === cat)
        .map((e) => e.type)
        .sort();
      counts.push(expected.length);
      expect(tableTypes(jpRanges[i]![1])).toEqual(expected);
      expect(tableTypes(enRanges[i]![1])).toEqual(expected);
    }
    const formula = `${counts.join(" + ")} = ${blockManifest.length}`;
    expect(jp).toContain(`\`${formula}\``);
  });

  test("spec/blocks.{jp,en}.md summary table and discriminator lists match blockManifest", () => {
    const jp = read("spec/blocks.jp.md");
    const summaryStart = jp.indexOf("## 全40種のブロックリファレンス");
    const summaryEnd = jp.indexOf("### よくある用途と既存ブロックの使い分け");
    const summaryTable = jp.slice(summaryStart, summaryEnd);
    const summaryTypes = new Set<string>();
    for (const line of summaryTable.split("\n")) {
      if (!line.startsWith("| ") || line.startsWith("| カテゴリ") || line.startsWith("| ---"))
        continue;
      const secondCell = line.split("|")[2] ?? "";
      for (const m of secondCell.matchAll(/`([a-z_]+)`/g)) summaryTypes.add(m[1]!);
    }
    expect([...summaryTypes].sort()).toEqual([...specBlockTypes].sort());

    const discTypes = blockManifest
      .filter((e) => "discriminator" in e)
      .map((e) => e.type);
    const jpDiscLine = jp
      .split("\n")
      .find((line) => line.includes("複数モードを持つブロックは明示判別子"));
    expect(jpDiscLine).toBeDefined();
    expect(jpDiscLine).toContain(`${discTypes.length} ブロック`);
    for (const t of discTypes) expect(jpDiscLine).toContain(`\`${t}\``);

    const en = read("spec/blocks.en.md");
    const enDiscLine = en
      .split("\n")
      .find((line) => line.includes("discriminator"));
    expect(enDiscLine).toBeDefined();
    for (const t of discTypes) expect(enDiscLine).toContain(`\`${t}\``);
  });

  test("all 40 standard blocks appear in examples, round-trip idempotently, match manifest statement kinds, and render without extension fallback", () => {
    const covered = new Set<string>();
    const observedStatements = new Map<string, Set<string>>();
    const resources = {
      imageSource: (asset: string) => `assets/${asset}`,
      linkTarget: (href: string) => href,
    };
    const files = [...new Bun.Glob("examples/**/*.jiku").scanSync(root)].sort();
    for (const file of files) {
      const source = read(file);
      const core = parseJikuCore(source);
      expect(core.diagnostics).toEqual([]);
      for (const blk of core.ast.blocks) {
        if (blk.type.startsWith("x-")) continue;
        let kinds = observedStatements.get(blk.type);
        if (!kinds) {
          kinds = new Set<string>();
          observedStatements.set(blk.type, kinds);
        }
        for (const s of blk.statements) kinds.add(s.kind);
        for (const sec of blk.sections) {
          for (const s of sec.statements) kinds.add(s.kind);
        }
      }

      const doc = parseSpecJiku(source);
      const formatted = formatSpecJiku(doc);
      const roundTripped = validateSpecJiku(formatted, { allowTbd: false });
      expect(roundTripped.valid).toBe(true);
      expect(roundTripped.document).toEqual(doc);

      const newTypes = doc.blocks
        .map((b) => b.type)
        .filter((t) => !t.startsWith("x-") && !covered.has(t));
      if (newTypes.length > 0) {
        const html = renderToStaticMarkup(
          createElement(DocumentView, { spec: doc, resources }),
        );
        for (const t of newTypes) {
          covered.add(t);
          expect(html).not.toContain(`data-extension-type="${t}"`);
        }
        expect(html).not.toContain("legacy-block-fallback-body");
      }
    }
    expect([...covered].sort()).toEqual([...specBlockTypes].sort());

    for (const entry of blockManifest) {
      const seen = observedStatements.get(entry.type) ?? new Set<string>();
      const declared = new Set<string>(entry.statements);
      for (const kind of seen) {
        expect(
          declared.has(kind),
          `${entry.type} used undeclared L1 statement kind "${kind}" in examples`,
        ).toBe(true);
      }
      for (const kind of entry.statements) {
        if (kind === "property") continue;
        expect(
          seen.has(kind),
          `${entry.type} declares L1 statement kind "${kind}" but never uses it in examples`,
        ).toBe(true);
      }
    }
  });
});

describe("Document JSON Schema hygiene guards", () => {
  test("every fixed property key is snake_case and every fixed object schema is closed", () => {
    const nonSnake: string[] = [];
    const openObjects: string[] = [];
    const walk = (node: unknown, path: string) => {
      if (!node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if (obj.properties && typeof obj.properties === "object") {
        if (obj.additionalProperties !== false) openObjects.push(path);
        for (const [k, v] of Object.entries(
          obj.properties as Record<string, unknown>,
        )) {
          if (!/^[a-z][a-z0-9_]*$/.test(k)) nonSnake.push(`${path}.${k}`);
          walk(v, `${path}.${k}`);
        }
      }
      if (obj.items) walk(obj.items, `${path}[]`);
      for (const kw of ["oneOf", "anyOf", "allOf"]) {
        if (Array.isArray(obj[kw])) {
          (obj[kw] as unknown[]).forEach((child, i) =>
            walk(child, `${path}.${kw}[${i}]`),
          );
        }
      }
      if (obj.additionalProperties && typeof obj.additionalProperties === "object") {
        walk(obj.additionalProperties, `${path}.*`);
      }
    };
    walk(documentJsonSchema, "$");
    expect(nonSnake).toEqual([]);
    expect(openObjects).toEqual([]);
  });
});
