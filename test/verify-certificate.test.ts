import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  verifyCertificateIntegrity,
  verifySpecCertificate,
  verifySpecProjectCertificates,
} from "@jiku-lang/jiku/logic";
import { diffSpecSources, regressionCases } from "@jiku-lang/jiku/tools/diff";
import { renderSvgWasm } from "@jiku-lang/jiku/wasm";
import { runCli } from "../src/cli";

const CLEAN_SPEC = `[spec VERIFY-CLEAN] "Order & Shipping"
version = 1

[[decision_table #shipping]] "Shipping Rules"
hit_policy = unique
condition_domains.Tier = ["pro", "free"]
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |

[[state_transitions #lifecycle]] "Order Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship" { requires.axes.payment = [captured] }

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship unpaid"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`;

const BROKEN_SPEC = CLEAN_SPEC.replace(
  'confirmed -> shipped : "ship" { requires.axes.payment = [captured] }',
  'confirmed -> shipped : "ship"',
);

const CLEAN_MARKDOWN = `# Embedded Shipping Spec

\`\`\`jiku
[spec MD-VERIFY] "Embedded Spec"
version = 1

[[decision_table #tier]] "Tier"
hit_policy = unique
condition_domains.Plan = ["free", "pro"]
| "Plan" => "Price" |
| --- => --- |
| "free" => "0" |
| "pro" => "10" |
\`\`\`
`;

function buildTruncatedSpec(): string {
  // 17 coupled flag pairs across 2 axes triggers ROBDD node-budget truncation (~315ms).
  const lines = [
    '[spec TRUNC-CERT] "Truncated State Space"',
    "version = 1",
    "",
    '[[state_transitions #huge]] "Coupled Axes"',
    "mode = multi",
    "",
  ];
  for (let i = 0; i < 17; i += 1) {
    lines.push(`[flag #fa${i}] "FA${i}"`, "default = false");
  }
  for (let i = 0; i < 17; i += 1) {
    lines.push(`[flag #fb${i}] "FB${i}"`, "default = false");
  }
  lines.push("", '[axis #a] "Axis A"', "initial = s0", "terminal = [done]");
  for (let i = 0; i < 17; i += 1) {
    lines.push(`s0 -> s0 : "sa${i}" { set_flags.fa${i} = true }`);
  }
  lines.push('s0 -> done : "finish"');
  lines.push("", '[axis #b] "Axis B"', "initial = s0", "terminal = [done]");
  for (let i = 0; i < 17; i += 1) {
    lines.push(
      `s0 -> s0 : "sb${i}" { requires.flags.fa${i} = true, set_flags.fb${i} = true }`,
    );
  }
  lines.push('s0 -> done : "finish"');
  return `${lines.join("\n")}\n`;
}

function captureCli(argv: string[], cwd?: string) {
  let stdout = "";
  let stderr = "";
  return runCli(argv, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  }).then((code) => ({ code, stdout, stderr }));
}

describe("Verification Certificates & jiku verify CLI (PR 5)", () => {
  test("verifySpecCertificate is deterministic, checks integrity, and detects tampering", () => {
    const cert1 = verifySpecCertificate(CLEAN_SPEC, { filename: "order.jiku" });
    const cert2 = verifySpecCertificate(CLEAN_SPEC, { filename: "order.jiku" });

    expect(cert1).toEqual(cert2);
    expect(cert1.certificate_version).toBe(1);
    expect(cert1.spec_key).toBe("VERIFY-CLEAN");
    expect(cert1.verdict).toBe("verified");
    expect(cert1.complete).toBe(true);
    expect(cert1.valid).toBe(true);
    expect(cert1.source_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(cert1.certificate_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(cert1.decision_tables).toHaveLength(1);
    expect(cert1.state_machines).toHaveLength(1);
    expect(cert1.state_machines[0]?.invariants_proved).toEqual(["no_unpaid_ship"]);
    expect(cert1.unchecked).toEqual([]);
    expect(verifyCertificateIntegrity(cert1)).toBe(true);

    // Tampering any signed field MUST fail integrity verification
    expect(verifyCertificateIntegrity({ ...cert1, verdict: "failed" })).toBe(false);
    expect(verifyCertificateIntegrity({ ...cert1, complete: false })).toBe(false);
    expect(
      verifyCertificateIntegrity({
        ...cert1,
        source_sha256: "0".repeat(64),
      }),
    ).toBe(false);
    expect(
      verifyCertificateIntegrity({
        ...cert1,
        certificate_sha256: "f".repeat(64),
      }),
    ).toBe(false);

    // Markdown-embedded Jiku verification works seamlessly
    const mdCert = verifySpecCertificate(CLEAN_MARKDOWN, { filename: "spec.md" });
    expect(mdCert.verdict).toBe("verified");
    expect(mdCert.complete).toBe(true);
    expect(mdCert.spec_key).toBe("MD-VERIFY");
    expect(verifyCertificateIntegrity(mdCert)).toBe(true);
  });

  test("verifySpecCertificate distinguishes failed (invariant/syntax) and incomplete (truncated)", () => {
    const failed = verifySpecCertificate(BROKEN_SPEC);
    expect(failed.verdict).toBe("failed");
    expect(failed.complete).toBe(true);
    expect(failed.valid).toBe(true);
    expect(failed.state_machines[0]?.violation_count).toBe(1);
    expect(verifyCertificateIntegrity(failed)).toBe(true);

    const invalid = verifySpecCertificate("[spec");
    expect(invalid.verdict).toBe("failed");
    expect(invalid.valid).toBe(false);
    expect(invalid.complete).toBe(false);
    expect(invalid.unchecked).toContain("invalid_source");
    expect(verifyCertificateIntegrity(invalid)).toBe(true);

    const truncated = verifySpecCertificate(buildTruncatedSpec());
    expect(truncated.verdict).toBe("incomplete");
    expect(truncated.complete).toBe(false);
    expect(truncated.valid).toBe(true);
    expect(truncated.unchecked.length).toBeGreaterThan(0);
    expect(verifyCertificateIntegrity(truncated)).toBe(true);
  });

  test("TS jiku verify CLI enforces exit codes 0 / 1 / 2 and writes certificate files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jiku-verify-cli-"));
    try {
      const okFile = join(dir, "ok.jiku");
      const badFile = join(dir, "bad.jiku");
      const mdFile = join(dir, "doc.md");
      const singleCertPath = join(dir, "out", "cert.json");
      const bundleCertPath = join(dir, "out", "bundle.json");
      await writeFile(okFile, CLEAN_SPEC, "utf8");
      await writeFile(badFile, BROKEN_SPEC, "utf8");
      await writeFile(mdFile, CLEAN_MARKDOWN, "utf8");

      // Exit code 2 on usage errors (and stdout MUST remain empty per T-3)
      const usageBad = await captureCli(["verify", "--bogus-flag", okFile], dir);
      expect(usageBad.code).toBe(2);
      expect(usageBad.stdout).toBe("");
      expect(usageBad.stderr.length).toBeGreaterThan(0);

      const missingTarget = await captureCli(["verify"], dir);
      expect(missingTarget.code).toBe(2);
      expect(missingTarget.stdout).toBe("");

      // Exit code 0 on verified spec + --certificate file + --format json
      const okJson = await captureCli(
        ["verify", "--format", "json", "--certificate", singleCertPath, okFile],
        dir,
      );
      expect(okJson.code).toBe(0);
      const parsedOut = JSON.parse(okJson.stdout);
      const parsedFile = JSON.parse(await readFile(singleCertPath, "utf8"));
      expect(parsedOut).toEqual(parsedFile);
      expect(parsedOut.verdict).toBe("verified");
      expect(verifyCertificateIntegrity(parsedOut)).toBe(true);

      // Japanese text output
      const okJa = await captureCli(["verify", "--locale", "ja", okFile], dir);
      expect(okJa.code).toBe(0);
      expect(okJa.stdout).toContain("VERIFIED");
      expect(okJa.stdout).toContain("形式検証完了");

      // Multi-file verified bundle
      const bundleRes = await captureCli(
        ["verify", "--format", "json", "--certificate", bundleCertPath, okFile, mdFile],
        dir,
      );
      expect(bundleRes.code).toBe(0);
      const bundle = JSON.parse(await readFile(bundleCertPath, "utf8"));
      expect(bundle.certificate_version).toBe(1);
      expect(bundle.verdict).toBe("verified");
      expect(bundle.complete).toBe(true);
      expect(bundle.files).toHaveLength(2);

      // Exit code 1 on failed spec
      const failRes = await captureCli(["verify", "--format", "json", badFile], dir);
      expect(failRes.code).toBe(1);
      const failCert = JSON.parse(failRes.stdout);
      expect(failCert.verdict).toBe("failed");
      expect(verifyCertificateIntegrity(failCert)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("Native Rust jiku verify produces bit-for-bit identical SHA-256 certificate as WASM/TS", async () => {
    const root = resolve(import.meta.dir, "..");
    const nativeBin = join(root, "native/target/debug/jiku");
    if (!existsSync(nativeBin)) {
      // Built in parity/CI; skip gracefully if debug binary wasn't built yet
      return;
    }
    const target = join(root, "examples/verify-quickstart.jiku");
    const dir = await mkdtemp(join(tmpdir(), "jiku-native-verify-"));
    try {
      const nativeCertOut = join(dir, "native-cert.json");
      const run = spawnSync(
        nativeBin,
        ["verify", "--format", "json", "--certificate", nativeCertOut, target],
        { encoding: "utf8", timeout: 10000 },
      );
      expect(run.status).toBe(0);
      const nativeCert = JSON.parse(run.stdout);
      const writtenCert = JSON.parse(await readFile(nativeCertOut, "utf8"));
      expect(nativeCert).toEqual(writtenCert);

      const wasmCert = verifySpecCertificate(await readFile(target, "utf8"), {
        filename: target,
      });
      expect(nativeCert).toEqual(wasmCert);
      expect(nativeCert.source_sha256).toBe(wasmCert.source_sha256);
      expect(nativeCert.certificate_sha256).toBe(wasmCert.certificate_sha256);
      expect(verifyCertificateIntegrity(nativeCert)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("verifySpecProjectCertificates and multi-file jiku verify resolve cross-page guards across files", async () => {
    const policyPage = `[spec POLICY] "Approval Policy"
version = 1

[[decision_table #gate]] "Gate"
hit_policy = unique
condition_domains.Risk = ["low", "high"]
| "Risk" => "Decision" |
| --- => --- |
| "low" => "approve" |
| "high" => "reject" |
`;
    const flowOk = `[spec FLOW] "Workflow"
version = 1

[[state_transitions #order]] "Order"
mode = single
initial = draft
terminal = [approved]
draft -> approved : "approve_order" { decision_ref = &POLICY#gate, decision_outcome = "approve" }
`;
    const flowBad = flowOk.replace('decision_outcome = "approve"', 'decision_outcome = "never_possible"');

    const okCerts = verifySpecProjectCertificates([
      { source: policyPage, filename: "policy.jiku" },
      { source: flowOk, filename: "flow.jiku" },
    ]);
    expect(okCerts).toHaveLength(2);
    expect(okCerts[1]?.verdict).toBe("verified");
    expect(okCerts[1]?.checked_guards).toBe(1);
    expect(okCerts[1]?.cross_block_findings).toBe(0);
    expect(verifyCertificateIntegrity(okCerts[1]!)).toBe(true);

    const badCerts = verifySpecProjectCertificates([
      { source: policyPage, filename: "policy.jiku" },
      { source: flowBad, filename: "flow.jiku" },
    ]);
    expect(badCerts[1]?.verdict).toBe("failed");
    expect(badCerts[1]?.checked_guards).toBe(1);
    expect(badCerts[1]?.cross_block_findings).toBe(1);
    expect(verifyCertificateIntegrity(badCerts[1]!)).toBe(true);

    // Multi-file CLI catches cross-page guard violation with exit code 1
    const dir = await mkdtemp(join(tmpdir(), "jiku-xpage-verify-"));
    try {
      const p1 = join(dir, "policy.jiku");
      const p2 = join(dir, "flow.jiku");
      await writeFile(p1, policyPage, "utf8");
      await writeFile(p2, flowBad, "utf8");
      const res = await captureCli(["verify", "--format", "json", p1, p2], dir);
      expect(res.code).toBe(1);
      const bundle = JSON.parse(res.stdout);
      expect(bundle.verdict).toBe("failed");
      expect(bundle.files[1].certificate.cross_block_findings).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("regressionCases synthesizes exact numeric interval boundary endpoints from changedRegions", async () => {
    const root = resolve(import.meta.dir, "..");
    const approved = await readFile(join(root, "examples/review/approved/shipping.md"), "utf8");
    const proposed = await readFile(join(root, "examples/review/proposed/shipping.md"), "utf8");
    const diff = diffSpecSources(
      [{ file: "shipping.md", source: approved }],
      [{ file: "shipping.md", source: proposed }],
    );
    const decisionTotals = regressionCases(diff)
      .filter((c) => c.kind === "decision")
      .map((c) => c.inputs.total);
    // 50..<60 yields exact lower bound 50, interior witness 55, and integer upper bound 59
    expect(decisionTotals).toContain("50");
    expect(decisionTotals).toContain("55");
    expect(decisionTotals).toContain("59");
  });

  test("renderSvgWasm and TS visual renderers highlight invariant-violating edges, cross-block guards, and subsumed decision rules", async () => {
    const { parseSpecJiku, formatSpecJikuSource } = await import("@jiku-lang/jiku/spec-blocks");
    const { formatJikuWasm } = await import("@jiku-lang/jiku/wasm");
    const { renderDecisionTableSvg, renderStateMachineSvg } = await import("@jiku-lang/jiku/visual");

    const source = `[spec SVG-V27] "Visual v2.7 Audit"
version = 1

[[decision_table #dead]] "Subsumed Table"
hit_policy = first
| "Tier" | "Amount" => "Decision" |
| --- | --- => --- |
| "pro" | "*" => "auto_approve" |
| "pro" | >= 100 => "manual_review" |

[[state_transitions #flow]] "Order Flow"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> reviewed : "approve" { decision_ref = &SVG-V27#dead, decision_outcome = "manual_review", allowed_roles = [reviewer] }
draft -> shipped : "fast_ship" { allowed_roles = [requester] }
reviewed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #p1] "Must review before ship"
precedence.target.axes.order = [shipped]
precedence.requires.axes.order = [reviewed]
`;

    // Format parity: Rust WASM preserves TS canonical output byte-for-byte
    const canonical = formatSpecJikuSource(source);
    expect(formatJikuWasm(canonical)).toMatchObject({ ok: true, formatted: canonical });

    // Rust WASM SVG checks
    const svgs = renderSvgWasm(source);
    const wasmSmSvg = svgs.find((s) => s.block_type === "state_transitions")?.svg ?? "";
    const wasmDtSvg = svgs.find((s) => s.block_id === "dead")?.svg ?? "";
    expect(wasmSmSvg).toContain('data-violation="true"');
    expect(wasmSmSvg).toContain("violation(s)");
    expect(wasmSmSvg).toContain("?manual_review");
    expect(wasmSmSvg).toContain("@reviewer");
    expect(wasmDtSvg).toContain('data-subsumed="true"');
    expect(wasmDtSvg).toContain("[subsumed]");
    // Dynamic column width in Rust SVG must expand beyond old fixed 150px for "manual_review [subsumed]"
    const outcomeRects = [...wasmDtSvg.matchAll(/<rect x="\d+" y="\d+" width="(\d+)" height="34"/g)].map((m) => Number(m[1]));
    expect(Math.max(...outcomeRects)).toBeGreaterThan(150);

    // TS visual renderer checks (used by Playground, Homepage, and HTML diffs)
    const doc = parseSpecJiku(source);
    const dtBlock = doc.blocks.find((b) => b.type === "decision_table")!;
    const smBlock = doc.blocks.find((b) => b.type === "state_transitions")!;
    const tsDtSvg = renderDecisionTableSvg(dtBlock);
    expect(tsDtSvg).toContain('data-subsumed="true"');
    expect(tsDtSvg).toContain("1 subsumed");
    expect(tsDtSvg).toContain("[subsumed]");
    expect(tsDtSvg).not.toContain("✓ verified");

    const tsSmSvg = renderStateMachineSvg(smBlock, { highlightIssues: true });
    expect(tsSmSvg).toContain('data-violation="true"');
    expect(tsSmSvg).toContain("1 violation");
    expect(tsSmSvg).toContain("INVARIANT");
    expect(tsSmSvg).toContain("?manual_review");
    expect(tsSmSvg).toContain("@reviewer");
  });
});

