import type { Locale } from "./i18n";

export type HeroShowcaseTab = {
  id: string;
  filename: string;
  label: Record<Locale, string>;
  diffLabel?: Record<Locale, string>;
  source: Record<Locale, string>;
  /** Optional alternate source for interactive verification & behavioral diff toggle */
  altSource?: Record<Locale, string>;
  addedLines?: readonly number[];
};

export const HERO_SHOWCASE_TABS: readonly HeroShowcaseTab[] = [
  {
    id: "state",
    filename: "WF-001.jiku",
    label: { ja: "状態遷移・デッドロック検証", en: "State Machine & Deadlock Check" },
    diffLabel: {
      ja: "再提出ルールを適用（デッドロック解消）",
      en: "Apply resubmission rule (resolves deadlock)",
    },
    source: {
      ja: `[spec WF-001] "経費申請の状態遷移"
version = 1

[[state_transitions #states]] "業務上の状態"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "申請者が提出"
"申請中" -> "承認済み" : "担当者が承認" { guard = "割当担当者かつ本人以外" }
"申請中" -> "差し戻し" : "担当者が理由を付けて差し戻す"
"差し戻し" -> "申請中" : "申請者が修正して再提出"`,
      en: `[spec WF-001] "Expense Claim Lifecycle"
version = 1

[[state_transitions #states]] "Approval States"
mode = single
initial = "Draft"
terminal = ["Approved"]
"Draft" -> "Pending" : "Employee submits"
"Pending" -> "Approved" : "Approver approves" { guard = "Assigned & not applicant" }
"Pending" -> "Returned" : "Approver returns with reason"
"Returned" -> "Pending" : "Employee edits and resubmits"`,
    },
    altSource: {
      ja: `[spec WF-001] "経費申請の状態遷移"
version = 1

[[state_transitions #states]] "業務上の状態"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "申請者が提出"
"申請中" -> "承認済み" : "担当者が承認" { guard = "割当担当者かつ本人以外" }
"申請中" -> "差し戻し" : "担当者が理由を付けて差し戻す"`,
      en: `[spec WF-001] "Expense Claim Lifecycle"
version = 1

[[state_transitions #states]] "Approval States"
mode = single
initial = "Draft"
terminal = ["Approved"]
"Draft" -> "Pending" : "Employee submits"
"Pending" -> "Approved" : "Approver approves" { guard = "Assigned & not applicant" }
"Pending" -> "Returned" : "Approver returns with reason"`,
    },
    addedLines: [11],
  },
  {
    id: "invariant",
    filename: "ORDER-GUARD.jiku",
    label: { ja: "不変条件・反例再生", en: "Invariants & Counterexample" },
    diffLabel: {
      ja: "決済済みガードを適用（不変条件違反を解消）",
      en: "Require captured payment (fixes invariant violation)",
    },
    source: {
      ja: `[spec ORDER-GUARD] "注文 × 決済の安全性検証"
version = 1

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

[invariant #no_unpaid_ship] "未決済のまま出荷してはならない"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
      en: `[spec ORDER-GUARD] "Order × Payment Safety Check"
version = 1

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "Confirm order"
confirmed -> shipped : "Ship order" { requires.axes.payment = [captured] }

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "Capture payment" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
    },
    altSource: {
      ja: `[spec ORDER-GUARD] "注文 × 決済の安全性検証"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済のまま出荷してはならない"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
      en: `[spec ORDER-GUARD] "Order × Payment Safety Check"
version = 1

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "Confirm order"
confirmed -> shipped : "Ship order"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "Capture payment" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
    },
    addedLines: [11],
  },
  {
    id: "decision",
    filename: "RULE-001.jiku",
    label: { ja: "判定表・衝突検査", en: "Decision Table & Conflicts" },
    source: {
      ja: `[spec RULE-001] "経費承認の業務ルール"
version = 1

[[decision_table #approval]] "誰が承認できるか"
hit_policy = unique
| "操作者" | "申請状態" | "表示した版" => |
| --- | --- | --- => --- |
| "申請者本人または割当外" | "*" | "*" => "403。更新しない" |
| "割当担当者かつ別人" | "申請中以外" | "*" => "409。更新しない" |
| "割当担当者かつ別人" | "申請中" | "古い" => "409。更新しない" |
| "割当担当者かつ別人" | "申請中" | "一致" => "承認確定・版を +1" |`,
      en: `[spec RULE-001] "Expense Approval Rules"
version = 1

[[decision_table #approval]] "Who can approve a claim?"
hit_policy = unique
| "Actor" | "Claim Status" | "Version" => |
| --- | --- | --- => --- |
| "Applicant or Unassigned" | "*" | "*" => "403 Forbidden" |
| "Assigned Approver" | "Not Pending" | "*" => "409 Conflict" |
| "Assigned Approver" | "Pending" | "Stale" => "409 Conflict" |
| "Assigned Approver" | "Pending" | "Match" => "Approve & version + 1" |`,
    },
  },
  {
    id: "layout",
    filename: "UI-LAYOUT.jiku",
    label: { ja: "画面レイアウト", en: "Screen Layout" },
    source: {
      ja: `[spec UI-LAYOUT] "経費申請フォーム"
version = 1

[[field_definitions #fields]] "入力項目"
[field #expense_date] "利用日" { type = "date", required = true }
[field #amount] "金額" { type = "integer", required = true, example = "2,400 円" }
[field #reason] "申請理由" { type = "textarea", required = true }
[field #submit] "承認申請する" { type = "button", required = true }

[[screen_layout #form_wire]] "画面ワイヤーフレーム"
fields = fields
display.numbering = flat
areas = ["form form summary", "actions actions actions"]
[region #form] "申請内容" { kind = form, cols = 2 }
items = [expense_date, amount, { field = reason, span = 2 }]
[region #summary] "確認" { kind = summary }
items = [amount]
[region #actions] "操作" { kind = actions, align = end }
items = [submit]`,
      en: `[spec UI-LAYOUT] "Expense Claim Form"
version = 1

[[field_definitions #fields]] "Form Fields"
[field #expense_date] "Date" { type = "date", required = true }
[field #amount] "Amount" { type = "integer", required = true, example = "$24.00" }
[field #reason] "Business Reason" { type = "textarea", required = true }
[field #submit] "Submit Claim" { type = "button", required = true }

[[screen_layout #form_wire]] "Structured Wireframe"
fields = fields
display.numbering = flat
areas = ["form form summary", "actions actions actions"]
[region #form] "Claim Details" { kind = form, cols = 2 }
items = [expense_date, amount, { field = reason, span = 2 }]
[region #summary] "Summary" { kind = summary }
items = [amount]
[region #actions] "Actions" { kind = actions, align = end }
items = [submit]`,
    },
  },
  {
    id: "er",
    filename: "DB-001.jiku",
    label: { ja: "物理 ER 図", en: "Physical ER" },
    source: {
      ja: `[spec DB-001] "注文・決済スキーマ"
version = 1

[[data_model #orders_er]] "注文テーブル構造"
mode = physical

[table #orders]
description = "注文ヘッダ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文 ID" |
| status | "varchar(32)" | false | "注文状態" |
| total_yen | integer | false | "合計金額" |

[table #payments]
description = "決済履歴"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "決済 ID" |
| order_id | uuid | false | "注文 ID" |
| captured_at | timestamptz | true | "売上確定日時" |
[fk] { columns = [order_id], table = orders, references = [id], on_delete = "RESTRICT" }`,
      en: `[spec DB-001] "Orders & Payments Schema"
version = 1

[[data_model #orders_er]] "Physical ER Model"
mode = physical

[table #orders]
description = "Order header"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| status | "varchar(32)" | false | "Order status" |
| total_cents | integer | false | "Total amount" |

[table #payments]
description = "Payment attempts"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Payment ID" |
| order_id | uuid | false | "Parent order ID" |
| captured_at | timestamptz | true | "Capture timestamp" |
[fk] { columns = [order_id], table = orders, references = [id], on_delete = "RESTRICT" }`,
    },
  },
  {
    id: "embedded",
    filename: "SENSOR-01.jiku",
    label: { ja: "組み込み図", en: "Embedded" },
    source: {
      ja: `[spec SENSOR-01] "温度センサーの制御レジスタ"
version = 1

[[embedded_diagram #reset_timing]] "電源投入と初回通信"
mode = timing
unit = us
step = 10
[signal] "POWER_GOOD" { wave = "01......" }
[signal] "RESET_N" { wave = "0..1...." }
[signal] "I2C_START" { wave = "0.....10" }
[interval] "リセット後待機" { from = { signal = "RESET_N", at = 3 }, to = { signal = "I2C_START", at = 6 }, min = 30, max = 50 }

[[embedded_diagram #ctrl_reg]] "計測制御レジスタ CTRL"
mode = bits
kind = register
width = 8
[field] "予約" { msb = 7, lsb = 3, access = reserved, reset = "0x00" }
[field] "MODE" { msb = 2, lsb = 1, access = RW, reset = "0x0", description = "01 = 周期計測" }
[field] "EN" { msb = 0, lsb = 0, access = RW, reset = "0x0", description = "1 で有効化" }`,
      en: `[spec SENSOR-01] "Temperature Sensor Register"
version = 1

[[embedded_diagram #reset_timing]] "Power-On & First I2C Start"
mode = timing
unit = us
step = 10
[signal] "POWER_GOOD" { wave = "01......" }
[signal] "RESET_N" { wave = "0..1...." }
[signal] "I2C_START" { wave = "0.....10" }
[interval] "Post-reset hold" { from = { signal = "RESET_N", at = 3 }, to = { signal = "I2C_START", at = 6 }, min = 30, max = 50 }

[[embedded_diagram #ctrl_reg]] "Control Register CTRL"
mode = bits
kind = register
width = 8
[field] "RESERVED" { msb = 7, lsb = 3, access = reserved, reset = "0x00" }
[field] "MODE" { msb = 2, lsb = 1, access = RW, reset = "0x0", description = "01 = periodic" }
[field] "EN" { msb = 0, lsb = 0, access = RW, reset = "0x0", description = "Write 1 to enable" }`,
    },
  },
];

export type PlaygroundPreset = {
  id: string;
  label: Record<Locale, string>;
  source: Record<Locale, string>;
};

export const PLAYGROUND_PRESETS: readonly PlaygroundPreset[] = [
  {
    id: "expense-workflow",
    label: {
      ja: "経費申請ワークフロー（状態遷移＋判定表＋未決）",
      en: "Expense Approval (States + Decision Table + TBD)",
    },
    source: {
      ja: `[spec EXPENSE-01] "経費申請と承認の仕様"
version = 1
doc_status = draft
description = "文章・状態遷移・判定表・未決事項を 1 つの .jiku ファイルで記述した例です。"

[[markdown #overview]] "概要"
body = """markdown
申請者が経費を提出し、割当担当者が承認または差し戻しを行います。
差し戻された申請は内容を修正して再提出できます。承認ルールは [承認判定表](spec://EXPENSE-01#approval) を参照してください。
"""

[[state_transitions #states]] "申請ステータス遷移"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "申請者が提出"
"申請中" -> "承認済み" : "担当者が承認" { guard = "割当担当者かつ本人以外", ref = &EXPENSE-01#approval }
"申請中" -> "差し戻し" : "担当者が理由を付けて差し戻す"
"差し戻し" -> "申請中" : "申請者が修正して再提出"

[[decision_table #approval]] "誰が承認できるか"
| "操作者" | "申請状態" | "表示した版" => |
| --- | --- | --- => --- |
| "申請者本人または割当外" | "*" | "*" => "403。更新しない" |
| "割当担当者かつ別人" | "申請中以外" | "*" => "409。更新しない" |
| "割当担当者かつ別人" | "申請中" | "古い" => "409。更新しない" |
| "割当担当者かつ別人" | "申請中" | "一致" => "承認を確定し、版を1増やす" |

[[open_questions #questions]] "未決事項"

[question] "差し戻し後の再提出期限を何日にするか？"
status = open
owner = "経理チーム"
interim = ? "月末締めとの兼ね合いを確認中"`,
      en: `[spec EXPENSE-01] "Expense Claim & Approval Specification"
version = 1
doc_status = draft
description = "Prose, state transitions, a decision table, and open questions in a single .jiku file."

[[markdown #overview]] "Overview"
body = """markdown
Employees submit expense claims for review by an assigned approver.
Returned claims can be edited and resubmitted. See [Who can approve](spec://EXPENSE-01#approval) for exact authorization rules.
"""

[[state_transitions #states]] "Claim Lifecycle"
mode = single
initial = "Draft"
terminal = ["Approved"]
"Draft" -> "Pending" : "Employee submits"
"Pending" -> "Approved" : "Approver approves" { guard = "Assigned & not applicant", ref = &EXPENSE-01#approval }
"Pending" -> "Returned" : "Approver returns with comment"
"Returned" -> "Pending" : "Employee edits and resubmits"

[[decision_table #approval]] "Who can approve a claim?"
| "Actor" | "Claim Status" | "Version" => |
| --- | --- | --- => --- |
| "Applicant or Unassigned" | "*" | "*" => "403 Forbidden" |
| "Assigned Approver" | "Not Pending" | "*" => "409 Conflict" |
| "Assigned Approver" | "Pending" | "Stale" => "409 Conflict" |
| "Assigned Approver" | "Pending" | "Match" => "Approve & increment version" |

[[open_questions #questions]] "Open Questions"

[question] "What is the resubmission deadline for returned claims?"
status = open
owner = "Finance Ops"
interim = ? "Confirming cutoff window with accounting"`,
    },
  },
  {
    id: "hello",
    label: { ja: "Hello Jiku（導入フローチャート）", en: "Hello Jiku (Flowchart)" },
    source: {
      ja: `[spec HELLO] "Jiku、導入してる？"
version = 1

[[diagram #adoption]] "Jiku 導入フロー"
source = """mermaid
flowchart TD
  ask{"Jiku、導入してる？"}
  ask -->|してる| great["最高。"]
  ask -->|まだ| install["導入してください。"]
  install -->|導入した| great
"""`,
      en: `[spec HELLO-EN] "Using Jiku?"
version = 1

[[diagram #adoption]] "Getting started with Jiku"
source = """mermaid
flowchart TD
  ask{"Using Jiku?"}
  ask -->|Yes| great["Great!"]
  ask -->|Not yet| install["Try Jiku."]
  install -->|Installed| great
"""`,
    },
  },
  {
    id: "multi-axis-state",
    label: {
      ja: "多軸状態遷移シミュレーター（注文 × 決済）",
      en: "Multi-Axis State Machine (Order × Payment)",
    },
    source: {
      ja: `[spec ORDER-01] "注文と決済の多軸状態遷移"
version = 1
doc_status = active

[[state_transitions #order_states]] "注文 × 決済ライフサイクル"
display.view = simulator
mode = multi

[flag #fraud_checked] "不正検知済み"
default = false
set_when = "与信スコア審査を通過したとき"
clear_when = "注文内容が変更されたとき"

[axis #order] "注文ステータス"
initial = draft
terminal = [completed, cancelled]
* -> draft : "注文作成" { guard = "カートに1件以上の商品がある" }
draft -> confirmed : "注文確定" { requires.flags.fraud_checked = true }
confirmed -> completed : "配送完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル" { guard = "出荷指示前である" }

[state #draft] "下書き注文"
[state #confirmed] "在庫引当・与信完了"
[state #completed] "配送完了"
[state #cancelled] "キャンセル済み"

[axis #payment] "決済ステータス"
initial = unauthorized
terminal = [refunded, voided]
unauthorized -> authorized : "与信確保"
authorized -> captured : "売上確定" { requires.axes.order = [confirmed] }
authorized -> voided : "与信取消" { requires.axes.order = [cancelled] }
captured -> refunded : "返金処理"

[state #unauthorized] "与信未取得"
[state #authorized] "与信確保済み"
[state #captured] "売上確定済み"
[state #refunded] "返金済み"
[state #voided] "与信取消済み"`,
      en: `[spec ORDER-01] "Multi-Axis Order & Payment States"
version = 1
doc_status = active

[[state_transitions #order_states]] "Order × Payment Lifecycle"
display.view = simulator
mode = multi

[flag #fraud_checked] "Fraud Checked"
default = false
set_when = "Risk score check succeeds"
clear_when = "Cart items change"

[axis #order] "Order Status"
initial = draft
terminal = [completed, cancelled]
* -> draft : "Create order" { guard = "Cart has at least 1 item" }
draft -> confirmed : "Confirm order" { requires.flags.fraud_checked = true }
confirmed -> completed : "Deliver order" { requires.axes.payment = [captured] }
confirmed -> cancelled : "Cancel order" { guard = "Before shipment" }

[state #draft] "Draft order"
[state #confirmed] "Inventory reserved"
[state #completed] "Delivered"
[state #cancelled] "Cancelled"

[axis #payment] "Payment Status"
initial = unauthorized
terminal = [refunded, voided]
unauthorized -> authorized : "Authorize card"
authorized -> captured : "Capture funds" { requires.axes.order = [confirmed] }
authorized -> voided : "Void auth" { requires.axes.order = [cancelled] }
captured -> refunded : "Refund customer"

[state #unauthorized] "Not authorized"
[state #authorized] "Funds held"
[state #captured] "Settled"
[state #refunded] "Refunded"
[state #voided] "Voided"`,
    },
  },
  {
    id: "screen-layout",
    label: {
      ja: "画面レイアウト＋項目自動採番（2 ペイン連動）",
      en: "Screen Layout + Auto Field Numbering (Split View)",
    },
    source: {
      ja: `[spec UI-01] "経費申請フォーム仕様"
version = 1

[[field_definitions #fields]] "フォーム項目定義"
[field #expense_date] "利用日" { type = "date", required = true, example = "2026-12-14", constraint = "当日以前" }
[field #category] "費目区分" { type = "select", required = true, example = "交通費", constraint = "交通費 / 宿泊費 / 会議費" }
[field #amount] "金額" { type = "integer", required = true, example = "2,400 円", constraint = "1〜1,000,000 円" }
[field #reason] "申請理由" { type = "textarea", required = true, constraint = "500文字以内" }
[field #submit] "承認申請する" { type = "button", required = true, action = "入力検証後に送信" }

[[screen_layout #wireframe]] "画面ワイヤーフレーム"
fields = fields
display.numbering = flat
areas = ["form form summary", "actions actions actions"]

[region #form] "申請内容" { kind = form, cols = 2 }
items = [expense_date, category, amount, { field = reason, span = 2 }]

[region #summary] "確認サマリー" { kind = summary }
items = [amount]

[region #actions] "操作" { kind = actions, align = end }
items = [submit]

[[split_view #side_by_side]] "ワイヤーフレームと項目定義の連動確認"
display.ratio = wide_left
display.link_by = field_id
left = wireframe
right = fields`,
      en: `[spec UI-01] "Expense Claim Screen Spec"
version = 1

[[field_definitions #fields]] "Field Definitions"
[field #expense_date] "Expense Date" { type = "date", required = true, example = "2026-12-14", constraint = "Today or earlier" }
[field #category] "Category" { type = "select", required = true, example = "Travel", constraint = "Travel / Lodging / Meals" }
[field #amount] "Amount" { type = "integer", required = true, example = "$24.00", constraint = "$1 – $10,000" }
[field #reason] "Business Reason" { type = "textarea", required = true, constraint = "Max 500 chars" }
[field #submit] "Submit Claim" { type = "button", required = true, action = "Validate and submit" }

[[screen_layout #wireframe]] "Screen Wireframe"
fields = fields
display.numbering = flat
areas = ["form form summary", "actions actions actions"]

[region #form] "Claim Details" { kind = form, cols = 2 }
items = [expense_date, category, amount, { field = reason, span = 2 }]

[region #summary] "Summary" { kind = summary }
items = [amount]

[region #actions] "Actions" { kind = actions, align = end }
items = [submit]

[[split_view #side_by_side]] "Linked Wireframe & Field Table"
display.ratio = wide_left
display.link_by = field_id
left = wireframe
right = fields`,
    },
  },
  {
    id: "data-model",
    label: {
      ja: "物理 ER 図（SQL DDL・TypeScript 型生成）",
      en: "Physical ER Model (SQL DDL & TypeScript Export)",
    },
    source: {
      ja: `[spec DB-01] "注文・決済データベース仕様"
version = 1

[[data_model #orders_er]] "基幹テーブル ER 図"
mode = physical

[table #customers]
description = "会員マスタ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "会員 ID" |
| email | "varchar(255)" | false | "メールアドレス" |
[index #uq_customers_email] { columns = [email], unique = true }

[table #orders]
description = "注文ヘッダ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文 ID" |
| customer_id | uuid | false | "会員 ID" |
| status | "varchar(32)" | false | "注文ステータス" |
| total_yen | integer | false | "合計金額（税込）" |
| created_at | timestamptz | false | "作成日時" |
[fk] { columns = [customer_id], table = customers, references = [id], on_delete = "RESTRICT" }`,
      en: `[spec DB-01] "Orders Database Schema"
version = 1

[[data_model #orders_er]] "Physical ER Diagram"
mode = physical

[table #customers]
description = "Customer accounts"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Customer ID" |
| email | "varchar(255)" | false | "Email address" |
[index #uq_customers_email] { columns = [email], unique = true }

[table #orders]
description = "Order header"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| customer_id | uuid | false | "Customer ID" |
| status | "varchar(32)" | false | "Order status" |
| total_cents | integer | false | "Order total (cents)" |
| created_at | timestamptz | false | "Created timestamp" |
[fk] { columns = [customer_id], table = customers, references = [id], on_delete = "RESTRICT" }`,
    },
  },
  {
    id: "embedded",
    label: {
      ja: "組み込み設計図（タイミング・ビット・メモリ）",
      en: "Embedded Diagrams (Timing, Bitfields & Memory)",
    },
    source: {
      ja: `[spec SENSOR-01] "温度センサーノード設計"
version = 1

[[embedded_diagram #reset_timing]] "電源投入と初回 I2C 通信"
mode = timing
unit = us
step = 10
[signal] "POWER_GOOD" { wave = "01......" }
[signal] "RESET_N" { wave = "0..1...." }
[signal] "I2C_START" { wave = "0.....10" }
[interval] "リセット解除後待機" { from = { signal = "RESET_N", at = 3 }, to = { signal = "I2C_START", at = 6 }, min = 30, max = 50 }

[[embedded_diagram #ctrl]] "制御レジスタ CTRL"
mode = bits
kind = register
width = 8
[field] "予約" { msb = 7, lsb = 3, access = reserved, reset = "0x00" }
[field] "MODE" { msb = 2, lsb = 1, access = RW, reset = "0x0", description = "01 = 周期計測" }
[field] "EN" { msb = 0, lsb = 0, access = RW, reset = "0x0", description = "1 で有効化" }

[[embedded_diagram #flash]] "内蔵 Flash メモリマップ"
mode = memory
base_address = "0x08000000"
size = 262144
[region] "ブートローダー" { start = "0x08000000", size = 32768, update = preserve }
[region] "アプリケーション" { start = "0x08008000", size = 221184, update = replace }
[region] "校正値" { start = "0x0803E000", size = 8192, update = preserve }`,
      en: `[spec SENSOR-01] "Temperature Sensor Firmware"
version = 1

[[embedded_diagram #reset_timing]] "Power-On & First I2C Start"
mode = timing
unit = us
step = 10
[signal] "POWER_GOOD" { wave = "01......" }
[signal] "RESET_N" { wave = "0..1...." }
[signal] "I2C_START" { wave = "0.....10" }
[interval] "Post-reset hold" { from = { signal = "RESET_N", at = 3 }, to = { signal = "I2C_START", at = 6 }, min = 30, max = 50 }

[[embedded_diagram #ctrl]] "Control Register CTRL"
mode = bits
kind = register
width = 8
[field] "RESERVED" { msb = 7, lsb = 3, access = reserved, reset = "0x00" }
[field] "MODE" { msb = 2, lsb = 1, access = RW, reset = "0x0", description = "01 = periodic" }
[field] "EN" { msb = 0, lsb = 0, access = RW, reset = "0x0", description = "Write 1 to enable" }

[[embedded_diagram #flash]] "Internal Flash Memory Map"
mode = memory
base_address = "0x08000000"
size = 262144
[region] "Bootloader" { start = "0x08000000", size = 32768, update = preserve }
[region] "Application" { start = "0x08008000", size = 221184, update = replace }
[region] "Calibration" { start = "0x0803E000", size = 8192, update = preserve }`,
    },
  },
  {
    id: "lint-demo",
    label: {
      ja: "ロジック Lint デモ（矛盾・デッドロック）",
      en: "Logic Lint Demo (Conflict & Deadlock)",
    },
    source: {
      ja: `[spec LINT-DEMO] "設計品質 Lint の検出デモ"
version = 1
description = "「診断・Lint」タブを開くと、判定表の矛盾や状態遷移のデッドロックを自動検出しているのが確認できます。"

[[decision_table #conflict_example]] "割引率ルール（意図的な矛盾あり）"
hit_policy = unique
| "会員ランク" | "購入額" => |
| --- | --- => --- |
| "ゴールド" | "*" => "10% 割引" |
| "*" | "10,000円以上" => "20% 割引" |

[[state_transitions #deadlock_example]] "保留状態からの抜け道がない遷移"
mode = single
initial = "受付"
terminal = ["完了"]
"受付" -> "確認中" : "審査開始"
"確認中" -> "完了" : "承認"
"確認中" -> "保留" : "追加資料を要求"`,
      en: `[spec LINT-DEMO] "Declarative Logic Lint Demo"
version = 1
description = "Switch to the Diagnostics & Lint tab to see Jiku catch decision-table conflicts and state-machine deadlocks automatically."

[[decision_table #conflict_example]] "Discount Rules (Intentional Conflict)"
hit_policy = unique
| "Tier" | "Cart Total" => |
| --- | --- => --- |
| "Gold" | "*" => "10% off" |
| "*" | ">= $100" => "20% off" |

[[state_transitions #deadlock_example]] "State Machine with Deadlock"
mode = single
initial = "Open"
terminal = ["Closed"]
"Open" -> "InReview" : "Start review"
"InReview" -> "Closed" : "Approve"
"InReview" -> "OnHold" : "Request info"`,
    },
  },
  {
    id: "invariants-domains",
    label: {
      ja: "不変条件・閉ドメイン・API Schema 検査デモ",
      en: "Invariants, Closed Domains & API Schema Lint",
    },
    source: {
      ja: `[spec LOGIC-GUARD] "不変条件・閉ドメイン・API Schema 検証デモ"
version = 1
description = "「診断・Lint」タブで [invariant #id] 違反、condition_domains の網羅漏れ、API example の JSON Schema 不整合を同時検出します。"

[[state_transitions #order_safety]] "注文 × 決済の安全性不変条件"
mode = multi

[axis #order] "注文ステータス"
initial = draft
terminal = [completed]
draft -> completed : "注文完了"

[axis #payment] "決済ステータス"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済確定"

[invariant #no_unpaid_complete] "未決済のまま注文完了してはならない"
forbid.axes.order = [completed]
forbid.axes.payment = [unpaid]

[[decision_table #shipping_rules]] "会員プラン別送料（閉ドメイン＋多値セル）"
hit_policy = unique
condition_domains."プラン" = ["free", "pro", "enterprise"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "プラン" | "注文金額" => "送料" |
| --- | --- => --- |
| ["pro", "enterprise"] | "*" => "無料" |
| "free" | "5000円以上" => "無料" |

[[api_operation #create_order]] "注文作成 API（example 違反あり）"
method = POST
path = "/v1/orders"

[request_body] "注文リクエスト"
required = true
content."application/json".schema = { type = "object", required = ["amount", "currency"], properties = { amount = { type = "integer", minimum = 1 }, currency = { type = "string", enum = ["JPY", "USD"] } } }
content."application/json".example = { amount = 0, currency = "EUR" }

[response "201"] "作成成功"
content."application/json".schema = { type = "object", required = ["order_id"], properties = { order_id = { type = "string" } } }
content."application/json".example = { order_id = "ord_01" }`,
      en: `[spec LOGIC-GUARD] "Invariants, Closed Domains & API Schema Lint"
version = 1
description = "Open Diagnostics & Lint to see Jiku catch [invariant #id] violations, missing condition_domains cells, and JSON Schema example mismatches together."

[[state_transitions #order_safety]] "Order × Payment Safety Invariant"
mode = multi

[axis #order] "Order Status"
initial = draft
terminal = [completed]
draft -> completed : "Complete order"

[axis #payment] "Payment Status"
initial = unpaid
terminal = [paid]
unpaid -> paid : "Capture payment"

[invariant #no_unpaid_complete] "An order must never complete while unpaid"
forbid.axes.order = [completed]
forbid.axes.payment = [unpaid]

[[decision_table #shipping_rules]] "Plan Shipping Rules (Closed Domains + Multi-Value Cells)"
hit_policy = unique
condition_domains."Plan" = ["starter", "pro", "enterprise"]
condition_domains."Order Total" = [">= $50", "< $50"]
| "Plan" | "Order Total" => "Shipping" |
| --- | --- => --- |
| ["pro", "enterprise"] | "*" => "Free" |
| "starter" | ">= $50" => "Free" |

[[api_operation #create_order]] "Create Order API (Schema Mismatch)"
method = POST
path = "/v1/orders"

[request_body] "Order request payload"
required = true
content."application/json".schema = { type = "object", required = ["amount", "currency"], properties = { amount = { type = "integer", minimum = 1 }, currency = { type = "string", enum = ["USD", "JPY"] } } }
content."application/json".example = { amount = 0, currency = "EUR" }

[response "201"] "Created"
content."application/json".schema = { type = "object", required = ["order_id"], properties = { order_id = { type = "string" } } }
content."application/json".example = { order_id = "ord_01" }`,
    },
  },
  {
    id: "api-and-db",
    label: {
      ja: "API 仕様＋物理 DB（OpenAPI 3.1 / SQL DDL 出力）",
      en: "API & Physical DB (OpenAPI 3.1 / SQL DDL Export)",
    },
    source: {
      ja: `[spec ORDERS-BRIDGE] "注文 API と物理 DB スキーマ"
version = 1
doc_status = active
description = "「OpenAPI / SQL」タブで OpenAPI 3.1.0（YAML / JSON）と SQL DDL（PostgreSQL / MySQL / SQLite）のリアルタイム出力を確認できます。"

[[api_operation #create_order]] "注文を作成する"
method = POST
path = "/v1/orders"
authentication = "Bearer JWT"
description = "新しい注文を作成し、冪等性キーで重複実行を防止する。"

[param "Idempotency-Key"] { in = header, type = "string", required = true, description = "冪等性キー" }

[request_body] "注文作成リクエスト"
required = true
content."application/json".schema = { type = "object", required = ["customer_id", "total_yen"], properties = { customer_id = { type = "string", format = "uuid" }, total_yen = { type = "integer", minimum = 1 } } }
content."application/json".example = { customer_id = "550e8400-e29b-41d4-a716-446655440000", total_yen = 12800 }

[response "201"] "注文作成完了"
content."application/json".schema = { type = "object", required = ["order_id", "status"], properties = { order_id = { type = "string" }, status = { type = "string", enum = ["draft", "confirmed"] } } }
content."application/json".example = { order_id = "ord_01", status = "draft" }

[response "400"] "入力バリデーションエラー"

[[api_operation #get_order]] "注文詳細を取得する"
method = GET
path = "/v1/orders/{order_id}"
authentication = "Bearer JWT"

[param "order_id"] { in = path, type = "string", required = true, description = "注文 ID" }

[response "200"] "注文詳細"
content."application/json".schema = { type = "object", required = ["order_id", "status", "total_yen"], properties = { order_id = { type = "string" }, status = { type = "string" }, total_yen = { type = "integer" } } }
content."application/json".example = { order_id = "ord_01", status = "confirmed", total_yen = 12800 }

[response "404"] "注文が存在しない"

[[data_model #orders_db]] "注文・会員テーブル（物理設計）"
mode = physical

[table #customers]
description = "会員マスタ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "会員 ID" |
| email | "varchar(255)" | false | "メールアドレス" |
[index #uq_customers_email] { columns = [email], unique = true }

[table #orders]
description = "注文ヘッダ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文 ID" |
| customer_id | uuid | false | "会員 ID" |
| status | "varchar(32)" | false | "注文ステータス" |
| total_yen | integer | false | "合計金額（税込）" |
| created_at | timestamptz | false | "作成日時" |
[fk] { columns = [customer_id], table = customers, references = [id], on_delete = "RESTRICT" }
[index #idx_orders_status] { columns = [status], unique = false }`,
      en: `[spec ORDERS-BRIDGE] "Orders API & Physical DB Schema"
version = 1
doc_status = active
description = "Switch to the OpenAPI / SQL tab to inspect live OpenAPI 3.1.0 (YAML / JSON) and SQL DDL (PostgreSQL / MySQL / SQLite) exports generated directly from this .jiku spec."

[[api_operation #create_order]] "Create Order"
method = POST
path = "/v1/orders"
authentication = "Bearer JWT"
description = "Creates a new order with idempotency protection."

[param "Idempotency-Key"] { in = header, type = "string", required = true, description = "Client idempotency key" }

[request_body] "Order creation payload"
required = true
content."application/json".schema = { type = "object", required = ["customer_id", "total_cents"], properties = { customer_id = { type = "string", format = "uuid" }, total_cents = { type = "integer", minimum = 1 } } }
content."application/json".example = { customer_id = "550e8400-e29b-41d4-a716-446655440000", total_cents = 12800 }

[response "201"] "Order created"
content."application/json".schema = { type = "object", required = ["order_id", "status"], properties = { order_id = { type = "string" }, status = { type = "string", enum = ["draft", "confirmed"] } } }
content."application/json".example = { order_id = "ord_01", status = "draft" }

[response "400"] "Validation error"

[[api_operation #get_order]] "Get Order"
method = GET
path = "/v1/orders/{order_id}"
authentication = "Bearer JWT"

[param "order_id"] { in = path, type = "string", required = true, description = "Order ID" }

[response "200"] "Order details"
content."application/json".schema = { type = "object", required = ["order_id", "status", "total_cents"], properties = { order_id = { type = "string" }, status = { type = "string" }, total_cents = { type = "integer" } } }
content."application/json".example = { order_id = "ord_01", status = "confirmed", total_cents = 12800 }

[response "404"] "Order not found"

[[data_model #orders_db]] "Orders & Customers Physical Schema"
mode = physical

[table #customers]
description = "Customer accounts"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Customer ID" |
| email | "varchar(255)" | false | "Email address" |
[index #uq_customers_email] { columns = [email], unique = true }

[table #orders]
description = "Order header"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| customer_id | uuid | false | "Customer ID" |
| status | "varchar(32)" | false | "Order status" |
| total_cents | integer | false | "Total amount (cents)" |
| created_at | timestamptz | false | "Created timestamp" |
[fk] { columns = [customer_id], table = customers, references = [id], on_delete = "RESTRICT" }
[index #idx_orders_status] { columns = [status], unique = false }`,
    },
  },
];
