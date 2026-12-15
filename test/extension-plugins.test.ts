import { describe, expect, test } from "bun:test";
import { validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { createJsonSchemaExtensionValidator } from "@jiku-lang/jiku/tools/extension-validators";
import { lintSources } from "@jiku-lang/jiku/tools/lint";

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

describe("Layer 4 extension validator hooks", () => {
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
    expect(extErrors.length).toBeGreaterThanOrEqual(3);
    expect(extErrors.every((d) => d.severity === "error")).toBe(true);
    expect(extErrors[0]?.span?.start.line).toBe(4);
    expect(invalidRes.errors.length).toBeGreaterThanOrEqual(3);
  });
});
