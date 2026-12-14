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

const page = (key: string, body: string) =>
  `[spec ${key}] "頁"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = "${body}"\n`;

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
  await writeFile(b, page("B", "対象"));
  const uri = pathToFileURL(a).href;
  const { lsp, diagnosticsFor } = server();
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didOpen",
    params: { textDocument: { uri, text: page("A", "[有](spec://B#body) [欠](spec://B#gone) [自](spec://A#none)") } },
  });
  expect(diagnosticsFor(uri).map((d: any) => [d.severity, d.code, d.message])).toEqual([
    [2, "JIKU_REF_NOT_FOUND", "入力内に参照先が見つかりません（spec://B#gone）。"],
    [1, "JIKU_REF_NOT_FOUND", "入力内に参照先が見つかりません（spec://A#none）。"],
  ]);
  // A syntax error carries its span.
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: '[spec A] "頁"\n[[markdown' }] },
  });
  const [error] = diagnosticsFor(uri);
  expect(error.severity).toBe(1);
  expect(error.range.start.line).toBe(1);
  // Saving a neighbour revalidates open pages in the directory.
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri }, contentChanges: [{ text: page("A", "[欠](spec://B#gone)") }] },
  });
  expect(diagnosticsFor(uri)).toHaveLength(1);
  await writeFile(b, page("B", "対象").replace("#body", "#gone"));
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
    params: { textDocument: { uri: "untitled:1", text: page("A", "[他](spec://Z)") } },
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
  open('[spec A]   "頁"\n// keep\n[[markdown #body]] "本文"\nbody = "x"');
  expect(format(1)).toEqual([
    {
      range: { start: { line: 0, character: 0 }, end: { line: 3, character: 10 } },
      newText: '[spec A] "頁"\nversion = 1\n\n// keep\n[[markdown #body]] "本文"\nbody = """markdown\nx\n"""\n',
    },
  ]);
  open('[spec A] "頁"\nversion = 1\n\n// keep\n[[markdown #body]] "本文"\nbody = """markdown\nx\n"""\n');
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
  // A body that is not JSON gets a parse error, and the next message is still read.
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
  lsp.handle({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri, text: page("A", "x") } } });
  const change = (text: string) =>
    lsp.handle({ jsonrpc: "2.0", method: "textDocument/didChange", params: { textDocument: { uri }, contentChanges: [{ text }] } });
  change('[spec A] "頁"\n[[markdown');
  change('[spec A] "頁"\n[[mark');
  change(page("A", "y"));
  const published = () => sent.filter((m) => m.method === "textDocument/publishDiagnostics").length;
  expect(published()).toBe(1); // didOpen only
  await Bun.sleep(80);
  expect(published()).toBe(2);
  expect(diagnosticsFor(uri)).toEqual([]);
  // Closing cancels a pending check.
  change('[spec A] "頁"\n[[markdown');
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

  const reqSrc = `[spec REQ] "送料要件と用語"
version = 1

[[requirements #reqs]] "機能要件"
[req #R1]
goal = "有料会員の送料を無料にする"
rationale = "継続率向上のため"

[[glossary_items #terms]] "基本用語"
[term #member] "会員"
definition = "登録済みの正規利用者"
avoid = ["顧客"]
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

[[markdown #note]] "補足"
body = "詳細は [要件](spec://REQ#reqs.R1) と [用語集](spec://REQ#terms) と [送料](spec://RULES#fee) を参照。"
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
  // Cross-directory reference &REQ#reqs.R1 resolves via jiku.json with 0 diagnostics!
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
    "補足",
  ]);

  // 2. Hover on cross-directory requirement reference &REQ#reqs.R1 (line 19)
  const hoverRes = request(3, "textDocument/hover", {
    textDocument: { uri: rulesUri },
    position: { line: 19, character: 25 },
  });
  expect((hoverRes?.result as any).contents.value).toContain("有料会員の送料を無料にする");
  expect((hoverRes?.result as any).contents.value).toContain("継続率向上のため");

  // 3. Hover on block type [[decision_table #fee]] (line 3)
  const blockHover = request(4, "textDocument/hover", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 5 },
  });
  expect((blockHover?.result as any).contents.value).toContain("decision_table");

  // 4. Go to definition from &REQ#reqs.R1 -> REQ.jiku line 4
  const defRes = request(5, "textDocument/definition", {
    textDocument: { uri: rulesUri },
    position: { line: 19, character: 25 },
  });
  expect(defRes?.result).toMatchObject({
    uri: reqUri,
    range: { start: { line: 4 } },
  });

  // 5. Find all references for #fee (decl + &RULES#fee + spec://RULES#fee = 3)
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

  // Invalid rename identifier is rejected cleanly with JSON-RPC error
  const badRename = request(9, "textDocument/rename", {
    textDocument: { uri: rulesUri },
    position: { line: 3, character: 18 },
    newName: "123-bad",
  });
  expect(badRename?.error?.code).toBe(-32602);

  // 7. Completions: block types, sections, &spec_key#, and cloud service IDs
  const compText = `${rulesSrc}
[[dec
[[state_transitions #st]] "状態"
[inv
[[architecture #arch]] "構成"
[node #web] "Web"
service = aws.c
[[markdown #ref_test]] "補完"
body = "&REQ#reqs."
`;
  lsp.handle({
    jsonrpc: "2.0",
    method: "textDocument/didChange",
    params: { textDocument: { uri: rulesUri }, contentChanges: [{ text: compText }] },
  });
  const lines = compText.split("\n");
  const blockLine = lines.findIndex((l) => l === "[[dec");
  const secLine = lines.findIndex((l) => l === "[inv");
  const svcLine = lines.findIndex((l) => l === "service = aws.c");
  const refLine = lines.findIndex((l) => l === 'body = "&REQ#reqs."');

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

  const svcComp = request(12, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: svcLine, character: "service = aws.c".length },
  });
  expect((svcComp?.result as any[]).map((i) => i.label)).toContain("aws.cloudfront");

  const refComp = request(13, "textDocument/completion", {
    textDocument: { uri: rulesUri },
    position: { line: refLine, character: 'body = "&REQ#reqs.'.length },
  });
  expect((refComp?.result as any[]).map((i) => i.label)).toContain("reqs.R1");
});

