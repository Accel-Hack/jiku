import { describe, expect, test } from "bun:test";
import {
  JIKU_EDGE_OPERATORS,
  JIKU_STATEMENT_KINDS,
  JIKU_TOKEN_KINDS,
  JIKU_VALUE_KINDS,
  diffJikuAst,
  formatJikuCore,
  formatJikuDiffSummary,
  lexJiku,
  parseJikuCore,
} from "@jiku-lang/jiku/core";

describe("Jiku Core lexer & parser", () => {
  test("parses document header, blocks, sections, properties, fences, refs, and tbds with accurate spans", () => {
    const source = `// Leading comment
[spec REV-001] "仕様レビューの進め方"
version = 1
doc_status = active
description = "下書きから承認まで"

[[markdown #overview]] "レビューを始める"
display.menu_group = "基本"
body = """markdown
1 行目の本文です。
2 行目の本文です。
"""

[[state_transitions #flow]] "レビュー状態"
mode = single
initial = draft
terminal = [active, rejected]
* -> draft : "作成"
draft -> active : "承認" { guard = "Admin", ref = &REV-001#permissions }
draft -> rejected : "却下" { guard = ? "却下条件の確認待ち" }

[state #draft] "下書き"
`;

    const { ast, diagnostics } = parseJikuCore(source);
    expect(diagnostics).toEqual([]);
    expect(ast.header?.specKey).toBe("REV-001");
    expect(ast.header?.title).toBe("仕様レビューの進め方");
    expect(ast.header?.span?.start.line).toBe(2);
    expect(ast.properties.map((p) => p.key.join("."))).toEqual([
      "version",
      "doc_status",
      "description",
    ]);
    expect(ast.blocks).toHaveLength(2);
    expect(ast.blocks[0]?.type).toBe("markdown");
    expect(ast.blocks[0]?.id).toBe("overview");
    expect(ast.blocks[0]?.statements[1]).toMatchObject({
      kind: "property",
      key: ["body"],
      value: {
        kind: "string",
        raw: true,
        lang: "markdown",
        value: "1 行目の本文です。\n2 行目の本文です。",
      },
    });
    expect(ast.blocks[1]?.sections[0]).toMatchObject({
      kind: "state",
      id: "draft",
      title: "下書き",
    });
    expect(
      ast.blocks[1]?.statements.filter((s) => s.kind === "edge"),
    ).toHaveLength(3);
  });

  test("preserves nested arrays, raw fences containing triple quotes, and trailing newlines losslessly", () => {
    const source = `[spec NEST-1] "フェンスとネスト配列"
version = 1

[[code_tabs #samples]] "コード例"

[tab] "Python"
language = python
code = """"python
def hello():
    """docstring"""
    return [[1, 2], [3, 4]]

""""
`;

    const first = parseJikuCore(source);
    expect(first.diagnostics).toEqual([]);
    const formatted = formatJikuCore(first.ast);
    const second = parseJikuCore(formatted);
    expect(second.diagnostics).toEqual([]);

    const codeProp1 = first.ast.blocks[0]?.sections[0]?.statements[1];
    const codeProp2 = second.ast.blocks[0]?.sections[0]?.statements[1];
    expect(codeProp1?.kind).toBe("property");
    expect(codeProp2?.kind).toBe("property");
    if (
      codeProp1?.kind === "property" &&
      codeProp2?.kind === "property" &&
      codeProp1.value.kind === "string" &&
      codeProp2.value.kind === "string"
    ) {
      expect(codeProp1.value.value).toBe(
        'def hello():\n    """docstring"""\n    return [[1, 2], [3, 4]]\n',
      );
      expect(codeProp2.value.value).toBe(codeProp1.value.value);
    }
    expect(formatJikuCore(second.ast)).toBe(formatted);
  });

  test("identifiers formerly used as directives work freely as property names", () => {
    const source = `[spec SOFT-1] "ソフトキーワード確認"
version = 1

[[custom #c1]] "属性テスト"
col = "column value"
index = 42
fk = "foreign"
state = "open"
crud = "all"
perm = "allow"
journey = "main"
row = [[1, 2], [3, 4]]
`;

    const { ast, diagnostics } = parseJikuCore(source);
    expect(diagnostics).toEqual([]);
    expect(ast.blocks[0]?.statements.every((s) => s.kind === "property")).toBe(
      true,
    );
    expect(ast.blocks[0]?.statements).toHaveLength(8);
  });

  test("reports accurate line/column diagnostics and recovers across multiple syntax errors", () => {
    const broken = `[spec ERR-1] "壊れた構文"
version = 1

[[table #t1]] "表"
columns = ["A", "B"
row ["x", "y"]
bad_escape = "\\q"
`;

    const { diagnostics } = parseJikuCore(broken);
    expect(diagnostics.length).toBeGreaterThanOrEqual(2);
    expect(diagnostics.some((d) => d.code === "JIKU_LEX_INVALID_ESCAPE")).toBe(
      true,
    );
    expect(diagnostics.some((d) => d.span && d.span.start.line === 7)).toBe(
      true,
    );
  });

  test("lexes &SPEC reference literals separately from binary & join operator", () => {
    const { tokens, diagnostics } = lexJiku(
      "a & b -> c\nref = &REV-001#permissions\n",
    );
    expect(diagnostics).toEqual([]);
    expect(tokens.some((t) => t.kind === "amp")).toBe(true);
    expect(
      tokens.some((t) => t.kind === "ref" && t.value === "REV-001#permissions"),
    ).toBe(true);
  });

  test("computes semantic AST diff for renames, moves, modifications, and TBD resolution", () => {
    const before = `[spec DIFF-1] "レビュー仕様"
version = 1

[[markdown #intro]] "はじめに"
body = """markdown
旧本文
"""

[[open_questions #qs]] "未決事項"

[question] "通知先"
status = open
interim = ? "PM 確認中"
`;

    const after = `[spec DIFF-1] "レビュー仕様（改訂版）"
version = 1

[[open_questions #qs]] "未決事項"

[question] "通知先"
status = resolved
interim = "プロジェクト Admin 全員へ通知"

[[markdown #intro]] "概要と目的"
body = """markdown
旧本文
"""
`;

    const diff = diffJikuAst(
      parseJikuCore(before).ast,
      parseJikuCore(after).ast,
    );

    expect(diff.headerChanged).toBe(true);
    expect(diff.blockOrderChanged).toBe(true);
    const introDiff = diff.blockChanges.find((b) => b.id === "intro");
    expect(introDiff?.renamed).toEqual({
      from: "はじめに",
      to: "概要と目的",
    });
    expect(introDiff?.moved).toEqual({ fromIndex: 0, toIndex: 1 });
    expect(diff.tbdChanges).toEqual([
      {
        path: '#qs.question:"通知先".interim',
        action: "resolved",
        fromNote: "PM 確認中",
        resolvedValue: '"プロジェクト Admin 全員へ通知"',
      },
    ]);

    const summary = formatJikuDiffSummary(diff);
    expect(summary).toContain("改題");
    expect(summary).toContain("順序移動");
    expect(summary).toContain("未決解決");
  });

  test("handles non-last raw fenced strings, multiline strings inside objects, and compact arrows without spaces", () => {
    const source = `[spec EDGE-1] "エッジケース"
version = 1

[[decision_record #adr1]] "採用判断"
context = """markdown
背景 1 行目
背景 2 行目
"""
decision = "Jiku を採用"
payload = { summary = "1行目\\n2行目", count = 2 }

[[state_transitions #st]] "遷移"
draft->done : "完了"
`;

    const first = parseJikuCore(source);
    expect(first.diagnostics).toEqual([]);
    expect(first.ast.blocks[0]?.statements).toHaveLength(3);
    expect(first.ast.blocks[1]?.statements[0]).toMatchObject({
      kind: "edge",
      from: { kind: "node", value: "draft" },
      to: { kind: "node", value: "done" },
      label: "完了",
    });

    const formatted = formatJikuCore(first.ast);
    const second = parseJikuCore(formatted);
    expect(second.diagnostics).toEqual([]);
    expect(formatJikuCore(second.ast)).toBe(formatted);
  });

  test("rejects excessively deep nesting without throwing RangeError", () => {
    const depth = 25_000;
    const deepList = `[spec DEEP-1] "深いリスト"\n[[custom #c]] "C"\nx = ${"[".repeat(depth)}1${"]".repeat(depth)}\n`;
    const listRes = parseJikuCore(deepList);
    expect(
      listRes.diagnostics.some((d) => d.code === "JIKU_PARSE_MAX_DEPTH"),
    ).toBe(true);

    const deepObj = `[spec DEEP-2] "深いオブジェクト"\n[[custom #c]] "C"\nx = ${"{ a = ".repeat(200)}1${" }".repeat(200)}\n`;
    const objRes = parseJikuCore(deepObj);
    expect(
      objRes.diagnostics.some((d) => d.code === "JIKU_PARSE_MAX_DEPTH"),
    ).toBe(true);

    const deepTuple = `[spec DEEP-3] "深いタプル"\n[[custom #c]] "C"\nx = ${"(".repeat(200)}1${")".repeat(200)}\n`;
    const tupleRes = parseJikuCore(deepTuple);
    expect(
      tupleRes.diagnostics.some((d) => d.code === "JIKU_PARSE_MAX_DEPTH"),
    ).toBe(true);
  });

  test("tracks TBDs and refs inside pipe rows, disambiguates edge TBDs, and deduplicates duplicate section titles", () => {
    const before = `[spec DIFF-2] "詳細差分"
version = 1

[[table #t1]] "表"
| "A" | "B" |
| --- | --- |
| "v1" | ? "B列確認中" |

[[decision_table #dt1]] "判定"
| "条件1" => |
| --- => --- |
| "はい" => ? "出力確認中" | { ref = &SPEC-A#blk }

[[state_transitions #st1]] "状態"
a -> b : "e1" { guard = ? "条件1" }
b -> c : "e2" { guard = ? "条件2" }

[[permission_matrix #pm1]] "権限"
[action] "閲覧"
resource = "注文"
permissions.admin = allow
[action] "閲覧"
resource = "請求"
permissions.admin = allow
`;

    const after = `[spec DIFF-2] "詳細差分"
version = 1

[[table #t1]] "表"
| "A" | "B" |
| --- | --- |
| "v1" | "確定値" |

[[decision_table #dt1]] "判定"
| "条件1" => |
| --- => --- |
| "はい" => "許可" | { ref = &SPEC-A#blk }

[[state_transitions #st1]] "状態"
a -> b : "e1" { guard = "管理者" }
b -> c : "e2" { guard = ? "条件2" }

[[permission_matrix #pm1]] "権限"
[action] "閲覧"
resource = "注文"
permissions.admin = deny
[action] "閲覧"
resource = "請求"
permissions.admin = allow
`;

    const diff = diffJikuAst(
      parseJikuCore(before).ast,
      parseJikuCore(after).ast,
    );

    expect(diff.impactedRefs).toContain("SPEC-A#blk");
    expect(diff.tbdChanges.map((c) => c.path).sort()).toEqual([
      "#dt1.pipe_row[2].outcomes[0]",
      "#st1.edge[0].guard",
      "#t1.pipe_row[2][1]",
    ]);
    expect(diff.tbdChanges.every((c) => c.action === "resolved")).toBe(true);

    const pmDiff = diff.blockChanges.find((b) => b.id === "pm1");
    expect(pmDiff?.sectionChanges).toHaveLength(1);
    expect(pmDiff?.sectionChanges[0]?.key).toBe('action:"閲覧"');
    expect(pmDiff?.sectionChanges[0]?.statementChanges).toEqual([
      "- permissions.admin = allow",
      "+ permissions.admin = deny",
    ]);
  });

  test("parses and canonically formats pipe rows, pipe separators, decision pipe rows, and object cells", () => {
    const source = `[spec PIPE-1] "パイプ表コア構文"
version = 1

[[table #t1]] "権限表"
| "ロール" | "説明" | "値" | // inline comment
| ----- | ---- | --- |
| "Admin | Owner" | "http://example.com // note" | { level = 1, active = true } |
| "Guest" | "--- => ---" | [1, 2] |

[[decision_table #dt1]] "判定表"
| "条件A" | "条件B" => |
| --- | --- => --- |
| "有効" | { kind = "vip" } => "即時許可" | { reason = "VIP優遇", ref = &SPEC-1#rule }

[[decision_table #dt2]] "複数出力判定表"
| "状態" => "処理" | "通知" |
| --- => --- | --- |
| { a = 1 } => { b = 2 } | "送信" | { reason = "オブジェクトセルとの判別" }
`;

    const first = parseJikuCore(source);
    expect(first.diagnostics).toEqual([]);

    const t1Stmts = first.ast.blocks[0]?.statements ?? [];
    expect(t1Stmts.map((s) => s.kind)).toEqual([
      "pipe_row",
      "pipe_sep",
      "pipe_row",
      "pipe_row",
    ]);
    expect(t1Stmts[1]).toMatchObject({ kind: "pipe_sep", leftCount: 3 });

    const dt1Stmts = first.ast.blocks[1]?.statements ?? [];
    expect(dt1Stmts[0]).toMatchObject({ kind: "pipe_row", outcomes: [] });
    expect(dt1Stmts[1]).toMatchObject({
      kind: "pipe_sep",
      leftCount: 2,
      rightCount: 1,
    });
    expect(dt1Stmts[2]).toMatchObject({
      kind: "pipe_row",
      cells: [{ kind: "string", value: "有効" }, { kind: "object" }],
      outcomes: [{ kind: "string", value: "即時許可" }],
      attrs: { kind: "object" },
    });

    const dt2Rule = first.ast.blocks[2]?.statements[2];
    expect(dt2Rule).toMatchObject({
      kind: "pipe_row",
      cells: [{ kind: "object" }],
      outcomes: [{ kind: "object" }, { kind: "string", value: "送信" }],
      attrs: { kind: "object" },
    });

    const formatted = formatJikuCore(first.ast);
    expect(formatted).toContain("| --- | --- | --- |\n");
    expect(formatted).toContain(
      '| "有効" | { kind = "vip" } => "即時許可" | { reason = "VIP優遇", ref = &SPEC-1#rule }',
    );
    const second = parseJikuCore(formatted);
    expect(second.diagnostics).toEqual([]);
    expect(formatJikuCore(second.ast)).toBe(formatted);
  });

  test("tracks single-line diffs, TBD resolution, and ref impacts inside pipe_row statements", () => {
    const before = `[spec PIPE-DIFF] "パイプ差分"
version = 1

[[table #t1]] "表"
| "項目" | "値" |
| --- | --- |
| "上限" | ? "SRE確認中" |
| "既定" | "10" |

[[decision_table #dt1]] "判定"
| "条件" => "結果" |
| --- => --- |
| "超過" => ? "リトライ方針未決" | { reason = ? "根拠確認中", ref = &OPS-1#limit }
`;

    const after = `[spec PIPE-DIFF] "パイプ差分"
version = 1

[[table #t1]] "表"
| "項目" | "値" |
| --- | --- |
| "上限" | "100" |
| "既定" | "10" |

[[decision_table #dt1]] "判定"
| "条件" => "結果" |
| --- => --- |
| "超過" => "429返却" | { reason = "保護方針に従う", ref = &OPS-1#limit }
`;

    const diff = diffJikuAst(
      parseJikuCore(before).ast,
      parseJikuCore(after).ast,
    );
    expect(diff.impactedRefs).toContain("OPS-1#limit");
    expect(diff.tbdChanges.map((c) => c.path).sort()).toEqual([
      "#dt1.pipe_row[2].outcomes[0]",
      "#dt1.pipe_row[2].reason",
      "#t1.pipe_row[2][1]",
    ]);
    expect(diff.tbdChanges.every((c) => c.action === "resolved")).toBe(true);
    const t1Diff = diff.blockChanges.find((b) => b.id === "t1");
    expect(t1Diff?.statementChanges).toEqual([
      '- | "上限" | ? "SRE確認中" |',
      '+ | "上限" | "100" |',
    ]);
  });

  test("reports precise diagnostics for malformed pipe rows and pipe separators", () => {
    const cases: Array<{ src: string; code: string }> = [
      {
        src: '[spec E1] "T"\n[[table #t]] "T"\n| |\n',
        code: "JIKU_PARSE_PIPE_EMPTY",
      },
      {
        src: '[spec E2] "T"\n[[table #t]] "T"\n|\n',
        code: "JIKU_PARSE_PIPE_EMPTY",
      },
      {
        src: '[spec E3] "T"\n[[table #t]] "T"\n| "A" | "B"\n',
        code: "JIKU_PARSE_PIPE_CLOSE",
      },
      {
        src: '[spec E4] "T"\n[[decision_table #d]] "D"\n| "A" =>\n',
        code: "JIKU_PARSE_PIPE_CLOSE",
      },
      {
        src: '[spec E5] "T"\n[[decision_table #d]] "D"\n| "A" => "B" => "C" |\n',
        code: "JIKU_PARSE_PIPE_ARROW_DUP",
      },
      {
        src: '[spec E6] "T"\n[[decision_table #d]] "D"\n| --- => --- => --- |\n',
        code: "JIKU_PARSE_PIPE_ARROW_DUP",
      },
      {
        src: '[spec E7] "T"\n[[table #t]] "T"\n| --- | -- |\n',
        code: "JIKU_PARSE_PIPE_SEP_CELL",
      },
      {
        src: '[spec E8] "T"\n[[decision_table #d]] "D"\n| "A" => | extra\n',
        code: "JIKU_PARSE_PIPE_TRAILING",
      },
      {
        src: '[spec E9] "T"\n[[decision_table #d]] "D"\n| --- => | extra\n',
        code: "JIKU_PARSE_PIPE_TRAILING",
      },
      {
        src: '[spec E10] "T"\n[[decision_table #d]] "D"\n| "A" | { reason = "x" } extra\n',
        code: "JIKU_PARSE_TRAILING_TOKENS",
      },
    ];

    for (const { src, code } of cases) {
      const { diagnostics } = parseJikuCore(src);
      expect(diagnostics.some((d) => d.code === code)).toBe(true);
    }

    // Unclosed inline object after | must not absorb the following pipe row line
    const recovered = parseJikuCore(
      '[spec E11] "T"\n[[table #t]] "T"\n| "A" | { a = 1\n| "B" | "C" |\n',
    );
    expect(
      recovered.diagnostics.some((d) => d.code === "JIKU_PARSE_OBJECT_CLOSE"),
    ).toBe(true);
    expect(recovered.ast.blocks[0]?.statements).toHaveLength(1);
    expect(recovered.ast.blocks[0]?.statements[0]).toMatchObject({
      kind: "pipe_row",
      cells: [
        { kind: "string", value: "B" },
        { kind: "string", value: "C" },
      ],
    });
  });

  test("excludes | from ref literals and enforces JSON-strict control char and leading-zero rules", () => {
    // &REF immediately before | must not swallow the pipe delimiter
    const refPipe = parseJikuCore(
      `[spec RP-1] "T"\n[[table #t]] "T"\n|&SPEC-1#blk|\n`,
    );
    expect(refPipe.diagnostics).toEqual([]);
    expect(refPipe.ast.blocks[0]?.statements[0]).toMatchObject({
      kind: "pipe_row",
      cells: [{ kind: "ref", value: "SPEC-1#blk" }],
    });

    // Unescaped ASCII control chars (0x00..0x1f) in single-line strings are rejected
    for (const ch of ["\t", "\u0000", "\u001f"]) {
      const res = parseJikuCore(
        `[spec CTRL] "T"\n[[custom #c]] "C"\nx = "a${ch}b"\n`,
      );
      expect(
        res.diagnostics.some((d) => d.code === "JIKU_LEX_CONTROL_CHAR"),
      ).toBe(true);
    }

    // Leading zeros in numeric literals are rejected while valid 0 / -0 / 0.5 / 1e05 pass
    for (const bad of ["00", "01", "-01", "01.5", "00e2"]) {
      const res = parseJikuCore(
        `[spec LZ] "T"\n[[custom #c]] "C"\nx = ${bad}\n`,
      );
      expect(
        res.diagnostics.some((d) => d.code === "JIKU_LEX_LEADING_ZERO"),
        `expected JIKU_LEX_LEADING_ZERO for ${bad}`,
      ).toBe(true);
    }
    for (const ok of ["0", "-0", "0.5", "-0.25", "1e05", "1e-05", "10"]) {
      const res = parseJikuCore(
        `[spec OKN] "T"\n[[custom #c]] "C"\nx = ${ok}\n`,
      );
      expect(res.diagnostics, `expected valid number for ${ok}`).toEqual([]);
    }
  });

  test("enforces EBNF alignment for raw fences in pipe cells, header strings, and header placement", () => {
    // Raw fenced string directly inside a pipe cell is rejected (InlineValue only)
    const pipeFence = parseJikuCore(
      `[spec PF] "T"\n[[table #t]] "T"\n| """\nhello\n"""\n| "ok" |\n`,
    );
    expect(pipeFence.diagnostics.map((d) => d.code)).toEqual([
      "JIKU_PARSE_VALUE",
    ]);
    expect(pipeFence.ast.blocks[0]?.statements).toHaveLength(1);

    // Raw fenced string in single-line header/directive string positions is rejected
    const headerFence = parseJikuCore(`[spec HF] """\ntitle\n"""\n`);
    expect(
      headerFence.diagnostics.some((d) => d.code === "JIKU_PARSE_SPEC_TITLE"),
    ).toBe(true);

    const blockFence = parseJikuCore(
      `[spec BF] "T"\n[[markdown #m]] """\nheading\n"""\n`,
    );
    expect(
      blockFence.diagnostics.some((d) => d.code === "JIKU_PARSE_BLOCK_TITLE"),
    ).toBe(true);

    const edgeFence = parseJikuCore(
      `[spec EF] "T"\n[[custom #c]] "ER"\na -- b : """\nlabel\n"""\n`,
    );
    expect(
      edgeFence.diagnostics.some((d) => d.code === "JIKU_PARSE_EDGE_LABEL"),
    ).toBe(true);

    // DocHeader must precede top-level PropertyStmt
    const lateHeader = parseJikuCore(`version = 1\n[spec LH] "Late"\n`);
    expect(
      lateHeader.diagnostics.some((d) => d.code === "JIKU_PARSE_STRAY_SECTION"),
    ).toBe(true);

    // true.foo parses as symbol; true = 1 parses as key segment and quotes canonically
    const reserved = parseJikuCore(
      `[spec RS] "T"\n[[custom #c]] "C"\ns = true.foo\ntrue = 1\n`,
    );
    expect(reserved.diagnostics).toEqual([]);
    expect(reserved.ast.blocks[0]?.statements[0]).toMatchObject({
      kind: "property",
      key: ["s"],
      value: { kind: "symbol", value: "true.foo" },
    });
    expect(formatJikuCore(reserved.ast)).toContain('"true" = 1');

    // Adjacent [[ vs spaced [ [, undirected edges, and removed legacy statements/tokens
    const spaced = parseJikuCore(`[spec SP] "T"\n[ [markdown #m]] "T"\n`);
    expect(spaced.diagnostics.length).toBeGreaterThan(0);

    const undirected = parseJikuCore(
      `[spec UG] "T"\n[[custom #c]] "Graph"\na -- b : "links" { weight = 2 }\nindex -- col : "no soft keywords"\n`,
    );
    expect(undirected.diagnostics).toEqual([]);
    expect(undirected.ast.blocks[0]?.statements[0]).toMatchObject({
      kind: "edge",
      op: "--",
      from: { kind: "node", value: "a" },
      to: { kind: "node", value: "b" },
      label: "links",
    });
    expect(formatJikuCore(undirected.ast)).toContain('a -- b : "links" { weight = 2 }');

    // Removed tokens and single-block statements are rejected by Layer 1
    expect(lexJiku("!").diagnostics.map((d) => d.code)).toContain("JIKU_LEX_UNEXPECTED_CHAR");
    for (const legacy of [
      "col id : uuid",
      "index ix (id)",
      "fk (a) -> b(id)",
      "state draft \"desc\"",
      "crud orders : R",
      "perm admin = allow",
      "journey #j \"t\" : a -> b",
      "a (1) -- (1) b : \"r\"",
    ]) {
      const res = parseJikuCore(`[spec LG] "T"\n[[custom #c]] "C"\n${legacy}\n`);
      expect(res.diagnostics.length, legacy).toBeGreaterThan(0);
    }

    // Frozen Layer 1 AST/token inventories
    expect(JIKU_STATEMENT_KINDS).toEqual(["property", "edge", "pipe_row", "pipe_sep"]);
    expect(JIKU_EDGE_OPERATORS).toEqual(["->", "--"]);
    expect(JIKU_VALUE_KINDS).toHaveLength(10);
    expect(JIKU_TOKEN_KINDS).toHaveLength(26);
  });
});

test("diff preserves decision row order and treats header properties consistently", () => {
  const rule = (value: string) => `| "condition" => "${value}" |`;
  const oldRules = [rule("allow"), rule("deny"), rule("allow")];
  const newRules = [rule("deny"), rule("allow"), rule("allow")];
  const page = (metadata: string, rules: string[]) =>
    parseJikuCore(`[spec A] "A"${metadata}\n[[decision_table #d]] "D"\n| "c" => "o" |\n| --- => --- |\n${rules.join("\n")}\n`).ast;
  const result = diffJikuAst(page(" { description = ? }", oldRules), page('\ndescription = "ok"', newRules));
  expect(result.headerChanges).toEqual(["- description = ?", '+ description = "ok"']);
  expect(result.tbdChanges).toMatchObject([{ path: "document.description", action: "resolved" }]);
  expect(result.blockChanges[0]?.statementChanges).toEqual([
    `- ${rule("allow")}`, `- ${rule("deny")}`, `+ ${rule("deny")}`, `+ ${rule("allow")}`,
  ]);
  expect(diffJikuAst(page(" { description = ? }", []), page("\ndescription = ?", [])).headerChanged).toBe(false);
});

test("TBD paths distinguish literal keys inside list objects from nested properties", () => {
  const before = 'field = [{ "x.y" = ? "literal", x.y = ? "nested" }]\n';
  const after = 'field = [{ "x.y" = "A", x = { y = "B" } }]\n';
  const diff = diffJikuAst(parseJikuCore(before).ast, parseJikuCore(after).ast);
  expect(diff.tbdChanges).toEqual([
    { path: 'document.field[0]."x.y"', action: "resolved", fromNote: "literal", resolvedValue: '"A"' },
    { path: "document.field[0].x.y", action: "resolved", fromNote: "nested", resolvedValue: '"B"' },
  ]);
});

test("anonymous sections with attributes keep their identity when earlier sections are inserted", () => {
  const page = (extra: string) =>
    parseJikuCore(
      `[spec A] "A"\n[[data_model #m]] "M"\nmode = physical\n` +
        `[table #a] "A"\n${extra}[fk] { columns = [x], table = t, references = [id] }\n` +
        `[table #b] "B"\n[fk] { columns = [y], table = t, references = [id] }\n`,
    ).ast;
  const result = diffJikuAst(page(""), page("[index #ix_a] { columns = [x] }\n"));
  const sections = result.blockChanges[0]?.sectionChanges ?? [];
  // Only the inserted index is added; both foreign keys are matched by content
  // and merely shift position.
  expect(sections.filter((s) => s.action !== "modified" || s.statementChanges.length > 0)).toEqual([
    expect.objectContaining({ key: "index#ix_a", action: "added" }),
  ]);
  expect(sections.map((s) => s.key)).toContain(
    "fk{ columns = [x], table = t, references = [id] }",
  );
});

test("an unspaced a--b line suggests writing the undirected edge with spaces", () => {
  const { diagnostics } = parseJikuCore(
    `[spec A] "A"\n[[data_model #m]] "M"\n[relations]\ntenant--order : "owns"\n`,
  );
  const parseError = diagnostics.find((d) => d.code === "JIKU_PARSE_STATEMENT");
  expect(parseError?.message).toContain("tenant--order");
  expect(parseError?.message).toContain("a -- b");

  // Identifiers containing `--` remain valid on their own.
  const valid = parseJikuCore(`[spec A] "A"\n[[x-demo #d]] "D"\nhome--screen -> next : "go"\n`);
  expect(valid.diagnostics).toEqual([]);
});
