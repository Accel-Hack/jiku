import approved from "../../examples/review/approved/shipping.md" with { type: "text" };
import proposed from "../../examples/review/proposed/shipping.md" with { type: "text" };
import order from "../../examples/order-spec.md" with { type: "text" };

import protectedOrder from "../../examples/review/approved/payment.md" with { type: "text" };
import proposal from "../../examples/review/proposed/payment.md" with { type: "text" };

// Keep the proposed payment transition while restoring both safeguards.
const repaired = protectedOrder.replace("order = [confirmed]", "order = [confirmed, shipped]");
export const repairs = [proposal, repaired.replace(" { requires.axes.payment = [captured] }", ""), repaired] as const;

const permissions = `[spec STORE] "Store"
version = 1

[[permission_matrix #orders]] "Orders"
[role #buyer] "Buyer"
[action] "View"
permissions.buyer = allow
`;
const payment = order.slice(order.indexOf("## Order Lifecycle"), order.indexOf("## Verification Cases"));
const api = `[spec STORE] "Store"
version = 1

[[api_operation #orders]] "Orders"
method = GET
path = "/orders"
[response "200"] "OK"
[response "404"] "Missing"
`;

export const examples = [
  { id: "shipping", file: "shipping.md", before: approved, after: proposed,
    ja: "送料", en: "Shipping" },
  { id: "guard", file: "payment.md", before: protectedOrder, after: proposal,
    ja: "AI 提案", en: "AI proposal", reason: "baseline_invariant_violated",
    title: { ja: "AI が禁止条件も消したら？", en: "What if AI deletes the safeguard too?" },
    result: { ja: "決済の確認と未払い出荷の禁止条件が削除されました。", en: "The proposal removes the payment check and the rule against unpaid shipments." } },
  { id: "permissions", file: "permissions.jiku", before: permissions, after: permissions.replace("allow", "deny"),
    ja: "権限", en: "Permissions", reason: "permission_revoked",
    title: { ja: "購入者の注文閲覧を禁止すると？", en: "Deny buyers access to their orders" },
    result: { ja: "購入者は自分の注文を閲覧できなくなります。", en: "Buyers lose access to their orders." } },
  { id: "payment", file: "payment.md", before: payment, after: payment.replace(" { requires.axes.payment = [captured] }", ""),
    ja: "決済", en: "Payment", reason: "invariant_violated",
    title: { ja: "出荷前の決済確認を外すと？", en: "Remove the payment check before shipping" },
    result: { ja: "注文確定の直後に出荷すると、未決済のまま商品が発送されます。", en: "Confirming and shipping in sequence lets an unpaid order leave the warehouse." } },
  { id: "api", file: "orders.jiku", before: api, after: api.replace('/orders', '/v2/orders'),
    ja: "API 破壊", en: "API", reason: "api_contract_removed",
    title: { ja: "注文一覧の取得先を移すと？", en: "Move the endpoint for listing orders" },
    result: { ja: "旧パスを使うクライアントは注文一覧を取得できなくなります。", en: "Clients using the previous path lose their route to the order list." } },
] as const;
