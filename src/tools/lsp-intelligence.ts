import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import { blockManifest, blockManifestByType } from "@jiku-lang/jiku/block-manifest";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { type RepairHint, suggestSpecRepairs } from "@jiku-lang/jiku/logic";
import { isMarkdownFilePath, validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { parseSpecReference } from "@jiku-lang/jiku/spec-uri";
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

type LspCodeAction = {
  title: string;
  kind: "quickfix";
  isPreferred?: boolean;
  edit: LspWorkspaceEdit;
};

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
  tbd?: boolean;
  tbdNote?: string;
  tbdQueryRange?: LspRange;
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
  acceptance_criteria: [
    { kind: "scenario", detail: 'シナリオ ([scenario] "タイトル")' },
    { kind: "case", detail: "テストケース ([case #id])" },
  ],
  api_operation: [
    { kind: "param", detail: 'パラメータ ([param "name"])' },
    { kind: "request_body", detail: 'リクエストボディ ([request_body] "説明")' },
    { kind: "response", detail: 'レスポンス ([response "200"] "説明")' },
    { kind: "header", detail: 'レスポンスヘッダ ([header "X-Name"])' },
  ],
  state_transitions: [
    { kind: "axis", detail: '状態軸 (multi) ([axis #id] "軸名")' },
    { kind: "state", detail: '状態説明 ([state #name] "説明")' },
    { kind: "flag", detail: '単発フラグ ([flag #id] "フラグ名")' },
    { kind: "invariant", detail: '不変条件 ([invariant #id] forbid / precedence / eventually / irreversible)' },
    { kind: "transitions", detail: "遷移一覧 (single) ([transitions])" },
  ],
  data_model: [
    { kind: "group", detail: 'テーブルグループ ([group #id] "グループ")' },
    { kind: "table", detail: '物理テーブル ([table #name] "説明")' },
    { kind: "index", detail: "インデックス ([index #idx_name])" },
    { kind: "fk", detail: "外部キー ([fk])" },
    { kind: "entity", detail: '論理エンティティ ([entity #id] "名前")' },
    { kind: "relations", detail: "論理リレーション ([relations])" },
  ],
  permission_matrix: [
    { kind: "role", detail: 'ロール ([role #id] "ロール名")' },
    { kind: "action", detail: '操作権限 ([action] "操作名")' },
  ],
};

const KEYWORD_HOVER_DOCS: Record<string, string> = {
  invariant:
    "**`[invariant #id]`** — 状態遷移の時相・安全性不変条件を宣言します。\n\n- `forbid`: 禁止状態組合せ（安全性 `AG ¬φ`）\n- `precedence`: 先行条件（到達前に `requires` を必須化）\n- `eventually`: 到達可能性（活性 `AG (from ⇒ EF target)`）\n- `irreversible`: 不可逆性（`when` 後に `forbid_after` を禁止）",
  forbid:
    "**`forbid`** — 同時に成立してはならない状態・軸・フラグの組合せ（安全性 `AG ¬φ`）。ROBDD / BFS で全到達可能状態を検査します。",
  precedence:
    "**`precedence`** — `precedence.target` へ到達する前に `precedence.requires` の成立を必須にする時相不変条件。",
  eventually:
    "**`eventually`** — `eventually.from` を満たす任意の状態から必ず `eventually.target` へ到達可能であることを証明する活性不変条件（CTL `AG (from ⇒ EF target)`）。",
  irreversible:
    "**`irreversible`** — 一度 `irreversible.when` に到達した後は `irreversible.forbid_after` へ再遷移できないことを証明する不可逆不変条件。",
  forbid_after:
    "**`forbid_after`** — `irreversible` 不変条件で、`when` 到達後に禁止する状態・軸・フラグ条件。",
  decision_ref:
    "**`decision_ref`** — 遷移ガードとして参照する判定表（`&SPEC#table` または `&self#table`）。`decision_outcome` と組でクロスブロック検証されます。",
  decision_outcome:
    "**`decision_outcome`** — `decision_ref` で参照する判定表が返すべき結果値。到達不能・包含ルールとの不整合を自動検出します。",
  allowed_roles:
    "**`allowed_roles`** — 遷移を実行できるロール ID の配列。`permission_matrix` との整合（デッド遷移・職務分離 SoD 違反）を自動検証します。",
  hit_policy:
    "**`hit_policy`** — 判定表の適用規則（`unique` | `first` | `any` | `collect`）。記号検証による競合・包含ルール検出の基準になります。",
  condition_domains:
    "**`condition_domains.<col>`** — 条件列の閉じた定義域（列挙値配列）を宣言し、記号分割による未カバー領域（gap）検出を有効化します。",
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
    case "acceptance_criteria":
      return section.kind === "case" ? section.id : undefined;
    case "state_transitions":
      return section.kind === "axis" || section.kind === "flag" ? section.id : undefined;
    case "data_model":
      return section.kind === "table" || section.kind === "entity" ? section.id : undefined;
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
      if (block.type === "acceptance_criteria") {
        for (const sc of block.scenarios) {
          for (const c of sc.cases ?? []) {
            itemHoverByAnchor.set(`${block.id}.${c.id}`, `${sc.title}: ${c.expected}`);
          }
        }
      } else if (block.type === "data_model") {
        if (block.mode === "logical") {
          for (const e of block.entities) {
            if (e.description) itemHoverByAnchor.set(`${block.id}.${e.id}`, e.description);
          }
        } else {
          for (const t of block.tables) {
            if (t.description) itemHoverByAnchor.set(`${block.id}.${t.name}`, t.description);
          }
        }
      } else if (block.type === "state_transitions" && block.mode === "multi") {
        for (const axis of block.axes) {
          if (axis.description) itemHoverByAnchor.set(`${block.id}.${axis.id}`, axis.description);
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

  const extensionLines = new Set<number>();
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

    if (block.type.startsWith("x-")) {
      // Keep the block anchor, but exclude both literal and formatted URI values.
      const exclude = (span?: JikuSpan) => {
        if (span) for (let line = span.start.line; line <= span.end.line; line++) extensionLines.add(line);
      };
      exclude(block.span);
      for (const stmt of block.statements) exclude(stmt.span);
      for (const section of block.sections) {
        exclude(section.span);
        for (const stmt of section.statements) exclude(stmt.span);
      }
      continue;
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

  // Record &KEY, &KEY?tbd[=note], and &KEY[?tbd[=note]]#anchor occurrences from AST spans.
  for (const ref of astRefs) {
    const body = ref.body;
    const hashIdx = body.indexOf("#");
    const beforeHash = hashIdx >= 0 ? body.slice(0, hashIdx) : body;
    const qIdx = beforeHash.indexOf("?");
    const rawKey = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
    // Skip scheme-prefixed refs like &code:..., &asset:..., &ref:... (allow `:` inside `?tbd=ISS:123` notes).
    if (rawKey.includes(":")) continue;
    const anchor = hashIdx >= 0 ? body.slice(hashIdx + 1) : undefined;
    const rawQuery = qIdx >= 0 ? beforeHash.slice(qIdx) : undefined;
    if (!rawKey) continue;
    const parsedRef = parseSpecReference(`spec://${body}`);
    // Reject malformed `?query` refs (e.g. `&ORDER?foo`, `&ORDER?tbd=`, `&ORDER?tbd=%00`).
    if (rawQuery !== undefined && !parsedRef?.tbd) continue;
    const isTbd = Boolean(parsedRef?.tbd);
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
    const tbdQueryRange =
      isTbd && rawQuery
        ? offsetsToRange(
            lineStarts,
            startOff + 1 + rawKey.length,
            startOff + 1 + rawKey.length + rawQuery.length,
            bomInText,
          )
        : undefined;
    const anchorRange =
      anchor !== undefined && anchor.length > 0
        ? offsetsToRange(
            lineStarts,
            startOff + 1 + beforeHash.length + 1,
            startOff + 1 + beforeHash.length + 1 + anchor.length,
            bomInText,
          )
        : undefined;
    references.push({
      uri: entry.uri,
      sourceSpecKey: specKey,
      targetSpecKey: rawKey,
      ...(anchor ? { targetAnchor: anchor } : {}),
      ...(isTbd ? { tbd: true } : {}),
      ...(parsedRef?.tbdNote ? { tbdNote: parsedRef.tbdNote } : {}),
      ...(tbdQueryRange ? { tbdQueryRange } : {}),
      kind: "amp",
      range,
      specKeyRange,
      ...(anchorRange ? { anchorRange } : {}),
    });
  }

  // Also scan raw `spec://KEY[?tbd[=note]][#anchor]` and `spec://?tbd[=note]` URIs (e.g. inside Markdown links or strings).
  // Capture the full token up to a URI delimiter and validate the entire token via `parseSpecReference`
  // so invalid URIs like `spec://ORDER?tbd=`, `spec://ORDER?tbdx`, or `spec://?tbd#retry` never prefix-match.
  const specUriTokenRe = /spec:\/\/[^\s)\]"'<>\\]+/g;
  for (const match of normalized.matchAll(specUriTokenRe)) {
    let token = match[0];
    let parsedUri = parseSpecReference(token);
    while (!parsedUri && token.endsWith(",")) {
      token = token.slice(0, -1);
      parsedUri = parseSpecReference(token);
    }
    if (!parsedUri) continue;
    const startOff = match.index ?? 0;
    const range = offsetsToRange(lineStarts, startOff, startOff + token.length, bomInText);
    if (extensionLines.has(range.start.line + 1)) continue;
    const keyStart = startOff + "spec://".length;
    const body = token.slice("spec://".length);
    const hashIdx = body.indexOf("#");
    const beforeHash = hashIdx >= 0 ? body.slice(0, hashIdx) : body;
    const qIdx = beforeHash.indexOf("?");
    const queryPart = qIdx >= 0 ? beforeHash.slice(qIdx) : undefined;
    const targetKeyPart = parsedUri.key;
    const anchorPart = parsedUri.anchor;
    const specKeyRange = targetKeyPart
      ? offsetsToRange(
          lineStarts,
          keyStart,
          keyStart + targetKeyPart.length,
          bomInText,
        )
      : undefined;
    const tbdQueryRange =
      parsedUri.tbd && queryPart
        ? offsetsToRange(
            lineStarts,
            keyStart + targetKeyPart.length,
            keyStart + targetKeyPart.length + queryPart.length,
            bomInText,
          )
        : undefined;
    const anchorRange = anchorPart
      ? offsetsToRange(
          lineStarts,
          keyStart + beforeHash.length + 1,
          keyStart + beforeHash.length + 1 + anchorPart.length,
          bomInText,
        )
      : undefined;
    references.push({
      uri: entry.uri,
      sourceSpecKey: specKey,
      targetSpecKey: targetKeyPart,
      ...(anchorPart ? { targetAnchor: anchorPart } : {}),
      ...(parsedUri.tbd ? { tbd: true } : {}),
      ...(parsedUri.tbdNote ? { tbdNote: parsedUri.tbdNote } : {}),
      ...(tbdQueryRange ? { tbdQueryRange } : {}),
      kind: "uri",
      range,
      ...(specKeyRange ? { specKeyRange } : {}),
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
  }

  // 6. Formal verification property completions inside state_transitions / decision_table
  const keyStartMatch = /(?:^\s*|\{\s*|,\s*)([A-Za-z_][A-Za-z0-9_.]*)$/.exec(prefix);
  if (keyStartMatch && enclosing) {
    const query = keyStartMatch[1] ?? "";
    if (enclosing.type === "state_transitions") {
      const stateProps: readonly { label: string; detail: string }[] = [
        { label: "forbid.", detail: "禁止状態組合せ (安全性 AG ¬φ)" },
        { label: "precedence.target", detail: "先行条件の対象状態 (precedence)" },
        { label: "precedence.requires", detail: "先行条件の必須状態 (precedence)" },
        { label: "eventually.from", detail: "到達可能性の開始条件 (eventually)" },
        { label: "eventually.target", detail: "到達可能性の目標状態 (eventually)" },
        { label: "irreversible.when", detail: "不可逆状態の起点 (irreversible)" },
        { label: "irreversible.forbid_after", detail: "不可逆到達後の禁止状態 (irreversible)" },
        { label: "decision_ref", detail: "遷移ガードで参照する判定表 (&SPEC#id / &self#id)" },
        { label: "decision_outcome", detail: "decision_ref に要求する結果値" },
        { label: "allowed_roles", detail: "遷移を許可するロール配列 (RBAC / SoD 検証)" },
      ];
      const matched = stateProps
        .filter((p) => p.label.startsWith(query))
        .map((p) => ({ label: p.label, kind: 10, detail: p.detail }));
      if (matched.length > 0) return matched;
    } else if (enclosing.type === "decision_table") {
      const dtProps: readonly { label: string; detail: string }[] = [
        { label: "hit_policy", detail: "判定表の適用規則 (unique / first / any / collect)" },
        { label: "condition_domains.", detail: "条件列の閉じた定義域 (gap 記号検証)" },
      ];
      const matched = dtProps
        .filter((p) => p.label.startsWith(query))
        .map((p) => ({ label: p.label, kind: 10, detail: p.detail }));
      if (matched.length > 0) return matched;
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

  // 1. Hover on a reference (&KEY#anchor / spec://KEY#anchor / local block ref / ?tbd)
  const ref = findReferenceAt(doc, pos);
  if (ref) {
    const def = ref.targetSpecKey
      ? index.definitionsByTarget.get(
          targetKey(ref.targetSpecKey, ref.targetAnchor),
        )
      : undefined;
    if (def) {
      const targetUri = def.anchor
        ? `spec://${def.specKey}#${def.anchor}`
        : `spec://${def.specKey}`;
      const lines = [
        `**${def.title}**`,
        `\`${targetUri}\``,
        ...(ref.tbd
          ? [
              "",
              `未定リンク（\`?tbd\`）の参照先は既に存在します。\`?tbd\` を外して \`${targetUri}\` に更新できます。`,
            ]
          : []),
        ...(def.detail ? ["", def.detail] : []),
      ];
      return {
        contents: { kind: "markdown", value: lines.join("\n") },
        range: ref.range,
      };
    }
    if (ref.tbd) {
      const targetLabel = ref.targetSpecKey
        ? `\`spec://${targetKey(ref.targetSpecKey, ref.targetAnchor)}\``
        : "（キー未定）";
      const noteLine = ref.tbdNote ? `\n\nメモ: ${ref.tbdNote}` : "";
      return {
        contents: {
          kind: "markdown",
          value: `**未定リンク（TBD）** ${targetLabel}${noteLine}`,
        },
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

  // 4. Hover on formal verification / schema keywords
  const lineStart = doc.lineStarts[Math.min(pos.line, doc.lineStarts.length - 1)] ?? 0;
  const lineEnd =
    pos.line + 1 < doc.lineStarts.length ? doc.lineStarts[pos.line + 1]! - 1 : doc.normalized.length;
  const lineText = doc.normalized.slice(lineStart, lineEnd);
  if (lineText.length > 0) {
    const col = Math.max(
      0,
      Math.min(pos.character - (doc.bomInText && pos.line === 0 ? 1 : 0), lineText.length - 1),
    );
    const isWord = (ch: string) => /[A-Za-z0-9_-]/.test(ch);
    if (isWord(lineText[col]!)) {
      let start = col;
      while (start > 0 && isWord(lineText[start - 1]!)) start -= 1;
      let end = col;
      while (end + 1 < lineText.length && isWord(lineText[end + 1]!)) end += 1;
      const word = lineText.slice(start, end + 1);
      const docText = KEYWORD_HOVER_DOCS[word];
      if (docText) {
        const bomShift = doc.bomInText && pos.line === 0 ? 1 : 0;
        return {
          contents: { kind: "markdown", value: docText },
          range: {
            start: { line: pos.line, character: start + bomShift },
            end: { line: pos.line, character: end + 1 + bomShift },
          },
        };
      }
    }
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

type RawBlockRange = {
  blockType: string;
  blockId: string;
  startLine: number;
  endLine: number;
};

function findRawBlockRanges(text: string, isMarkdown: boolean): RawBlockRange[] {
  const lines = text.split("\n");
  const blocks: RawBlockRange[] = [];
  let inFence = !isMarkdown;
  let fenceChar = "";
  let fenceLen = 0;
  let current: RawBlockRange | undefined;

  const headerRe = /^\[\[([A-Za-z_][A-Za-z0-9_-]*)\s+#([A-Za-z_][A-Za-z0-9_-]*)\s*\]\]/;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!;
    const trimmed = (raw.endsWith("\r") ? raw.slice(0, -1) : raw).trim();
    if (isMarkdown) {
      if (!inFence) {
        const open = /^(`{3,}|~{3,})\s*jiku(?:\s|$)/i.exec(trimmed);
        if (open) {
          inFence = true;
          fenceChar = open[1]![0]!;
          fenceLen = open[1]!.length;
        }
        continue;
      }
      if (
        trimmed.length >= fenceLen &&
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        new RegExp(`^\\${fenceChar}{${fenceLen},}\\s*$`).test(trimmed)
      ) {
        if (current) {
          current.endLine = Math.max(current.startLine, i - 1);
          blocks.push(current);
          current = undefined;
        }
        inFence = false;
        continue;
      }
    }

    const m = headerRe.exec(trimmed);
    if (m) {
      if (current) {
        current.endLine = Math.max(current.startLine, i - 1);
        blocks.push(current);
      }
      current = { blockType: m[1]!, blockId: m[2]!, startLine: i, endLine: i };
    }
  }
  if (current) {
    current.endLine = Math.max(current.startLine, lines.length - 1);
    blocks.push(current);
  }
  return blocks;
}

function lineNoCr(lines: readonly string[], idx: number): string {
  const raw = lines[idx] ?? "";
  return raw.endsWith("\r") ? raw.slice(0, -1) : raw;
}

function lineIndent(line: string): string {
  const m = /^[ \t]*/.exec(line);
  return m ? m[0] : "";
}

function deleteLineEdit(lines: readonly string[], idx: number): LspTextEdit {
  if (idx + 1 < lines.length) {
    return {
      range: { start: { line: idx, character: 0 }, end: { line: idx + 1, character: 0 } },
      newText: "",
    };
  }
  const len = lineNoCr(lines, idx).length;
  return {
    range: { start: { line: idx, character: 0 }, end: { line: idx, character: len } },
    newText: "",
  };
}

function normalizeEdgeKey(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function extractAxisHint(summary: string): string | undefined {
  const m = /on axis '([^']+)'/.exec(summary);
  return m?.[1];
}

function findTransitionLine(
  lines: readonly string[],
  block: RawBlockRange,
  edgePrefix: string,
  preferredAxis?: string,
): number | undefined {
  const want = normalizeEdgeKey(edgePrefix);
  let currentAxis: string | undefined;
  let fallback: number | undefined;
  for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
    const trimmed = lineNoCr(lines, i).trim();
    const axisMatch = /^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(trimmed);
    if (axisMatch) {
      currentAxis = axisMatch[1];
      continue;
    }
    if (/^\[/.test(trimmed)) {
      currentAxis = undefined;
      continue;
    }
    const beforeBrace = trimmed.includes("{") ? trimmed.slice(0, trimmed.indexOf("{")) : trimmed;
    if (normalizeEdgeKey(beforeBrace) === want) {
      if (!preferredAxis || currentAxis === preferredAxis) return i;
      if (fallback === undefined) fallback = i;
    }
  }
  return fallback;
}

function buildRepairEdits(
  lines: readonly string[],
  blocks: readonly RawBlockRange[],
  hint: RepairHint,
): LspTextEdit[] {
  if (hint.action === "revoke_role_permission") {
    const pmMatch = /in #([A-Za-z_][A-Za-z0-9_-]*)/.exec(hint.summary);
    const pmId = pmMatch?.[1];
    const permMatch = /^permissions\.([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*deny$/.exec(hint.snippet.trim());
    if (!pmId || !permMatch) return [];
    const role = permMatch[1]!;
    const pmBlock = blocks.find((b) => b.blockType === "permission_matrix" && b.blockId === pmId);
    if (!pmBlock) return [];
    const pat = new RegExp(`^permissions\\.${role}\\s*=\\s*(allow|conditional)\\b`);
    for (let i = pmBlock.startLine + 1; i <= pmBlock.endLine; i += 1) {
      const text = lineNoCr(lines, i);
      if (pat.test(text.trim())) {
        return [
          {
            range: { start: { line: i, character: 0 }, end: { line: i, character: text.length } },
            newText: `${lineIndent(text)}permissions.${role} = deny`,
          },
        ];
      }
    }
    return [];
  }

  const block = blocks.find((b) => b.blockType === hint.blockType && b.blockId === hint.blockId);
  if (!block) return [];

  if (hint.action === "add_transition_guard") {
    const braceIdx = hint.snippet.indexOf(" { ");
    if (braceIdx < 0) return [];
    const edgePrefix = hint.snippet.slice(0, braceIdx).trim();
    const clause = hint.snippet.slice(braceIdx + 3).trim().replace(/\}\s*$/, "").trim();
    if (!clause) return [];
    const lineIdx = findTransitionLine(lines, block, edgePrefix, extractAxisHint(hint.summary));
    if (lineIdx === undefined) return [];
    const text = lineNoCr(lines, lineIdx);
    const trimmed = text.trim();
    if (trimmed.includes("{") && trimmed.endsWith("}")) {
      const closePos = text.lastIndexOf("}");
      const inner = text.slice(text.indexOf("{") + 1, closePos).trim();
      const prefix = inner.length > 0 ? ", " : " ";
      return [
        {
          range: { start: { line: lineIdx, character: closePos }, end: { line: lineIdx, character: closePos } },
          newText: `${prefix}${clause} `,
        },
      ];
    }
    return [
      {
        range: { start: { line: lineIdx, character: 0 }, end: { line: lineIdx, character: text.length } },
        newText: `${lineIndent(text)}${hint.snippet}`,
      },
    ];
  }

  if (hint.action === "add_escape_transition") {
    const preferredAxis = extractAxisHint(hint.summary);
    let inTargetAxis = !preferredAxis;
    let insertLine = block.startLine;
    for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
      const trimmed = lineNoCr(lines, i).trim();
      const axisMatch = /^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(trimmed);
      if (axisMatch) {
        if (preferredAxis) {
          if (inTargetAxis) break;
          if (axisMatch[1] === preferredAxis) {
            inTargetAxis = true;
            insertLine = i;
          }
          continue;
        }
      }
      if (/^\[invariant\b/.test(trimmed)) break;
      if (inTargetAxis && trimmed.length > 0) insertLine = i;
    }
    const baseLine = lineNoCr(lines, insertLine);
    return [
      {
        range: {
          start: { line: insertLine, character: baseLine.length },
          end: { line: insertLine, character: baseLine.length },
        },
        newText: `\n${lineIndent(baseLine)}${hint.snippet}`,
      },
    ];
  }

  if (hint.action === "remove_transition") {
    const snippetLines = hint.snippet.split("\n");
    const first = snippetLines[0]?.trim() ?? "";
    const prefix = "// Remove transition:";
    if (!first.startsWith(prefix)) return [];
    const edgePrefix = first.slice(prefix.length).trim();
    const preferredAxis = extractAxisHint(hint.summary);
    const lineIdx = findTransitionLine(lines, block, edgePrefix, preferredAxis);
    if (lineIdx === undefined) return [];
    const edits: LspTextEdit[] = [deleteLineEdit(lines, lineIdx)];
    const termLine = snippetLines[1]?.trim() ?? "";
    const termMatch = /^terminal\s*=\s*\[\.\.\.,\s*([A-Za-z_][A-Za-z0-9_-]*)\]$/.exec(termLine);
    if (termMatch) {
      const newTerm = termMatch[1]!;
      let currentAxis: string | undefined;
      for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
        const text = lineNoCr(lines, i);
        const trimmed = text.trim();
        const am = /^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(trimmed);
        if (am) {
          currentAxis = am[1];
          continue;
        }
        if (preferredAxis && currentAxis !== preferredAxis) continue;
        if (/^terminal\s*=\s*\[/.test(trimmed) && text.includes("]")) {
          const closeIdx = text.lastIndexOf("]");
          const openIdx = text.indexOf("[");
          const existing = text.slice(openIdx + 1, closeIdx).trim();
          const already = existing.split(",").some((s) => s.trim() === newTerm);
          if (!already) {
            edits.push({
              range: { start: { line: i, character: closeIdx }, end: { line: i, character: closeIdx } },
              newText: existing.length > 0 ? `, ${newTerm}` : newTerm,
            });
          }
          break;
        }
      }
    }
    return edits;
  }

  if (hint.action === "add_decision_rule") {
    let lastRow: number | undefined;
    for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
      const trimmed = lineNoCr(lines, i).trim();
      if (trimmed.startsWith("|") && trimmed.endsWith("|")) lastRow = i;
    }
    if (lastRow === undefined) return [];
    const baseLine = lineNoCr(lines, lastRow);
    return [
      {
        range: {
          start: { line: lastRow, character: baseLine.length },
          end: { line: lastRow, character: baseLine.length },
        },
        newText: `\n${lineIndent(baseLine)}${hint.snippet}`,
      },
    ];
  }

  if (hint.action === "narrow_decision_rule") {
    for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
      const text = lineNoCr(lines, i);
      if (/^hit_policy\s*=/.test(text.trim())) {
        return [
          {
            range: { start: { line: i, character: 0 }, end: { line: i, character: text.length } },
            newText: `${lineIndent(text)}hit_policy = first`,
          },
        ];
      }
    }
    const header = lineNoCr(lines, block.startLine);
    return [
      {
        range: {
          start: { line: block.startLine, character: header.length },
          end: { line: block.startLine, character: header.length },
        },
        newText: `\n${lineIndent(header)}hit_policy = first`,
      },
    ];
  }

  if (hint.action === "remove_subsumed_rule") {
    const rowNum = Number.parseInt(hint.targetId, 10);
    if (!Number.isFinite(rowNum) || rowNum < 1) return [];
    let seenSep = false;
    let dataIdx = 0;
    for (let i = block.startLine + 1; i <= block.endLine; i += 1) {
      const trimmed = lineNoCr(lines, i).trim();
      if (!(trimmed.startsWith("|") && trimmed.endsWith("|"))) continue;
      if (!seenSep) {
        if (trimmed.includes("---") && trimmed.includes("=>")) seenSep = true;
        continue;
      }
      dataIdx += 1;
      if (dataIdx === rowNum) return [deleteLineEdit(lines, i)];
    }
    return [];
  }

  return [];
}

/** CEGIS Quick Fixes (`textDocument/codeAction`). */
export function lspCodeActions(
  index: WorkspaceIndex,
  uri: string,
  range?: LspRange,
  only?: readonly string[],
): LspCodeAction[] {
  if (
    only &&
    only.length > 0 &&
    !only.some((k) => k === "" || k === "quickfix" || k.startsWith("quickfix."))
  ) {
    return [];
  }
  const doc = index.byUri.get(uri);
  if (!doc) return [];

  const actions: LspCodeAction[] = [];

  // 0. Quick fix: strip `?tbd[=note]` when the referenced target already exists.
  for (const ref of doc.references) {
    if (!ref.tbd || !ref.tbdQueryRange || !ref.targetSpecKey) continue;
    if (
      range &&
      (range.end.line < ref.range.start.line || range.start.line > ref.range.end.line)
    ) {
      continue;
    }
    const def = index.definitionsByTarget.get(
      targetKey(ref.targetSpecKey, ref.targetAnchor),
    );
    if (!def) continue;
    const canonical = def.anchor
      ? `spec://${def.specKey}#${def.anchor}`
      : `spec://${def.specKey}`;
    actions.push({
      title: `?tbd を外して確定リンクにする (${canonical})`,
      kind: "quickfix",
      isPreferred: true,
      edit: {
        changes: {
          [uri]: [{ range: ref.tbdQueryRange, newText: "" }],
        },
      },
    });
  }

  if (!doc.document) return actions;

  const relatedDocs: SpecDocument[] = [];
  for (const [otherUri, other] of index.byUri.entries()) {
    if (otherUri !== uri && other.document) relatedDocs.push(other.document);
  }

  let report;
  try {
    report = suggestSpecRepairs(doc.document, relatedDocs);
  } catch {
    return actions;
  }
  if (report.repairs.length === 0) return actions;

  const isMarkdown = isMarkdownFilePath(doc.path);
  const lines = doc.text.split("\n");
  const rawBlocks = findRawBlockRanges(doc.text, isMarkdown);

  for (const hint of report.repairs) {
    const block = rawBlocks.find((b) => b.blockType === hint.blockType && b.blockId === hint.blockId);
    if (range && block) {
      if (range.end.line < block.startLine || range.start.line > block.endLine) {
        continue;
      }
    }
    const edits = buildRepairEdits(lines, rawBlocks, hint);
    if (edits.length === 0) continue;
    const badge = hint.verified ? "[Jiku CEGIS ✓]" : "[Jiku CEGIS]";
    actions.push({
      title: `${badge} ${hint.summary}`,
      kind: "quickfix",
      ...(hint.verified ? { isPreferred: true } : {}),
      edit: { changes: { [uri]: edits } },
    });
  }

  return actions;
}

/**
 * Applies a single CEGIS `RepairHint` to `.jiku` or Markdown-embedded source using
 * the exact same line-based edit synthesis as LSP `textDocument/codeAction`.
 * Returns `null` when no mechanical edit is available for the hint.
 */
export function applyRepairHintToSource(
  source: string,
  isMarkdown: boolean,
  hint: RepairHint,
): string | null {
  const lines = source.split("\n");
  const rawBlocks = findRawBlockRanges(source, isMarkdown);
  const edits = buildRepairEdits(lines, rawBlocks, hint);
  if (edits.length === 0) return null;

  const lineStarts: number[] = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    lineStarts.push(offset);
    offset += (lines[i]?.length ?? 0) + 1;
  }
  const toOffset = (pos: { line: number; character: number }): number => {
    if (pos.line >= lineStarts.length) return source.length;
    const base = lineStarts[Math.max(0, pos.line)] ?? 0;
    const lineLen = lines[pos.line]?.length ?? 0;
    return base + Math.min(Math.max(0, pos.character), lineLen);
  };

  const sorted = edits
    .map((e) => ({
      start: toOffset(e.range.start),
      end: toOffset(e.range.end),
      newText: e.newText,
    }))
    .sort((a, b) => b.start - a.start || b.end - a.end);

  let next = source;
  for (const edit of sorted) {
    next = next.slice(0, edit.start) + edit.newText + next.slice(edit.end);
  }
  return next;
}
