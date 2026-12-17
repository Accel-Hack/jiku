import { diffSpecSources } from "../../src/tools/source-diff";
import { escapeHtml } from "./markdown-html";
import { localePath, type Locale } from "./i18n";

/** Build every patch combination with the actual review engine. No remote PR is modified. */
export function renderPrReview(locale: Locale): string {
  const ja = locale === "ja";
  const file = "expenses.jiku";
  const role = ja ? "担当者" : "Reviewer";
  const renamed = ja ? "経費承認者" : "Expense approver";
  const condition = ja ? "申請者本人以外かつ申請中" : "Pending and not the applicant";
  const weak = ja ? "申請中" : "Pending";
  const lines = (name: string, level: string, rule: string) => [
    '[spec EXPENSE] "Expenses"', 'version = 1', '',
    '[[permission_matrix #approval]] "Expenses"',
    '[role #applicant] "Applicant"',
    `[role #reviewer] "${name}"`,
    '[action] "Approve"',
    `permissions.applicant = ${level}`,
    'permissions.reviewer = conditional',
    `condition = "${rule}"`,
  ];
  const approved = lines(role, "deny", condition);
  const entry = (rows: string[]) => [{ file, source: rows.join("\n") + "\n" }];
  const variants = [0, 1, 2, 3].map(mask => {
    const proposed = lines(renamed, mask & 1 ? "deny" : "allow", mask & 2 ? condition : weak);
    const report = diffSpecSources(entry(approved), entry(proposed)).review;
    const escalated = report.approvals.includes("permission_escalated");
    const edited = report.approvals.includes("permission_condition_changed");
    if (!report.complete || escalated !== !(mask & 1) || edited !== !(mask & 2)) {
      throw new Error("Unexpected expense policy review");
    }
    const patch = proposed.map((line, i) => line === approved[i] ? "" :
      `<del><span>−</span>${escapeHtml(approved[i]!)}</del><ins><span>+</span>${escapeHtml(line)}</ins>`).join("");
    const messages = [
      escalated && (ja ? "申請者が自分の経費を承認できてしまいます。" : "Applicants now have permission to approve their own expenses."),
      edited && (ja ? "「申請者本人以外」が条件文から消えました。文意は人が確認します。" : "The condition lost “not the applicant”. A reviewer must assess the wording."),
    ].filter(Boolean);
    return `<div data-pr-result="${mask}" ${mask ? "hidden" : ""}>
      <code class="pr-patch">${patch}</code>
      <div class="pr-check" data-ready="${!messages.length}">
        <strong>${messages.length
          ? (ja ? `要確認 ${messages.length} 件` : `${messages.length} to review`)
          : (ja ? "再検査完了・表示名のみ変更" : "Rechecked · Only the label changed")}</strong>
        ${messages.length ? `<ul>${messages.map(m => `<li>${m}</li>`).join("")}</ul>`
          : `<p>${ja ? "権限と条件文は承認済みの仕様と一致しました。表示名を採用するかは人が判断します。" : "Permissions and conditions match the approved rules. A human decides whether to accept the new label."}</p>`}
      </div>
    </div>`;
  });
  return `<section class="section pr-lab" id="pr-review">
    <div class="container pr-layout">
      <div class="section-head">
        <span class="section-eyebrow">Pull request · ${ja ? "レビュー体験" : "Practice review"}</span>
        <h2>${ja ? "表示名だけを変えるはずのPRで、権限まで変わったら？" : "A label change that grants new permissions"}</h2>
        <p class="section-lead">${ja ? "AIに「担当者」を「経費承認者」に変えるよう依頼しました。権限と条件文を元に戻して再検査しましょう。" : "The request was to rename Reviewer to Expense approver. Restore the approved access and conditions, then check the proposal again."}</p>
        <a class="pr-guide" href="${localePath(locale, "/docs/ci-integration/")}">${ja ? "自分のPRに導入する" : "Set up checks on your PRs"} →</a>
      </div>
      <div class="pr-window">
        <div class="shipping-file"><span>${file}</span><span>#approval</span></div>
        <div aria-live="polite" aria-atomic="true">${variants.join("")}</div>
        <fieldset>
          <legend>${ja ? "修正内容を選ぶ" : "Choose fixes"}</legend>
          <label><input type="checkbox" value="1">${ja ? "申請者による承認を禁止する" : "Restore applicant permissions"}</label>
          <label><input type="checkbox" value="2">${ja ? "本人を除外する条件文を戻す" : "Restore the self-approval restriction"}</label>
        </fieldset>
        <div class="pr-controls">
          <button class="btn primary" type="button" data-pr-run disabled>${ja ? "修正して再検査" : "Apply and recheck"}</button>
          <button class="btn" type="button" data-pr-reset>${ja ? "最初から試す" : "Reset example"}</button>
        </div>
      </div>
    </div>
  </section>`;
}
