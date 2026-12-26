import charts from "../../examples/charts.jiku" with { type: "text" };
import proposed from "../../examples/review/proposed/shipping.md" with { type: "text" };

export type PlaygroundPreset = {
  id: string;
  label: { ja: string; en: string };
  summary: { ja: string; en: string };
  source: { ja: string; en: string };
};

export const PLAYGROUND_PRESETS: readonly PlaygroundPreset[] = [
  {
    id: "shipping-review",
    label: { ja: "送料の変更をレビュー", en: "Review a shipping change" },
    summary: {
      ja: "無料会員の送料無料条件を 50 ドルから 60 ドルに変更。",
      en: "Raise the threshold for free members from $50 to $60.",
    },
    source: { ja: proposed, en: proposed },
  },
  {
    id: "charts",
    label: { ja: "表からグラフを描く", en: "Charts from a table" },
    summary: {
      ja: "料金表の数値を編集すると、棒・折れ線・円グラフに反映されます。",
      en: "Edit the delivery table to update the bar, line and pie charts.",
    },
    source: { ja: charts, en: charts },
  },
  {
    id: "lint-demo",
    label: { ja: "検証デモ（矛盾・デッドロック）", en: "Rule checks (Conflict & Deadlock)" },
    summary: {
      ja: "判定表のルール衝突（decision_table_conflict）と状態遷移のデッドロック（state_deadlock）を即座に検出。",
      en: "Detects decision-table rule conflicts and state-machine deadlocks in 0 tokens.",
    },
    source: {
      ja: `[spec LINT-DEMO] "注文・送料 検証デモ"
version = 1

[[decision_table #shipping]] "送料判定ルール（矛盾あり）"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "*" | "5000円未満" => "550円" |

[[state_transitions #lifecycle]] "注文ステータス（デッドロックあり）"
mode = single
initial = draft
terminal = [completed]

[transitions]
draft -> pending : "承認待ちへ"
draft -> completed : "即時確定"
`,
      en: `[spec LINT-DEMO-EN] "Order & Shipping Verification Demo"
version = 1

[[decision_table #shipping]] "Shipping Fee Rules (Conflict)"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= $50", "< $50"]
| "tier" | "total" => "shipping" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "*" | "< $50" => "$5" |

[[state_transitions #lifecycle]] "Order Lifecycle (Deadlock)"
mode = single
initial = draft
terminal = [completed]

[transitions]
draft -> pending : "hold"
draft -> completed : "complete"
`,
    },
  },
  {
    id: "invariants-domains",
    label: { ja: "不変条件・ドメイン網羅・API 検証", en: "Invariants, Domain Gaps & API Examples" },
    summary: {
      ja: "禁止状態違反・判定表の網羅漏れ・API 応答例の型不一致を同時検出。",
      en: "Detects invariant violations, decision-table coverage gaps, and invalid API examples.",
    },
    source: {
      ja: `[spec VERIFY-INV] "不変条件・網羅・API 検証デモ"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> shipped : "出荷"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定"

[invariant #no_unpaid_ship] "未決済のまま出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[decision_table #tier_discount]] "割引判定（網羅漏れあり）"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."クーポン" = ["あり", "なし"]
| "会員区分" | "クーポン" => "割引" |
| --- | --- => --- |
| "有料" | "あり" => "20%" |
| "無料" | "なし" => "0%" |

[[api_operation #create_order]] "注文作成 API（応答例エラー）"
method = POST
path = "/orders"

[response "200"] "成功"
content."application/json".schema = {
  type = "object",
  required = ["id", "amount"],
  properties = {
    id = { type = "string" },
    amount = { type = "integer" },
  },
}
content."application/json".example = {
  id = "ord-1",
  amount = "invalid-number",
}
`,
      en: `[spec VERIFY-INV-EN] "Invariants, Domain Gaps & API Example Demo"
version = 1

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #no_unpaid_ship] "Never ship unpaid orders"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[decision_table #tier_discount]] "Discount Rules (Gap)"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.coupon = ["yes", "no"]
| "tier" | "coupon" => "discount" |
| --- | --- => --- |
| "pro" | "yes" => "20%" |
| "free" | "no" => "0%" |

[[api_operation #create_order]] "Create Order API (Invalid Example)"
method = POST
path = "/orders"

[response "200"] "OK"
content."application/json".schema = {
  type = "object",
  required = ["id", "amount"],
  properties = {
    id = { type = "string" },
    amount = { type = "integer" },
  },
}
content."application/json".example = {
  id = "ord-1",
  amount = "not-an-integer",
}
`,
    },
  },
  {
    id: "api-and-db",
    label: { ja: "契約ブリッジ（OpenAPI 3.1 / SQL DDL）", en: "Contract Bridge (OpenAPI 3.1 & SQL DDL)" },
    summary: {
      ja: "api_operation と data_model から OpenAPI 3.1 YAML と SQL DDL を双方向生成。",
      en: "Generates OpenAPI 3.1 YAML and SQL DDL from api_operation and data_model blocks.",
    },
    source: {
      ja: `[spec CONTRACT-BRIDGE] "注文 API とデータモデル契約"
version = 1

[[api_operation #create_order]] "注文作成 API"
method = POST
path = "/orders"

[request_body] "注文リクエスト"
required = true
content."application/json".schema = {
  type = "object",
  required = ["customer_id", "total_yen"],
  properties = {
    customer_id = { type = "string", format = "uuid" },
    total_yen = { type = "integer", minimum = 0 },
  },
}

[response "201"] "作成成功"
content."application/json".schema = {
  type = "object",
  required = ["id", "status"],
  properties = {
    id = { type = "string", format = "uuid" },
    status = { type = "string", enum = ["draft"] },
  },
}

[[data_model #orders_db]] "注文テーブル定義"
mode = physical

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文 ID" |
| customer_id | uuid | false | "顧客 ID" |
| total_yen | integer | false | "合計金額" |
| status | "varchar(32)" | false | "注文状態" |
`,
      en: `[spec CONTRACT-BRIDGE-EN] "Order API & Data Model Contracts"
version = 1

[[api_operation #create_order]] "Create Order API"
method = POST
path = "/orders"

[request_body] "Order payload"
required = true
content."application/json".schema = {
  type = "object",
  required = ["customer_id", "total_cents"],
  properties = {
    customer_id = { type = "string", format = "uuid" },
    total_cents = { type = "integer", minimum = 0 },
  },
}

[response "201"] "Created"
content."application/json".schema = {
  type = "object",
  required = ["id", "status"],
  properties = {
    id = { type = "string", format = "uuid" },
    status = { type = "string", enum = ["draft"] },
  },
}

[[data_model #orders_db]] "Orders Table"
mode = physical

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| customer_id | uuid | false | "Customer ID" |
| total_cents | integer | false | "Order total in cents" |
| status | "varchar(32)" | false | "Order status" |
`,
    },
  },
  {
    id: "markdown-embed",
    label: { ja: "Markdown 埋め込み仕様（order-spec.md）", en: "Markdown-Embedded Spec (order-spec.md)" },
    summary: {
      ja: "通常の Markdown 文書内に ```jiku ブロックを混在させ、抽出・0-Token 検証・純 SVG 描画を実行。",
      en: "Embeds fenced ```jiku blocks directly inside Markdown prose for 0-token verification and live SVG rendering.",
    },
    source: {
      ja: `# 注文・送料仕様書（Markdown 埋め込み）

背景や業務意図は通常の Markdown で記述し、検証したいルールだけを \`\`\`jiku に書きます。

## 送料判定ポリシー

有料会員、または 5,000 円以上の注文は送料無料とします。

\`\`\`jiku
[[decision_table #shipping]] "送料判定ルール"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |
\`\`\`

## 注文・決済ライフサイクル

未決済のまま出荷できないことを不変条件で保証します。

\`\`\`jiku
[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定" { requires.axes.payment = [captured] }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済のまま出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
\`\`\`
`,
      en: `# Order & Shipping Specification (Markdown-Embedded)

Keep design context in normal Markdown and put verifiable logic in fenced \`\`\`jiku blocks.

## Shipping Policy

Pro members and Free members spending at least $50 receive free shipping.

\`\`\`jiku
[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= $50", "< $50"]
| "tier" | "total" => "shipping" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | ">= $50" => "free" |
| "free" | "< $50" => "$5" |
\`\`\`

## Order & Payment Lifecycle

An invariant forbids shipping an unpaid order.

\`\`\`jiku
[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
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

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
\`\`\`
`,
    },
  },
  {
    id: "formal-verification",
    label: {
      ja: "形式検証（時相不変条件・CEGIS・証明書）",
      en: "Formal Verification (Temporal Invariants, CEGIS & Cert)",
    },
    summary: {
      ja: "先行条件（precedence）・到達可能性（eventually）・不可逆性（irreversible）・包含ルール・CEGIS 修復ヒントと SHA-256 検証証明書を実演。",
      en: "Demonstrates precedence/eventually/irreversible invariants, subsumed-rule detection, verified CEGIS repair hints, and SHA-256 certificates.",
    },
    source: {
      ja: `[spec FORMAL-DEMO] "形式検証 & CEGIS 修復デモ"
version = 1

[[state_transitions #order_flow]] "注文・決済の時相モデル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped, cancelled]
draft -> confirmed : "確定"
confirmed -> shipped : "出荷"
draft -> cancelled : "取消"
confirmed -> cancelled : "取消"

[axis #payment] "決済"
initial = unpaid
terminal = [captured, voided]
unpaid -> captured : "売上確定"
unpaid -> voided : "決済取消"

[invariant #ship_after_capture] "出荷前に売上確定が必須（先行条件）"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[invariant #always_terminates] "すべての注文は終端へ到達可能（活性）"
eventually.from.axes.order = [draft, confirmed]
eventually.target.axes.order = [shipped, cancelled]

[invariant #shipped_irreversible] "出荷済みは未出荷へ戻らない（不可逆性）"
irreversible.when.axes.order = [shipped]
irreversible.forbid_after.axes.order = [draft, confirmed]

[[decision_table #approval]] "審査ルール（包含ルール検出）"
hit_policy = first
condition_domains."リスク" = ["low", "high"]
| "リスク" => "判定" |
| --- => --- |
| "*" => "auto_approve" |
| "high" => "manual_review" |
`,
      en: `[spec FORMAL-DEMO-EN] "Formal Verification & CEGIS Repair Demo"
version = 1

[[state_transitions #order_flow]] "Order & Payment Temporal Model"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped, cancelled]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"
draft -> cancelled : "cancel"
confirmed -> cancelled : "cancel"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured, voided]
unpaid -> captured : "capture"
unpaid -> voided : "void"

[invariant #ship_after_capture] "Payment capture must precede shipping"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[invariant #always_terminates] "Every order can still reach a terminal state"
eventually.from.axes.order = [draft, confirmed]
eventually.target.axes.order = [shipped, cancelled]

[invariant #shipped_irreversible] "Shipped orders never revert to draft or confirmed"
irreversible.when.axes.order = [shipped]
irreversible.forbid_after.axes.order = [draft, confirmed]

[[decision_table #approval]] "Approval Rules (Subsumed Rule Detection)"
hit_policy = first
condition_domains.risk = ["low", "high"]
| "risk" => "decision" |
| --- => --- |
| "*" => "auto_approve" |
| "high" => "manual_review" |
`,
    },
  },
];
