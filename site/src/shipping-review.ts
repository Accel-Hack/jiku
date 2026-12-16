import { evaluateDecisionTable } from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import approved from "../../examples/review/approved/shipping.md" with { type: "text" };
import proposed from "../../examples/review/proposed/shipping.md" with { type: "text" };
import { localePath, type Locale } from "./i18n";
import { escapeHtml } from "./markdown-html";

/** Compute the examples from both checked-in specifications at build time. */
export function renderShippingReview(locale: Locale): string {
  const ja = locale === "ja";
  const tables = [approved, proposed].map((source) => {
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
