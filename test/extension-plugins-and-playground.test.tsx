import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "@jiku-lang/jiku/cli";
import { buildPlaygroundHtml, writePlaygroundFile } from "@jiku-lang/jiku/playground";
import { DocumentView, type ExtensionBlockRenderer } from "@jiku-lang/jiku/renderer";
import { parseSpecJiku, validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { createJsonSchemaExtensionValidator } from "@jiku-lang/jiku/tools/extension-validators";
import { lintSources } from "@jiku-lang/jiku/tools/lint";
import { renderToStaticMarkup } from "react-dom/server";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-pr6-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const EXT_SPEC = `[spec EXT-TEST] "拡張ブロック試験"
version = 1

[[x-acme.milestone #m1]] "Q4 リリース"
owner = "platform"
priority = "high"

[[x-acme.unregistered #m2]] "未登録ブロック"
note = "fallback"
`;

const EXT_INVALID_SPEC = `[spec EXT-BAD] "拡張ブロック検証エラー"
version = 1

[[x-acme.milestone #bad]] "必須項目欠落"
priority = "urgent"

[unknown_section #s1]
flag = true
`;

describe("PR 6: Layer 4 extension plugin hooks and offline browser playground", () => {
  test("DocumentView renders registered x- extension renderers and preserves R-2 fallback for unregistered or throwing renderers", () => {
    const doc = parseSpecJiku(EXT_SPEC);
    const resources = {
      imageSource: (asset: string) => asset,
      linkTarget: (href: string) => href,
    };

    const customRenderers: Record<string, ExtensionBlockRenderer> = {
      "x-acme.milestone": (block) => (
        <div className="acme-milestone-card">
          <strong>{String(block.properties?.owner ?? "")}</strong>
          <span>{String(block.properties?.priority ?? "")}</span>
        </div>
      ),
    };

    const html = renderToStaticMarkup(
      <DocumentView
        spec={doc}
        resources={resources}
        extensionRenderers={customRenderers}
      />,
    );
    expect(html).toContain('class="extension-block extension-block-custom"');
    expect(html).toContain('class="acme-milestone-card"');
    expect(html).toContain("<strong>platform</strong>");
    // Unregistered x-acme.unregistered falls back safely to ExtensionBlockView (R-2)
    expect(html).toContain('data-extension-type="x-acme.unregistered"');
    expect(html).toContain("このレンダラーに専用の表示がないため");

    // Throwing renderer MUST NOT crash rendering and must fall back cleanly to ExtensionBlockView (R-2)
    const crashingHtml = renderToStaticMarkup(
      <DocumentView
        spec={doc}
        resources={resources}
        extensionRenderers={{
          "x-acme.milestone": () => {
            throw new Error("plugin crash");
          },
        }}
      />,
    );
    expect(crashingHtml).toContain('data-extension-type="x-acme.milestone"');
    expect(crashingHtml).toContain("このレンダラーに専用の表示がないため");
  });

  test("lintSources runs Layer 4 extensionValidators with JIKU_EXTENSION_INVALID while keeping Layer 2 JIKU_EXTENSION_BLOCK untouched", () => {
    const milestoneValidator = createJsonSchemaExtensionValidator(
      {
        type: "object",
        required: ["owner", "priority"],
        properties: {
          owner: { type: "string", minLength: 1 },
          priority: { enum: ["high", "medium", "low"] },
        },
        additionalProperties: false,
      },
      { allowedSectionKinds: ["task"] },
    );

    // Layer 2 warning contract (JIKU_EXTENSION_BLOCK) remains untouched
    const layer2 = validateSpecJiku(EXT_SPEC);
    expect(
      layer2.diagnostics.some((d) => d.code === "JIKU_EXTENSION_BLOCK"),
    ).toBe(true);

    const validRes = lintSources([{ file: "EXT-TEST.jiku", source: EXT_SPEC }], {
      extensionValidators: { "x-acme.milestone": milestoneValidator },
    });
    expect(validRes.errors).toHaveLength(0);
    expect(
      validRes.diagnostics.some((d) => d.code === "JIKU_EXTENSION_INVALID"),
    ).toBe(false);

    const invalidRes = lintSources(
      [{ file: "EXT-BAD.jiku", source: EXT_INVALID_SPEC }],
      {
        extensionValidators: { "x-acme.milestone": milestoneValidator },
      },
    );
    const extErrors = invalidRes.diagnostics.filter(
      (d) => d.code === "JIKU_EXTENSION_INVALID",
    );
    expect(extErrors.length).toBeGreaterThanOrEqual(3); // missing owner + invalid enum priority + unknown_section
    expect(extErrors.every((d) => d.severity === "error")).toBe(true);
    expect(extErrors[0]?.span?.start.line).toBe(4);
    expect(invalidRes.errors.length).toBeGreaterThanOrEqual(3);
  });

  test("buildPlaygroundHtml generates a standalone strict-CSP offline HTML bundle and CLI jiku playground writes it", async () => {
    const built = await buildPlaygroundHtml({ title: "Custom <Playground>" });
    expect(built.bundleBytes).toBeGreaterThan(10_000);
    expect(built.html).toContain("<title>Custom &lt;Playground&gt;</title>");
    expect(built.html).not.toContain("<title>Custom <Playground></title>");
    expect(built.html).toContain(`script-src 'sha256-${built.scriptSha256}'`);
    expect(built.html).toContain("default-src 'none'");
    expect(built.html).toContain('data-ui-loader="full"');
    expect(built.html).toContain('data-ui-loader="inline"');
    expect(built.html).toContain("@keyframes jiku-loader-left");

    // Verify embedded script hash matches CSP SHA-256 exactly and contains no unescaped </script
    const match = built.html.match(/<script>([\s\S]*)<\/script>\s*<\/body>/);
    expect(match).not.toBeNull();
    const inlineScript = match![1]!;
    expect(inlineScript).not.toMatch(/<\/script/i);
    const recomputed = createHash("sha256")
      .update(inlineScript, "utf8")
      .digest("base64");
    expect(recomputed).toBe(built.scriptSha256);

    // Direct API writePlaygroundFile + CLI jiku playground
    const apiOut = join(dir, "api-playground.html");
    const written = await writePlaygroundFile(apiOut);
    expect(written.outFile).toBe(apiOut);
    expect(await readFile(apiOut, "utf8")).toContain("<title>Jiku Interactive Playground</title>");

    let stdout = "";
    let stderr = "";
    const cliCode = await runCli(
      ["playground", "-o", "cli-playground.html", "--title", "CLI Playground"],
      {
        cwd: dir,
        stdout: (c) => {
          stdout += c;
        },
        stderr: (c) => {
          stderr += c;
        },
      },
    );
    expect(cliCode).toBe(0);
    expect(stderr).toBe("");
    expect(stdout).toContain("cli-playground.html");
    const cliHtml = await readFile(join(dir, "cli-playground.html"), "utf8");
    expect(cliHtml).toContain("<title>CLI Playground</title>");
  });
});
