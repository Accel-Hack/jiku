import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const read = (name) => readFileSync(join(dir, name), "utf8");
const { diagnostics } = JSON.parse(read("lint.json"));
const { hasChanges, pages, review } = JSON.parse(read("json"));
if (typeof hasChanges !== "boolean" || !Array.isArray(pages) || !Array.isArray(diagnostics)) {
  throw new Error("Invalid Jiku review output");
}
const warnings = diagnostics.filter((d) => d.severity === "warning");
if (process.env.FAIL_BREAKING === "true" && !review) throw new Error("Upgrade Jiku to enable fail-on-breaking");
const incomplete = review ? review.findings.filter(f => f.impact === "incomplete") : pages.flatMap(({ behavior }) => behavior ? [
  ...behavior.decisionTables.filter((d) => !d.comparable),
  ...behavior.stateMachines.filter((s) => s.truncated),
] : []);
const approvals = review?.approvals;
if (process.env.FAIL_CONDITION === "true" && review?.policyVersion !== 1) {
  throw new Error("Upgrade the selected Jiku release to review permission conditions");
}
if ((process.env.FAIL_ESCALATION === "true" || process.env.FAIL_PROTECTION === "true") && !Array.isArray(approvals)) {
  throw new Error("Upgrade the selected Jiku release to enable approval checks");
}
const blocked = (process.env.FAIL_ESCALATION === "true" && approvals.some(r => ["permission_escalated", "permission_grant_added"].includes(r))) ||
  (process.env.FAIL_CONDITION === "true" && approvals.includes("permission_condition_changed")) ||
  (process.env.FAIL_PROTECTION === "true" && approvals.some(reason => reason.startsWith("invariant_"))) ||
  (process.env.FAIL_BREAKING === "true" && review?.impact === "breaking") ||
  (process.env.FAIL_WARNINGS === "true" && warnings.length > 0) ||
  (process.env.REQUIRE_COMPARABLE === "true" && incomplete.length > 0);
const ja = process.env.LOCALE === "ja";
const summary = [
  "### Jiku",
  `${ja ? "判定" : "Impact"} · ${review?.impact ?? "legacy report"}`,
  `${ja ? "警告" : "Warnings"}: ${warnings.length} · ${ja ? "未完了の比較" : "Incomplete comparisons"}: ${incomplete.length}`,
  ...(review ? [`${ja ? "未検査" : "Unchecked"} · ${review.unchecked.join(", ")}`, `${ja ? "要承認" : "Approval"} · ${approvals?.join(", ") || "—"}`] : []),
  ...warnings.map((w) => `- ${w.code} · ${w.message}`),
  ...incomplete.map((item) => `- #${item.blockId ?? item.file} · ${item.reason ?? "state_space_truncated"}`),
  "",
].join("\n");
const report = join(dir, "markdown");
if (!read("markdown").trim()) throw new Error("Missing Jiku report");
appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n" + read("markdown"));
appendFileSync(process.env.GITHUB_OUTPUT, `has_diff=${hasChanges}\nreport_path=${report}\nblocked=${blocked}\n`);
