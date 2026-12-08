import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";
import {
  JIKU_FILE_EXTENSION,
  JIKU_FORMAT_VERSION,
  JIKU_MEDIA_TYPE,
  type JikuPipeRowStatement,
  type JikuPipeSeparatorStatement,
  type JikuSectionNode,
  diffSpecJiku,
  formatBlockJiku,
  formatSpecJiku,
  formatSpecJikuSource,
  parseSpecJiku,
  validateSpecJiku,
} from "../src/specs/jiku";
import { maxSpecJikuLength, parseSpecDocument } from "../src/specs/document";

const EXAMPLES_DIR = resolve(import.meta.dir, "../examples");

function collectExampleJikuFiles(): string[] {
  const top = readdirSync(EXAMPLES_DIR)
    .filter((f) => f.endsWith(".jiku"))
    .map((f) => join(EXAMPLES_DIR, f));
  const catalogDir = join(EXAMPLES_DIR, "spec-catalog");
  const catalog = readdirSync(catalogDir)
    .filter((f) => f.endsWith(".jiku"))
    .map((f) => join(catalogDir, f));
  return [...top, ...catalog].sort();
}

function* sectionHeaderProbes(section: JikuSectionNode, marker: string): Generator<[string, JikuSectionNode]> {
  if (section.id === undefined && section.key === undefined) {
    yield ["id", { ...section, id: marker }];
    yield ["key", { ...section, key: marker }];
  }
  if (section.title === undefined) yield ["title", { ...section, title: marker }];
  for (const value of [{ kind: "string", value: marker }, { kind: "tbd", note: marker }] as const) {
    const entries = [...(section.attrs?.entries ?? []), { key: ["review_note"], value }];
    yield [value.kind, { ...section, attrs: { kind: "object", entries } }];
  }
}

describe("Jiku 40-block lossless round-trip against all repository Jiku examples", () => {
  const exampleFiles = collectExampleJikuFiles();

  test("finds all repository example Jiku files including 40-block catalog and large-scale samples", () => {
    expect(exampleFiles.length).toBeGreaterThanOrEqual(24);
    expect(exampleFiles.some((f) => f.endsWith("authoring-catalog.jiku"))).toBe(
      true,
    );
    expect(exampleFiles.some((f) => f.endsWith("data-model-large.jiku"))).toBe(
      true,
    );
    expect(exampleFiles.some((f) => f.endsWith("job-flow-large.jiku"))).toBe(
      true,
    );
    expect(exampleFiles.some((f) => f.endsWith("screen-flow-large.jiku"))).toBe(
      true,
    );
    expect(exampleFiles.some((f) => f.endsWith("jiku-showcase.jiku"))).toBe(
      true,
    );
  });

  for (const file of exampleFiles) {
    const label = file.slice(EXAMPLES_DIR.length + 1);
    test(`lossless round-trip & formatter idempotency: ${label}`, () => {
      const source = readFileSync(file, "utf8");
      const original = parseSpecJiku(source);
      const formatted = formatSpecJiku(original);

      const reparsed = parseSpecJiku(formatted);
      expect(reparsed).toEqual(original);

      // Canonical formatting must be strictly idempotent.
      expect(formatSpecJiku(reparsed)).toBe(formatted);
    });
  }

  test("section header values in the examples survive formatting or receive a diagnostic", () => {
    const marker = "HeaderProbeValue";
    const tested = new Set<string>();
    const sources = exampleFiles.map(file => readFileSync(file, "utf8"));
    sources.sort((a, b) => a.length - b.length);
    for (const source of sources) {
      const { ast } = parseJikuCore(source);
      for (const block of ast.blocks) {
        for (const [index, section] of block.sections.entries()) {
          for (const [field, changed] of sectionHeaderProbes(section, marker)) {
            const label = `${block.type}/${section.kind} ${field}`;
            if (tested.has(label)) continue;
            tested.add(label);
            const sections = [...block.sections];
            sections[index] = changed;
            const blocks = ast.blocks.map(original => original === block ? { ...block, sections } : original);
            const input = formatJikuCore({ ...ast, blocks });
            expect(input, label).toContain(marker);
            const result = validateSpecJiku(input);
            if (field === "tbd") {
              expect(result.valid, label).toBe(false);
              expect(result.tbdItems.map(item => item.note), label).toContain(marker);
            } else if (result.valid) {
              expect(formatSpecJikuSource(input), label).toContain(marker);
            } else {
              expect(result.diagnostics.some(d => d.severity === "error"), label).toBe(true);
            }
          }
        }
      }
    }
  });

  test("physical 64-table ER model in Jiku is dramatically more compact than JSON", () => {
    const jiku = readFileSync(
      join(EXAMPLES_DIR, "data-model-large.jiku"),
      "utf8",
    );
    const doc = parseSpecJiku(jiku);
    const jsonLines = JSON.stringify(doc, null, 2).split("\n").length;
    const jikuLines = jiku.split("\n").length;
    expect(jikuLines).toBeLessThan(jsonLines * 0.25);
  });

  test("examples/jiku-showcase.jiku passes strict validation and round-trips cleanly", () => {
    const showcase = readFileSync(
      join(EXAMPLES_DIR, "jiku-showcase.jiku"),
      "utf8",
    );
    const res = validateSpecJiku(showcase);
    expect(res.valid).toBe(true);
    expect(res.diagnostics).toEqual([]);
    expect(res.document?.spec_key).toBe("JIKU-SHOWCASE");
    if (!res.document) throw new Error("expected document");
    const formatted = formatSpecJiku(res.document);
    expect(parseSpecJiku(formatted)).toEqual(res.document);
    expect(formatSpecJiku(parseSpecJiku(formatted))).toBe(formatted);
  });
});

describe("Jiku complex domain constructs (transitions, ER, job flow, CRUD)", () => {
  test("parses and validates multi-axis state transitions, screen flow, physical & logical ER, job flow, and CRUD matrix", () => {
    const source = `[spec COMPLEX-001] "複雑仕様書ショーケース"
version = 1
type = spec
doc_status = active
source_commit = "abc1234"
description = "遷移図・ER図・ジョブフロー図・CRUD表を Jiku で記述した総合検証"

[[state_transitions #order_states]] "注文と決済の多軸状態遷移"
mode = multi
display.view = simulator

[flag #fraud_checked] "不正検知済み"
default = false
set_when = "与信スコア審査を通過"

[axis #order] "注文ステータス"
initial = draft
terminal = [completed, cancelled]
* -> draft : "注文作成" { guard = "カートに1件以上商品がある" }
draft -> confirmed : "確定" { guard = "在庫引当成功", requires.flags.fraud_checked = true }
confirmed -> completed : "配送完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル" { ref = &ERR-001#CANCEL_POLICY }

[state #draft] "下書き"
[state #confirmed] "注文確定"

[axis #payment] "決済ステータス"
initial = unauthorized
terminal = [refunded, voided]
unauthorized -> authorized : "与信確保"
authorized -> captured : "売上確定" { requires.axes.order = [confirmed] }
authorized -> voided : "与信取消"
captured -> refunded : "返金完了"

[[screen_flow #checkout_flow]] "購入画面遷移"
initial = cart
display.view = interactive

[group #shop] "購入フロー" { description = "カートから完了まで" }

[screen #cart] "カート"
group = shop
kind = page
path = "/cart"

[screen #confirm] "注文確認"
group = shop
kind = page
asset = &asset:checkout-confirm.png

[screen #done] "完了"
group = shop
scope = shared

[transitions]
cart -> confirm : "購入手続きへ" { action = "次へ", trigger = ui, hotspot = (80, 90, 18, 8) }
confirm -> done : "注文を確定" { action = "確定する", trigger = ui }
confirm -> &ERR-001#TIMEOUT : "セッション切れ" { to_title = "タイムアウト画面", trigger = timer, tone = error }

[journey #happy] "正常購入ルート" { steps = [cart, confirm, done] }

[[data_model #physical_er]] "物理 ER 図"
mode = physical
display.view = diagram

[group #core] "基盤"
[group #orders] "受注"

[table #tenants] { group = core, scope = shared }
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "テナント ID" |

[table #orders] { group = orders }
primary_key = [tenant_id, id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| tenant_id | uuid | false | "テナント ID" |
| id | uuid | false | "注文 ID" |
| status | "varchar(32)" | false | "注文状態" | { default = "'draft'", enum = ["draft", "confirmed", "completed", "cancelled"] }
| total_amount | "numeric(12, 2)" | false | "合計金額" | { check = "total_amount >= 0" }
| cancelled_at | timestamptz | true | "キャンセル日時" |

[index #idx_orders_status] { columns = [tenant_id, status], unique = false, where = "cancelled_at IS NULL" }
[index #idx_orders_lower_code] { expression = "lower(status)" }
[fk] { columns = [tenant_id], table = tenants, references = [id], on_delete = RESTRICT, on_update = CASCADE }

[[data_model #logical_er]] "論理 ER 図"
mode = logical

[entity #tenant] "テナント" { ref = &COMPLEX-001#physical_er.tenants }
[entity #order] "注文" { ref = &COMPLEX-001#physical_er.orders }

[relations]
tenant -- order : "所有する" { from_count = "1", to_count = "0..*" }

[[job_flow #nightly_jobs]] "夜間集計ジョブフロー"
display.view = timeline

[group #collect] "収集フェーズ" { schedule = "01:00–02:00" }
[group #ops] "異常系監視"

[job #fetch_orders] "受注抽出"
group = collect
kind = batch
service = aws.ecs
start_time = "01:00"
duration_min = 25
cron = "0 1 * * *"

[step #fetch_orders.extract] "DB 抽出"
inputs = "orders テーブル"
outputs = "S3 日次スナップショット"
commit_unit = "テナント単位"
restart_key = "業務日・テナントID"
exit_codes = ["0 成功", "8 抽出失敗"]

[job #verify_totals] "売上突合" { group = collect, kind = batch, service = aws.lambda, start_time = "01:15", duration_min = 20 }
[job #build_report] "日報生成" { group = collect, kind = batch, service = aws.lambda, start_time = "01:45", duration_min = 15 }
[job #dlq_alert] "失敗時 DLQ" { group = ops, kind = dlq, service = generic.dlq, ref = &OPS-001#runbook }

[triggers]
fetch_orders & verify_totals -> build_report
fetch_orders:failure | verify_totals:failure | build_report:failure -> dlq_alert

[[crud_matrix #order_crud]] "機能とデータの CRUD 表"

[resource #tenants] "テナント" { ref = &COMPLEX-001#physical_er.tenants }
[resource #orders] "注文" { ref = &COMPLEX-001#physical_er.orders }

[function #create_order] "注文作成"
access.tenants = R
access.orders = C

[function #confirm_order] "注文確定" { ref = &COMPLEX-001#order_states }
access.tenants = R
access.orders = RU
`;

    const validation = validateSpecJiku(source);
    expect(validation.valid).toBe(true);
    expect(validation.diagnostics).toEqual([]);
    expect(validation.tbdItems).toEqual([]);
    expect(validation.references.length).toBeGreaterThan(0);

    const doc = parseSpecJiku(source);
    expect(doc.spec_key).toBe("COMPLEX-001");
    expect(doc.blocks).toHaveLength(6);

    // Verify canonical round-trip preserves exact semantic document
    const formatted = formatSpecJiku(doc);
    expect(parseSpecJiku(formatted)).toEqual(doc);
    expect(formatSpecJiku(parseSpecJiku(formatted))).toBe(formatted);

    // Verify single-block formatting helper
    const crudBlock = doc.blocks[5];
    if (!crudBlock) throw new Error("expected crud block");
    const crudBlockText = formatBlockJiku(crudBlock);
    expect(crudBlockText).toContain("[[crud_matrix #order_crud]]");
    expect(crudBlockText).toContain("access.orders = RU");
  });

  test("round-trips quoted non-ASCII [state] sections, single-line and multiline [journey], access.<res>, and permissions.<role>", () => {
    const source = `[spec GENERIC-1] "汎用構文の往復確認"

[[state_transitions #wf]] "申請状態"
"申請中" -> "差し戻し" : "差戻し"

[state "申請中"] "承認待ち"
[state "差し戻し"] "修正待ち" { attributes = ["return_reason"] }

[[crud_matrix #m]] "CRUD"
[resource #a] "A"
[resource #b] "B"
[function #f] "処理"
access.a = R
access.b = CRU

[[permission_matrix #p]] "権限"
[role #viewer] "閲覧者"
[role #admin] "管理者"
[action] "承認"
permissions.viewer = deny
permissions.admin = allow

[[screen_flow #sf]] "画面"
[screen #s1] "画面1"
[screen #s2] "画面2"
s1 -> s2 : "遷移"

[journey #j1] "経路" { steps = [s1, s2] }
[journey #j2] "説明付き経路"
description = "詳細な説明"
steps = [s1, s2]
`;

    const doc = parseSpecJiku(source);
    expect(doc.version).toBe(1);
    const formatted = formatSpecJiku(doc);
    expect(parseSpecJiku(formatted)).toEqual(doc);
    expect(formatSpecJiku(parseSpecJiku(formatted))).toBe(formatted);
    expect(formatted).toContain('[state "差し戻し"] "修正待ち" { attributes = ["return_reason"] }');
    expect(formatted).toContain("access.b = CRU");
    expect(formatted).toContain("permissions.admin = allow");
  });

  test("rejects duplicate permissions/access, access = [...], orphan [state], and legacy statements/sections", () => {
    const dupPerm = validateSpecJiku(`[spec E-1] "重複権限"
[[permission_matrix #p]] "権限"
[role #a] "A"
[action] "操作"
permissions.a = allow
permissions.a = deny
`);
    expect(dupPerm.valid).toBe(false);
    expect(dupPerm.diagnostics.map((d) => d.code)).toContain("JIKU_DUPLICATE_KEY");

    const dupAccess = validateSpecJiku(`[spec E-2] "重複CRUD"
[[crud_matrix #m]] "CRUD"
[resource #r] "R"
[function #f] "F"
access.r = R
access.r = RU
`);
    expect(dupAccess.valid).toBe(false);
    expect(dupAccess.diagnostics.map((d) => d.code)).toContain("JIKU_DUPLICATE_KEY");

    const rawAccess = validateSpecJiku(`[spec E-3] "配列CRUD"
[[crud_matrix #m]] "CRUD"
[resource #r] "R"
[function #f] "F"
access = [{ resource = r, operations = ["R"] }]
`);
    expect(rawAccess.valid).toBe(false);
    expect(rawAccess.diagnostics.map((d) => d.code)).toContain("JIKU_CRUD_ACCESS_PROPERTY");

    const orphanState = validateSpecJiku(`[spec E-4] "孤立state"
[[state_transitions #s]] "多軸"
mode = multi
[state #draft] "下書き"
[axis #a] "A"
draft -> done : "完了"
[axis #b] "B"
x -> y : "次"
`);
    expect(orphanState.valid).toBe(false);
    expect(orphanState.diagnostics.map((d) => d.code)).toContain("JIKU_ORPHAN_STATE");

    const legacyJourneys = validateSpecJiku(`[spec E-5] "旧journeys"
[[screen_flow #sf]] "画面"
[screen #s1] "1"
[screen #s2] "2"
[journeys]
`);
    expect(legacyJourneys.valid).toBe(false);
    expect(legacyJourneys.diagnostics.map((d) => d.code)).toContain("JIKU_UNKNOWN_SECTION");
  });
});

describe("Jiku validation & error boundaries", () => {
  test("rejects unresolved TBD (?) in strict mode while collecting tbdItems when allowTbd is true", () => {
    const draft = `[spec TBD-1] "下書き仕様"
version = 1

[[error_definition #E_RATE]] "レート制限"
cause = "1分あたりの上限超過"
message = "しばらくしてから再試行してください"
retry = after_recovery
recovery = ? "SRE とリトライ秒数を確定する"
`;

    const strict = validateSpecJiku(draft, { allowTbd: false });
    expect(strict.valid).toBe(false);
    expect(strict.tbdItems).toHaveLength(1);
    expect(strict.tbdItems[0]?.note).toBe("SRE とリトライ秒数を確定する");
    expect(strict.diagnostics[0]?.code).toBe("JIKU_UNRESOLVED_TBD");
    expect(strict.diagnostics[0]?.span?.start.line).toBe(8);
    expect(() => parseSpecJiku(draft)).toThrow("8行目");

    const draftCheck = validateSpecJiku(draft, { allowTbd: true });
    expect(draftCheck.valid).toBe(true);
    expect(draftCheck.tbdItems).toHaveLength(1);
    expect(draftCheck.document?.blocks[0]).toMatchObject({
      id: "E_RATE",
      type: "error_definition",
    });
  });

  test("rejects invalid domain invariants with line-numbered diagnostics", () => {
    // 1. Outgoing edge from terminal state
    const badState = `[spec BAD-1] "不正な状態遷移"
[[state_transitions #st]] "遷移"
mode = single
initial = open
terminal = [closed]
open -> closed : "閉じる"
closed -> open : "再開"
`;
    const stRes = validateSpecJiku(badState);
    expect(stRes.valid).toBe(false);
    expect(stRes.diagnostics[0]?.message).toContain("終端状態");

    // 2. Foreign key referencing non-unique column
    const badEr = `[spec BAD-2] "不正なER"
[[data_model #db]] "DB"
mode = physical
[table #parent]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
| label | text | false | null |
[table #child]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
| parent_label | text | false | null |
[fk] { columns = [parent_label], table = parent, references = [label] }
`;
    const erRes = validateSpecJiku(badEr);
    expect(erRes.valid).toBe(false);
    expect(erRes.diagnostics[0]?.message).toContain("外部キー");

    // 3. Duplicate block IDs
    const dupBlock = `[spec BAD-3] "重複ブロックID"
[[markdown #dup]] "A"
body = "a"
[[markdown #dup]] "B"
body = "b"
`;
    expect(() => parseSpecJiku(dupBlock)).toThrow("ブロック ID が重複");

    // 4. Invalid CRUD operation character
    const badCrud = `[spec BAD-4] "不正なCRUD"
[[crud_matrix #c]] "CRUD"
[resource #r1] "R1"
[function #f1] "F1"
access.r1 = RX
`;
    const badCrudRes = validateSpecJiku(badCrud);
    expect(badCrudRes.valid).toBe(false);
    expect(badCrudRes.diagnostics[0]?.code).toBe("JIKU_SCHEMA_INVALID");

    // 5. Reserved key (__proto__) rejected
    const protoAttack = `[spec BAD-5] "予約キー拒否"
[[diagram #d1]] "図"
source = """mermaid
flowchart LR
  A --> B
"""
[node "__proto__"] "悪意のあるノード"
`;
    expect(validateSpecJiku(protoAttack).valid).toBe(false);

    // 6. Max length boundary
    const tooLarge = `[spec BIG] "過大"\n[[markdown #m]] "M"\nbody = "${"a".repeat(maxSpecJikuLength)}"`;
    const bigRes = validateSpecJiku(tooLarge);
    expect(bigRes.valid).toBe(false);
    expect(bigRes.diagnostics[0]?.code).toBe("JIKU_MAX_LENGTH");
  });

  test("diffSpecJiku highlights added job trigger and CRUD changes", () => {
    const v1 = `[spec OPS-1] "運用仕様"
version = 1

[[crud_matrix #c]] "CRUD"
[resource #orders] "注文"
[function #cancel] "キャンセル"
access.orders = R
`;
    const v2 = `[spec OPS-1] "運用仕様"
version = 1

[[crud_matrix #c]] "CRUD"
[resource #orders] "注文"
[function #cancel] "キャンセル"
access.orders = RU
`;
    const diff = diffSpecJiku(v1, v2);
    expect(diff.blockChanges).toHaveLength(1);
    expect(diff.blockChanges[0]?.sectionChanges).toHaveLength(1);
    expect(diff.blockChanges[0]?.sectionChanges[0]?.statementChanges).toEqual([
      "- access.orders = R",
      "+ access.orders = RU",
    ]);
    expect(JIKU_FILE_EXTENSION).toBe(".jiku");
    expect(JIKU_MEDIA_TYPE).toBe("text/vnd.jiku");
    expect(JIKU_FORMAT_VERSION).toBe(1);
  });

  test("round-trips non-last multiline fields, multiline JSON strings, special code/URL refs, special col types, double-hyphen IDs, and logical entity named fk", () => {
    const doc = parseSpecDocument({
      version: 1,
      spec_key: "ROUND--EDGE",
      title: "エッジケース往復検証",
      blocks: [
        {
          id: "adr--1",
          type: "decision_record",
          title: "設計判断",
          status: "accepted",
          context: "1行目の背景\n2行目の背景\n",
          decision: "1行目の結論\n2行目の結論\n",
        },
        {
          id: "rb1",
          type: "runbook",
          title: "復旧手順",
          trigger: "アラート発火",
          steps: [
            {
              id: "s1",
              title: "確認",
              action: "Pod の状態を確認する",
              command: "kubectl get pods\nkubectl logs deploy/api\n",
              verify: "Running が確認できる",
            },
          ],
        },
        {
          id: "df1",
          type: "data_flow",
          title: "データ遷移",
          mode: "pipeline",
          stages: [
            {
              id: "stg1",
              title: "受信",
              kind: "input",
              sample: { note: "1行目\n2行目", code: 200 },
              ref: "code://src/app/[id]/route.ts",
            },
            { id: "stg2", title: "保存", kind: "output" },
          ],
          flows: [{ from: "stg1", to: "stg2", title: "転送" }],
        },
        {
          id: "sf1",
          type: "screen_flow",
          title: "外部参照つき画面遷移",
          screens: [{ id: "home--screen", title: "ホーム" }],
          transitions: [
            {
              from: "home--screen",
              to_ref: "https://example.com/docs/a_(1),b",
              to_title: "外部ドキュメント",
              condition: "ヘルプ押下",
            },
            {
              from: "home--screen",
              to_ref: "HTTPS://EXAMPLE.COM/login",
              to_title: "大文字スキーム",
              condition: "ログイン押下",
            },
            {
              from: "home--screen",
              to_ref: "code://src/app/[id]/page.tsx",
              to_title: "コード参照",
              condition: "実装確認",
            },
          ],
        },
        {
          id: "db1",
          type: "data_model",
          title: "特殊カラム型",
          mode: "physical",
          tables: [
            {
              name: "weird",
              primary_key: ["id"],
              columns: [
                { name: "id", type: "uuid", nullable: false },
                { name: "dash_type", type: "-", nullable: false },
                { name: "unbal_type", type: "varchar(32", nullable: true },
                { name: "bit32_type", type: "32-bit", nullable: false },
                { name: "bit64_type", type: "64-bit", nullable: true },
                { name: "zero_foo", type: "0-foo", nullable: true },
                { name: "dot_dash", type: "foo.-bar", nullable: true },
                { name: "double_dash_ident", type: "utf--8", nullable: true },
              ],
            },
          ],
        },
        {
          id: "er1",
          type: "data_model",
          title: "fk エンティティ",
          mode: "logical",
          entities: [
            { id: "fk", title: "外部キー定義" },
            { id: "tbl", title: "テーブル" },
          ],
          relations: [
            {
              from: "fk",
              to: "tbl",
              title: "参照する",
              from_count: "1",
              to_count: "0..*",
            },
          ],
        },
      ],
    });

    const jiku = formatSpecJiku(doc);
    const reparsed = parseSpecJiku(jiku);
    expect(reparsed).toEqual(doc);
    expect(formatSpecJiku(reparsed)).toBe(jiku);

    // Also verify direct &HTTPS://... ref literal resolves case-insensitively
    const upperRefJiku = `[spec UPPER-REF] "大文字URL参照"
[[screen_flow #sf]] "画面"
[screen #s1] "ホーム"
[transitions]
s1 -> &HTTPS://EXAMPLE.COM/path : "遷移" { to_title = "外部" }
`;
    const upperDoc = parseSpecJiku(upperRefJiku);
    const sf = upperDoc.blocks[0];
    expect(sf?.type).toBe("screen_flow");
    if (sf?.type === "screen_flow") {
      expect(sf.transitions[0]?.to_ref).toBe("HTTPS://EXAMPLE.COM/path");
    }
  });

  test("rejects __proto__ and conflicting structural keys in edge attributes without mutating prototypes", () => {
    const cases = [
      `[spec P-SF] "SF"\n[[screen_flow #sf]] "SF"\n[screen #a] "A"\n[screen #b] "B"\na -> b : "go" { __proto__ = { polluted = true } }`,
      `[spec P-ARCH] "ARCH"\n[[architecture #ar]] "AR"\nmode = logical\n[node #a] "A"\n[node #b] "B"\na -> b : "call" { __proto__ = { polluted = true } }`,
      `[spec P-SW] "SW"\n[[swimlane #sw]] "SW"\n[step #a] "A" { actor = "U" }\n[step #b] "B" { actor = "S" }\na -> b : "doc" { __proto__ = { polluted = true } }`,
      `[spec P-DF] "DF"\n[[data_flow #df]] "DF"\nmode = pipeline\n[stage #a] "A" { kind = input }\n[stage #b] "B" { kind = output }\na -> b : "flow" { __proto__ = { polluted = true } }`,
    ];

    for (const src of cases) {
      const res = validateSpecJiku(src);
      expect(res.valid).toBe(false);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    }

    const conflictEdge = `[spec CONF-1] "衝突"
[[screen_flow #sf]] "SF"
[screen #a] "A"
[screen #b] "B"
a -> b : "go" { from = "evil" }
`;
    const conflictRes = validateSpecJiku(conflictEdge);
    expect(conflictRes.valid).toBe(false);
    expect(
      conflictRes.diagnostics.some((d) => d.code === "JIKU_CONFLICTING_ATTR"),
    ).toBe(true);
  });

  test("rejects malformed architecture env arrays, non-edge statements, and wrong-mode sections cleanly", () => {
    const badEnvNodes = `[spec ENV-BAD] "不正env"
[[architecture #ar]] "AR"
mode = environments
[env] "prod"
nodes = "bad"
connections = "bad"
[node #a] "A"
[connections]
a -> a : "HTTPS"
`;
    const badEnvRes = validateSpecJiku(badEnvNodes);
    expect(badEnvRes.valid).toBe(false);
    expect(
      badEnvRes.diagnostics.some((d) => d.code === "JIKU_INVALID_TYPE"),
    ).toBe(true);

    const nonEdgeInSections = [
      `[spec NE-1] "NE"\n[[architecture #ar]] "AR"\nmode = logical\n[node #a] "A"\n[connections]\nfoo = "bar"`,
      `[spec NE-2] "NE"\n[[architecture #ar]] "AR"\nmode = environments\na -> b : "bad"\n[env] "prod"\n[node #a] "A"`,
      `[spec NE-3] "NE"\n[[swimlane #sw]] "SW"\n[step #a] "A" { actor = "U" }\n[handoffs]\nfoo = "bar"`,
      `[spec NE-4] "NE"\n[[data_flow #df]] "DF"\nmode = pipeline\n[stage #a] "A" { kind = input }\n[flows]\nfoo = "bar"`,
    ];
    for (const src of nonEdgeInSections) {
      const res = validateSpecJiku(src);
      expect(res.valid).toBe(false);
      expect(
        res.diagnostics.some((d) => d.code === "JIKU_UNEXPECTED_STATEMENT"),
      ).toBe(true);
    }

    const modeMismatches = [
      `[spec MM-1] "MM"\n[[data_model #db]] "DB"\nmode = physical\n[entity #u] "User"`,
      `[spec MM-2] "MM"\n[[data_model #db]] "DB"\nmode = logical\n[table #u]\nprimary_key = [id]\n| "name" | "type" | "nullable" | "description" |\n| --- | --- | --- | --- |\n| id | uuid | false | null |`,
      `[spec MM-3] "MM"\n[[state_transitions #st]] "ST"\nmode = multi\na -> b : "e"\n[axis #x] "X"\na -> b : "e"`,
      `[spec MM-4] "MM"\n[[data_flow #df]] "DF"\nmode = mapping\n[stage #a] "A" { kind = input }`,
    ];
    for (const src of modeMismatches) {
      const res = validateSpecJiku(src);
      expect(res.valid).toBe(false);
      expect(res.diagnostics.some((d) => d.code === "JIKU_MODE_MISMATCH")).toBe(
        true,
      );
    }
  });

  test("handles BOM/CR-only input, early size check in parseSpecJiku, and precise property error lines", () => {
    const crDoc = parseSpecJiku(
      '\ufeff// comment\r[ spec SPACED ] "Title"\r[[markdown #m]] "M"\rbody = "ok"\r',
    );
    expect(crDoc.spec_key).toBe("SPACED");

    expect(() => parseSpecJiku("a".repeat(maxSpecJikuLength + 1))).toThrow(
      "100 万文字",
    );

    const badDocStatus = `[spec LINE-1] "行番号検証"
version = 1
doc_status = invalid_status

[[markdown #m]] "本文"
body = "ok"
`;
    const res = validateSpecJiku(badDocStatus);
    expect(res.valid).toBe(false);
    expect(res.diagnostics[0]?.path).toBe("doc_status");
    expect(res.diagnostics[0]?.span?.start.line).toBe(3);

    const badCreationEdge = `[spec LINE-2] "作成遷移の行番号"
[[state_transitions #st]] "状態"
mode = single
initial = draft
* -> draft : "作成" { bad_attr = 1 }
draft -> done : "完了"
`;
    const edgeRes = validateSpecJiku(badCreationEdge);
    expect(edgeRes.valid).toBe(false);
    expect(edgeRes.diagnostics[0]?.span?.start.line).toBe(5);

    // UTF-8 BOM must not shift token offsets relative to parser's normalizedSource when slicing unquoted col data types
    const bomPhysical = parseSpecJiku(
      `\ufeff[spec BOM-DB] "BOM付き物理ER"\nversion = 1\n\n[[data_model #db]] "DB"\nmode = physical\n[table #users]\nprimary_key = [id]\n| "name" | "type" | "nullable" | "description" |\n| --- | --- | --- | --- |\n| id | uuid | false | null |\n| name | "varchar(255)" | false | null |\n| flag | a | false | null |\n`,
    );
    const dbBlock = bomPhysical.blocks[0];
    expect(dbBlock?.type).toBe("data_model");
    if (dbBlock?.type === "data_model" && dbBlock.mode === "physical") {
      expect(dbBlock.tables[0]?.columns.map((c) => c.type)).toEqual([
        "uuid",
        "varchar(255)",
        "a",
      ]);
    }
  });

  test("report_layout accepts property-style fields = [...] and rejects non-array fields with JIKU_INVALID_TYPE", () => {
    const propFieldsDoc = parseSpecJiku(`[spec REP-PROP] "帳票"
version = 1

[[report_layout #rep]] "請求書"
[section] "ヘッダ" { kind = header }
fields = [{ id = "invoice_no", title = "請求番号", source = "invoices.no" }]
`);
    const repBlock = propFieldsDoc.blocks[0];
    expect(repBlock?.type).toBe("report_layout");
    if (repBlock?.type === "report_layout") {
      expect(repBlock.sections[0]?.fields).toEqual([
        { id: "invoice_no", title: "請求番号", source: "invoices.no" },
      ]);
    }

    const badFieldsRes = validateSpecJiku(`[spec REP-BAD] "帳票"
version = 1

[[report_layout #rep]] "請求書"
[section] "ヘッダ" { kind = header }
fields = "invalid"
`);
    expect(badFieldsRes.valid).toBe(false);
    expect(
      badFieldsRes.diagnostics.some(
        (d) =>
          d.code === "JIKU_INVALID_TYPE" &&
          d.path === "blocks.0.sections.0.fields",
      ),
    ).toBe(true);
  });
});

describe("Jiku pipe-table syntax for table and decision_table", () => {
  test("canonically formats table and decision_table in pipe syntax and round-trips losslessly including 0-row tables, special chars, and omitted vs explicit outcome_columns", () => {
    const doc = parseSpecDocument({
      version: 1,
      spec_key: "PIPE-BLOCKS",
      title: "パイプ表往復検証",
      blocks: [
        {
          id: "empty_tbl",
          type: "table",
          title: "0行テーブル",
          columns: ["列A", "列B"],
          rows: [],
        },
        {
          id: "special_tbl",
          type: "table",
          title: "特殊文字入りテーブル",
          caption: "区切り記号や改行を含むセル",
          columns: ["記号", "値"],
          rows: [
            ["a | b => c", "http://example.com // keep"],
            ["---", "1行目\n2行目"],
          ],
        },
        {
          id: "dt_default_outcome",
          type: "decision_table",
          title: "結果列見出し省略（undefined）",
          conditions: ["有効期限", "ロール"],
          rules: [
            { values: ["期限内", "Admin"], outcomes: ["許可"] },
            {
              values: ["期限切れ", "任意"],
              outcomes: ["拒否"],
              reason: "期限超過のため",
            },
          ],
        },
        {
          id: "dt_explicit_single",
          type: "decision_table",
          title: "結果列見出し明示（単一列）",
          conditions: ["有効期限"],
          outcome_columns: ["結果"],
          rules: [{ values: ["期限内"], outcomes: ["許可"] }],
        },
        {
          id: "dt_multi_outcome",
          type: "decision_table",
          title: "複数結果列",
          hit_policy: "first",
          conditions: ["金額", "承認者"],
          outcome_columns: ["承認", "通知"],
          rules: [
            {
              values: ["10万円以上", "部長"],
              outcomes: ["承認済", "経理へ通知"],
              reason: "高額決裁ルート",
            },
          ],
        },
      ],
    });

    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain('| "列A" | "列B" |\n| --- | --- |');
    expect(formatted).toContain(
      '| "有効期限" | "ロール" => |\n| --- | --- => --- |',
    );
    expect(formatted).toContain('| "有効期限" => "結果" |\n| --- => --- |');
    expect(formatted).toContain(
      '| "金額" | "承認者" => "承認" | "通知" |\n| --- | --- => --- | --- |',
    );
    expect(formatted).toContain('{ reason = "高額決裁ルート" }');

    const reparsed = parseSpecJiku(formatted);
    expect(reparsed).toEqual(doc);
    expect(formatSpecJiku(reparsed)).toBe(formatted);

    // Explicitly verify undefined vs explicit ["結果"] outcome_columns distinction
    const dtDefault = reparsed.blocks[2];
    const dtExplicit = reparsed.blocks[3];
    expect(dtDefault?.type).toBe("decision_table");
    expect(dtExplicit?.type).toBe("decision_table");
    if (dtDefault?.type === "decision_table") {
      expect(dtDefault.outcome_columns).toBeUndefined();
    }
    if (dtExplicit?.type === "decision_table") {
      expect(dtExplicit.outcome_columns).toEqual(["結果"]);
    }
  });

  test("rejects removed legacy table syntax with specific diagnostics", () => {
    const cases: Array<{ name: string; src: string; code: string }> = [
      {
        name: "table columns/rows properties",
        src: `[spec L1] "L"\n[[table #t]] "T"\ncolumns = ["項目"]\nrows = [["A"]]\n`,
        code: "JIKU_TABLE_PROPERTY",
      },
      {
        name: "row statement",
        src: `[spec L2] "L"\n[[table #t]] "T"\n| "項目" |\n| --- |\nrow ["A"]\n`,
        code: "JIKU_PARSE_STATEMENT",
      },
      {
        name: "[rows] section",
        src: `[spec L3] "L"\n[[table #t]] "T"\n| "項目" |\n| --- |\n\n[rows]\n| "A" |\n`,
        code: "JIKU_UNKNOWN_SECTION",
      },
      {
        name: "decision_table conditions/outcome_columns properties",
        src: `[spec L4] "L"\n[[decision_table #d]] "D"\nconditions = ["C"]\noutcome_columns = ["O"]\n`,
        code: "JIKU_DECISION_PROPERTY",
      },
      {
        name: "bracket rule statement",
        src: `[spec L5] "L"\n[[decision_table #d]] "D"\n| "C" => "O" |\n| --- => --- |\n["a"] => ["b"]\n`,
        code: "JIKU_PARSE_TRAILING_TOKENS",
      },
      {
        name: "[rules] section",
        src: `[spec L6] "L"\n[[decision_table #d]] "D"\n| "C" => "O" |\n| --- => --- |\n\n[rules]\n| "a" => "b" |\n`,
        code: "JIKU_UNKNOWN_SECTION",
      },
      {
        name: "[spec #KEY] header",
        src: `[spec #L7] "L"\n[[markdown #m]] "M"\nbody = "x"\n`,
        code: "JIKU_PARSE_SPEC_KEY",
      },
    ];
    for (const c of cases) {
      const res = validateSpecJiku(c.src);
      expect(res.valid, `case ${c.name} should be invalid`).toBe(false);
      expect(
        res.diagnostics.map((d) => d.code),
        `case ${c.name}`,
      ).toContain(c.code);
    }
  });

  test("reports specific JIKU_TABLE_* and JIKU_DECISION_* diagnostics for invalid pipe tables", () => {
    const cases: Array<{ name: string; src: string; code: string }> = [
      {
        name: "table arrow in row",
        src: `[spec T1] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- | --- |\n| "1" => "2" |\n`,
        code: "JIKU_TABLE_PIPE_ARROW",
      },
      {
        name: "table arrow in sep",
        src: `[spec T2] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- => --- |\n| "1" | "2" |\n`,
        code: "JIKU_TABLE_PIPE_ARROW",
      },
      {
        name: "table trailing attrs",
        src: `[spec T3] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- | --- |\n| "1" | "2" | { reason = "ng" }\n`,
        code: "JIKU_TABLE_PIPE_ATTRS",
      },
      {
        name: "table empty trailing attrs",
        src: `[spec T3B] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- | --- |\n| "1" | "2" | {}\n`,
        code: "JIKU_TABLE_PIPE_ATTRS",
      },
      {
        name: "table duplicate sep",
        src: `[spec T4] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- | --- |\n| --- | --- |\n`,
        code: "JIKU_TABLE_DUPLICATE_SEP",
      },
      {
        name: "table missing header before sep",
        src: `[spec T6] "T"\n[[table #t]] "T"\n| --- | --- |\n| "1" | "2" |\n`,
        code: "JIKU_TABLE_MISSING_HEADER",
      },
      {
        name: "table multiple header rows before sep",
        src: `[spec T7] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| "C" | "D" |\n| --- | --- |\n`,
        code: "JIKU_TABLE_HEADER_ROWS",
      },
      {
        name: "table sep column count mismatch",
        src: `[spec T8] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| --- | --- | --- |\n| "1" | "2" |\n`,
        code: "JIKU_TABLE_SEP_MISMATCH",
      },
      {
        name: "table missing sep when columns omitted",
        src: `[spec T9] "T"\n[[table #t]] "T"\n| "A" | "B" |\n| "1" | "2" |\n`,
        code: "JIKU_TABLE_MISSING_SEP",
      },
      {
        name: "decision_table rule without =>",
        src: `[spec D1] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| --- => --- |\n| "a" | "b" |\n`,
        code: "JIKU_DECISION_PIPE_ARROW",
      },
      {
        name: "decision_table duplicate sep",
        src: `[spec D2] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| --- => --- |\n| --- => --- |\n| "a" => "b" |\n`,
        code: "JIKU_DECISION_DUPLICATE_SEP",
      },
      {
        name: "decision_table missing header",
        src: `[spec D4] "D"\n[[decision_table #d]] "D"\n| --- => --- |\n| "a" => "b" |\n`,
        code: "JIKU_DECISION_MISSING_HEADER",
      },
      {
        name: "decision_table multiple header rows",
        src: `[spec D5] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| "C2" => "O2" |\n| --- => --- |\n| "a" => "b" |\n`,
        code: "JIKU_DECISION_HEADER_ROWS",
      },
      {
        name: "decision_table header attrs",
        src: `[spec D6] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" | { reason = "ng" }\n| --- => --- |\n| "a" => "b" |\n`,
        code: "JIKU_DECISION_HEADER_ATTRS",
      },
      {
        name: "decision_table sep left count mismatch",
        src: `[spec D7] "D"\n[[decision_table #d]] "D"\n| "C1" | "C2" => "O1" |\n| --- => --- |\n| "a" | "b" => "x" |\n`,
        code: "JIKU_DECISION_SEP_MISMATCH",
      },
      {
        name: "decision_table sep explicit right count mismatch",
        src: `[spec D8] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" | "O2" |\n| --- => --- |\n| "a" => "x" | "y" |\n`,
        code: "JIKU_DECISION_SEP_MISMATCH",
      },
      {
        name: "decision_table sep missing => when explicit right header exists",
        src: `[spec D9] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" | "O2" |\n| --- |\n| "a" => "x" | "y" |\n`,
        code: "JIKU_DECISION_SEP_MISMATCH",
      },
      {
        name: "decision_table sep rightCount > 1 when outcome header omitted",
        src: `[spec D10] "D"\n[[decision_table #d]] "D"\n| "C1" => |\n| --- => --- | --- |\n| "a" => "x" |\n`,
        code: "JIKU_DECISION_SEP_MISMATCH",
      },
      {
        name: "decision_table missing sep",
        src: `[spec D11] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| "a" => "x" |\n`,
        code: "JIKU_DECISION_MISSING_SEP",
      },
    ];

    for (const c of cases) {
      const res = validateSpecJiku(c.src);
      expect(res.valid, `case ${c.name} should be invalid`).toBe(false);
      expect(
        res.diagnostics.some((d) => d.code === c.code),
        `case ${c.name} expected ${c.code}, got ${JSON.stringify(res.diagnostics.map((d) => d.code))}`,
      ).toBe(true);
    }

    // Additional targeted edge cases: conflicting attrs, __proto__ safety, and cell spans
    const conflictRule = validateSpecJiku(
      `[spec DC1] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| --- => --- |\n| "a" => "b" | { values = ["evil"] }\n`,
    );
    expect(conflictRule.valid).toBe(false);
    expect(
      conflictRule.diagnostics.some((d) => d.code === "JIKU_CONFLICTING_ATTR"),
    ).toBe(true);

    const protoRule = validateSpecJiku(
      `[spec DC2] "D"\n[[decision_table #d]] "D"\n| "C1" => "O1" |\n| --- => --- |\n| "a" => "b" | { __proto__ = { polluted = true } }\n`,
    );
    expect(protoRule.valid).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const nonStringCell = validateSpecJiku(
      `[spec CS1] "T"\n[[table #t]] "T"\n| "A" | 123 |\n| --- | --- |\n| "x" | "y" |\n`,
    );
    expect(nonStringCell.valid).toBe(false);
    expect(nonStringCell.diagnostics[0]?.path).toBe("blocks.0.columns.1");
    expect(nonStringCell.diagnostics[0]?.span?.start.line).toBe(3);
    expect(nonStringCell.diagnostics[0]?.span?.start.col).toBe(9);
  });

  test("round-trips URLs/code refs containing | as quoted strings and SQL column types containing leading zeros or lexer-invalid hyphens safely", () => {
    const doc = parseSpecDocument({
      version: 1,
      spec_key: "LEX-HARDEN",
      title: "字句厳密化往復",
      blocks: [
        {
          id: "lk",
          type: "links",
          title: "パイプ入りURLとコード参照",
          items: [
            { title: "外部", href: "https://example.com/a|b" },
            { title: "実装", href: "code://src/a|b.ts" },
          ],
        },
        {
          id: "db",
          type: "data_model",
          title: "先頭ゼロ・複数ドット・指数ハイフン入り型",
          mode: "physical",
          tables: [
            {
              name: "weird_types",
              primary_key: ["id"],
              columns: [
                { name: "id", type: "uuid", nullable: false },
                { name: "c1", type: "01-bit", nullable: true },
                { name: "c2", type: "varchar(-01)", nullable: true },
                { name: "c3", type: "1.2.01", nullable: true },
                { name: "c4", type: "1e0-01", nullable: true },
                { name: "c5", type: "1e0-foo", nullable: true },
              ],
            },
          ],
        },
      ],
    });
    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain('"https://example.com/a|b"');
    expect(formatted).toContain('"code://src/a|b.ts"');
    expect(formatted).toContain('| c1 | "01-bit" | true | null |');
    expect(formatted).toContain('| c2 | "varchar(-01)" | true | null |');
    expect(formatted).toContain('| c3 | "1.2.01" | true | null |');
    expect(formatted).toContain('| c4 | "1e0-01" | true | null |');
    expect(formatted).toContain('| c5 | "1e0-foo" | true | null |');
    const reparsed = parseSpecJiku(formatted);
    expect(reparsed).toEqual(doc);
    expect(formatSpecJiku(reparsed)).toBe(formatted);

    // Ensure pipe AST statement types are exported from @jiku-lang/jiku/spec-blocks barrel
    const pipeAst = validateSpecJiku(
      `[spec BT] "T"\n[[table #t]] "T"\n| "A" |\n| --- |\n`,
    ).ast;
    const headerStmt = pipeAst.blocks[0]?.statements[0] as
      | JikuPipeRowStatement
      | undefined;
    const sepStmt = pipeAst.blocks[0]?.statements[1] as
      | JikuPipeSeparatorStatement
      | undefined;
    expect(headerStmt?.kind).toBe("pipe_row");
    expect(sepStmt?.kind).toBe("pipe_sep");
  });
});

test("job joins keep matching attributes and single-job exit conditions", () => {
  const jobs = '[spec J] "J"\n[[job_flow #jobs]] "Jobs"\n' +
    '[job #a] "A"\n[job #b] "B"\n[job #target] "Target"\n[triggers]\n';
  for (const [condition, match] of [
    ["a & b", "all"], ["a | b", "any"], ["a", "any"], ["a:failure", "any"],
  ] as const) {
    const doc = parseSpecJiku(jobs + `${condition} -> target { match = ${match} }\n`);
    expect(doc.blocks[0]).toMatchObject({ triggers: [{ match }] });
    expect(parseSpecJiku(formatSpecJiku(doc))).toEqual(doc);
  }
});

test("only the job flow formatter omits explicit success exits", () => {
  const jobs = `[spec J] "Jobs"
[[job_flow #flow]] "Flow"
[job #a] "A"
[job #b] "B"
[job #c] "C"
[triggers]
a:success & b:failure -> c
`;
  expect(formatJikuCore(parseJikuCore(jobs).ast)).toContain("a:success & b:failure -> c");
  const document = parseSpecJiku(jobs);
  const canonical = formatSpecJiku(document);
  expect(canonical).toContain("a & b:failure -> c");
  expect(parseSpecJiku(canonical)).toEqual(document);
});

test("core formatting preserves the invalid endpoint and its diff in a logical relation", () => {
  const source = `[spec ER] "ER"
[[data_model #model]] "Model"
[entity #a] "A"
[entity #b] "B"
[relations]
a:success -- b : "owns" { from_count = "1", to_count = "0..*" }
`;
  const parsed = parseJikuCore(source);
  expect(parsed.diagnostics).toEqual([]);
  const formatted = formatJikuCore(parsed.ast);
  for (const text of [source, formatted]) {
    const result = validateSpecJiku(text);
    expect(result.valid).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toContain("JIKU_DATA_MODEL_RELATION_EDGE");
  }
  const valid = source.replace("a:success -- b", "a -- b");
  expect(validateSpecJiku(valid).valid).toBe(true);
  expect(diffSpecJiku(formatted, valid).blockChanges).toHaveLength(1);
});

test("lang is a BCP 47 tag that round-trips and rejects malformed tags", async () => {
  const { formatSpecJiku, parseSpecJiku, validateSpecJiku } = await import(
    "@jiku-lang/jiku/spec-blocks"
  );
  const page = (lang: string) =>
    `[spec L-1] "言語"\nversion = 1\nlang = "${lang}"\n\n[[markdown #a]] "A"\nbody = "x"\n`;
  for (const tag of ["ja", "en-US", "zh-Hant-TW", "es-419", "de-CH-1996"]) {
    const doc = parseSpecJiku(page(tag));
    expect(doc.lang).toBe(tag);
    expect(parseSpecJiku(formatSpecJiku(doc))).toEqual(doc);
  }
  for (const tag of ["", "japanese", "en_US", "en-", "x-private"]) {
    const result = validateSpecJiku(page(tag));
    expect(result.valid).toBe(false);
    expect(result.diagnostics.some((d) => d.path === "lang")).toBe(true);
  }
});

test("data_model rejects pk alias, columns property, malformed column table, orphan [index]/[fk], and wrong edge operators", () => {
  const pkAlias = validateSpecJiku(`[spec DM-1] "pk拒否"
[[data_model #db]] "DB"
[table #t]
pk = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
`);
  expect(pkAlias.valid).toBe(false);
  expect(pkAlias.diagnostics.map((d) => d.code)).toContain("JIKU_SCHEMA_INVALID");

  const colProp = validateSpecJiku(`[spec DM-2] "columnsプロパティ拒否"
[[data_model #db]] "DB"
[table #t]
primary_key = [id]
columns = [{ name = id, type = uuid, nullable = false }]
`);
  expect(colProp.valid).toBe(false);
  expect(colProp.diagnostics.map((d) => d.code)).toContain("JIKU_DATA_MODEL_COLUMNS_PROPERTY");

  const badHeader = validateSpecJiku(`[spec DM-3] "見出し不正"
[[data_model #db]] "DB"
[table #t]
primary_key = [id]
| "col" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
`);
  expect(badHeader.valid).toBe(false);
  expect(badHeader.diagnostics.map((d) => d.code)).toContain("JIKU_DATA_MODEL_COLUMNS_TABLE");

  const orphanIndex = validateSpecJiku(`[spec DM-4] "孤立index"
[[data_model #db]] "DB"
[index #ix] { columns = [id] }
[table #t]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
`);
  expect(orphanIndex.valid).toBe(false);
  expect(orphanIndex.diagnostics.map((d) => d.code)).toContain("JIKU_ORPHAN_INDEX");

  const orphanFk = validateSpecJiku(`[spec DM-5] "孤立fk"
[[data_model #db]] "DB"
[fk] { columns = [id], table = t, references = [id] }
[table #t]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
`);
  expect(orphanFk.valid).toBe(false);
  expect(orphanFk.diagnostics.map((d) => d.code)).toContain("JIKU_ORPHAN_FK");

  const directedInLogical = validateSpecJiku(`[spec DM-6] "論理ERで有向"
[[data_model #db]] "DB"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a -> b : "rel" { from_count = "1", to_count = "0..*" }
`);
  expect(directedInLogical.valid).toBe(false);
  expect(directedInLogical.diagnostics.map((d) => d.code)).toContain("JIKU_UNEXPECTED_STATEMENT");

  const missingRelLabel = validateSpecJiku(`[spec DM-7] "論理ERラベル欠落"
[[data_model #db]] "DB"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a -- b { from_count = "1", to_count = "0..*" }
`);
  expect(missingRelLabel.valid).toBe(false);
  expect(missingRelLabel.diagnostics.map((d) => d.code)).toContain("JIKU_DATA_MODEL_RELATION_EDGE");

  const undirectedInState = validateSpecJiku(`[spec DM-8] "状態遷移で無向"
[[state_transitions #st]] "ST"
a -- b : "go"
`);
  expect(undirectedInState.valid).toBe(false);
  expect(undirectedInState.diagnostics.map((d) => d.code)).toContain("JIKU_UNEXPECTED_STATEMENT");

  const draftColTbd = validateSpecJiku(`[spec DM-9] "カラム説明TBD"
[[data_model #db]] "DB"
[table #t]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | ? "説明確認中" |
`, { allowTbd: true });
  expect(draftColTbd.valid).toBe(true);
  expect(draftColTbd.tbdItems.map((t) => t.path)).toEqual(["blocks.0.tables.0.columns.0.description"]);
});

test("data_model rejects ID, key, and title headers on [fk]", () => {
  const table = `[table #t]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
| parent_id | uuid | true | null |
`;
  for (const header of ["[fk #fk_parent]", '[fk "fk_parent"]', '[fk] "親への参照"']) {
    const result = validateSpecJiku(`[spec DM-9] "fk見出し"
[[data_model #db]] "DB"
${table}${header} { columns = [parent_id], table = t, references = [id] }
`);
    expect(result.valid).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toContain("JIKU_UNEXPECTED_SECTION");
  }
});

test("data_model reports [index]/[fk] separated from their table by another section as orphaned", () => {
  const table = `[table #t]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | null |
`;
  const afterGroup = validateSpecJiku(`[spec DM-10] "group後のindex"
[[data_model #db]] "DB"
${table}[group #billing] "Billing"
[index #ix_billing] { columns = [id] }
[fk] { columns = [id], table = t, references = [id] }
`);
  expect(afterGroup.valid).toBe(false);
  const codes = afterGroup.diagnostics.map((d) => d.code);
  expect(codes).toContain("JIKU_ORPHAN_INDEX");
  expect(codes).toContain("JIKU_ORPHAN_FK");

  // Consecutive [index] / [fk] sections after the same table stay attached.
  const consecutive = validateSpecJiku(`[spec DM-11] "連続した子"
[[data_model #db]] "DB"
${table}[index #ix_a] { columns = [id] }
[fk] { columns = [id], table = t, references = [id] }
[index #ix_b] { columns = [id], unique = true }
`);
  expect(consecutive.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
});

test.each([false, true])("edge section attributes report nested TBDs (allowTbd=%s)", (allowTbd) => {
  const source = `[spec S] "S"
[[state_transitions #states]] "States"
[transitions] { guard = { conditions = [? "承認者を確認"] } }
draft -> approved : "承認"
`;
  const result = validateSpecJiku(source, { allowTbd });
  expect(result.valid).toBe(false);
  expect(result.diagnostics.map(d => d.code)).toEqual(
    allowTbd ? ["JIKU_UNEXPECTED_SECTION"] : ["JIKU_UNEXPECTED_SECTION", "JIKU_UNRESOLVED_TBD"],
  );
  expect(result.tbdItems).toMatchObject([{
    path: "blocks.0.transitions.guard.conditions.0",
    note: "承認者を確認",
    span: { start: { line: 3 } },
  }]);
});

test("alternative parameter, header and environment names may be supplied once", () => {
  const source = `[spec S] "S"
[[api_operation #api]] "API"
method = GET
path = "/items"
[param] "search" { in = query, required = false, type = "string" }
[response "200"] "OK"
[header #Trace] { type = "string" }
[[architecture #arch]] "Infrastructure"
[env "prod"]
[node #api] "API"
`;
  expect(parseSpecJiku(source).blocks).toMatchObject([
    { parameters: [{ name: "search" }], responses: { "200": { headers: [{ name: "Trace" }] } } },
    { environments: [{ title: "prod" }] },
  ]);
  for (const [original, duplicate, path] of [
    ['[param] "search"', '[param #query] "search"', "blocks.0.parameters.0.name"],
    ["[header #Trace]", '[header #Trace] "label"', "blocks.0.responses.200.headers.0.name"],
    ['[env "prod"]', '[env "prod"] "Production"', "blocks.1.environments.0.title"],
  ] as const) {
    expect(validateSpecJiku(source.replace(original, duplicate)).diagnostics).toMatchObject([
      { code: "JIKU_DUPLICATE_KEY", path },
    ]);
  }
});
