import { blockedRules, validatePolicy } from "../../../src/tools/review-policy.mjs";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const read = (name) => readFileSync(join(dir, name), "utf8");
const { diagnostics } = JSON.parse(read("lint.json"));
const { hasChanges, pages, review } = JSON.parse(read("json"));
if (typeof hasChanges !== "boolean" || !Array.isArray(pages) || !Array.isArray(diagnostics)) {
  throw new Error("Invalid Jiku review output");
}
const warnings = diagnostics.filter((d) => d.severity === "warning");
const incomplete = review ? review.findings.filter(f => f.impact === "incomplete") : pages.flatMap(({ behavior }) => behavior ? [
  ...behavior.decisionTables.filter((d) => !d.comparable),
  ...behavior.stateMachines.filter((s) => s.truncated),
] : []);
const approvals = review?.approvals;
const base = existsSync(join(dir, "base.json")) ? JSON.parse(read("base.json")) : {};
const policy = base.reviewPolicy === undefined ? {} : validatePolicy(base.reviewPolicy);
// Explicit workflow gates can strengthen a checked-in policy, never weaken it.
const active = {
  ...policy,
  failOnBreaking: policy.failOnBreaking || process.env.FAIL_BREAKING === "true",
  failOnEscalation: policy.failOnEscalation || process.env.FAIL_ESCALATION === "true",
  failOnProtectionChange: policy.failOnProtectionChange || process.env.FAIL_PROTECTION === "true",
  failOnConditionChange: policy.failOnConditionChange || process.env.FAIL_CONDITION === "true",
};
const reasons = blockedRules(review, active);
if ((policy.requireComparable || process.env.REQUIRE_COMPARABLE === "true") && incomplete.length > 0
    && !reasons.includes("requireComparable")) reasons.push("requireComparable");
if (process.env.FAIL_WARNINGS === "true" && warnings.length) reasons.push("failOnWarnings");
let certificateVerdict = "";
const certificateLines = [];
if (existsSync(join(dir, "verify.json"))) {
  const rawVerify = JSON.parse(read("verify.json"));
  const certs = Array.isArray(rawVerify)
    ? rawVerify
    : Array.isArray(rawVerify?.certificates)
      ? rawVerify.certificates
      : rawVerify && typeof rawVerify === "object"
        ? [rawVerify]
        : [];
  if (certs.some((c) => c.verdict === "failed")) certificateVerdict = "failed";
  else if (certs.some((c) => c.verdict === "incomplete")) certificateVerdict = "incomplete";
  else if (certs.length > 0) certificateVerdict = "verified";
  if (certificateVerdict && certificateVerdict !== "verified") {
    reasons.push("verifyCertificate");
  }
  for (const c of certs) {
    const key = c.spec_key ?? c.file ?? "spec";
    const sha = typeof c.certificate_sha256 === "string" ? c.certificate_sha256.slice(0, 12) : "—";
    certificateLines.push(`- ${key} · ${String(c.verdict ?? "unknown").toUpperCase()} · \`sha256:${sha}\``);
  }
}
const blocked = reasons.length > 0;
const ja = process.env.LOCALE === "ja";
const summary = [
  "### Jiku",
  ...(blocked ? [`${ja ? "停止理由" : "Blocked by"} · ${reasons.join(", ")}`] : []),
  `${ja ? "判定" : "Impact"} · ${review?.impact ?? "legacy report"}`,
  `${ja ? "警告" : "Warnings"}: ${warnings.length} · ${ja ? "未完了の比較" : "Incomplete comparisons"}: ${incomplete.length}`,
  ...(certificateVerdict ? [`${ja ? "検証証明書" : "Certificate"} · ${certificateVerdict}`, ...certificateLines] : []),
  ...(review ? [`${ja ? "未検査" : "Unchecked"} · ${review.unchecked.join(", ")}`, `${ja ? "要承認" : "Approval"} · ${approvals?.join(", ") || "—"}`] : []),
  ...warnings.map((w) => `- ${w.code} · ${w.message}`),
  ...incomplete.map((item) => `- #${item.blockId ?? item.file} · ${item.reason ?? "state_space_truncated"}`),
  "",
].join("\n");
const report = join(dir, "markdown");
if (!read("markdown").trim()) throw new Error("Missing Jiku report");
appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n" + read("markdown"));
appendFileSync(
  process.env.GITHUB_OUTPUT,
  `has_diff=${hasChanges}\nreport_path=${report}\nblocked=${blocked}\ncertificate_verdict=${certificateVerdict}\n`,
);
