import type { Block } from "../../document";
import type {
  JikuBlockNode,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuRowStatement,
  JikuSectionNode,
  JikuStatement,
} from "../../../core/types";
import { jikuToDataModel, dataModelToJiku } from "./data-model";
import {
  type JikuConvertContext,
  addConvertError,
  jikuValueToJs,
  applyEntriesAndProperties,
  buildBaseBlockObject,
  defineProp,
  encodeAssetValue,
  encodeJsonValue,
  encodeRefValue,
  encodeString,
  encodeSymbolOrString,
  entry,
  formatInlineObjectFromEntries,
  makeBlockNode,
  prop,
  recordSpan,
  setNestedPath,
  TBD_SENTINEL,
} from "./shared";
import {
  jikuToScreenFlow,
  jikuToStateTransitions,
  screenFlowToJiku,
  stateTransitionsToJiku,
} from "./transitions";
import {
  jikuToArchitecture,
  jikuToCrudMatrix,
  jikuToDataFlow,
  jikuToDecisionTable,
  jikuToJobFlow,
  jikuToPermissionMatrix,
  jikuToSwimlane,
  architectureToJiku,
  crudMatrixToJiku,
  dataFlowToJiku,
  decisionTableToJiku,
  jobFlowToJiku,
  permissionMatrixToJiku,
  swimlaneToJiku,
} from "./workflows";

function convertRowStmt(
  stmt: JikuRowStatement | JikuPipeRowStatement,
  ctx: JikuConvertContext,
  path: string,
): unknown[] {
  const cells: unknown[] = [];
  for (const [idx, cell] of stmt.cells.entries()) {
    const val = jikuValueToJs(cell, ctx, `${path}.${idx}`);
    if (val !== TBD_SENTINEL) cells.push(val);
  }
  recordSpan(ctx, path, stmt.span);
  return cells;
}

function validateTablePipeRow(
  stmt: JikuPipeRowStatement,
  ctx: JikuConvertContext,
  path: string,
): boolean {
  let ok = true;
  if (stmt.outcomes !== undefined) {
    addConvertError(
      ctx,
      "JIKU_TABLE_PIPE_ARROW",
      "table ブロックのパイプ行では => を使えません（判定表は decision_table を使ってください）。",
      path,
      stmt.span,
    );
    ok = false;
  }
  if (stmt.attrs) {
    addConvertError(
      ctx,
      "JIKU_TABLE_PIPE_ATTRS",
      "table ブロックのパイプ行では末尾属性 { ... } を指定できません。",
      path,
      stmt.attrs.span ?? stmt.span,
    );
    ok = false;
  }
  return ok;
}

function jikuToTable(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>([
    "row",
    "pipe_row",
    "pipe_sep",
  ]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);
  if (obj.rows !== undefined && !Array.isArray(obj.rows)) {
    addConvertError(
      ctx,
      "JIKU_INVALID_TYPE",
      "table ブロックの rows は配列で指定してください。",
      `${basePath}.rows`,
      ctx.spanMap.get(`${basePath}.rows`) ?? node.span,
    );
  }
  const rows: unknown[][] = Array.isArray(obj.rows)
    ? [...(obj.rows as unknown[][])]
    : [];

  const sepIndices: number[] = [];
  for (const [idx, stmt] of node.statements.entries()) {
    if (stmt.kind === "pipe_sep") sepIndices.push(idx);
  }

  if (sepIndices.length > 1) {
    const extraIdx = sepIndices[1];
    const extra =
      extraIdx !== undefined ? node.statements[extraIdx] : undefined;
    addConvertError(
      ctx,
      "JIKU_TABLE_DUPLICATE_SEP",
      "table ブロック内にパイプ区切り行（| --- |）を複数記述できません。",
      basePath,
      extra?.span,
    );
  }

  const sepIdx = sepIndices[0];
  if (sepIdx !== undefined) {
    const sep = node.statements[sepIdx] as JikuPipeSeparatorStatement;
    if (sep.rightCount !== undefined) {
      addConvertError(
        ctx,
        "JIKU_TABLE_PIPE_ARROW",
        "table ブロックのパイプ区切り行では => を使えません。",
        basePath,
        sep.span,
      );
    }
    if (obj.columns !== undefined) {
      addConvertError(
        ctx,
        "JIKU_TABLE_DUPLICATE_HEADER",
        "columns プロパティとパイプ表の見出し行を同時に指定できません。",
        `${basePath}.columns`,
        sep.span,
      );
    }
    const preRows: Array<JikuRowStatement | JikuPipeRowStatement> = [];
    for (const stmt of node.statements.slice(0, sepIdx)) {
      if (stmt.kind === "pipe_row" || stmt.kind === "row") {
        preRows.push(stmt);
      }
    }
    const firstPreRow = preRows[0];
    if (!firstPreRow) {
      addConvertError(
        ctx,
        "JIKU_TABLE_MISSING_HEADER",
        "パイプ区切り行（| --- |）の直前に見出し行を指定してください。",
        basePath,
        sep.span,
      );
    } else if (preRows.length > 1 || firstPreRow.kind !== "pipe_row") {
      addConvertError(
        ctx,
        "JIKU_TABLE_HEADER_ROWS",
        "パイプ区切り行（| --- |）の前に記述できる見出し行はパイプ行 1 行のみです。",
        basePath,
        preRows.at(-1)?.span,
      );
    } else {
      const header = firstPreRow;
      if (validateTablePipeRow(header, ctx, `${basePath}.columns`)) {
        if (sep.leftCount !== header.cells.length) {
          addConvertError(
            ctx,
            "JIKU_TABLE_SEP_MISMATCH",
            `パイプ区切り行の列数（${sep.leftCount}）が見出し列数（${header.cells.length}）と一致しません。`,
            `${basePath}.columns`,
            sep.span,
          );
        }
        obj.columns = convertRowStmt(header, ctx, `${basePath}.columns`);
      }
    }
    for (const stmt of node.statements.slice(sepIdx + 1)) {
      if (stmt.kind === "row") {
        rows.push(convertRowStmt(stmt, ctx, `${basePath}.rows.${rows.length}`));
      } else if (stmt.kind === "pipe_row") {
        const rowPath = `${basePath}.rows.${rows.length}`;
        if (validateTablePipeRow(stmt, ctx, rowPath)) {
          rows.push(convertRowStmt(stmt, ctx, rowPath));
        }
      }
    }
  } else {
    const hasPipeRow = node.statements.some((s) => s.kind === "pipe_row");
    if (hasPipeRow && obj.columns === undefined) {
      const firstPipe = node.statements.find((s) => s.kind === "pipe_row");
      addConvertError(
        ctx,
        "JIKU_TABLE_MISSING_SEP",
        "パイプ表の見出し行の直後に区切り行（| --- | ... |）を記述するか、columns = [...] を指定してください。",
        `${basePath}.columns`,
        firstPipe?.span,
      );
    } else {
      for (const stmt of node.statements) {
        if (stmt.kind === "row") {
          rows.push(
            convertRowStmt(stmt, ctx, `${basePath}.rows.${rows.length}`),
          );
        } else if (stmt.kind === "pipe_row") {
          const rowPath = `${basePath}.rows.${rows.length}`;
          if (validateTablePipeRow(stmt, ctx, rowPath)) {
            rows.push(convertRowStmt(stmt, ctx, rowPath));
          }
        }
      }
    }
  }

  for (const sec of node.sections) {
    if (sec.kind === "rows") {
      for (const stmt of sec.statements) {
        if (stmt.kind === "row") {
          rows.push(
            convertRowStmt(stmt, ctx, `${basePath}.rows.${rows.length}`),
          );
        } else if (stmt.kind === "pipe_row") {
          const rowPath = `${basePath}.rows.${rows.length}`;
          if (validateTablePipeRow(stmt, ctx, rowPath)) {
            rows.push(convertRowStmt(stmt, ctx, rowPath));
          }
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[rows] 内ではパイプ行（| ... |）または row [...] 文のみ記述できます。",
            basePath,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `table ブロックでは未対応のセクション [${sec.kind ?? ""}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.rows = rows;
  return obj;
}

function jikuToItemListBlock(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
  config: {
    listField: string;
    sectionKinds: readonly string[];
    idField?: string;
    keyField?: string;
    titleField?: string;
  },
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const items: Record<string, unknown>[] = Array.isArray(obj[config.listField])
    ? [...(obj[config.listField] as Record<string, unknown>[])]
    : [];

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (!config.sectionKinds.includes(kind)) {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `${node.type} ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
      continue;
    }
    const itemPath = `${basePath}.${config.listField}.${items.length}`;
    const item: Record<string, unknown> = {};
    if (config.idField && sec.id !== undefined) {
      item[config.idField] = sec.id;
    }
    if (config.keyField) {
      const keyVal = sec.key ?? sec.id;
      if (keyVal !== undefined) item[config.keyField] = keyVal;
    }
    if (config.titleField && sec.title !== undefined) {
      item[config.titleField] = sec.title;
    }
    recordSpan(ctx, itemPath, sec.span);
    applyEntriesAndProperties(item, sec.attrs, sec.statements, ctx, itemPath);
    items.push(item);
  }
  obj[config.listField] = items;
  return obj;
}

function jikuToImage(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  if (node.sections.length === 0) return obj;
  const annotations: Record<string, unknown>[] = Array.isArray(obj.annotations)
    ? [...(obj.annotations as Record<string, unknown>[])]
    : [];
  for (const sec of node.sections) {
    if (sec.kind !== "annotation") {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `image ブロックでは未対応のセクション [${sec.kind ?? ""}] です。`,
        basePath,
        sec.span,
      );
      continue;
    }
    const aPath = `${basePath}.annotations.${annotations.length}`;
    const ann: Record<string, unknown> = {};
    if (sec.title !== undefined) ann.title = sec.title;
    recordSpan(ctx, aPath, sec.span);
    applyEntriesAndProperties(ann, sec.attrs, sec.statements, ctx, aPath);
    annotations.push(ann);
  }
  if (annotations.length > 0) obj.annotations = annotations;
  return obj;
}

function jikuToDiagram(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  let nodes: Record<string, unknown> | undefined =
    typeof obj.nodes === "object" &&
    obj.nodes !== null &&
    !Array.isArray(obj.nodes)
      ? { ...(obj.nodes as Record<string, unknown>) }
      : undefined;
  let edges: Record<string, unknown> | undefined =
    typeof obj.edges === "object" &&
    obj.edges !== null &&
    !Array.isArray(obj.edges)
      ? { ...(obj.edges as Record<string, unknown>) }
      : undefined;

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    const targetKey = sec.key ?? sec.id;
    if ((kind === "node" || kind === "edge") && targetKey !== undefined) {
      const bucketName = kind === "node" ? "nodes" : "edges";
      const entryPath = `${basePath}.${bucketName}.${targetKey}`;
      const ann: Record<string, unknown> = {};
      if (sec.title !== undefined) ann.summary = sec.title;
      recordSpan(ctx, entryPath, sec.span);
      applyEntriesAndProperties(ann, sec.attrs, sec.statements, ctx, entryPath);
      if (kind === "node") {
        nodes ??= {};
        defineProp(nodes, targetKey, ann);
      } else {
        edges ??= {};
        defineProp(edges, targetKey, ann);
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `diagram ブロックでは [node "ID"] または [edge "ID"] のみ使用できます。`,
        basePath,
        sec.span,
      );
    }
  }
  if (nodes) obj.nodes = nodes;
  if (edges) obj.edges = edges;
  return obj;
}

function jikuToAcceptanceCriteria(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const scenarios: Record<string, unknown>[] = Array.isArray(obj.scenarios)
    ? [...(obj.scenarios as Record<string, unknown>[])]
    : [];

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "scenario") {
      const sPath = `${basePath}.scenarios.${scenarios.length}`;
      const sc: Record<string, unknown> = {};
      if (sec.title !== undefined) sc.title = sec.title;
      recordSpan(ctx, sPath, sec.span);
      applyEntriesAndProperties(sc, sec.attrs, sec.statements, ctx, sPath);
      scenarios.push(sc);
    } else if (kind === "case") {
      const lastSc = scenarios[scenarios.length - 1];
      if (!lastSc) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_CASE",
          "[case #id] は [scenario] の後ろに記述してください。",
          basePath,
          sec.span,
        );
        continue;
      }
      const cases = Array.isArray(lastSc.cases)
        ? (lastSc.cases as Record<string, unknown>[])
        : [];
      const cPath = `${basePath}.scenarios.${scenarios.length - 1}.cases.${cases.length}`;
      const cObj: Record<string, unknown> = {};
      if (sec.id !== undefined) cObj.id = sec.id;
      recordSpan(ctx, cPath, sec.span);

      const extractedInputs: Array<{ name: string; value: unknown }> = [];
      const nonInputStmts: JikuStatement[] = [];
      for (const stmt of sec.statements) {
        if (
          stmt.kind === "property" &&
          stmt.key.length >= 2 &&
          stmt.key[0] === "input"
        ) {
          const inputName = stmt.key.slice(1).join(".");
          const inputPath = `${cPath}.inputs.${extractedInputs.length}`;
          recordSpan(ctx, inputPath, stmt.span);
          const val = jikuValueToJs(stmt.value, ctx, `${inputPath}.value`);
          if (val !== TBD_SENTINEL) {
            extractedInputs.push({ name: inputName, value: val });
          }
        } else {
          nonInputStmts.push(stmt);
        }
      }
      applyEntriesAndProperties(cObj, sec.attrs, nonInputStmts, ctx, cPath);
      if (extractedInputs.length > 0) {
        const existing = Array.isArray(cObj.inputs)
          ? (cObj.inputs as Array<{ name: string; value: unknown }>)
          : [];
        cObj.inputs = [...existing, ...extractedInputs];
      }
      cases.push(cObj);
      lastSc.cases = cases;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `acceptance_criteria ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.scenarios = scenarios;
  return obj;
}

function jikuToApiOperation(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const parameters: Record<string, unknown>[] = Array.isArray(obj.parameters)
    ? [...(obj.parameters as Record<string, unknown>[])]
    : [];
  const responses: Record<
    string,
    Record<string, unknown>
  > = typeof obj.responses === "object" &&
  obj.responses !== null &&
  !Array.isArray(obj.responses)
    ? { ...(obj.responses as Record<string, Record<string, unknown>>) }
    : {};
  let lastResponse: { path: string; value: Record<string, unknown> } | undefined;

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "param" || kind === "parameter") {
      const pPath = `${basePath}.parameters.${parameters.length}`;
      const param: Record<string, unknown> = {};
      if (sec.key !== undefined) param.name = sec.key;
      else if (sec.id !== undefined) param.name = sec.id;
      else if (sec.title !== undefined) param.name = sec.title;
      recordSpan(ctx, pPath, sec.span);
      applyEntriesAndProperties(param, sec.attrs, sec.statements, ctx, pPath);
      parameters.push(param);
    } else if (kind === "request_body") {
      const rbPath = `${basePath}.request_body`;
      const rb: Record<string, unknown> = {};
      if (sec.title !== undefined) rb.description = sec.title;
      recordSpan(ctx, rbPath, sec.span);
      applyEntriesAndProperties(rb, sec.attrs, sec.statements, ctx, rbPath);
      setNestedPath(obj, ["request_body"], rb, ctx, basePath, sec.span);
    } else if (kind === "response") {
      const statusKey = sec.key ?? sec.id;
      if (!statusKey) {
        addConvertError(
          ctx,
          "JIKU_RESPONSE_STATUS",
          '[response "200"] のようにステータスコードを指定してください。',
          basePath,
          sec.span,
        );
        continue;
      }
      const rPath = `${basePath}.responses.${statusKey}`;
      const res: Record<string, unknown> = {};
      if (sec.title !== undefined) res.description = sec.title;
      recordSpan(ctx, rPath, sec.span);
      applyEntriesAndProperties(res, sec.attrs, sec.statements, ctx, rPath);
      setNestedPath(
        responses, [statusKey], res, ctx, `${basePath}.responses`, sec.span,
      );
      lastResponse = { path: rPath, value: res };
    } else if (kind === "header") {
      if (!lastResponse) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_HEADER",
          '[header] は [response "..."] の後ろに記述してください。',
          basePath,
          sec.span,
        );
        continue;
      }
      const res = lastResponse.value;
      const headers = Array.isArray(res.headers)
        ? (res.headers as Record<string, unknown>[])
        : [];
      const hPath = `${lastResponse.path}.headers.${headers.length}`;
      const hdr: Record<string, unknown> = {};
      if (sec.key !== undefined) hdr.name = sec.key;
      else if (sec.id !== undefined) hdr.name = sec.id;
      else if (sec.title !== undefined) hdr.name = sec.title;
      recordSpan(ctx, hPath, sec.span);
      applyEntriesAndProperties(hdr, sec.attrs, sec.statements, ctx, hPath);
      headers.push(hdr);
      res.headers = headers;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `api_operation ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (parameters.length > 0) obj.parameters = parameters;
  obj.responses = responses;
  return obj;
}

function jikuToUseCase(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const mainFlow: Record<string, unknown>[] = Array.isArray(obj.main_flow)
    ? [...(obj.main_flow as Record<string, unknown>[])]
    : [];
  const extensions: Record<string, unknown>[] = Array.isArray(obj.extensions)
    ? [...(obj.extensions as Record<string, unknown>[])]
    : [];

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "step") {
      const sPath = `${basePath}.main_flow.${mainFlow.length}`;
      const step: Record<string, unknown> = {};
      if (sec.id !== undefined) step.id = sec.id;
      recordSpan(ctx, sPath, sec.span);
      applyEntriesAndProperties(step, sec.attrs, sec.statements, ctx, sPath);
      mainFlow.push(step);
    } else if (kind === "extension") {
      const ePath = `${basePath}.extensions.${extensions.length}`;
      const ext: Record<string, unknown> = {};
      if (sec.id !== undefined) ext.id = sec.id;
      recordSpan(ctx, ePath, sec.span);
      applyEntriesAndProperties(ext, sec.attrs, sec.statements, ctx, ePath);
      extensions.push(ext);
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `use_case ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.main_flow = mainFlow;
  if (extensions.length > 0) obj.extensions = extensions;
  return obj;
}

function jikuToSloTargets(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const targets: Record<string, unknown>[] = Array.isArray(obj.targets)
    ? [...(obj.targets as Record<string, unknown>[])]
    : [];

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "target") {
      const tPath = `${basePath}.targets.${targets.length}`;
      const tgt: Record<string, unknown> = {};
      if (sec.title !== undefined) tgt.title = sec.title;
      recordSpan(ctx, tPath, sec.span);
      applyEntriesAndProperties(tgt, sec.attrs, sec.statements, ctx, tPath);
      targets.push(tgt);
    } else if (kind === "alert") {
      const lastTarget = targets[targets.length - 1];
      if (!lastTarget) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_ALERT",
          "[alert] は [target] の後ろに記述してください。",
          basePath,
          sec.span,
        );
        continue;
      }
      const alerts = Array.isArray(lastTarget.alerts)
        ? (lastTarget.alerts as Record<string, unknown>[])
        : [];
      const aPath = `${basePath}.targets.${targets.length - 1}.alerts.${alerts.length}`;
      const alert: Record<string, unknown> = {};
      recordSpan(ctx, aPath, sec.span);
      applyEntriesAndProperties(alert, sec.attrs, sec.statements, ctx, aPath);
      alerts.push(alert);
      lastTarget.alerts = alerts;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `slo_targets ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.targets = targets;
  return obj;
}

function jikuToDecisionRecord(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  if (node.sections.length === 0) return obj;
  const alternatives: Record<string, unknown>[] = Array.isArray(
    obj.alternatives,
  )
    ? [...(obj.alternatives as Record<string, unknown>[])]
    : [];
  for (const sec of node.sections) {
    if (sec.kind !== "alternative") {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `decision_record ブロックでは未対応のセクション [${sec.kind ?? ""}] です。`,
        basePath,
        sec.span,
      );
      continue;
    }
    const aPath = `${basePath}.alternatives.${alternatives.length}`;
    const alt: Record<string, unknown> = {};
    if (sec.title !== undefined) alt.option = sec.title;
    recordSpan(ctx, aPath, sec.span);
    applyEntriesAndProperties(alt, sec.attrs, sec.statements, ctx, aPath);
    alternatives.push(alt);
  }
  if (alternatives.length > 0) obj.alternatives = alternatives;
  return obj;
}

function jikuToCompare(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  for (const sec of node.sections) {
    if (sec.kind === "left" || sec.kind === "right") {
      const sidePath = `${basePath}.${sec.kind}`;
      const side: Record<string, unknown> = {};
      if (sec.title !== undefined) side.title = sec.title;
      recordSpan(ctx, sidePath, sec.span);
      applyEntriesAndProperties(side, sec.attrs, sec.statements, ctx, sidePath);
      obj[sec.kind] = side;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `compare ブロックでは [left] または [right] のみ使用できます。`,
        basePath,
        sec.span,
      );
    }
  }
  return obj;
}

function jikuToReportLayout(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const sections: Record<string, unknown>[] = Array.isArray(obj.sections)
    ? [...(obj.sections as Record<string, unknown>[])]
    : [];

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "section") {
      const sPath = `${basePath}.sections.${sections.length}`;
      const rSec: Record<string, unknown> = {};
      if (sec.title !== undefined) rSec.title = sec.title;
      recordSpan(ctx, sPath, sec.span);
      applyEntriesAndProperties(rSec, sec.attrs, sec.statements, ctx, sPath);
      if (rSec.fields === undefined) {
        rSec.fields = [];
      } else if (!Array.isArray(rSec.fields)) {
        addConvertError(
          ctx,
          "JIKU_INVALID_TYPE",
          "fields には配列を指定してください。",
          `${sPath}.fields`,
          sec.span,
        );
        rSec.fields = [];
      }
      sections.push(rSec);
    } else if (kind === "field") {
      const lastSec = sections[sections.length - 1];
      if (!lastSec) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_REPORT_FIELD",
          "[field #id] は [section] の後ろに記述してください。",
          basePath,
          sec.span,
        );
        continue;
      }
      const fields = Array.isArray(lastSec.fields)
        ? (lastSec.fields as Record<string, unknown>[])
        : [];
      const fPath = `${basePath}.sections.${sections.length - 1}.fields.${fields.length}`;
      const fld: Record<string, unknown> = {};
      if (sec.id !== undefined) fld.id = sec.id;
      if (sec.title !== undefined) fld.title = sec.title;
      recordSpan(ctx, fPath, sec.span);
      applyEntriesAndProperties(fld, sec.attrs, sec.statements, ctx, fPath);
      fields.push(fld);
      lastSec.fields = fields;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `report_layout ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.sections = sections;
  return obj;
}

export function jikuBlockToJs(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  blockIndex: number,
): Record<string, unknown> {
  const basePath = `blocks.${blockIndex}`;
  switch (node.type) {
    case "state_transitions":
      return jikuToStateTransitions(node, ctx, basePath);
    case "screen_flow":
      return jikuToScreenFlow(node, ctx, basePath);
    case "data_model":
      return jikuToDataModel(node, ctx, basePath);
    case "job_flow":
      return jikuToJobFlow(node, ctx, basePath);
    case "crud_matrix":
      return jikuToCrudMatrix(node, ctx, basePath);
    case "permission_matrix":
      return jikuToPermissionMatrix(node, ctx, basePath);
    case "decision_table":
      return jikuToDecisionTable(node, ctx, basePath);
    case "architecture":
      return jikuToArchitecture(node, ctx, basePath);
    case "swimlane":
      return jikuToSwimlane(node, ctx, basePath);
    case "data_flow":
      return jikuToDataFlow(node, ctx, basePath);
    case "table":
      return jikuToTable(node, ctx, basePath);
    case "links":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["link", "item"],
        titleField: "title",
      });
    case "image":
      return jikuToImage(node, ctx, basePath);
    case "diagram":
      return jikuToDiagram(node, ctx, basePath);
    case "disclosure":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["item"],
        titleField: "title",
      });
    case "checklist":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["item"],
        idField: "id",
        titleField: "title",
      });
    case "open_questions":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["question", "item"],
        titleField: "question",
      });
    case "glossary_items":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["term", "item"],
        idField: "id",
        titleField: "term",
      });
    case "acceptance_criteria":
      return jikuToAcceptanceCriteria(node, ctx, basePath);
    case "field_definitions":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "fields",
        sectionKinds: ["field"],
        idField: "id",
        titleField: "name",
      });
    case "api_operation":
      return jikuToApiOperation(node, ctx, basePath);
    case "runbook":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "steps",
        sectionKinds: ["step"],
        idField: "id",
        titleField: "title",
      });
    case "use_case":
      return jikuToUseCase(node, ctx, basePath);
    case "slo_targets":
      return jikuToSloTargets(node, ctx, basePath);
    case "decision_record":
      return jikuToDecisionRecord(node, ctx, basePath);
    case "config_definitions":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["config", "item"],
        keyField: "key",
      });
    case "compare":
      return jikuToCompare(node, ctx, basePath);
    case "code_tabs":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "tabs",
        sectionKinds: ["tab"],
        titleField: "title",
      });
    case "requirements":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "items",
        sectionKinds: ["req", "item"],
        idField: "id",
      });
    case "impact_analysis":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "findings",
        sectionKinds: ["finding"],
      });
    case "record_layout":
      return jikuToItemListBlock(node, ctx, basePath, {
        listField: "fields",
        sectionKinds: ["field"],
        titleField: "name",
      });
    case "report_layout":
      return jikuToReportLayout(node, ctx, basePath);
    default: {
      // markdown, callout, html, split_view, error_definition, event_contract, and unknown types (caught by Valibot)
      const obj = buildBaseBlockObject(node, ctx, basePath);
      if (node.sections.length > 0) {
        addConvertError(
          ctx,
          "JIKU_UNEXPECTED_SECTION",
          `${node.type} ブロックでは子セクション [${node.sections[0]?.kind ?? ""}] を使用できません。`,
          basePath,
          node.sections[0]?.span,
        );
      }
      return obj;
    }
  }
}

// ── Block -> Jiku AST (all 38 block types, exhaustively checked) ──────────

function emitMediaContent(
  prefix: string[],
  content: Record<string, { schema: unknown; example?: unknown }>,
  out: JikuStatement[],
): void {
  for (const [mediaType, media] of Object.entries(content)) {
    out.push(
      prop([...prefix, mediaType, "schema"], encodeJsonValue(media.schema)),
    );
    if (media.example !== undefined) {
      out.push(
        prop([...prefix, mediaType, "example"], encodeJsonValue(media.example)),
      );
    }
  }
}

export function blockToJikuNode(block: Block): JikuBlockNode {
  switch (block.type) {
    case "state_transitions":
      return stateTransitionsToJiku(block);
    case "screen_flow":
      return screenFlowToJiku(block);
    case "data_model":
      return dataModelToJiku(block);
    case "job_flow":
      return jobFlowToJiku(block);
    case "crud_matrix":
      return crudMatrixToJiku(block);
    case "permission_matrix":
      return permissionMatrixToJiku(block);
    case "decision_table":
      return decisionTableToJiku(block);
    case "architecture":
      return architectureToJiku(block);
    case "swimlane":
      return swimlaneToJiku(block);
    case "data_flow":
      return dataFlowToJiku(block);

    case "markdown":
      return makeBlockNode(block, [
        prop("body", encodeString(block.body, { raw: true, lang: "markdown" })),
      ]);

    case "table": {
      const stmts: JikuStatement[] = [];
      if (block.caption !== undefined) {
        stmts.push(prop("caption", encodeString(block.caption)));
      }
      stmts.push({
        kind: "pipe_row",
        cells: block.columns.map((c) => encodeString(c)),
      });
      stmts.push({
        kind: "pipe_sep",
        leftCount: block.columns.length,
      });
      for (const row of block.rows) {
        stmts.push({
          kind: "pipe_row",
          cells: row.map((cell) => encodeString(cell)),
        });
      }
      return makeBlockNode(block, stmts);
    }

    case "callout":
      return makeBlockNode(block, [
        prop("tone", encodeSymbolOrString(block.tone)),
        prop(
          "body",
          encodeString(block.body, {
            raw: block.body.includes("\n"),
            lang: "markdown",
          }),
        ),
      ]);

    case "links":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const entries: JikuPropertyEntry[] = [
            entry("href", encodeRefValue(item.href)),
          ];
          if (item.description !== undefined) {
            entries.push(entry("description", encodeString(item.description)));
          }
          return {
            kind: "link",
            title: item.title,
            attrs: { kind: "object", entries },
            statements: [],
          };
        }),
      );

    case "image": {
      const stmts: JikuStatement[] = [
        prop("asset", encodeAssetValue(block.asset)),
        prop("alt", encodeString(block.alt)),
      ];
      if (block.caption !== undefined) {
        stmts.push(prop("caption", encodeString(block.caption)));
      }
      const sections: JikuSectionNode[] = (block.annotations ?? []).map(
        (a) => ({
          kind: "annotation",
          title: a.title,
          attrs: {
            kind: "object",
            entries: [
              entry("number", { kind: "number", value: a.number }),
              entry("x", { kind: "number", value: a.x }),
              entry("y", { kind: "number", value: a.y }),
              entry("ref", encodeRefValue(a.ref)),
            ],
          },
          statements: [],
        }),
      );
      return makeBlockNode(block, stmts, sections);
    }

    case "html": {
      const stmts: JikuStatement[] = [];
      if (block.description !== undefined) {
        stmts.push(prop("description", encodeString(block.description)));
      }
      stmts.push(
        prop("source", encodeString(block.source, { raw: true, lang: "html" })),
      );
      return makeBlockNode(block, stmts);
    }

    case "diagram": {
      const stmts: JikuStatement[] = [];
      if (block.description !== undefined) {
        stmts.push(prop("description", encodeString(block.description)));
      }
      stmts.push(
        prop(
          "source",
          encodeString(block.source, { raw: true, lang: "mermaid" }),
        ),
      );
      const sections: JikuSectionNode[] = [];
      for (const [kind, record] of [
        ["node", block.nodes],
        ["edge", block.edges],
      ] as const) {
        if (!record) continue;
        for (const [k, ann] of Object.entries(record)) {
          const annStmts: JikuStatement[] = [];
          if (ann.badge !== undefined) {
            annStmts.push(prop("badge", encodeString(ann.badge)));
          }
          if (ann.status !== undefined) {
            annStmts.push(prop("status", encodeSymbolOrString(ann.status)));
          }
          if (ann.ref !== undefined) {
            annStmts.push(prop("ref", encodeRefValue(ann.ref)));
          }
          if (ann.details !== undefined) {
            annStmts.push(
              prop(
                "details",
                encodeString(ann.details, {
                  raw: ann.details.includes("\n"),
                  lang: "markdown",
                }),
              ),
            );
          }
          sections.push({
            kind,
            key: k,
            title: ann.summary,
            statements: annStmts,
          });
        }
      }
      return makeBlockNode(block, stmts, sections);
    }

    case "disclosure":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const attrs = formatInlineObjectFromEntries(
            item.open !== undefined
              ? [entry("open", { kind: "boolean", value: item.open })]
              : [],
          );
          return {
            kind: "item",
            title: item.title,
            ...(attrs ? { attrs } : {}),
            statements: [
              prop(
                "body",
                encodeString(item.body, {
                  raw: item.body.includes("\n"),
                  lang: "markdown",
                }),
              ),
            ],
          };
        }),
      );

    case "checklist": {
      const stmts: JikuStatement[] = [];
      if (block.kind !== undefined) {
        stmts.push(prop("kind", encodeSymbolOrString(block.kind)));
      }
      const sections: JikuSectionNode[] = block.items.map((item) => {
        const entries: JikuPropertyEntry[] = [];
        if (item.done !== undefined) {
          entries.push(entry("done", { kind: "boolean", value: item.done }));
        }
        if (item.category !== undefined) {
          entries.push(entry("category", encodeString(item.category)));
        }
        if (item.required !== undefined) {
          entries.push(
            entry("required", { kind: "boolean", value: item.required }),
          );
        }
        if (item.evidence !== undefined) {
          entries.push(entry("evidence", encodeString(item.evidence)));
        }
        if (item.ref !== undefined) {
          entries.push(entry("ref", encodeRefValue(item.ref)));
        }
        const attrs = formatInlineObjectFromEntries(entries);
        return {
          kind: "item",
          ...(item.id !== undefined ? { id: item.id } : {}),
          title: item.title,
          ...(attrs ? { attrs } : {}),
          statements: [],
        };
      });
      return makeBlockNode(block, stmts, sections);
    }

    case "open_questions":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const stmts: JikuStatement[] = [
            prop("status", encodeSymbolOrString(item.status)),
          ];
          if (item.owner !== undefined) {
            stmts.push(prop("owner", encodeString(item.owner)));
          }
          if (item.context !== undefined) {
            stmts.push(prop("context", encodeString(item.context)));
          }
          if (item.interim !== undefined) {
            stmts.push(prop("interim", encodeString(item.interim)));
          }
          return {
            kind: "question",
            title: item.question,
            statements: stmts,
          };
        }),
      );

    case "glossary_items":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const stmts: JikuStatement[] = [
            prop("definition", encodeString(item.definition)),
          ];
          if (item.code_names) {
            stmts.push(
              prop("code_names", {
                kind: "list",
                items: item.code_names.map((c) => encodeString(c)),
              }),
            );
          }
          if (item.aliases) {
            stmts.push(
              prop("aliases", {
                kind: "list",
                items: item.aliases.map((a) => encodeString(a)),
              }),
            );
          }
          if (item.avoid) {
            stmts.push(
              prop("avoid", {
                kind: "list",
                items: item.avoid.map((a) => encodeString(a)),
              }),
            );
          }
          if (item.avoid_notes) {
            for (const [k, note] of Object.entries(item.avoid_notes)) {
              stmts.push(prop(["avoid_notes", k], encodeString(note)));
            }
          }
          return {
            kind: "term",
            ...(item.id !== undefined ? { id: item.id } : {}),
            title: item.term,
            statements: stmts,
          };
        }),
      );

    case "acceptance_criteria": {
      const sections: JikuSectionNode[] = [];
      for (const sc of block.scenarios) {
        const scStmts: JikuStatement[] = [
          prop("given", encodeString(sc.given)),
          prop("when", encodeString(sc.when)),
          prop("then", encodeString(sc.then)),
        ];
        if (sc.ref !== undefined) {
          scStmts.push(prop("ref", encodeRefValue(sc.ref)));
        }
        sections.push({
          kind: "scenario",
          title: sc.title,
          statements: scStmts,
        });
        for (const c of sc.cases ?? []) {
          const cStmts: JikuStatement[] = [];
          for (const inp of c.inputs) {
            cStmts.push(prop(["input", inp.name], encodeJsonValue(inp.value)));
          }
          cStmts.push(prop("expected", encodeString(c.expected)));
          if (c.requirement_ref !== undefined) {
            cStmts.push(
              prop("requirement_ref", encodeRefValue(c.requirement_ref)),
            );
          }
          sections.push({
            kind: "case",
            id: c.id,
            statements: cStmts,
          });
        }
      }
      return makeBlockNode(block, [], sections);
    }

    case "field_definitions":
      return makeBlockNode(
        block,
        [],
        block.fields.map((f) => {
          const stmts: JikuStatement[] = [
            prop("type", encodeString(f.type)),
            prop("required", { kind: "boolean", value: f.required }),
          ];
          if (f.region !== undefined) {
            stmts.push(prop("region", encodeString(f.region)));
          }
          if (f.example !== undefined) {
            stmts.push(prop("example", encodeString(f.example)));
          }
          if (f.visible_when !== undefined) {
            stmts.push(prop("visible_when", encodeString(f.visible_when)));
          }
          if (f.editable_when !== undefined) {
            stmts.push(prop("editable_when", encodeString(f.editable_when)));
          }
          if (f.source !== undefined) {
            stmts.push(prop("source", encodeString(f.source)));
          }
          if (f.action !== undefined) {
            stmts.push(prop("action", encodeString(f.action)));
          }
          if (f.constraint !== undefined) {
            stmts.push(prop("constraint", encodeString(f.constraint)));
          }
          if (f.error !== undefined) {
            stmts.push(prop("error", encodeString(f.error)));
          }
          if (f.ref !== undefined) {
            stmts.push(prop("ref", encodeRefValue(f.ref)));
          }
          return {
            kind: "field",
            ...(f.id !== undefined ? { id: f.id } : {}),
            title: f.name,
            statements: stmts,
          };
        }),
      );

    case "split_view": {
      const stmts: JikuStatement[] = [
        prop("left", encodeSymbolOrString(block.left)),
        prop("right", encodeSymbolOrString(block.right)),
      ];
      if (block.description !== undefined) {
        stmts.push(prop("description", encodeString(block.description)));
      }
      return makeBlockNode(block, stmts);
    }

    case "api_operation": {
      const stmts: JikuStatement[] = [
        prop("method", encodeSymbolOrString(block.method)),
        prop("path", encodeString(block.path)),
      ];
      if (block.description !== undefined) {
        stmts.push(prop("description", encodeString(block.description)));
      }
      if (block.authentication !== undefined) {
        stmts.push(prop("authentication", encodeString(block.authentication)));
      }
      if (block.common_response_refs) {
        stmts.push(
          prop("common_response_refs", {
            kind: "list",
            items: block.common_response_refs.map(encodeRefValue),
          }),
        );
      }
      const sections: JikuSectionNode[] = [];
      for (const p of block.parameters ?? []) {
        const pEntries: JikuPropertyEntry[] = [
          entry("in", encodeSymbolOrString(p.in)),
          entry("type", encodeString(p.type)),
          entry("required", { kind: "boolean", value: p.required }),
        ];
        if (p.description !== undefined) {
          pEntries.push(entry("description", encodeString(p.description)));
        }
        if (p.example !== undefined) {
          pEntries.push(entry("example", encodeString(p.example)));
        }
        sections.push({
          kind: "param",
          key: p.name,
          attrs: { kind: "object", entries: pEntries },
          statements: [],
        });
      }
      if (block.request_body) {
        const rbStmts: JikuStatement[] = [];
        if (block.request_body.required !== undefined) {
          rbStmts.push(
            prop("required", {
              kind: "boolean",
              value: block.request_body.required,
            }),
          );
        }
        emitMediaContent(["content"], block.request_body.content, rbStmts);
        sections.push({
          kind: "request_body",
          ...(block.request_body.description !== undefined
            ? { title: block.request_body.description }
            : {}),
          statements: rbStmts,
        });
      }
      for (const [status, res] of Object.entries(block.responses)) {
        const rStmts: JikuStatement[] = [];
        if (res.error_ref !== undefined) {
          rStmts.push(prop("error_ref", encodeRefValue(res.error_ref)));
        }
        if (res.content) {
          emitMediaContent(["content"], res.content, rStmts);
        }
        sections.push({
          kind: "response",
          key: status,
          title: res.description,
          statements: rStmts,
        });
        for (const h of res.headers ?? []) {
          const hEntries: JikuPropertyEntry[] = [
            entry("type", encodeString(h.type)),
          ];
          if (h.description !== undefined) {
            hEntries.push(entry("description", encodeString(h.description)));
          }
          if (h.example !== undefined) {
            hEntries.push(entry("example", encodeString(h.example)));
          }
          sections.push({
            kind: "header",
            key: h.name,
            attrs: { kind: "object", entries: hEntries },
            statements: [],
          });
        }
      }
      return makeBlockNode(block, stmts, sections);
    }

    case "error_definition": {
      const stmts: JikuStatement[] = [
        prop("cause", encodeString(block.cause)),
        prop("message", encodeString(block.message)),
        prop("retry", encodeSymbolOrString(block.retry)),
      ];
      if (block.audience !== undefined) {
        stmts.push(prop("audience", encodeString(block.audience)));
      }
      if (block.recovery !== undefined) {
        stmts.push(prop("recovery", encodeString(block.recovery)));
      }
      return makeBlockNode(block, stmts);
    }

    case "event_contract": {
      const stmts: JikuStatement[] = [
        prop("event_name", encodeString(block.event_name)),
        prop("producer", encodeString(block.producer)),
        prop("consumer", encodeString(block.consumer)),
      ];
      if (block.delivery_guarantee !== undefined) {
        stmts.push(
          prop(
            "delivery_guarantee",
            encodeSymbolOrString(block.delivery_guarantee),
          ),
        );
      }
      if (block.ordering !== undefined) {
        stmts.push(prop("ordering", encodeSymbolOrString(block.ordering)));
      }
      if (block.idempotency_key !== undefined) {
        stmts.push(
          prop("idempotency_key", encodeString(block.idempotency_key)),
        );
      }
      if (block.deduplication !== undefined) {
        stmts.push(prop("deduplication", encodeString(block.deduplication)));
      }
      if (block.out_of_order !== undefined) {
        stmts.push(prop("out_of_order", encodeString(block.out_of_order)));
      }
      if (block.retry_policy !== undefined) {
        stmts.push(prop("retry_policy", encodeString(block.retry_policy)));
      }
      if (block.recovery_ref !== undefined) {
        stmts.push(prop("recovery_ref", encodeRefValue(block.recovery_ref)));
      }
      if (block.payload) {
        stmts.push(
          prop(["payload", "schema"], encodeJsonValue(block.payload.schema)),
        );
        if (block.payload.example !== undefined) {
          stmts.push(
            prop(
              ["payload", "example"],
              encodeJsonValue(block.payload.example),
            ),
          );
        }
      }
      return makeBlockNode(block, stmts);
    }

    case "runbook": {
      const stmts: JikuStatement[] = [];
      if (block.trigger !== undefined) {
        stmts.push(prop("trigger", encodeString(block.trigger)));
      }
      if (block.prerequisites) {
        stmts.push(
          prop("prerequisites", {
            kind: "list",
            items: block.prerequisites.map((p) => encodeString(p)),
          }),
        );
      }
      const sections: JikuSectionNode[] = block.steps.map((step) => {
        const sStmts: JikuStatement[] = [
          prop("action", encodeString(step.action)),
        ];
        if (step.command !== undefined) {
          sStmts.push(prop("command", encodeString(step.command)));
        }
        if (step.output !== undefined) {
          sStmts.push(prop("output", encodeString(step.output)));
        }
        if (step.verify !== undefined) {
          sStmts.push(prop("verify", encodeString(step.verify)));
        }
        if (step.caution !== undefined) {
          sStmts.push(prop("caution", encodeString(step.caution)));
        }
        if (step.rollback !== undefined) {
          sStmts.push(prop("rollback", encodeString(step.rollback)));
        }
        if (step.on_fail_step !== undefined) {
          sStmts.push(
            prop("on_fail_step", encodeSymbolOrString(step.on_fail_step)),
          );
        }
        if (step.on_fail_ref !== undefined) {
          sStmts.push(prop("on_fail_ref", encodeRefValue(step.on_fail_ref)));
        }
        return {
          kind: "step",
          id: step.id,
          title: step.title,
          statements: sStmts,
        };
      });
      return makeBlockNode(block, stmts, sections);
    }

    case "use_case": {
      const stmts: JikuStatement[] = [prop("actor", encodeString(block.actor))];
      if (block.preconditions) {
        stmts.push(
          prop("preconditions", {
            kind: "list",
            items: block.preconditions.map((p) => encodeString(p)),
          }),
        );
      }
      if (block.postconditions) {
        stmts.push(
          prop("postconditions", {
            kind: "list",
            items: block.postconditions.map((p) => encodeString(p)),
          }),
        );
      }
      const sections: JikuSectionNode[] = block.main_flow.map((step) => {
        const sStmts: JikuStatement[] = [];
        if (step.actor !== undefined) {
          sStmts.push(prop("actor", encodeString(step.actor)));
        }
        if (step.system !== undefined) {
          sStmts.push(prop("system", encodeString(step.system)));
        }
        return { kind: "step", id: step.id, statements: sStmts };
      });
      for (const ext of block.extensions ?? []) {
        const eStmts: JikuStatement[] = [
          prop("at_step", encodeSymbolOrString(ext.at_step)),
          prop("condition", encodeString(ext.condition)),
          prop("outcome", encodeString(ext.outcome)),
        ];
        if (ext.error_ref !== undefined) {
          eStmts.push(prop("error_ref", encodeRefValue(ext.error_ref)));
        }
        sections.push({ kind: "extension", id: ext.id, statements: eStmts });
      }
      return makeBlockNode(block, stmts, sections);
    }

    case "slo_targets": {
      const sections: JikuSectionNode[] = [];
      for (const tgt of block.targets) {
        const tStmts: JikuStatement[] = [
          prop("category", encodeSymbolOrString(tgt.category)),
          prop("objective", encodeString(tgt.objective)),
        ];
        if (tgt.measurement !== undefined) {
          tStmts.push(prop("measurement", encodeString(tgt.measurement)));
        }
        if (tgt.monitoring !== undefined) {
          tStmts.push(prop("monitoring", encodeString(tgt.monitoring)));
        }
        if (tgt.runbook_ref !== undefined) {
          tStmts.push(prop("runbook_ref", encodeRefValue(tgt.runbook_ref)));
        }
        sections.push({
          kind: "target",
          title: tgt.title,
          statements: tStmts,
        });
        for (const alert of tgt.alerts ?? []) {
          const aStmts: JikuStatement[] = [
            prop("metric", encodeString(alert.metric)),
            prop("threshold", encodeString(alert.threshold)),
            prop("duration", encodeString(alert.duration)),
            prop("severity", encodeString(alert.severity)),
            prop("notify", encodeString(alert.notify)),
          ];
          if (alert.runbook_ref !== undefined) {
            aStmts.push(prop("runbook_ref", encodeRefValue(alert.runbook_ref)));
          }
          sections.push({ kind: "alert", statements: aStmts });
        }
      }
      return makeBlockNode(block, [], sections);
    }

    case "decision_record": {
      const stmts: JikuStatement[] = [
        prop("status", encodeSymbolOrString(block.status)),
      ];
      if (block.date !== undefined) {
        stmts.push(prop("date", encodeString(block.date)));
      }
      if (block.context !== undefined) {
        stmts.push(prop("context", encodeString(block.context)));
      }
      stmts.push(prop("decision", encodeString(block.decision)));
      if (block.consequences) {
        stmts.push(
          prop("consequences", {
            kind: "list",
            items: block.consequences.map((c) => encodeString(c)),
          }),
        );
      }
      if (block.superseded_by !== undefined) {
        stmts.push(prop("superseded_by", encodeRefValue(block.superseded_by)));
      }
      const sections: JikuSectionNode[] = (block.alternatives ?? []).map(
        (alt) => {
          const aStmts: JikuStatement[] = [];
          if (alt.pros !== undefined) {
            aStmts.push(prop("pros", encodeString(alt.pros)));
          }
          if (alt.cons !== undefined) {
            aStmts.push(prop("cons", encodeString(alt.cons)));
          }
          aStmts.push(prop("reason", encodeString(alt.reason)));
          return {
            kind: "alternative",
            title: alt.option,
            statements: aStmts,
          };
        },
      );
      return makeBlockNode(block, stmts, sections);
    }

    case "config_definitions":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const stmts: JikuStatement[] = [
            prop("kind", encodeSymbolOrString(item.kind)),
            prop("type", encodeString(item.type)),
            prop("required", { kind: "boolean", value: item.required }),
          ];
          if (item.default !== undefined) {
            stmts.push(prop("default", encodeString(item.default)));
          }
          if (item.values) {
            for (const [envKey, envVal] of Object.entries(item.values)) {
              stmts.push(prop(["values", envKey], encodeString(envVal)));
            }
          }
          if (item.secret !== undefined) {
            stmts.push(prop("secret", { kind: "boolean", value: item.secret }));
          }
          if (item.restart_required !== undefined) {
            stmts.push(
              prop("restart_required", {
                kind: "boolean",
                value: item.restart_required,
              }),
            );
          }
          if (item.description !== undefined) {
            stmts.push(prop("description", encodeString(item.description)));
          }
          if (item.impact !== undefined) {
            stmts.push(prop("impact", encodeString(item.impact)));
          }
          return { kind: "config", key: item.key, statements: stmts };
        }),
      );

    case "compare":
      return makeBlockNode(
        block,
        [prop("mode", encodeSymbolOrString(block.mode))],
        [
          {
            kind: "left",
            title: block.left.title,
            statements: [
              prop(
                "body",
                encodeString(block.left.body, {
                  raw: block.left.body.includes("\n"),
                  lang: "markdown",
                }),
              ),
            ],
          },
          {
            kind: "right",
            title: block.right.title,
            statements: [
              prop(
                "body",
                encodeString(block.right.body, {
                  raw: block.right.body.includes("\n"),
                  lang: "markdown",
                }),
              ),
            ],
          },
        ],
      );

    case "code_tabs":
      return makeBlockNode(
        block,
        [],
        block.tabs.map((tab) => {
          const stmts: JikuStatement[] = [];
          if (tab.language !== undefined) {
            stmts.push(prop("language", encodeSymbolOrString(tab.language)));
          }
          if (tab.caption !== undefined) {
            stmts.push(prop("caption", encodeString(tab.caption)));
          }
          stmts.push(
            prop(
              "code",
              encodeString(tab.code, {
                raw: tab.code.includes("\n"),
                lang: tab.language,
              }),
            ),
          );
          return { kind: "tab", title: tab.title, statements: stmts };
        }),
      );

    case "requirements":
      return makeBlockNode(
        block,
        [],
        block.items.map((item) => {
          const stmts: JikuStatement[] = [
            prop("goal", encodeString(item.goal)),
          ];
          if (item.rationale !== undefined) {
            stmts.push(prop("rationale", encodeString(item.rationale)));
          }
          if (item.source !== undefined) {
            stmts.push(prop("source", encodeString(item.source)));
          }
          if (item.scope !== undefined) {
            stmts.push(prop("scope", encodeString(item.scope)));
          }
          if (item.priority !== undefined) {
            stmts.push(prop("priority", encodeString(item.priority)));
          }
          if (item.design_refs) {
            stmts.push(
              prop("design_refs", {
                kind: "list",
                items: item.design_refs.map(encodeRefValue),
              }),
            );
          }
          if (item.test_refs) {
            stmts.push(
              prop("test_refs", {
                kind: "list",
                items: item.test_refs.map(encodeRefValue),
              }),
            );
          }
          return { kind: "req", id: item.id, statements: stmts };
        }),
      );

    case "impact_analysis":
      return makeBlockNode(
        block,
        [prop("origin", encodeRefValue(block.origin))],
        block.findings.map((f) => {
          const stmts: JikuStatement[] = [
            prop("target", encodeRefValue(f.target)),
          ];
          if (f.via) {
            stmts.push(
              prop("via", {
                kind: "list",
                items: f.via.map(encodeRefValue),
              }),
            );
          }
          stmts.push(prop("relation", encodeString(f.relation)));
          stmts.push(prop("status", encodeSymbolOrString(f.status)));
          stmts.push(prop("reason", encodeString(f.reason)));
          if (f.action !== undefined) {
            stmts.push(prop("action", encodeString(f.action)));
          }
          if (f.test_ref !== undefined) {
            stmts.push(prop("test_ref", encodeRefValue(f.test_ref)));
          }
          return { kind: "finding", statements: stmts };
        }),
      );

    case "record_layout": {
      const stmts: JikuStatement[] = [
        prop("format", encodeSymbolOrString(block.format)),
        prop("encoding", encodeString(block.encoding)),
      ];
      if (block.format === "fixed") {
        stmts.push(prop("unit", encodeSymbolOrString(block.unit)));
      } else {
        stmts.push(prop("delimiter", encodeString(block.delimiter)));
        if (block.quote !== undefined) {
          stmts.push(prop("quote", encodeString(block.quote)));
        }
      }
      if (block.null_value !== undefined) {
        stmts.push(prop("null_value", encodeString(block.null_value)));
      }
      if (block.sample !== undefined) {
        stmts.push(prop("sample", encodeString(block.sample)));
      }
      const sections: JikuSectionNode[] = block.fields.map((f) => {
        const entries: JikuPropertyEntry[] = [
          entry("type", encodeString(f.type)),
        ];
        if ("start" in f) {
          entries.push(entry("start", { kind: "number", value: f.start }));
          entries.push(entry("length", { kind: "number", value: f.length }));
        }
        if (f.description !== undefined) {
          entries.push(entry("description", encodeString(f.description)));
        }
        return {
          kind: "field",
          title: f.name,
          attrs: { kind: "object", entries },
          statements: [],
        };
      });
      return makeBlockNode(block, stmts, sections);
    }

    case "report_layout": {
      const stmts: JikuStatement[] = [];
      if (block.page_break !== undefined) {
        stmts.push(prop("page_break", encodeString(block.page_break)));
      }
      const sections: JikuSectionNode[] = [];
      for (const sec of block.sections) {
        sections.push({
          kind: "section",
          title: sec.title,
          attrs: {
            kind: "object",
            entries: [entry("kind", encodeSymbolOrString(sec.kind))],
          },
          statements: [],
        });
        for (const f of sec.fields) {
          const fEntries: JikuPropertyEntry[] = [
            entry("source", encodeString(f.source)),
          ];
          if (f.format !== undefined) {
            fEntries.push(entry("format", encodeString(f.format)));
          }
          if (f.aggregate !== undefined) {
            fEntries.push(entry("aggregate", encodeString(f.aggregate)));
          }
          if (f.example !== undefined) {
            fEntries.push(entry("example", encodeString(f.example)));
          }
          if (f.ref !== undefined) {
            fEntries.push(entry("ref", encodeRefValue(f.ref)));
          }
          sections.push({
            kind: "field",
            id: f.id,
            title: f.title,
            attrs: { kind: "object", entries: fEntries },
            statements: [],
          });
        }
      }
      return makeBlockNode(block, stmts, sections);
    }

    default: {
      const exhaustive: never = block;
      throw new Error(
        `未対応のブロック種別です: ${JSON.stringify(exhaustive)}`,
      );
    }
  }
}
