import { evaluateDecisionTable } from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { diffSpecSources } from "../../src/tools/source-diff";
import { examples, repairs } from "./change-examples";
import { localePath, type Locale } from "./i18n";
import { escapeHtml } from "./markdown-html";

/** Compute the examples from both checked-in specifications at build time. */
function renderShippingReview(locale: Locale): string {
  const ja = locale === "ja";
  const tables = [examples[0].before, examples[0].after].map((source) => {
    const parsed = validateJikuInput(source, { filePath: "shipping.md" });
    const table = parsed.document?.blocks.find((b) => b.type === "decision_table");
    if (!parsed.valid || !table) throw new Error("Invalid shipping example");
    return table;
  });
  const prices = ["free", "pro"].map((tier) =>
    Array.from({ length: 31 }, (_, index) => tables.map((table) => {
      const result = evaluateDecisionTable(table, [tier, String(40 + index)]);
      const fee = result.outcomes[0]?.[0];
      if (!fee || result.warnings.length) throw new Error("Incomplete shipping example");
      return fee === "free" ? (ja ? "無料" : "Free") : fee;
    })),
  );
  const initial = prices[0]![15]!;
  return `<section class="shipping" data-shipping="${escapeHtml(JSON.stringify(prices))}" aria-labelledby="shipping-heading">
    <div class="shipping-file"><span>shipping.md</span><span>${ja ? "判定表の変更" : "Decision table change"}</span></div>
    <div class="shipping-body">
      <h2 id="shipping-heading">${ja ? "送料無料の条件を $50 から $60 へ" : "Raise the free shipping threshold from $50 to $60"}</h2>
      <div class="shipping-field"><label for="tier">${ja ? "会員区分" : "Membership"}</label>
        <select id="tier"><option>${ja ? "無料会員" : "Free member"}</option><option>${ja ? "有料会員" : "Pro member"}</option></select>
      </div>
      <div class="shipping-field"><label for="order-total">${ja ? "注文額" : "Order total"}</label><output for="order-total" id="total-label">$55</output></div>
      <input type="range" min="40" max="70" value="55" id="order-total" aria-valuetext="$55"/>
      <div class="shipping-range" aria-hidden="true"><span>$40</span><span>$50</span><span>$60</span><span>$70</span></div>
      <div class="shipping-outcome" aria-live="polite" aria-atomic="true">
        <div><small>${ja ? "承認済みの送料" : "Approved fee"}</small><strong id="old-fee">${escapeHtml(initial[0]!)}</strong></div>
        <span aria-hidden="true">→</span>
        <div><small>${ja ? "提案後の送料" : "Proposed fee"}</small><strong id="new-fee">${escapeHtml(initial[1]!)}</strong></div>
        <b id="fee-change">${ja ? "変更あり" : "Changed"}</b>
      </div>
      <a href="${localePath(locale, "/playground/")}?preset=shipping-review">${ja ? "判定表を編集して比較する" : "Edit and compare the rules"} →</a>
    </div>
  </section>`;
}

export function renderChangeExamples(locale: Locale): string {
  const ja = locale === "ja";
  const buttons = examples.map(({ id, ja: jp, en }) =>
    `<button type="button" data-demo="${id}" aria-controls="demo-${id}" aria-pressed="${id === "shipping"}">${ja ? jp : en}</button>`);
  const panels = examples.map((item) => {
    if (item.id === "shipping") return `<div id="demo-shipping" data-example>${renderShippingReview(locale)}</div>`;
    const { file, before, after, id } = item;
    const diff = (source: string) => diffSpecSources([{ file, source: before }], [{ file, source }]).review;
    const review = diff(after);
    const finding = review.findings.find(f => f.reason === item.reason);
    if (!finding || !review.complete || finding.impact !== "breaking" || diff(before).impact !== "unchanged") {
      throw new Error("Unexpected demo result for " + id);
    }
    if (id === "guard") {
      const stages = repairs.map(diff);
      if (!stages[1]?.findings.some(f => f.reason === "invariant_violated") ||
          !stages[2]?.complete || stages[2].impact !== "impact" || stages[2].approvals.length) {
        throw new Error("The repair example must keep the payment change and eliminate unpaid shipments");
      }
      const descriptions = ja
        ? [item.result.ja, "禁止条件を戻しても、出荷処理に決済確認がないため違反が残ります。", "決済確認を復元しました。決済処理の変更は残り、検査範囲で未払い出荷の経路はありません。"]
        : [item.result.en, "Restoring the rule exposes the violation. Shipping still skips the payment check.", "The payment change remains. The restored check prevents the unpaid shipment in this model."];
      const buttons = ja ? ["禁止条件を戻す", "決済確認を戻す", "もう一度試す"] : ["Restore the rule", "Restore the payment check", "Start again"];
      return `<section class="shipping" id="demo-guard" data-example hidden>
        <div class="shipping-file"><span>payment.md</span><span>#no_unpaid_ship</span></div>
        <div class="change-example repair-example">
          <h2>${item.title[locale]}</h2>
          <div aria-live="polite" aria-atomic="true">${stages.map((stage, i) => {
            const witness = stage.findings.find(f => f.trace)?.example;
            return `<div data-stage="${i}" data-impact="${stage.impact}"${i ? " hidden" : ""}>
              <b>${i + 1} / 3 · ${stage.impact === "breaking" ? (ja ? "破壊的変更" : "Breaking change") : (ja ? "再検査完了・影響あり" : "Rechecked · impact")}</b>
              <code>${escapeHtml(witness ?? "requires.axes.payment = [captured]")}</code>
              <p>${descriptions[i]}</p></div>`;
          }).join("")}</div>
          <button class="repair-next" type="button" data-steps="${escapeHtml(JSON.stringify(buttons))}">${buttons[0]}</button>
          <a href="${localePath(locale, "/playground/")}?compare=guard">${ja ? "変更箇所を編集して再検査する" : "Edit and recheck the proposal"} →</a>
        </div>
      </section>`;
    }
    return `<section class="shipping" id="demo-${id}" data-example hidden>
      <div class="shipping-file"><span>${file}:${finding.line}</span><span>#${escapeHtml(finding.blockId!)}</span></div>
      <div class="change-example">
        <h2>${item.title[locale]}</h2>
        <label><input type="checkbox" checked/> ${ja ? "提案を適用" : "Apply proposal"}</label>
        <div aria-live="polite" aria-atomic="true">
          <div data-applied><b>${ja ? "破壊的変更" : "Breaking change"}</b>
            <code>${escapeHtml(finding.example)}</code><p>${item.result[locale]}</p></div>
          <div data-original hidden>${ja ? "変更なし。承認済みの仕様と同じです。" : "Unchanged. Matches the approved version."}</div>
        </div>
        <a href="${localePath(locale, "/playground/")}?compare=${id}">${ja ? "変更前後を編集して比較する" : "Edit and compare both versions"} →</a>
      </div>
    </section>`;
  });
  return `<div class="change-examples">
    <div class="review-modes" role="group" aria-label="${ja ? "変更例" : "Change examples"}">${buttons.join("")}</div>
    ${panels.join("")}
  </div>`;
}
