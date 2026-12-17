import { reviewReason, suggestedTestJa } from "../../src/tools/review-labels";
import { diffSpecSources } from "../../src/tools/source-diff";
import { examples, repairs } from "./change-examples";

export function mountComparison(root: HTMLElement, ja: boolean, requested: string | null,
  markdown: (source: string) => boolean): void {
  const single = document.createElement("div");
  single.append(...root.childNodes);
  const toolbar = document.createElement("div");
  toolbar.className = "review-modes";
  toolbar.innerHTML = `<button type="button" id="pg-single">${ja ? "仕様を編集" : "Edit one version"}</button>
    <button type="button" id="pg-compare">${ja ? "2つの仕様を比較" : "Compare two versions"}</button>`;
  const comparison = document.createElement("section");
  comparison.className = "comparison";
  const labels = { before: ja ? "変更前" : "Before", after: ja ? "変更後" : "After" };
  comparison.innerHTML = `<p>${ja
    ? "同じ仕様の .jiku または Markdown を貼り付けてください。入力はこの端末内で比較します。"
    : "Paste two versions of the same .jiku or Markdown specification. Inputs stay on this device."}</p>
    <div class="comparison-editors">
      <label>${labels.before}<textarea id="pg-before" spellcheck="false"></textarea></label>
      <label>${labels.after}<textarea id="pg-after" spellcheck="false"></textarea></label>
    </div>
    <div id="pg-verdict" role="status"></div>
    <p class="pg-muted">${ja ? "Markdown の説明文と実装コードは検証対象外です。" : "Markdown prose and implementation code are outside this check."}</p>
    <ol></ol>`;
  root.append(toolbar, single, comparison);
  const before = comparison.querySelector<HTMLTextAreaElement>("#pg-before")!;
  const after = comparison.querySelector<HTMLTextAreaElement>("#pg-after")!;
  const selected = examples.find(item => item.id === requested);
  const { before: approved, after: proposed } = selected ?? examples[0];
  before.value = approved;
  after.value = proposed;
  const repair = document.createElement("button");
  if (selected?.id === "guard") {
    repair.type = "button";
    repair.className = "repair-next";
    repair.id = "pg-repair";
    comparison.querySelector(".comparison-editors")!.after(repair);
    repair.addEventListener("click", () => {
      const index = repairs.findIndex(s => s === after.value);
      if (before.value !== approved || index < 0) return;
      after.value = repairs[(index + 1) % repairs.length]!;
      render();
    });
  }
  const verdict = comparison.querySelector<HTMLElement>("#pg-verdict")!;
  const list = comparison.querySelector("ol")!;
  const entry = (source: string) => ({ file: markdown(source) ? "review.md" : "review.jiku", source });
  const titles = ja
    ? { breaking: "破壊的変更", impact: "影響あり", incomplete: "検証未完了", unchanged: "変更なし" }
    : { breaking: "Breaking change", impact: "Impact", incomplete: "Incomplete", unchanged: "Unchanged" };
  function render() {
    list.replaceChildren();
    if (selected?.id === "guard") {
      const index = repairs.findIndex(s => s === after.value);
      // Only replace the exact demo text. Never overwrite the visitor's edits.
      repair.disabled = before.value !== approved || index < 0;
      repair.textContent = repair.disabled ? (ja ? "手動編集中" : "Custom edits")
        : (ja ? ["禁止条件を戻して再検査", "決済確認を戻して再検査", "元の提案で再試行"]
          : ["Restore the rule and recheck", "Restore the payment check and recheck", "Replay original proposal"])[index]!;
    }
    verdict.dataset.impact = "incomplete";
    try {
      if (!before.value.trim() || !after.value.trim()) {
        verdict.textContent = ja ? "変更前と変更後の両方を入力してください。" : "Enter both versions.";
        return;
      }
      const { review, pages } = diffSpecSources([entry(before.value)], [entry(after.value)]);
      if (pages.length === 2 && !review.findings.some(f => f.reason === "invalid_source")) {
        verdict.textContent = ja ? "spec_key が異なるため比較できません。" : "Cannot compare different spec_key values.";
        return;
      }
      verdict.dataset.impact = review.impact;
      verdict.textContent = titles[review.impact] + (review.impact === "breaking" && !review.complete
        ? " · " + titles.incomplete : "") + ` (${review.findings.length})`;
      for (const finding of review.findings.slice(0, 50)) {
        const item = document.createElement("li");
        const location = document.createElement("strong");
        location.textContent = [labels[finding.side] + (finding.line ? ":" + finding.line : ""),
          finding.blockId && "#" + finding.blockId, reviewReason(finding.reason, ja)].filter(Boolean).join(" · ");
        const example = document.createElement("code");
        example.textContent = finding.example;
        const test = document.createElement("span");
        test.textContent = ja ? "確認項目　" + suggestedTestJa(finding.reason) : "Check · " + finding.test;
        item.append(location, example, test);
        list.append(item);
      }
      if (review.findings.length > 50) verdict.textContent += ja ? "　先頭50件を表示" : " · Showing the first 50";
    } catch (error) {
      verdict.textContent = titles.incomplete + " · " + String(error);
    }
  }
  const edit = toolbar.querySelector("#pg-single")!;
  const compare = toolbar.querySelector("#pg-compare")!;
  function show(active: boolean) {
    single.hidden = active;
    comparison.hidden = !active;
    edit.setAttribute("aria-pressed", String(!active));
    compare.setAttribute("aria-pressed", String(active));
    if (active) render();
  }
  edit.addEventListener("click", () => show(false));
  compare.addEventListener("click", () => show(true));
  comparison.addEventListener("input", render);
  show(!!selected);
}
