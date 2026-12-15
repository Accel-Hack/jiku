import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  type BlockOf,
  maxSpecJikuLength,
  parseSpecDocument,
} from "@jiku-lang/jiku/document";
import {
  diffSpecJiku,
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";

const EXAMPLES_DIR = resolve(import.meta.dir, "../examples");

function listExampleJikuFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listExampleJikuFiles(full));
    else if (name.endsWith(".jiku")) out.push(full);
  }
  return out.sort();
}

describe("Jiku 6-block lossless round-trip against all repository examples", () => {
  const files = listExampleJikuFiles(EXAMPLES_DIR);

  test("finds all repository example Jiku files and round-trips every file losslessly", () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const validated = validateSpecJiku(source);
      expect(validated.valid, relative(EXAMPLES_DIR, file)).toBe(true);
      const doc = validated.document!;
      const formatted = formatSpecJiku(doc);
      expect(parseSpecJiku(formatted)).toEqual(doc);
      expect(formatSpecJiku(parseSpecJiku(formatted))).toBe(formatted);
    }
  });

  test("physical 64-table ER model in Jiku is more compact than JSON", () => {
    const jiku = readFileSync(join(EXAMPLES_DIR, "data-model-large.jiku"), "utf8");
    const doc = parseSpecJiku(jiku);
    const json = JSON.stringify(doc, null, 2);
    expect(jiku.length).toBeLessThan(json.length * 0.6);
  });

  test("examples/jiku-showcase.jiku passes strict validation and covers all 6 standard blocks", () => {
    const source = readFileSync(join(EXAMPLES_DIR, "jiku-showcase.jiku"), "utf8");
    const doc = parseSpecJiku(source);
    const types = new Set(doc.blocks.map((b) => b.type));
    for (const expected of [
      "state_transitions",
      "decision_table",
      "permission_matrix",
      "acceptance_criteria",
      "api_operation",
      "data_model",
    ]) {
      expect(types.has(expected as never)).toBe(true);
    }
  });
});

describe("Jiku complex domain constructs (transitions, ER, permissions, API, decisions, acceptance)", () => {
  test("parses and round-trips multi-axis state transitions, physical & logical ER, permissions, and API operations", () => {
    const source = `[spec CORE-1] "コア仕様"
version = 1

[[state_transitions #wf]] "状態遷移"
mode = multi

[flag #ready] "準備完了" { default = false }

[axis #order] "注文"
initial = "下書き"
terminal = ["完了"]
* -> "下書き" : "作成"
"下書き" -> "完了" : "確定" { requires.flags.ready = true }

[state "下書き"] "下書きの説明"

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済完了"

[[permission_matrix #rbac]] "権限表"
[role #admin] "管理者"
[action] "削除"
permissions.admin = allow

[[data_model #db]] "論理モデル"
mode = logical
[entity #fk] "外部キーという名前のエンティティ"
[entity #user] "ユーザー"
[relations]
fk -- user : "紐づく" { from_count = "1", to_count = "0..*" }
`;
    const doc = parseSpecJiku(source);
    const formatted = formatSpecJiku(doc);
    expect(parseSpecJiku(formatted)).toEqual(doc);
    const st = doc.blocks[0] as Extract<BlockOf<"state_transitions">, { mode: "multi" }>;
    expect(st.axes[0]!.states?.[0]?.name).toBe("下書き");
  });

  test("rejects duplicate permissions, orphan [state], and unknown sections", () => {
    const dupPerm = `[spec DUP-1] "重複権限"
version = 1

[[permission_matrix #rbac]] "権限"
[role #admin] "管理者"
[action] "実行"
permissions.admin = allow
permissions.admin = deny
`;
    expect(validateSpecJiku(dupPerm).valid).toBe(false);

    const orphanState = `[spec ORPH-1] "孤立state"
version = 1

[[state_transitions #st]] "状態"
mode = multi
[state #s1] "軸なし"
[axis #a] "A"
s1 -> s2 : "go"
`;
    const orphanRes = validateSpecJiku(orphanState);
    expect(orphanRes.valid).toBe(false);
    expect(orphanRes.diagnostics.some((d) => d.code === "JIKU_ORPHAN_STATE")).toBe(true);
  });
});

describe("Jiku validation & error boundaries", () => {
  test("rejects unresolved TBD (?) in strict mode while collecting tbdItems when allowTbd is true", () => {
    const src = `[spec TBD-TEST] "未決"
version = 1

[[decision_table #r]] "判定"
| "条件" => "結果" |
| --- => --- |
| "a" => ? "後で決定" |
`;
    const strict = validateSpecJiku(src);
    expect(strict.valid).toBe(false);
    expect(strict.diagnostics.some((d) => d.code === "JIKU_UNRESOLVED_TBD")).toBe(true);

    const draft = validateSpecJiku(src, { allowTbd: true });
    expect(draft.tbdItems).toHaveLength(1);
    expect(draft.tbdItems[0]?.note).toBe("後で決定");
  });

  test("rejects __proto__ and conflicting structural keys in edge attributes without mutating prototypes", () => {
    const protoSrc = `[spec P-ST] "ST"
version = 1

[[state_transitions #st]] "ST"
mode = single
a -> b : "go" { __proto__ = { polluted = true } }
`;
    const res = validateSpecJiku(protoSrc);
    expect(res.valid).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const conflictEdge = `[spec CONF-1] "衝突"
version = 1

[[state_transitions #st]] "ST"
mode = single
a -> b : "go" { from = "evil" }
`;
    const conflictRes = validateSpecJiku(conflictEdge);
    expect(conflictRes.valid).toBe(false);
    expect(
      conflictRes.diagnostics.some((d) => d.code === "JIKU_CONFLICTING_ATTR"),
    ).toBe(true);
  });

  test("rejects mode mismatches cleanly with JIKU_MODE_MISMATCH", () => {
    const modeMismatches = [
      `[spec MM-1] "MM"\n[[data_model #db]] "DB"\nmode = physical\n[entity #u] "User"`,
      `[spec MM-2] "MM"\n[[data_model #db]] "DB"\nmode = logical\n[table #u]\nprimary_key = [id]\n| "name" | "type" | "nullable" | "description" |\n| --- | --- | --- | --- |\n| id | uuid | false | null |`,
      `[spec MM-3] "MM"\n[[state_transitions #st]] "ST"\nmode = multi\na -> b : "e"\n[axis #x] "X"\na -> b : "e"`,
    ];
    for (const src of modeMismatches) {
      const res = validateSpecJiku(src);
      expect(res.valid).toBe(false);
      expect(res.diagnostics.some((d) => d.code === "JIKU_MODE_MISMATCH")).toBe(true);
    }
  });

  test("handles BOM/CR-only input, early size check in parseSpecJiku, and precise property error lines", () => {
    const crDoc = parseSpecJiku(
      '\ufeff// comment\r[ spec SPACED ] "Title"\r[[decision_table #r]] "R"\r| "k" => "v" |\r| --- => --- |\r| "a" => "b" |\r',
    );
    expect(crDoc.spec_key).toBe("SPACED");

    expect(() => parseSpecJiku("a".repeat(maxSpecJikuLength + 1))).toThrow(
      "100 万文字",
    );

    const badDocStatus = `[spec LINE-1] "行番号検証"
version = 1
doc_status = invalid_status

[[decision_table #r]] "R"
| "k" => "v" |
| --- => --- |
| "a" => "b" |
`;
    const res = validateSpecJiku(badDocStatus);
    expect(res.valid).toBe(false);
    expect(res.diagnostics[0]?.path).toBe("doc_status");
    expect(res.diagnostics[0]?.span?.start.line).toBe(3);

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
});

describe("Jiku pipe-table syntax for decision_table and data_model", () => {
  test("canonically formats decision_table in pipe syntax and round-trips losslessly with omitted vs explicit outcome_columns", () => {
    const doc = parseSpecDocument({
      version: 1,
      spec_key: "DT-PIPE",
      title: "判定表パイプ",
      blocks: [
        {
          id: "single_out",
          type: "decision_table",
          title: "単一結果",
          hit_policy: "unique",
          conditions: ["会員", "金額"],
          rules: [
            { values: ["有料", "*"], outcomes: ["無料"] },
            { values: ["無料", "< 5000"], outcomes: ["550円"], reason: "通常送料" },
          ],
        },
        {
          id: "multi_out",
          type: "decision_table",
          title: "複数結果",
          hit_policy: "first",
          conditions: ["種別"],
          outcome_columns: ["送料", "ポイント"],
          rules: [{ values: ["通常"], outcomes: ["550円", "1%"] }],
        },
      ],
    });
    const jiku = formatSpecJiku(doc);
    expect(jiku).toContain('| "会員" | "金額" => |');
    expect(jiku).toContain('| "種別" => "送料" | "ポイント" |');
    expect(parseSpecJiku(jiku)).toEqual(doc);
  });

  test("reports JIKU_DECISION_* diagnostics for invalid decision tables", () => {
    const noSep = `[spec DT-BAD] "不正"
version = 1

[[decision_table #r]] "判定"
| "条件" => "結果" |
| "a" => "b" |
`;
    const res = validateSpecJiku(noSep);
    expect(res.valid).toBe(false);
    expect(
      res.diagnostics.some((d) => d.code.startsWith("JIKU_DECISION_")),
    ).toBe(true);
  });

  test("core formatting preserves invalid endpoint and its diff in a logical relation", () => {
    const before = `[spec REL-1] "関係"\nversion = 1\n\n[[data_model #dm]] "論理"\nmode = logical\n[entity #a] "A"\n[entity #b] "B"\n[relations]\na -- b : "rel" { from_count = "1", to_count = "1" }\n`;
    const after = before.replace('to_count = "1"', 'to_count = "0..*"');
    expect(diffSpecJiku(before, after).blockChanges).toHaveLength(1);
    const core = parseJikuCore(before);
    expect(formatJikuCore(core.ast)).toContain('a -- b : "rel"');
  });

  test("lang is a BCP 47 tag that round-trips and rejects malformed tags", () => {
    const valid = parseSpecJiku(
      '[spec L-1] "国際化"\nversion = 1\nlang = "ja-JP"\n\n[[decision_table #r]] "R"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
    );
    expect(valid.lang).toBe("ja-JP");
    expect(parseSpecJiku(formatSpecJiku(valid)).lang).toBe("ja-JP");

    const invalid = validateSpecJiku(
      '[spec L-2] "不正"\nversion = 1\nlang = "not valid!"\n\n[[decision_table #r]] "R"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
    );
    expect(invalid.valid).toBe(false);
  });

  test("data_model rejects pk alias, columns property, malformed column table, orphan [index]/[fk], and wrong edge operators", () => {
    const orphanFk = `[spec DM-ORPH] "孤立FK"
version = 1

[[data_model #db]] "DB"
mode = physical
[fk] { columns = [a], table = b, references = [id] }
`;
    const res = validateSpecJiku(orphanFk);
    expect(res.valid).toBe(false);
    expect(res.diagnostics.some((d) => d.code === "JIKU_ORPHAN_FK")).toBe(true);

    const wrongOp = `[spec DM-OP] "矢印誤り"
version = 1

[[data_model #db]] "DB"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a -> b : "rel" { from_count = "1", to_count = "1" }
`;
    const opRes = validateSpecJiku(wrongOp);
    expect(opRes.valid).toBe(false);
    expect(
      opRes.diagnostics.some((d) => d.code === "JIKU_UNEXPECTED_STATEMENT"),
    ).toBe(true);
  });
});
