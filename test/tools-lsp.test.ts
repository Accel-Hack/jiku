import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  findJikuConfig,
  JIKU_CONFIG_FILENAME,
  loadJikuConfig,
  resolveProjectInputPaths,
} from "@jiku-lang/jiku/tools/config";
import {
  JikuLanguageServer,
  type LspMessage,
  runLanguageServer,
  toLspDiagnostic,
} from "@jiku-lang/jiku/tools/lsp";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-lsp-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const page = (key: string, refLine = "") =>
  `[spec ${key}] "頁"\nversion = 1\n\n[[acceptance_criteria #body]] "本文"\n[scenario] "S"\ngiven = "g"\nwhen = "w"\nthen = "t"\n${refLine}`;

function server(debounceMs = 0) {
  const sent: LspMessage[] = [];
  const lsp = new JikuLanguageServer((m) => sent.push(m), { debounceMs });
  const diagnosticsFor = (uri: string) =>
    sent.filter((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri).at(-1)?.params
      .diagnostics;
  return { lsp, sent, diagnosticsFor };
}

test("tool diagnostics map to LSP positions, severities and source (tooling.md 7)", () => {
  const span = { start: { line: 2, col: 3, offset: 9 }, end: { line: 2, col: 7, offset: 13 } };
  expect(toLspDiagnostic({ code: "JIKU_X", severity: "error", message: "m", span })).toEqual({
    range: { start: { line: 1, character: 2 }, end: { line: 1, character: 6 } },
    severity: 1,
    code: "JIKU_X",
    source: "jiku",
    message: "m",
  });
  expect(toLspDiagnostic({ code: "JIKU_X", severity: "warning", message: "m" }).range).toEqual({
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  });
  expect(toLspDiagnostic({ code: "JIKU_X", severity: "info", message: "m" }).severity).toBe(3);
  const first = { start: { line: 1, col: 1, offset: 0 }, end: { line: 1, col: 2, offset: 1 } };
  expect(toLspDiagnostic({ code: "JIKU_X", severity: "error", message: "m", span: first }, { bomInText: true }).range)
    .toEqual({ start: { line: 0, character: 1 }, end: { line: 0, character: 2 } });
});

test("initialize announces UTF-16 positions, full sync and formatting", () => {
  const { lsp, sent } = server();
  lsp.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  expect(sent[0]).toMatchObject({
    id: 1,
    result: {
      capabilities: { positionEncoding: "utf-16", textDocumentSync: { change: 1 }, documentFormattingProvider: true },
    },
  });
  lsp.handle({ jsonrpc: "2.0", id: 2, method: "workspace/unknown" });
  expect(sent[1]).toMatchObject({ id: 2, error: { code: -32601 } });
  expect(lsp.exitCode).toBe(1);
  lsp.handle({ jsonrpc: "2.0", id: 3, method: "shutdown" });
  expect(lsp.exitCode).toBe(0);
});

test("diagnostics use unsaved text and saved neighbours in the same directory", async () => {
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  await writeFile(b, page("B"));
  const uri = pathToFileURL(a).href;
  const { lsp, diagnosticsFor } = server();
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: {
      textDocument: {
        uri,
        text: page(
          "A",
          'ref = &B#body\n[case #c1]\ninput.k = "a"\nexpected = "ok"\nrequirement_ref = &B#gone\n[case #c2]\ninput.k = "b"\nexpected = "ok"\nrequirement_ref = &A#none\n',
        ),
      },
    },
  });
  expect(diagnosticsFor(uri).map((d: any) => [d.severity, d.code, d.message])).toEqual([
    [2, "JIKU_REF_NOT_FOUND", "入力内に参照先が見つかりません（spec://B#gone）。"],
    [1, "JIKU_REF_NOT_FOUND", "入力内に参照先が見つかりません（spec://A#none）。"],
  ]);
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: '[spec A] "頁"\n[[decision_table' }] },
  });
  const [error] = diagnosticsFor(uri);
  expect(error.severity).toBe(1);
  expect(error.range.start.line).toBe(1);
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: page("A", "ref = &B#gone\n") }] },
  });
  expect(diagnosticsFor(uri)).toHaveLength(1);
  await writeFile(b, page("B").replace("#body", "#gone"));
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didSave", params: { textDocument: { uri: pathToFileURL(b).href } } });
  expect(diagnosticsFor(uri)).toEqual([]);
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didClose", params: { textDocument: { uri } } });
  expect(diagnosticsFor(uri)).toEqual([]);
});

test("an untitled buffer is checked alone", () => {
  const { lsp, diagnosticsFor } = server();
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri: "untitled:1", text: page("A", "ref = &Z\n") } },
  });
  expect(diagnosticsFor("untitled:1")).toEqual([]);
});

test("formatting returns one whole-document edit, or none", () => {
  const { lsp, sent } = server();
  const uri = "untitled:f";
  const open = (text: string) =>
    lsp.handle({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri, text } } });
  const format = (id: number) => {
    lsp.handle({ jsonrpc: "2.0", id, method: "textDocument/formatting", params: { textDocument: { uri } } });
    return sent.find((m) => m.id === id)?.result;
  };
  open('[spec A]   "頁"\n// keep\n[[decision_table #body]] "本文"\n|"k"=>"v"|\n|---=>---|\n|"a"=>"b"|');
  const firstEdit = format(1) as Array<{ newText: string }>;
  expect(firstEdit).toHaveLength(1);
  expect(firstEdit[0]!.newText).toBe(
    '[spec A] "頁"\nversion = 1\n\n// keep\n[[decision_table #body]] "本文"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
  );
  open(firstEdit[0]!.newText);
  expect(format(2)).toEqual([]);
  open("[spec A");
  expect(format(3)).toEqual([]);
});

test("the stdio server frames messages with Content-Length, survives bad JSON and exits 0 after shutdown", async () => {
  const child = spawn("bun", [resolve(import.meta.dir, "../src/tools/lsp.ts")], { stdio: ["pipe", "pipe", "inherit"] });
  const frame = (m: object) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m }));
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  };
  let out = "";
  child.stdout.on("data", (c: Buffer) => (out += c.toString()));
  child.stdin.write(Buffer.from("Content-Length: 5\r\n\r\n{oops"));
  child.stdin.write(frame({ id: 1, method: "initialize", params: {} }));
  child.stdin.write(Buffer.concat([frame({ id: 2, method: "shutdown" }), frame({ method: "exit" })]));
  const code = await new Promise<number | null>((ok) => child.on("exit", ok));
  expect(code).toBe(0);
  expect(out).toContain('"positionEncoding":"utf-16"');
  expect(out).toContain('"code":-32700');
  expect(out.match(/Content-Length: \d+\r\n\r\n/g)).toHaveLength(3);
  expect(typeof runLanguageServer).toBe("function");
});

test("edits in quick succession are checked once, with the last text", async () => {
  const { lsp, sent, diagnosticsFor } = server(20);
  const uri = "untitled:d";
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri, text: page("A") } } });
  const change = (text: string) =>
    lsp.handle({ jsonrpc: "2.0", method: "textDocument/didChange", params: { textDocument: { uri }, contentChanges: [{ text }] } });
  change('[spec A] "頁"\n[[decision_table');
  change('[spec A] "頁"\n[[dec');
  change(page("A"));
  const published = () => sent.filter((m) => m.method === "textDocument/publishDiagnostics").length;
  expect(published()).toBe(1);
  await Bun.sleep(80);
  expect(published()).toBe(2);
  expect(diagnosticsFor(uri)).toEqual([]);
  change('[spec A] "頁"\n[[decision_table');
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didClose", params: { textDocument: { uri } } });
  await Bun.sleep(80);
  expect(diagnosticsFor(uri)).toEqual([]);
});

test("a message the server cannot use is answered, and the server keeps working", () => {
  const { lsp, sent, diagnosticsFor } = server();
  lsp.handle(null as unknown as LspMessage);
  expect(sent.at(-1)).toMatchObject({ id: null, error: { code: -32600 } });
  // A request with broken params gets an error response.
  lsp.handle({ jsonrpc: "2.0", id: 7, method: "textDocument/formatting", params: {} });
  expect(sent.at(-1)).toMatchObject({ id: 7, error: { code: -32602 } });
  // A broken notification is logged, not answered.
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: "untitled:x" } } });
  expect(sent.at(-1)).toMatchObject({ method: "window/logMessage", params: { type: 1 } });
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didChange", params: { textDocument: { uri: "untitled:none" }, contentChanges: [] } });
  expect(sent.at(-1)).toMatchObject({ method: "window/logMessage" });
  // Later messages are handled as usual.
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri: "untitled:ok", text: '[spec A] "頁"\n[[markdown' } },
  });
  expect(diagnosticsFor("untitled:ok").length).toBeGreaterThan(0);
});

test("LSP publishes and clears Layer 3 logic lint warnings in real time", () => {
  const { lsp, diagnosticsFor } = server();
  const uri = "untitled:logic-check";
  const buggy = `[spec LG-LSP] "ロジック検査"
version = 1

[[decision_table #rules]] "承認"
hit_policy = unique
| "ロール" | "状態" => "結果" |
| --- | --- => --- |
| "承認者" | "*" => "許可" |
| "*" | "申請中" => "拒否" |

[[state_transitions #flow]] "注文と出荷"
mode = multi

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済" { requires.axes.shipment = [shipped] }

[axis #shipment] "出荷"
initial = pending
terminal = [shipped]
pending -> shipped : "出荷" { requires.axes.payment = [paid] }

[[acceptance_criteria #ac]] "受け入れ"
[scenario] "確認"
given = "申請中"
when = "確認"
then = "許可"
ref = &LG-LSP#rules

[case #bad]
input."ロール" = "閲覧者"
input."状態" = "申請中"
expected = "許可"
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri, text: buggy } },
  });
  const initial = diagnosticsFor(uri);
  const codes = new Set(initial.map((d: any) => d.code));
  expect(codes.has("JIKU_LINT_DECISION_TABLE_CONFLICT")).toBe(true);
  expect(codes.has("JIKU_LINT_STATE_UNREACHABLE_TRANSITION")).toBe(true);
  expect(codes.has("JIKU_LINT_ACCEPTANCE_CASE_MISMATCH")).toBe(true);
  expect(initial.every((d: any) => d.severity === 2)).toBe(true);

  const fixed = `[spec LG-LSP] "ロジック検査"
version = 1

[[decision_table #rules]] "承認"
hit_policy = unique
| "ロール" | "状態" => "結果" |
| --- | --- => --- |
| "承認者" | "申請中" => "許可" |
| "閲覧者" | "申請中" => "拒否" |

[[state_transitions #flow]] "注文と出荷"
mode = multi

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済"

[axis #shipment] "出荷"
initial = pending
terminal = [shipped]
pending -> shipped : "出荷" { requires.axes.payment = [paid] }

[[acceptance_criteria #ac]] "受け入れ"
[scenario] "確認"
given = "申請中"
when = "確認"
then = "拒否"
ref = &LG-LSP#rules

[case #ok]
input."ロール" = "閲覧者"
input."状態" = "申請中"
expected = "拒否"
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: fixed }] },
  });
  expect(diagnosticsFor(uri)).toEqual([]);
});

test("jiku.json validates explicit non-recursive inputs and rejects globs/unknown keys", async () => {
  const coreDir = join(dir, "core");
  const rulesDir = join(dir, "rules");
  await mkdir(coreDir, { recursive: true });
  await mkdir(rulesDir, { recursive: true });
  const cfgPath = join(dir, JIKU_CONFIG_FILENAME);
  await writeFile(
    cfgPath,
    JSON.stringify({ inputs: ["./core", "./rules"], outDir: "./dist" }),
  );
  const sampleFile = join(coreDir, "GLOSS.jiku");
  await writeFile(sampleFile, page("GLOSS", "用語"));

  expect(findJikuConfig(coreDir)).toBe(cfgPath);
  const loaded = loadJikuConfig(cfgPath);
  expect(loaded.resolvedInputs).toEqual([coreDir, rulesDir]);
  expect(loaded.resolvedOutDir).toBe(join(dir, "dist"));

  const resolved = resolveProjectInputPaths(sampleFile);
  expect(resolved.configPath).toBe(cfgPath);
  expect(resolved.inputRoots).toEqual([coreDir, rulesDir]);

  // Glob patterns and unknown keys are rejected (rationale.md §2.7).
  const badGlob = join(dir, "bad-glob.json");
  await writeFile(badGlob, JSON.stringify({ inputs: ["specs/**/*.jiku"] }));
  expect(() => loadJikuConfig(badGlob)).toThrow(/グロブ/);

  const badKey = join(dir, "bad-key.json");
  await writeFile(badKey, JSON.stringify({ inputs: ["./core"], recursive: true }));
  expect(() => loadJikuConfig(badKey)).toThrow(/未知のキー/);
});

test("LSP scenario: multi-directory jiku.json project with completion, hover, definition, references, rename, and documentSymbol", async () => {
  const coreDir = join(dir, "core");
  const rulesDir = join(dir, "rules");
  await mkdir(coreDir, { recursive: true });
  await mkdir(rulesDir, { recursive: true });
  await writeFile(
    join(dir, JIKU_CONFIG_FILENAME),
    JSON.stringify({ inputs: ["./core", "./rules"] }),
  );

  const reqPath = join(coreDir, "REQ.jiku");
  const rulesPath = join(rulesDir, "RULES.jiku");
  const reqUri = pathToFileURL(reqPath).href;
  const rulesUri = pathToFileURL(rulesPath).href;

  const reqSrc = `[spec REQ] "送料データモデル"
version = 1

[[data_model #reqs]] "業務エンティティ"
mode = logical
[entity #R1] "有料会員の送料を無料にする" { description = "継続率向上のため" }
`;
  const rulesSrc = `[spec RULES] "送料ルール"
version = 1

[[decision_table #fee]] "送料判定"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "有料" => "無料" |

[[acceptance_criteria #ac]] "受け入れ"
[scenario] "会員送料"
given = "有料会員"
when = "計算"
then = "無料"
ref = &RULES#fee

[case #c1]
input."会員" = "有料"
expected = "無料"
requirement_ref = &REQ#reqs.R1

[[permission_matrix #perm]] "権限"
[role #admin] "管理者"
[action] "送料改定"
permissions.admin = allow
ref = &RULES#fee
`;

  await writeFile(reqPath, reqSrc);
  await writeFile(rulesPath, rulesSrc);

  const { lsp, sent, diagnosticsFor } = server();
  const request = (id: number, method: string, params: unknown) => {
    lsp.handle({ jsonrpc: "2.0", id, method, params });
    return sent.find((m) => m.id === id);
  };

  const init = request(1, "initialize", {});
  expect((init?.result as any).capabilities).toMatchObject({
    completionProvider: { triggerCharacters: expect.arrayContaining(["[", "&", "#"]) },
    hoverProvider: true,
    definitionProvider: true,
    referencesProvider: true,
    renameProvider: { prepareProvider: true },
    documentSymbolProvider: true,
  });

  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri: rulesUri, text: rulesSrc } },
  });
  expect(diagnosticsFor(rulesUri)).toEqual([]);

  // 1. Document outline symbols
  const symRes = request(2, "textDocument/documentSymbol", {
    textDocument: { uri: rulesUri },
  });
  const docSym = (symRes?.result as any[])[0];
  expect(docSym.name).toContain("RULES");
  expect(docSym.children.map((c: any) => c.name)).toEqual([
    "送料判定",
    "受け入れ",
    "権限",
  ]);

  // 2. Hover on cross-directory entity reference &REQ#reqs.R1 (line 19)
  const hoverRes = request(3, "textDocument/hover", {
    textDocument: { uri: rulesUri },
    position: { line: 19, character: 25 },
  });
  expect((hoverRes?.result as any).contents.value).toContain("継続率向上のため");

  // 3. Hover on block type [[decision_table #fee]] (line 3)
  const blockHover = request(4, "textDocument/hover", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 5 },
  });
  expect((blockHover?.result as any).contents.value).toContain("decision_table");

  // 4. Go to definition from &REQ#reqs.R1 -> REQ.jiku line 5
  const defRes = request(5, "textDocument/definition", {
    textDocument: { uri: rulesUri },
    position: { line: 19, character: 25 },
  });
  expect(defRes?.result).toMatchObject({
    uri: reqUri,
    range: { start: { line: 5 } },
  });

  // 5. Find all references for #fee (decl + &RULES#fee in ac + &RULES#fee in perm = 3)
  const refsRes = request(6, "textDocument/references", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 18 },
    context: { includeDeclaration: true },
  });
  expect((refsRes?.result as any[]).length).toBe(3);

  // 6. Prepare rename & cross-file rename of #fee -> #shipping_fee
  const prepRes = request(7, "textDocument/prepareRename", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 18 },
  });
  expect((prepRes?.result as any).placeholder).toBe("fee");

  const renameRes = request(8, "textDocument/rename", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 18 },
    newName: "shipping_fee",
  });
  const edits = (renameRes?.result as any).changes[rulesUri] as Array<{
    range: { start: { line: number; character: number }; end: { line: number; character: number } };
    newText: string;
  }>;
  expect(edits).toHaveLength(3);
  expect(edits.every((e) => e.newText === "shipping_fee")).toBe(true);

  const badRename = request(9, "textDocument/rename", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 18 },
    newName: "123-bad",
  });
  expect(badRename?.error?.code).toBe(-32602);

  // 7. Completions: block types, sections, hit_policy enum, and &spec_key#
  const compText = `${rulesSrc}
[[dec
[[state_transitions #st]] "状態"
[inv
[[decision_table #hp]] "ポリシー"
hit_policy = u
[[acceptance_criteria #ref_test]] "補完"
ref = &REQ#reqs.
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri: rulesUri }, contentChanges: [{ text: compText }] },
  });
  const lines = compText.split("\n");
  const blockLine = lines.findIndex((l) => l === "[[dec");
  const secLine = lines.findIndex((l) => l === "[inv");
  const hpLine = lines.findIndex((l) => l === "hit_policy = u");
  const refLine = lines.findIndex((l) => l === "ref = &REQ#reqs.");

  const blockComp = request(10, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: blockLine, character: 5 },
  });
  expect((blockComp?.result as any[]).map((i) => i.label)).toContain("decision_table");

  const secComp = request(11, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: secLine, character: 4 },
  });
  expect((secComp?.result as any[]).map((i) => i.label)).toContain("invariant");

  const hpComp = request(12, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: hpLine, character: "hit_policy = u".length },
  });
  expect((hpComp?.result as any[]).map((i) => i.label)).toContain("unique");

  const refComp = request(13, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: refLine, character: "ref = &REQ#reqs.".length },
  });
  expect((refComp?.result as any[]).map((i) => i.label)).toContain("reqs.R1");
});

function applyTextEdits(
  text: string,
  edits: ReadonlyArray<{
    range: { start: { line: number; character: number }; end: { line: number; character: number } };
    newText: string;
  }>,
): string {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\n") lineStarts.push(i + 1);
  }
  const toOffset = (pos: { line: number; character: number }) =>
    (lineStarts[pos.line] ?? text.length) + pos.character;
  const sorted = [...edits].sort((a, b) => toOffset(b.range.start) - toOffset(a.range.start));
  let out = text;
  for (const e of sorted) {
    out = out.slice(0, toOffset(e.range.start)) + e.newText + out.slice(toOffset(e.range.end));
  }
  return out;
}

test("LSP textDocument/codeAction provides verified CEGIS quick fixes that eliminate invariant violations, plus formal hover/completion", () => {
  const { lsp, sent, diagnosticsFor } = server();
  const request = (id: number, method: string, params: any) => {
    lsp.handle({ jsonrpc: "2.0", id, method, params });
    return sent.find((m) => m.id === id);
  };

  const init = request(1, "initialize", {});
  expect((init?.result as any).capabilities.codeActionProvider).toEqual({
    codeActionKinds: ["quickfix"],
  });

  const buggyJiku = `[spec CEGIS-LSP] "CEGIS クイックフィックス"
version = 1

[[state_transitions #flow]] "注文と決済"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #ship-requires-payment] "出荷前に決済確定が必須"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[[decision_table #rules]] "ルール"
hit_policy = first
| "tier" => "fee" |
| --- => --- |
| "*" => "free" |
| "vip" => "vip" |
`;
  const uri = pathToFileURL(join(dir, "cegis.jiku")).href;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri, text: buggyJiku } },
  });
  expect(diagnosticsFor(uri).map((d: any) => d.code)).toContain("JIKU_LINT_STATE_INVARIANT_VIOLATION");

  // Hover on temporal keyword `precedence`
  const precLine = buggyJiku.split("\n").findIndex((l) => l.startsWith("precedence.target"));
  const hoverResp = request(2, "textDocument/hover", {
    textDocument: { uri },
    position: { line: precLine, character: 2 },
  });
  expect((hoverResp?.result as any)?.contents?.value).toContain("precedence");

  // Request CEGIS quick fixes for the state_transitions block
  const caResp = request(3, "textDocument/codeAction", {
    textDocument: { uri },
    range: { start: { line: 3, character: 0 }, end: { line: 19, character: 0 } },
    context: { diagnostics: [], only: ["quickfix"] },
  });
  const actions = caResp?.result as Array<{
    title: string;
    kind: string;
    isPreferred?: boolean;
    edit: { changes: Record<string, any[]> };
  }>;
  expect(actions.length).toBeGreaterThanOrEqual(1);
  const preferred = actions.find((a) => a.isPreferred && a.title.includes("[Jiku CEGIS ✓]"));
  expect(preferred).toBeDefined();
  expect(preferred!.kind).toBe("quickfix");

  // Applying the verified quick-fix edit eliminates the invariant violation!
  const fixedJiku = applyTextEdits(buggyJiku, preferred!.edit.changes[uri]!);
  expect(fixedJiku).toContain('confirmed -> shipped : "ship" { requires.axes.payment = [captured] }');
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: fixedJiku }] },
  });
  expect(diagnosticsFor(uri).map((d: any) => d.code)).not.toContain(
    "JIKU_LINT_STATE_INVARIANT_VIOLATION",
  );

  // Request CEGIS quick fix for subsumed rule in decision_table block
  const dtStart = fixedJiku.split("\n").findIndex((l) => l.startsWith("[[decision_table #rules]]"));
  const dtCaResp = request(4, "textDocument/codeAction", {
    textDocument: { uri },
    range: { start: { line: dtStart, character: 0 }, end: { line: dtStart + 5, character: 0 } },
    context: { diagnostics: [] },
  });
  const dtActions = dtCaResp?.result as Array<{ title: string; edit: { changes: Record<string, any[]> } }>;
  expect(dtActions.some((a) => a.title.includes("subsumed"))).toBe(true);
  const subFix = dtActions.find((a) => a.title.includes("subsumed"))!;
  const cleanedJiku = applyTextEdits(fixedJiku, subFix.edit.changes[uri]!);
  expect(cleanedJiku).not.toContain('| "vip" => "vip" |');

  // Markdown-embedded ```jiku quick fix preserves surrounding prose safely!
  const mdUri = pathToFileURL(join(dir, "embedded-cegis.md")).href;
  const mdDoc = `# Order Spec

Prose mentioning confirmed -> shipped : "ship" must stay untouched.

\`\`\`jiku
[[state_transitions #order_flow]] "Order"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #no-free-ship] "No ship before capture"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
\`\`\`
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri: mdUri, text: mdDoc } },
  });
  const mdCaResp = request(5, "textDocument/codeAction", {
    textDocument: { uri: mdUri },
    range: { start: { line: 5, character: 0 }, end: { line: 22, character: 0 } },
    context: { diagnostics: [] },
  });
  const mdActions = mdCaResp?.result as Array<{ isPreferred?: boolean; edit: { changes: Record<string, any[]> } }>;
  const mdFix = mdActions.find((a) => a.isPreferred)!;
  expect(mdFix).toBeDefined();
  const fixedMd = applyTextEdits(mdDoc, mdFix.edit.changes[mdUri]!);
  expect(fixedMd).toContain('Prose mentioning confirmed -> shipped : "ship" must stay untouched.');
  expect(fixedMd).toContain('confirmed -> shipped : "ship" { requires.axes.payment = [captured] }');

  // Formal property completions inside state_transitions
  const compUri = pathToFileURL(join(dir, "formal-comp.jiku")).href;
  const compSrc = `[spec FC] "補完"
version = 1

[[state_transitions #st]] "遷移"
mode = single
initial = a
terminal = [b]
[invariant #inv1] "先行"
prec
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri: compUri, text: compSrc } },
  });
  const formalComp = request(6, "textDocument/completion", {
    textDocument: { uri: compUri },
    position: { line: 8, character: 4 },
  });
  expect((formalComp?.result as any[]).map((i) => i.label)).toContain("precedence.target");
});


