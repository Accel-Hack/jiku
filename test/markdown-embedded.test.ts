import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "bun:test";
import {
  extractEmbeddedJiku,
  hasEmbeddedJiku,
  isMarkdownFilePath,
  lexJiku,
  remapSpanFromMarkdown,
  replaceMarkdownJikuFences,
} from "@jiku-lang/jiku/core";
import {
  deriveSpecKeyFromPath,
  formatJikuInput,
  formatMarkdownJikuSource,
  parseJikuInput,
  validateJikuInput,
  validateMarkdownJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { checkCodeReferences } from "@jiku-lang/jiku/tools/code-refs";
import { diffGitRevisionRange, diffSpecSources } from "@jiku-lang/jiku/tools/diff";
import { exportCases } from "@jiku-lang/jiku/tools/export-cases";
import { formatSpecs } from "@jiku-lang/jiku/tools/fmt";
import { listJikuInputs } from "@jiku-lang/jiku/tools/inputs";
import { lintSources, lintSpecs } from "@jiku-lang/jiku/tools/lint";
import { JikuLanguageServer } from "@jiku-lang/jiku/tools/lsp";
import { collectProjectTbds } from "@jiku-lang/jiku/tools/tbd";

const SAMPLE_SHIPPING_MD = `---
jiku_spec_key: SHIPPING
title: Shipping Rules
---

# Shipping Rules

Ordinary prose explaining why gold members get free shipping.

\`\`\`ts
// Non-jiku code fence must be ignored completely.
export const ignoreMe = true;
\`\`\`

\`\`\`jiku
[[decision_table #shipping-fee]] "Shipping fee"
hit_policy = first
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "gold" | "*" => "0" |
| "standard" | "high" => "0" |
| "standard" | "low" => "500" |
\`\`\`

## Acceptance Cases

\`\`\`jiku
[[acceptance_criteria #ac]] "Shipping acceptance"

[scenario] "Gold member"
given = "Tier and amount are known"
when = "Calculating shipping fee"
then = "Gold member gets free shipping"
ref = &#shipping-fee

[case #ac1]
input.tier = "gold"
input.amount = "low"
expected = "0"
\`\`\`
`;

describe("Markdown-embedded Jiku (Layer 1 & Layer 2)", () => {
  test("extractEmbeddedJiku extracts multiple fences, frontmatter, and maps spans 1:1", () => {
    expect(isMarkdownFilePath("docs/shipping.md")).toBe(true);
    expect(isMarkdownFilePath("docs/shipping.MARKDOWN")).toBe(true);
    expect(isMarkdownFilePath("docs/shipping.jiku")).toBe(false);
    expect(hasEmbeddedJiku(SAMPLE_SHIPPING_MD)).toBe(true);
    expect(hasEmbeddedJiku("# Plain README\n\nNo jiku here.\n")).toBe(false);

    const extracted = extractEmbeddedJiku(SAMPLE_SHIPPING_MD);
    expect(extracted.hasJiku).toBe(true);
    expect(extracted.fences).toHaveLength(2);
    expect(extracted.frontmatterSpecKey).toBe("SHIPPING");
    expect(extracted.frontmatterTitle).toBe("Shipping Rules");
    expect(extracted.firstHeading).toBe("Shipping Rules");
    expect(extracted.fences[0]!.openLine).toBe(15);
    expect(extracted.fences[0]!.bodyStartLine).toBe(16);
    expect(extracted.fences[1]!.openLine).toBe(27);
    expect(extracted.fences[1]!.bodyStartLine).toBe(28);

    const remapped = remapSpanFromMarkdown(
      {
        start: { line: 1, col: 1, offset: 0 },
        end: { line: 1, col: 10, offset: 9 },
      },
      extracted.sourceMap,
    );
    expect(remapped.start.line).toBe(16);
    expect(remapped.start.col).toBe(1);

    const replaced = replaceMarkdownJikuFences(
      SAMPLE_SHIPPING_MD,
      extracted.fences,
      extracted.fences.map((f) => f.rawBody),
    );
    expect(replaced).toBe(SAMPLE_SHIPPING_MD);
  });

  test("lexes &#id local shorthand without conflicting with binary & joins", () => {
    const refLex = lexJiku("target = &#shipping-fee\n");
    expect(refLex.diagnostics).toEqual([]);
    expect(refLex.tokens.find((t) => t.kind === "ref")?.value).toBe("#shipping-fee");

    const joinLex = lexJiku("a & b -> c\n");
    expect(joinLex.diagnostics).toEqual([]);
    expect(joinLex.tokens.find((t) => t.kind === "amp")).toBeDefined();
    expect(joinLex.tokens.find((t) => t.kind === "ref")).toBeUndefined();
  });

  test("resolves &#id in both standalone .jiku and headerless .md", () => {
    const standalone = validateSpecJiku(`[spec ORDER-1] "Order"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = first
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |

[[acceptance_criteria #ac]] "AC"

[scenario] "Gold"
given = "Tier is gold"
when = "Compute fee"
then = "Free"
ref = &#fee

[case #c1]
input.tier = "gold"
expected = "0"
`);
    expect(standalone.valid).toBe(true);
    expect(standalone.references.map((r) => r.resolved)).toEqual(["spec://ORDER-1#fee"]);

    const mdValidated = validateMarkdownJiku(SAMPLE_SHIPPING_MD, {
      filePath: "docs/shipping.md",
    });
    expect(mdValidated.valid).toBe(true);
    expect(mdValidated.document?.spec_key).toBe("SHIPPING");
    expect(mdValidated.document?.title).toBe("Shipping Rules");
    expect(mdValidated.document?.blocks).toHaveLength(2);
    expect(mdValidated.references.map((r) => r.resolved)).toEqual([
      "spec://SHIPPING#shipping-fee",
    ]);
    // Line 34 in SAMPLE_SHIPPING_MD is `ref = &#shipping-fee`
    expect(mdValidated.references[0]?.span?.start.line).toBe(34);
  });

  test("derives spec_key from path when frontmatter and [spec] header are omitted", () => {
    expect(deriveSpecKeyFromPath("docs/shipping-rules.md")).toBe("shipping-rules");
    expect(deriveSpecKeyFromPath("docs/01_checkout.markdown")).toBe("S-01_checkout");
    expect(deriveSpecKeyFromPath("仕様.md")).toBe("DOC-a808f5dc");

    const md = `# Checkout Policy

\`\`\`jiku
[[decision_table #fee]] "Fee"
hit_policy = first
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |
\`\`\`
`;
    const res = validateJikuInput(md, { filePath: "docs/checkout-policy.md" });
    expect(res.valid).toBe(true);
    expect(res.document?.spec_key).toBe("checkout-policy");
    expect(res.document?.title).toBe("Checkout Policy");

    const parsed = parseJikuInput(md, { filePath: "docs/checkout-policy.md" });
    expect(parsed.spec_key).toBe("checkout-policy");
  });

  test("remaps syntax errors and logic lint warnings to exact original Markdown lines", () => {
    const mdWithMismatch = `# Broken AC

Line 3 prose.

\`\`\`jiku
[[decision_table #fee]] "Fee"
hit_policy = first
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |
| "standard" => "500" |
\`\`\`

Some prose in between.

\`\`\`jiku
[[acceptance_criteria #ac]] "AC"

[scenario] "Gold"
given = "Tier is gold"
when = "Compute fee"
then = "Free"
ref = &#fee

[case #c1]
input.tier = "gold"
expected = "999"
\`\`\`
`;
    const linted = lintSources([{ file: "docs/broken.md", source: mdWithMismatch }]);
    expect(linted.errors).toEqual([]);
    const mismatch = linted.diagnostics.find(
      (d) => d.code === "JIKU_LINT_ACCEPTANCE_CASE_MISMATCH",
    );
    expect(mismatch).toBeDefined();
    // Line 25 is `[case #c1]` in the original Markdown file.
    expect(mismatch?.span?.start.line).toBe(25);

    const mdWithSyntaxErr = `# Bad Syntax\n\n\`\`\`jiku\n[[decision_table #fee]] "Fee"\n@@@\n\`\`\`\n`;
    const bad = validateMarkdownJiku(mdWithSyntaxErr, { filePath: "bad.md" });
    expect(bad.valid).toBe(false);
    expect(bad.diagnostics[0]?.span?.start.line).toBe(5);

    const noJiku = validateMarkdownJiku("# Plain doc\n\nNo fences.\n", {
      filePath: "plain.md",
    });
    expect(noJiku.valid).toBe(false);
    expect(noJiku.diagnostics[0]?.code).toBe("JIKU_MARKDOWN_NO_JIKU");
  });

  test("formatMarkdownJikuSource formats fences in-place losslessly and preserves prose & &#id", () => {
    const messyMd = `# Shipping Rules

Keep this prose **byte-for-byte** intact!

\`\`\`jiku
// Lead comment stays
[[decision_table #fee]] "Fee"
hit_policy = first
| "tier" => "fee" |
| --- => --- |
|   "gold"   =>   "0"   |
\`\`\`

More prose after fence 1.

\`\`\`jiku
[[acceptance_criteria #ac]] "AC"
[scenario] "Gold"
given = "Tier is gold"
when = "Compute fee"
then = "Free"
ref = &#fee
[case #c1]
input.tier = "gold"
expected = "0"
\`\`\`
`;
    const formatted = formatMarkdownJikuSource(messyMd, {
      filePath: "docs/shipping.md",
    });
    expect(formatted).toContain("Keep this prose **byte-for-byte** intact!");
    expect(formatted).toContain("More prose after fence 1.");
    expect(formatted).toContain("// Lead comment stays");
    expect(formatted).toContain('| "gold" => "0" |');
    expect(formatted).toContain("ref = &#fee");
    expect(formatted).not.toContain("[spec ");
    expect(formatted).not.toContain("version = 1");
    // Strictly idempotent
    expect(
      formatJikuInput(formatted, { filePath: "docs/shipping.md" }),
    ).toBe(formatted);
  });
});

describe("Markdown-embedded Jiku across CLI tools and LSP", () => {
  test("directory discovery, lint, fmt, export-cases, tbd, code-refs, and LSP work on .md", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jiku-md-"));
    try {
      await writeFile(join(dir, "README.md"), "# Project README\n\nPlain docs.\n", "utf8");
      await writeFile(join(dir, "shipping.md"), SAMPLE_SHIPPING_MD, "utf8");
      await writeFile(
        join(dir, "order.jiku"),
        `[spec ORDER] "Order"\nversion = 1\n\n[[acceptance_criteria #refs]] "Refs"\n[scenario] "Shipping"\ngiven = "g"\nwhen = "w"\nthen = "t"\nref = &SHIPPING#shipping-fee\n`,
        "utf8",
      );
      await writeFile(join(dir, "impl.ts"), "export const fee = 0;\nexport const extra = 1;\n", "utf8");

      const inputs = await listJikuInputs(dir);
      expect(inputs.map((f) => f.split("/").pop())).toEqual([
        "order.jiku",
        "shipping.md",
      ]);

      const lintRes = await lintSpecs(dir);
      expect(lintRes.errors).toEqual([]);
      expect(lintRes.warnings).toEqual([]);

      const fmtCheck = await formatSpecs(join(dir, "shipping.md"), { check: true });
      expect(fmtCheck.errors).toEqual([]);
      await formatSpecs(join(dir, "shipping.md"));
      const afterFmt = await readFile(join(dir, "shipping.md"), "utf8");
      expect(afterFmt).toContain("Ordinary prose explaining why gold members get free shipping.");
      const fmtCheckAfter = await formatSpecs(join(dir, "shipping.md"), { check: true });
      expect(fmtCheckAfter.unformatted).toEqual([]);

      const oracleBundle = await exportCases(dir);
      expect(oracleBundle.diagnostics).toEqual([]);
      const shippingOracle = oracleBundle.pages.find((p) => p.specKey === "SHIPPING");
      expect(shippingOracle?.decisionTables).toHaveLength(1);
      expect(shippingOracle?.acceptanceCases).toHaveLength(1);

      // code:// check on Markdown with remapped span
      const mdWithCodeRef = `# Impl\n\n\`\`\`jiku\n[[acceptance_criteria #code]] "Code"\n[scenario] "Missing line"\ngiven = "g"\nwhen = "w"\nthen = "t"\nref = &code:impl.ts#L99\n\`\`\`\n`;
      const codeDiags = checkCodeReferences(
        [{ file: join(dir, "impl.md"), source: mdWithCodeRef }],
        { codeRoot: dir },
      );
      expect(codeDiags).toHaveLength(1);
      expect(codeDiags[0]?.code).toBe("JIKU_CODE_REF_OUT_OF_RANGE");
      expect(codeDiags[0]?.span?.start.line).toBe(9);

      // TBD collection on Markdown with remapped line number
      await writeFile(
        join(dir, "draft.md"),
        `# Draft\n\nIntro.\n\n\`\`\`jiku\n[[decision_table #d]] "D"\nhit_policy = first\n| "tier" => "fee" |\n| --- => --- |\n| "gold" => ? "decide fee" |\n\`\`\`\n`,
        "utf8",
      );
      const tbdReport = await collectProjectTbds(join(dir, "draft.md"));
      expect(tbdReport.tbdLiterals).toHaveLength(1);
      expect(tbdReport.tbdLiterals[0]?.line).toBe(10);

      // LSP diagnostics & formatting on Markdown URI
      const messages: unknown[] = [];
      const lsp = new JikuLanguageServer((m) => messages.push(m), { debounceMs: 0 });
      const uri = pathToFileURL(join(dir, "shipping.md")).href;
      lsp.handle({
        jsonrpc: "2.0",
        method: "textDocument/didOpen",
        params: {
          textDocument: {
            uri,
            text: SAMPLE_SHIPPING_MD.replace('| "gold" | "*" => "0" |', '|   "gold"   | "*" => "0" |'),
          },
        },
      });
      expect(lsp.diagnostics(uri)).toEqual([]);
      lsp.handle({
        jsonrpc: "2.0",
        id: 1,
        method: "textDocument/formatting",
        params: { textDocument: { uri } },
      });
      const fmtReply = messages.find((m: any) => m.id === 1) as any;
      expect(Array.isArray(fmtReply?.result)).toBe(true);
      expect(fmtReply.result.length).toBe(1);
      expect(fmtReply.result[0].newText).toContain('| "gold" | "*" => "0" |');
      lsp.dispose();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("diffSpecSources and diffGitRevisionRange ignore Markdown prose changes and report behavioral diffs", async () => {
    const proseEdited = SAMPLE_SHIPPING_MD.replace(
      "Ordinary prose explaining why gold members get free shipping.",
      "Updated prose paragraph — behavior is completely unchanged.",
    );
    const noChange = diffSpecSources(
      [{ file: "docs/shipping.md", source: SAMPLE_SHIPPING_MD }],
      [{ file: "docs/shipping.md", source: proseEdited }],
    );
    expect(noChange.hasChanges).toBe(false);

    const ruleChanged = SAMPLE_SHIPPING_MD.replace(
      '| "standard" | "low" => "500" |',
      '| "standard" | "low" => "800" |',
    );
    const changed = diffSpecSources(
      [{ file: "docs/shipping.md", source: SAMPLE_SHIPPING_MD }],
      [{ file: "docs/shipping.md", source: ruleChanged }],
    );
    expect(changed.hasChanges).toBe(true);
    expect(changed.pages[0]?.behavior?.decisionTables[0]?.changedOutcomes).toHaveLength(1);

    // Git revision range diff on Markdown
    const repo = await mkdtemp(join(tmpdir(), "jiku-md-git-"));
    try {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: repo, stdio: "ignore" });
      git("init");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      await writeFile(join(repo, "README.md"), "# Plain\n", "utf8");
      await writeFile(join(repo, "shipping.md"), SAMPLE_SHIPPING_MD, "utf8");
      git("add", ".");
      git("commit", "-m", "v1");
      await writeFile(join(repo, "shipping.md"), ruleChanged, "utf8");
      git("add", ".");
      git("commit", "-m", "v2");

      const gitDiff = diffGitRevisionRange("HEAD~1..HEAD", ["."], repo);
      expect(gitDiff.hasChanges).toBe(true);
      expect(gitDiff.pages).toHaveLength(1);
      expect(gitDiff.pages[0]?.specKey).toBe("SHIPPING");
      expect(gitDiff.pages[0]?.behavior?.decisionTables[0]?.changedOutcomes).toHaveLength(1);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
