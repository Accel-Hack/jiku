import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import { blockManifest, blockManifestByType } from "@jiku-lang/jiku/block-manifest";
import { cloudServiceCatalog, type SpecDocument } from "@jiku-lang/jiku/document";
import { isMarkdownFilePath, validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { parseJikuCore } from "../core";
import type {
  JikuBlockNode,
  JikuDocumentAst,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "../core/types";

type LspPosition = { line: number; character: number };
type LspRange = { start: LspPosition; end: LspPosition };
type LspLocation = { uri: string; range: LspRange };
type LspTextEdit = { range: LspRange; newText: string };
type LspWorkspaceEdit = { changes: Record<string, LspTextEdit[]> };

type LspCompletionItem = {
  label: string;
  kind: number;
  detail?: string;
  documentation?: { kind: "markdown"; value: string };
  insertText?: string;
};

type LspHover = {
  contents: { kind: "markdown"; value: string };
  range?: LspRange;
};

type LspDocumentSymbol = {
  name: string;
  detail?: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
  children?: LspDocumentSymbol[];
};

export type WorkspaceSourceEntry = {
  uri: string;
  path: string;
  text: string;
};

type AnchorDefinition = {
  uri: string;
  specKey: string;
  anchor?: string; // undefined = page spec_key declaration
  blockId?: string;
  childId?: string;
  blockType?: string;
  sectionKind?: string;
  title: string;
  detail?: string;
  /** Full header/declaration span. */
  declRange: LspRange;
  /** Tight span of the identifier token itself (specKey, blockId, or childId) for rename. */
  nameRange: LspRange;
};

type RefOccurrence = {
  uri: string;
  sourceSpecKey?: string;
  targetSpecKey: string;
  targetAnchor?: string;
  kind: "amp" | "uri" | "local_block_ref";
  /** Range of the whole reference token / URI. */
  range: LspRange;
  /** Range of the specKey segment (if present in source, i.e. not &self). */
  specKeyRange?: LspRange;
  /** Range of the anchor segment after `#` (or blockId for local_block_ref). */
  anchorRange?: LspRange;
};

type IndexedDocument = {
  uri: string;
  path: string;
  text: string;
  normalized: string;
  bomInText: boolean;
  lineStarts: number[];
  ast: JikuDocumentAst;
  document?: SpecDocument;
  specKey?: string;
  title?: string;
  definitions: AnchorDefinition[];
  references: RefOccurrence[];
};

type WorkspaceIndex = {
  byUri: Map<string, IndexedDocument>;
  bySpecKey: Map<string, IndexedDocument>;
  definitionsByTarget: Map<string, AnchorDefinition>;
  allReferences: RefOccurrence[];
};

const VALID_ID_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const VALID_SPEC_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** Known child section kinds per standard block type (lowering.md §4). */
const BLOCK_SECTION_KINDS: Record<string, readonly { kind: string; detail: string }[]> = {
  links: [{ kind: "link", detail: "リンク項目 ([link] \"タイトル\")" }],
  disclosure: [{ kind: "item", detail: "折りたたみ項目 ([item] \"見出し\")" }],
  checklist: [{ kind: "item", detail: "チェック項目 ([item #id] \"項目\")" }],
  open_questions: [{ kind: "question", detail: "未決事項 ([question] \"質問\")" }],
  glossary_items: [{ kind: "term", detail: "用語定義 ([term #id] \"用語\")" }],
  field_definitions: [{ kind: "field", detail: "項目定義 ([field #id] \"項目名\")" }],
  runbook: [{ kind: "step", detail: "手順 ([step #id] \"タイトル\")" }],
  config_definitions: [{ kind: "config", detail: "設定項目 ([config \"KEY\"])" }],
  code_tabs: [{ kind: "tab", detail: "コードタブ ([tab] \"タイトル\")" }],
  requirements: [{ kind: "req", detail: "要件項目 ([req #id])" }],
  impact_analysis: [{ kind: "finding", detail: "影響箇所 ([finding])" }],
  record_layout: [{ kind: "field", detail: "レコード項目 ([field] \"名前\")" }],
  image: [{ kind: "annotation", detail: "注釈 ([annotation] \"説明\")" }],
  diagram: [
    { kind: "node", detail: "ノード補足 ([node \"ID\"] \"概要\")" },
    { kind: "edge", detail: "エッジ補足 ([edge \"ID\"] \"概要\")" },
  ],
  acceptance_criteria: [
    { kind: "scenario", detail: "シナリオ ([scenario] \"タイトル\")" },
    { kind: "case", detail: "テストケース ([case #id])" },
  ],
  api_operation: [
    { kind: "param", detail: "パラメータ ([param \"name\"])" },
    { kind: "request_body", detail: "リクエストボディ ([request_body] \"説明\")" },
    { kind: "response", detail: "レスポンス ([response \"200\"] \"説明\")" },
    { kind: "header", detail: "レスポンスヘッダ ([header \"X-Name\"])" },
  ],
  use_case: [
    { kind: "step", detail: "基本フロー手順 ([step #id])" },
    { kind: "extension", detail: "代替・例外フロー ([extension #id])" },
  ],
  slo_targets: [
    { kind: "target", detail: "SLO 目標 ([target] \"指標\")" },
    { kind: "alert", detail: "アラート条件 ([alert])" },
  ],
  decision_record: [{ kind: "alternative", detail: "代替案 ([alternative] \"案\")" }],
  compare: [
    { kind: "left", detail: "比較対象（左） ([left] \"案A\")" },
    { kind: "right", detail: "比較対象（右） ([right] \"案B\")" },
  ],
  report_layout: [
    { kind: "section", detail: "帳票セクション ([section] \"見出し\")" },
    { kind: "field", detail: "帳票項目 ([field #id] \"項目名\")" },
  ],
  screen_layout: [{ kind: "region", detail: "画面領域 ([region #id] \"見出し\")" }],
  state_transitions: [
    { kind: "axis", detail: "状態軸 (multi) ([axis #id] \"軸名\")" },
    { kind: "state", detail: "状態説明 ([state #name] \"説明\")" },
    { kind: "flag", detail: "単発フラグ ([flag #id] \"フラグ名\")" },
    { kind: "invariant", detail: "禁止状態不変条件 ([invariant #id] \"説明\")" },
    { kind: "transitions", detail: "遷移一覧 (single) ([transitions])" },
  ],
  screen_flow: [
    { kind: "group", detail: "画面グループ ([group #id] \"グループ名\")" },
    { kind: "screen", detail: "画面 ([screen #id] \"画面名\")" },
    { kind: "mock_action", detail: "モック操作 ([mock_action])" },
    { kind: "journey", detail: "代表ジャーニー ([journey #id] \"タイトル\")" },
    { kind: "transitions", detail: "画面遷移 ([transitions])" },
  ],
  data_model: [
    { kind: "group", detail: "テーブルグループ ([group #id] \"グループ\")" },
    { kind: "table", detail: "物理テーブル ([table #name] \"説明\")" },
    { kind: "index", detail: "インデックス ([index #idx_name])" },
    { kind: "fk", detail: "外部キー ([fk])" },
    { kind: "entity", detail: "論理エンティティ ([entity #id] \"名前\")" },
    { kind: "relations", detail: "論理リレーション ([relations])" },
  ],
  job_flow: [
    { kind: "group", detail: "ジョブグループ ([group #id] \"グループ\")" },
    { kind: "job", detail: "ジョブ ([job #id] \"ジョブ名\")" },
    { kind: "step", detail: "ジョブ内ステップ ([step #id] \"手順\")" },
    { kind: "triggers", detail: "トリガー遷移 ([triggers])" },
  ],
  crud_matrix: [
    { kind: "resource", detail: "データ資源 ([resource #id] \"資源名\")" },
    { kind: "function", detail: "機能 ([function #id] \"機能名\")" },
  ],
  permission_matrix: [
    { kind: "role", detail: "ロール ([role #id] \"ロール名\")" },
    { kind: "action", detail: "操作権限 ([action] \"操作名\")" },
  ],
  architecture: [
    { kind: "node", detail: "構成ノード ([node #id] \"ノード名\")" },
    { kind: "env", detail: "環境 (environments) ([env] \"環境名\")" },
    { kind: "connections", detail: "接続一覧 ([connections])" },
  ],
  swimlane: [
    { kind: "step", detail: "業務ステップ ([step #id] \"タイトル\")" },
    { kind: "handoffs", detail: "受け渡し遷移 ([handoffs])" },
  ],
  data_flow: [
    { kind: "stage", detail: "パイプライン工程 ([stage #id] \"工程名\")" },
    { kind: "flows", detail: "データフロー ([flows])" },
    { kind: "mapping", detail: "項目マッピング (mapping) ([mapping])" },
  ],
};

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function normalizeSource(text: string): { normalized: string; bomInText: boolean } {
  const bomInText = text.startsWith("\ufeff");
  const withoutBom = bomInText ? text.slice(1) : text;
  const normalized = withoutBom.includes("\r")
    ? withoutBom.replaceAll("\r\n", "\n").replaceAll("\r", "\n")
    : withoutBom;
  return { normalized, bomInText };
}

function offsetToLspPosition(
  lineStarts: readonly number[],
  offset: number,
  bomInText: boolean,
): LspPosition {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return {
    line: lo,
    character: offset - lineStarts[lo]! + (bomInText && lo === 0 ? 1 : 0),
  };
}

function lspPositionToOffset(
  lineStarts: readonly number[],
  textLength: number,
  pos: LspPosition,
  bomInText: boolean,
): number {
  const line = Math.max(0, Math.min(pos.line, lineStarts.length - 1));
  const lineStart = lineStarts[line]!;
  const lineEnd = line + 1 < lineStarts.length ? lineStarts[line + 1]! - 1 : textLength;
  const col = Math.max(0, pos.character - (bomInText && line === 0 ? 1 : 0));
  return Math.min(lineStart + col, lineEnd);
}

function spanToRange(span: JikuSpan, bomInText: boolean): LspRange {
  return {
    start: {
      line: span.start.line - 1,
      character: span.start.col - 1 + (bomInText && span.start.line === 1 ? 1 : 0),
    },
    end: {
      line: span.end.line - 1,
      character: span.end.col - 1 + (bomInText && span.end.line === 1 ? 1 : 0),
    },
  };
}

function offsetsToRange(
  lineStarts: readonly number[],
  startOffset: number,
  endOffset: number,
  bomInText: boolean,
): LspRange {
  return {
    start: offsetToLspPosition(lineStarts, startOffset, bomInText),
    end: offsetToLspPosition(lineStarts, endOffset, bomInText),
  };
}

function positionInRange(pos: LspPosition, range: LspRange): boolean {
  if (pos.line < range.start.line || pos.line > range.end.line) return false;
  if (pos.line === range.start.line && pos.character < range.start.character) return false;
  if (pos.line === range.end.line && pos.character > range.end.character) return false;
  return true;
}

function targetKey(specKey: string, anchor?: string): string {
  return anchor ? `${specKey}#${anchor}` : specKey;
}

function findTokenRangeInSlice(
  normalized: string,
  lineStarts: readonly number[],
  bomInText: boolean,
  span: JikuSpan | undefined,
  needle: string,
  prefix = "",
): LspRange {
  if (!span) return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  const slice = normalized.slice(span.start.offset, span.end.offset);
  const full = `${prefix}${needle}`;
  const idx = slice.indexOf(full);
  if (idx >= 0) {
    const startOffset = span.start.offset + idx + prefix.length;
    return offsetsToRange(lineStarts, startOffset, startOffset + needle.length, bomInText);
  }
  return spanToRange(span, bomInText);
}

function sectionAnchorId(block: JikuBlockNode, section: JikuSectionNode): string | undefined {
  if (!section.id) return undefined;
  // Strictly mirrors itemTargets() in src/specs/spec-link.ts so LSP only completes valid anchors.
  switch (block.type) {
    case "requirements":
      return section.kind === "req" ? section.id : undefined;
    case "field_definitions":
      return section.kind === "field" ? section.id : undefined;
    case "acceptance_criteria":
      return section.kind === "case" ? section.id : undefined;
    case "screen_flow":
      return section.kind === "screen" ? section.id : undefined;
    case "screen_layout":
      return section.kind === "region" ? section.id : undefined;
    case "state_transitions":
      return section.kind === "axis" || section.kind === "flag" ? section.id : undefined;
    case "architecture":
      return section.kind === "node" ? section.id : undefined;
    case "data_model":
      return section.kind === "table" || section.kind === "entity" ? section.id : undefined;
    case "data_flow":
      return section.kind === "stage" ? section.id : undefined;
    case "report_layout":
      return section.kind === "field" ? section.id : undefined;
    default:
      return undefined;
  }
}

function collectAstRefValues(
  value: JikuValue,
  out: { body: string; span: JikuSpan }[],
): void {
  if (value.kind === "ref" && value.span) {
    out.push({ body: value.value, span: value.span });
    return;
  }
  if (value.kind === "list" || value.kind === "tuple") {
    for (const item of value.items) collectAstRefValues(item, out);
  } else if (value.kind === "object") {
    for (const entry of value.entries) collectAstRefValues(entry.value, out);
  }
}

function collectBlockAstRefs(
  stmts: readonly JikuStatement[],
  out: { body: string; span: JikuSpan }[],
): void {
  for (const stmt of stmts) {
    if (stmt.kind === "property") {
      collectAstRefValues(stmt.value, out);
    } else if (stmt.kind === "edge") {
      if (stmt.to.kind === "ref" && stmt.span) {
        out.push({ body: stmt.to.value, span: stmt.span });
      }
      if (stmt.attrs) collectAstRefValues(stmt.attrs, out);
    } else if (stmt.kind === "pipe_row") {
      for (const cell of stmt.cells) collectAstRefValues(cell, out);
      for (const cell of stmt.outcomes ?? []) collectAstRefValues(cell, out);
      if (stmt.attrs) collectAstRefValues(stmt.attrs, out);
    }
  }
}

function indexDocument(entry: WorkspaceSourceEntry): IndexedDocument {
  const { normalized, bomInText } = normalizeSource(entry.text);
  const lineStarts = computeLineStarts(normalized);
  const validated = validateJikuInput(entry.text, {
    allowTbd: true,
    filePath: entry.path,
  });
  const ast =
    validated.ast.header || isMarkdownFilePath(entry.path)
      ? validated.ast
      : parseJikuCore(entry.text).ast;
  const specKey = ast.header?.specKey ?? validated.document?.spec_key;
  const title = ast.header?.title ?? validated.document?.title;

  const definitions: AnchorDefinition[] = [];
  const references: RefOccurrence[] = [];

  // Map rich hover documentation for blocks and addressable items.
  const itemHoverByAnchor = new Map<string, string>();
  const blockHoverById = new Map<string, string>();
  if (validated.document) {
    for (const block of validated.document.blocks) {
      if (block.type === "glossary_items") {
        const preview = block.items
          .slice(0, 5)
          .map((item) => {
            const avoid =
              item.avoid && item.avoid.length > 0
                ? `（禁止: ${item.avoid.join(", ")}）`
                : "";
            return `- **${item.term}**: ${item.definition}${avoid}`;
          })
          .join("\n");
        if (preview) blockHoverById.set(block.id, preview);
      } else if (block.type === "requirements") {
        for (const req of block.items) {
          const extra = req.rationale ? `\n\n理由: ${req.rationale}` : "";
          itemHoverByAnchor.set(`${block.id}.${req.id}`, `${req.goal}${extra}`);
        }
      } else if (block.type === "field_definitions") {
        for (const f of block.fields) {
          if (f.id) {
            itemHoverByAnchor.set(
              `${block.id}.${f.id}`,
              `${f.name} (\`${f.type}\`, ${f.required ? "必須" : "任意"})`,
            );
          }
        }
      }
    }
  }

  if (ast.header && specKey) {
    const declRange = ast.header.span
      ? spanToRange(ast.header.span, bomInText)
      : { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const nameRange = findTokenRangeInSlice(
      normalized,
      lineStarts,
      bomInText,
      ast.header.span,
      specKey,
      "spec ",
    );
    definitions.push({
      uri: entry.uri,
      specKey,
      title: title ?? specKey,
      declRange,
      nameRange,
    });
  }

  const astRefs: { body: string; span: JikuSpan }[] = [];
  for (const attr of ast.header?.attrs?.entries ?? []) {
    collectAstRefValues(attr.value, astRefs);
  }
  collectBlockAstRefs(ast.properties, astRefs);

  for (const block of ast.blocks) {
    const blockDeclRange = block.span
      ? spanToRange(block.span, bomInText)
      : { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    if (specKey && block.id) {
      const label =
        block.type in blockSearchTypeLabels
          ? blockSearchTypeLabels[block.type as keyof typeof blockSearchTypeLabels]
          : block.type;
      const nameRange = findTokenRangeInSlice(
        normalized,
        lineStarts,
        bomInText,
        block.span,
        block.id,
        "#",
      );
      const extraHover = blockHoverById.get(block.id);
      definitions.push({
        uri: entry.uri,
        specKey,
        anchor: block.id,
        blockId: block.id,
        blockType: block.type,
        title: block.title || block.id,
        detail: extraHover
          ? `${label} (\`${block.type}\`)\n\n${extraHover}`
          : `${label} (\`${block.type}\`)`,
        declRange: blockDeclRange,
        nameRange,
      });
    }

    for (const attr of block.attrs?.entries ?? []) {
      collectAstRefValues(attr.value, astRefs);
    }
    collectBlockAstRefs(block.statements, astRefs);

    // Same-page block reference properties (`fields = f`, `left = a`, `right = b`).
    if (specKey) {
      const localRefKeys =
        block.type === "html" || block.type === "screen_layout"
          ? new Set(["fields"])
          : block.type === "split_view"
            ? new Set(["left", "right"])
            : undefined;
      if (localRefKeys) {
        const inspectProp = (key: string, val: JikuValue) => {
          if (!localRefKeys.has(key) || !val.span) return;
          if (val.kind === "symbol" || val.kind === "string") {
            const targetId = val.value;
            const range = spanToRange(val.span, bomInText);
            const anchorRange =
              val.kind === "string"
                ? offsetsToRange(
                    lineStarts,
                    val.span.start.offset + 1,
                    Math.max(val.span.start.offset + 1, val.span.end.offset - 1),
                    bomInText,
                  )
                : range;
            references.push({
              uri: entry.uri,
              sourceSpecKey: specKey,
              targetSpecKey: specKey,
              targetAnchor: targetId,
              kind: "local_block_ref",
              range,
              anchorRange,
            });
          }
        };
        for (const attr of block.attrs?.entries ?? []) {
          if (attr.key.length === 1) inspectProp(attr.key[0]!, attr.value);
        }
        for (const stmt of block.statements) {
          if (stmt.kind === "property" && stmt.key.length === 1) {
            inspectProp(stmt.key[0]!, stmt.value);
          }
        }
      }
    }

    for (const section of block.sections) {
      const childId = sectionAnchorId(block, section);
      if (specKey && block.id && childId) {
        const anchor = `${block.id}.${childId}`;
        const secDeclRange = section.span
          ? spanToRange(section.span, bomInText)
          : blockDeclRange;
        const nameRange = findTokenRangeInSlice(
          normalized,
          lineStarts,
          bomInText,
          section.span,
          childId,
          "#",
        );
        definitions.push({
          uri: entry.uri,
          specKey,
          anchor,
          blockId: block.id,
          childId,
          blockType: block.type,
          sectionKind: section.kind,
          title: section.title || section.key || childId,
          detail:
            itemHoverByAnchor.get(anchor) ??
            `\`[${section.kind} #${childId}]\` (${block.title || block.id})`,
          declRange: secDeclRange,
          nameRange,
        });
      }
      for (const attr of section.attrs?.entries ?? []) {
        collectAstRefValues(attr.value, astRefs);
      }
      collectBlockAstRefs(section.statements, astRefs);
    }
  }

  // Record &KEY and &KEY#anchor occurrences from AST spans.
  for (const ref of astRefs) {
    const body = ref.body;
    // Skip scheme-prefixed refs like &code:..., &asset:..., &ref:...
    if (body.includes(":")) continue;
    const hashIdx = body.indexOf("#");
    const rawKey = hashIdx >= 0 ? body.slice(0, hashIdx) : body;
    const anchor = hashIdx >= 0 ? body.slice(hashIdx + 1) : undefined;
    if (!rawKey) continue;
    // Locate exact `&body` inside ref.span (handles both value spans and edge spans).
    const slice = normalized.slice(ref.span.start.offset, ref.span.end.offset);
    const localIdx = slice.indexOf(`&${body}`);
    const startOff = localIdx >= 0 ? ref.span.start.offset + localIdx : ref.span.start.offset;
    const endOff = startOff + 1 + body.length;
    const range = offsetsToRange(lineStarts, startOff, endOff, bomInText);
    const specKeyRange = offsetsToRange(
      lineStarts,
      startOff + 1,
      startOff + 1 + rawKey.length,
      bomInText,
    );
    const anchorRange =
      anchor !== undefined && anchor.length > 0
        ? offsetsToRange(
            lineStarts,
            startOff + 1 + rawKey.length + 1,
            startOff + 1 + rawKey.length + 1 + anchor.length,
            bomInText,
          )
        : undefined;
    references.push({
      uri: entry.uri,
      sourceSpecKey: specKey,
      targetSpecKey: rawKey,
      ...(anchor ? { targetAnchor: anchor } : {}),
      kind: "amp",
      range,
      specKeyRange,
      ...(anchorRange ? { anchorRange } : {}),
    });
  }

  // Also scan raw `spec://KEY` and `spec://KEY#anchor` URIs (e.g. inside Markdown links or strings).
  const specUriRe = /spec:\/\/([A-Za-z][A-Za-z0-9_-]{0,63})(?:#([A-Za-z0-9_.-]+))?/g;
  for (const match of normalized.matchAll(specUriRe)) {
    const startOff = match.index ?? 0;
    const fullLen = match[0].length;
    const targetKeyPart = match[1]!;
    const anchorPart = match[2];
    const range = offsetsToRange(lineStarts, startOff, startOff + fullLen, bomInText);
    const keyStart = startOff + "spec://".length;
    const specKeyRange = offsetsToRange(
      lineStarts,
      keyStart,
      keyStart + targetKeyPart.length,
      bomInText,
    );
    const anchorRange = anchorPart
      ? offsetsToRange(
          lineStarts,
          keyStart + targetKeyPart.length + 1,
          keyStart + targetKeyPart.length + 1 + anchorPart.length,
          bomInText,
        )
      : undefined;
    references.push({
      uri: entry.uri,
      sourceSpecKey: specKey,
      targetSpecKey: targetKeyPart,
      ...(anchorPart ? { targetAnchor: anchorPart } : {}),
      kind: "uri",
      range,
      specKeyRange,
      ...(anchorRange ? { anchorRange } : {}),
    });
  }

  return {
    uri: entry.uri,
    path: entry.path,
    text: entry.text,
    normalized,
    bomInText,
    lineStarts,
    ast,
    document: validated.document,
    specKey,
    title,
    definitions,
    references,
  };
}

export function buildWorkspaceIndex(
  entries: readonly WorkspaceSourceEntry[],
): WorkspaceIndex {
  const byUri = new Map<string, IndexedDocument>();
  const bySpecKey = new Map<string, IndexedDocument>();
  const definitionsByTarget = new Map<string, AnchorDefinition>();
  const allReferences: RefOccurrence[] = [];

  for (const entry of entries) {
    const doc = indexDocument(entry);
    byUri.set(entry.uri, doc);
    if (doc.specKey && !bySpecKey.has(doc.specKey)) {
      bySpecKey.set(doc.specKey, doc);
      for (const def of doc.definitions) {
        const key = targetKey(def.specKey, def.anchor);
        if (!definitionsByTarget.has(key)) definitionsByTarget.set(key, def);
      }
    }
    allReferences.push(...doc.references);
  }

  return { byUri, bySpecKey, definitionsByTarget, allReferences };
}

function enclosingBlockAtOffset(
  doc: IndexedDocument,
  offset: number,
): JikuBlockNode | undefined {
  let found: JikuBlockNode | undefined;
  for (const block of doc.ast.blocks) {
    if (!block.span) continue;
    if (block.span.start.offset <= offset) found = block;
    else break;
  }
  return found;
}

function findReferenceAt(
  doc: IndexedDocument,
  pos: LspPosition,
): RefOccurrence | undefined {
  return doc.references.find((ref) => positionInRange(pos, ref.range));
}

function findDefinitionAt(
  doc: IndexedDocument,
  pos: LspPosition,
): AnchorDefinition | undefined {
  return (
    doc.definitions.find((def) => positionInRange(pos, def.nameRange)) ??
    doc.definitions.find((def) => positionInRange(pos, def.declRange))
  );
}

/** Context-aware completions (`textDocument/completion`). */
export function lspCompletions(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
): LspCompletionItem[] {
  const doc = index.byUri.get(uri);
  if (!doc) return [];
  const offset = lspPositionToOffset(
    doc.lineStarts,
    doc.normalized.length,
    pos,
    doc.bomInText,
  );
  const lineStart = doc.lineStarts[Math.min(pos.line, doc.lineStarts.length - 1)] ?? 0;
  const prefix = doc.normalized.slice(lineStart, offset);

  // 1. Anchor completion: `&KEY#...`, `spec://KEY#...`
  const anchorMatch = /(?:&|spec:\/\/)([A-Za-z][A-Za-z0-9_-]{0,63})#([A-Za-z0-9_.-]*)$/.exec(
    prefix,
  );
  if (anchorMatch) {
    const rawKey = anchorMatch[1]!;
    const query = anchorMatch[2] ?? "";
    const targetDoc = index.bySpecKey.get(rawKey);
    if (!targetDoc) return [];
    return targetDoc.definitions
      .filter((def) => def.anchor && def.anchor.startsWith(query))
      .map((def) => ({
        label: def.anchor!,
        kind: def.childId ? 10 : 5, // Property / Class
        detail: def.detail ?? def.title,
        documentation: {
          kind: "markdown",
          value: `**${def.title}**\n\n\`spec://${def.specKey}#${def.anchor}\``,
        },
      }));
  }

  // 2. Spec key completion: `&...` or `spec://...`
  const keyMatch = /(&|spec:\/\/)([A-Za-z0-9_-]*)$/.exec(prefix);
  if (keyMatch) {
    const query = keyMatch[2] ?? "";
    const items: LspCompletionItem[] = [];
    for (const [specKey, target] of index.bySpecKey.entries()) {
      if (!specKey.startsWith(query)) continue;
      items.push({
        label: specKey,
        kind: 9, // Module
        detail: target.title ?? specKey,
        documentation: {
          kind: "markdown",
          value: `**${target.title ?? specKey}** (\`[spec ${specKey}]\`)`,
        },
      });
    }
    return items;
  }

  // 3. Block header completion: `[[...`
  const blockMatch = /^\s*\[\[([A-Za-z0-9_-]*)$/.exec(prefix);
  if (blockMatch) {
    const query = blockMatch[1] ?? "";
    const items: LspCompletionItem[] = blockManifest
      .filter((entry) => entry.type.startsWith(query))
      .map((entry) => ({
        label: entry.type,
        kind: 7, // Class
        detail: `${blockSearchTypeLabels[entry.type]} [${entry.pack}]`,
        documentation: {
          kind: "markdown",
          value: `**${blockSearchTypeLabels[entry.type]}** (\`${entry.type}\`)\n\nパック: \`${entry.pack}\` / カテゴリ: \`${entry.loweringCategory}\``,
        },
      }));
    if ("x-".startsWith(query) || query.startsWith("x-")) {
      items.push({
        label: "x-custom",
        kind: 7,
        detail: "Layer 2 拡張ブロック (x-*)",
      });
    }
    return items;
  }

  const enclosing = enclosingBlockAtOffset(doc, offset);

  // 4. Child section completion inside a block: `[...`
  const sectionMatch = /^\s*\[([A-Za-z0-9_-]*)$/.exec(prefix);
  if (sectionMatch && enclosing) {
    const query = sectionMatch[1] ?? "";
    const kinds = BLOCK_SECTION_KINDS[enclosing.type] ?? [];
    return kinds
      .filter((item) => item.kind.startsWith(query))
      .map((item) => ({
        label: item.kind,
        kind: 22, // Struct
        detail: item.detail,
      }));
  }

  // 5. Enum / built-in service completions on property assignment
  const propMatch = /\b([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*"?([A-Za-z0-9_.-]*)$/.exec(
    prefix,
  );
  if (propMatch) {
    const propName = propMatch[1]!;
    const query = propMatch[2] ?? "";
    if (propName === "service") {
      return Object.entries(cloudServiceCatalog)
        .filter(([id]) => id.startsWith(query))
        .map(([id, meta]) => ({
          label: id,
          kind: 12, // Value
          detail: `${meta.name} (${meta.provider}/${meta.category})`,
        }));
    }
    if (propName === "hit_policy" && enclosing?.type === "decision_table") {
      return ["first", "unique", "any", "collect"]
        .filter((v) => v.startsWith(query))
        .map((v) => ({ label: v, kind: 12, detail: "判定表の適用ルール (hit_policy)" }));
    }
    if (propName === "mode" && enclosing) {
      const entry = blockManifestByType.get(enclosing.type as never);
      if (entry?.discriminator === "mode" && entry.variants) {
        return entry.variants
          .filter((v) => v.startsWith(query))
          .map((v) => ({ label: v, kind: 12, detail: `${enclosing.type} のモード` }));
      }
    }
    if (propName === "format" && enclosing?.type === "record_layout") {
      return ["fixed", "delimited"]
        .filter((v) => v.startsWith(query))
        .map((v) => ({ label: v, kind: 12, detail: "record_layout の形式" }));
    }
    if (propName === "tone") {
      return ["info", "warning", "danger", "success"]
        .filter((v) => v.startsWith(query))
        .map((v) => ({ label: v, kind: 12, detail: "トーン指定" }));
    }
  }

  return [];
}

/** Rich Markdown hover (`textDocument/hover`). */
export function lspHover(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
): LspHover | null {
  const doc = index.byUri.get(uri);
  if (!doc) return null;

  // 1. Hover on a reference (&KEY#anchor / spec://KEY#anchor / local block ref)
  const ref = findReferenceAt(doc, pos);
  if (ref) {
    const def = index.definitionsByTarget.get(
      targetKey(ref.targetSpecKey, ref.targetAnchor),
    );
    if (def) {
      const targetUri = def.anchor
        ? `spec://${def.specKey}#${def.anchor}`
        : `spec://${def.specKey}`;
      const lines = [
        `**${def.title}**`,
        `\`${targetUri}\``,
        ...(def.detail ? ["", def.detail] : []),
      ];
      return {
        contents: { kind: "markdown", value: lines.join("\n") },
        range: ref.range,
      };
    }
    return {
      contents: {
        kind: "markdown",
        value: `未解決の参照: \`spec://${targetKey(ref.targetSpecKey, ref.targetAnchor)}\``,
      },
      range: ref.range,
    };
  }

  // 2. Hover on a block type header `[[block_type ...]]`
  for (const block of doc.ast.blocks) {
    if (!block.span) continue;
    const typeRange = findTokenRangeInSlice(
      doc.normalized,
      doc.lineStarts,
      doc.bomInText,
      block.span,
      block.type,
      "[[",
    );
    if (positionInRange(pos, typeRange)) {
      const manifest = blockManifestByType.get(block.type as never);
      if (manifest) {
        const jp = blockSearchTypeLabels[manifest.type];
        const variants = manifest.variants
          ? `\n\nバリアント (${manifest.discriminator}): ${manifest.variants.map((v) => `\`${v}\``).join(", ")}`
          : "";
        return {
          contents: {
            kind: "markdown",
            value: `**${jp}** (\`${manifest.type}\`)\n\nパック: \`${manifest.pack}\` / カテゴリ: \`${manifest.loweringCategory}\`${variants}`,
          },
          range: typeRange,
        };
      }
      if (block.type.startsWith("x-")) {
        return {
          contents: {
            kind: "markdown",
            value: `**拡張ブロック** (\`${block.type}\`)\n\nLayer 2 拡張ブロック（\`governance.md §2.3\`）。`,
          },
          range: typeRange,
        };
      }
    }
  }

  // 3. Hover on a definition ([spec KEY], [[type #id]], [kind #id])
  const def = findDefinitionAt(doc, pos);
  if (def) {
    const incoming = countReferencesTo(index, def);
    const canonical = def.anchor
      ? `spec://${def.specKey}#${def.anchor}`
      : `spec://${def.specKey}`;
    const lines = [
      `**${def.title}**`,
      `\`${canonical}\` · 参照元: ${incoming} 件`,
      ...(def.detail ? ["", def.detail] : []),
    ];
    return {
      contents: { kind: "markdown", value: lines.join("\n") },
      range: def.nameRange,
    };
  }

  return null;
}

/** Go to definition (`textDocument/definition`). */
export function lspDefinition(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
): LspLocation | null {
  const doc = index.byUri.get(uri);
  if (!doc) return null;
  const ref = findReferenceAt(doc, pos);
  if (!ref) return null;
  const def = index.definitionsByTarget.get(
    targetKey(ref.targetSpecKey, ref.targetAnchor),
  );
  if (!def) return null;
  return { uri: def.uri, range: def.nameRange };
}

function referenceMatchesDefinition(
  ref: RefOccurrence,
  def: AnchorDefinition,
): boolean {
  if (ref.targetSpecKey !== def.specKey) return false;
  if (!def.anchor) return true;
  if (ref.targetAnchor === def.anchor) return true;
  // A reference to `#block.child` also references `#block`.
  if (!def.childId && ref.targetAnchor?.startsWith(`${def.anchor}.`)) return true;
  return false;
}

function countReferencesTo(index: WorkspaceIndex, def: AnchorDefinition): number {
  let count = 0;
  for (const ref of index.allReferences) {
    if (referenceMatchesDefinition(ref, def)) count += 1;
  }
  return count;
}

function resolveTargetDefinitionAt(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
): AnchorDefinition | undefined {
  const doc = index.byUri.get(uri);
  if (!doc) return undefined;
  const ref = findReferenceAt(doc, pos);
  if (ref) {
    return index.definitionsByTarget.get(
      targetKey(ref.targetSpecKey, ref.targetAnchor),
    );
  }
  return findDefinitionAt(doc, pos);
}

/** Find all references (`textDocument/references`). */
export function lspReferences(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
  includeDeclaration = true,
): LspLocation[] {
  const def = resolveTargetDefinitionAt(index, uri, pos);
  if (!def) return [];
  const locations: LspLocation[] = [];
  if (includeDeclaration) {
    locations.push({ uri: def.uri, range: def.nameRange });
  }
  for (const ref of index.allReferences) {
    if (referenceMatchesDefinition(ref, def)) {
      locations.push({ uri: ref.uri, range: ref.range });
    }
  }
  return locations;
}

/** Prepare rename (`textDocument/prepareRename`). */
export function lspPrepareRename(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
): { range: LspRange; placeholder: string } | null {
  const doc = index.byUri.get(uri);
  if (!doc) return null;
  const def = resolveTargetDefinitionAt(index, uri, pos);
  if (!def) return null;

  const ref = findReferenceAt(doc, pos);
  if (ref) {
    if (!def.anchor && ref.specKeyRange && positionInRange(pos, ref.specKeyRange)) {
      return { range: ref.specKeyRange, placeholder: def.specKey };
    }
    if (def.anchor && ref.anchorRange && positionInRange(pos, ref.anchorRange)) {
      if (def.childId && ref.targetAnchor === `${def.blockId}.${def.childId}`) {
        return { range: ref.anchorRange, placeholder: def.childId };
      }
      if (def.blockId && !def.childId) {
        return { range: ref.anchorRange, placeholder: def.blockId };
      }
    }
  }
  if (def.uri === uri && positionInRange(pos, def.nameRange)) {
    const placeholder = def.childId ?? def.blockId ?? def.specKey;
    return { range: def.nameRange, placeholder };
  }
  return null;
}

function addEdit(
  changes: Record<string, LspTextEdit[]>,
  uri: string,
  edit: LspTextEdit,
): void {
  const list = changes[uri];
  if (list) list.push(edit);
  else changes[uri] = [edit];
}

/** Safe cross-workspace rename (`textDocument/rename`). */
export function lspRename(
  index: WorkspaceIndex,
  uri: string,
  pos: LspPosition,
  newName: string,
): LspWorkspaceEdit {
  const def = resolveTargetDefinitionAt(index, uri, pos);
  if (!def) {
    throw new Error("カーソル位置にリネーム可能な定義または参照がありません。");
  }
  const isSpecKey = !def.anchor;
  if (isSpecKey ? !VALID_SPEC_KEY_RE.test(newName) : !VALID_ID_RE.test(newName)) {
    throw new Error(`リネーム先の識別子 "${newName}" が Jiku の規則を満たしていません。`);
  }

  const changes: Record<string, LspTextEdit[]> = {};
  addEdit(changes, def.uri, { range: def.nameRange, newText: newName });

  for (const ref of index.allReferences) {
    if (ref.targetSpecKey !== def.specKey) continue;
    if (isSpecKey) {
      if (ref.specKeyRange) {
        addEdit(changes, ref.uri, { range: ref.specKeyRange, newText: newName });
      }
    } else if (def.childId && def.blockId) {
      if (ref.targetAnchor === `${def.blockId}.${def.childId}` && ref.anchorRange) {
        addEdit(changes, ref.uri, {
          range: ref.anchorRange,
          newText: `${def.blockId}.${newName}`,
        });
      }
    } else if (def.blockId) {
      if (ref.targetAnchor === def.blockId && ref.anchorRange) {
        addEdit(changes, ref.uri, { range: ref.anchorRange, newText: newName });
      } else if (
        ref.targetAnchor?.startsWith(`${def.blockId}.`) &&
        ref.anchorRange
      ) {
        const suffix = ref.targetAnchor.slice(def.blockId.length);
        addEdit(changes, ref.uri, {
          range: ref.anchorRange,
          newText: `${newName}${suffix}`,
        });
      }
    }
  }

  return { changes };
}

/** Document outline symbols (`textDocument/documentSymbol`). */
export function lspDocumentSymbols(
  index: WorkspaceIndex,
  uri: string,
): LspDocumentSymbol[] {
  const doc = index.byUri.get(uri);
  if (!doc || !doc.ast.header) return [];
  const blockSymbols: LspDocumentSymbol[] = doc.ast.blocks.map((block) => {
    const range = block.span
      ? spanToRange(block.span, doc.bomInText)
      : { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const selectionRange = block.id
      ? findTokenRangeInSlice(
          doc.normalized,
          doc.lineStarts,
          doc.bomInText,
          block.span,
          block.id,
          "#",
        )
      : range;
    const children: LspDocumentSymbol[] = block.sections.map((section) => {
      const secRange = section.span
        ? spanToRange(section.span, doc.bomInText)
        : range;
      const secSelRange = section.id
        ? findTokenRangeInSlice(
            doc.normalized,
            doc.lineStarts,
            doc.bomInText,
            section.span,
            section.id,
            "#",
          )
        : secRange;
      const secLabel = section.id
        ? `[${section.kind} #${section.id}] ${section.title ?? section.key ?? ""}`.trim()
        : `[${section.kind}] ${section.title ?? section.key ?? ""}`.trim();
      return {
        name: secLabel,
        kind: 23, // Struct
        range: secRange,
        selectionRange: secSelRange,
      };
    });
    const label =
      block.type in blockSearchTypeLabels
        ? blockSearchTypeLabels[block.type as keyof typeof blockSearchTypeLabels]
        : block.type;
    return {
      name: `${block.title || block.id || block.type}`,
      detail: `${label} (#${block.id})`,
      kind: 5, // Class
      range,
      selectionRange,
      ...(children.length > 0 ? { children } : {}),
    };
  });

  const fullRange = doc.ast.span
    ? spanToRange(doc.ast.span, doc.bomInText)
    : { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  const headerRange = doc.ast.header.span
    ? spanToRange(doc.ast.header.span, doc.bomInText)
    : fullRange;

  return [
    {
      name: `[spec ${doc.ast.header.specKey}] ${doc.ast.header.title}`,
      kind: 2, // Module
      range: fullRange,
      selectionRange: headerRange,
      children: blockSymbols,
    },
  ];
}
