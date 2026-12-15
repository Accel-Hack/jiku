import type { BlockOf } from "../../document";
import type {
  JikuBlockNode,
  JikuObjectValue,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "../../../core/types";
import {
  type JikuConvertContext,
  addConvertError,
  idAndTitleFields,
  lowerSectionHeader,
  jikuValueToJs,
  applyEntriesAndProperties,
  buildBaseBlockObject,
  encodeRefValue,
  encodeString,
  encodeSymbolOrString,
  entry,
  formatInlineObjectFromEntries,
  makeBlockNode,
  mergeSafeAttrs,
  parseInlineAttrsRecord,
  prop,
  readRecordList,
  recordSpan,
  TBD_SENTINEL,
} from "./shared";

type PermissionMatrixBlock = BlockOf<"permission_matrix">;
type DecisionTableBlock = BlockOf<"decision_table">;

const RULE_PROTECTED = new Set(["values", "outcomes"]);

// ── permission_matrix ──────────────────────────────────────────────────────

export function jikuToPermissionMatrix(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const roles = readRecordList(obj, "roles", ctx, basePath);
  const actions = readRecordList(obj, "actions", ctx, basePath);

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "role") {
      const rPath = `${basePath}.roles.${roles.length}`;
      const role = lowerSectionHeader(sec, idAndTitleFields, ctx, rPath);
      applyEntriesAndProperties(role, sec.attrs, sec.statements, ctx, rPath);
      roles.push(role);
    } else if (kind === "action") {
      const aPath = `${basePath}.actions.${actions.length}`;
      const act = lowerSectionHeader(sec, { title: "action" }, ctx, aPath);
      applyEntriesAndProperties(act, sec.attrs, sec.statements, ctx, aPath);
      actions.push(act);
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `permission_matrix ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  obj.roles = roles;
  obj.actions = actions;
  return obj;
}

export function permissionMatrixToJiku(
  block: PermissionMatrixBlock,
): JikuBlockNode {
  const sections: JikuSectionNode[] = [];
  for (const role of block.roles) {
    const attrs = formatInlineObjectFromEntries(
      role.description !== undefined
        ? [entry("description", encodeString(role.description))]
        : [],
    );
    sections.push({
      kind: "role",
      id: role.id,
      title: role.title,
      ...(attrs ? { attrs } : {}),
      statements: [],
    });
  }
  for (const act of block.actions) {
    const stmts: JikuStatement[] = [];
    if (act.resource !== undefined) {
      stmts.push(prop("resource", encodeString(act.resource)));
    }
    for (const [roleId, level] of Object.entries(act.permissions)) {
      stmts.push(prop(["permissions", roleId], encodeSymbolOrString(level)));
    }
    if (act.condition !== undefined) {
      stmts.push(prop("condition", encodeString(act.condition)));
    }
    if (act.role_conditions) {
      for (const [roleId, cond] of Object.entries(act.role_conditions)) {
        stmts.push(prop(["role_conditions", roleId], encodeString(cond)));
      }
    }
    if (act.ref !== undefined) {
      stmts.push(prop("ref", encodeRefValue(act.ref)));
    }
    sections.push({
      kind: "action",
      title: act.action,
      statements: stmts,
    });
  }
  return makeBlockNode(block, [], sections);
}

// ── decision_table ─────────────────────────────────────────────────────────

function parseRuleLike(
  conditionValues: readonly JikuValue[],
  outcomeValues: readonly JikuValue[],
  stmtAttrs: JikuObjectValue | undefined,
  span: JikuSpan | undefined,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const values: unknown[] = [];
  for (const [i, v] of conditionValues.entries()) {
    const converted = jikuValueToJs(v, ctx, `${path}.values.${i}`);
    if (converted === TBD_SENTINEL) continue;
    if (typeof converted === "number") {
      values.push(String(converted));
    } else if (Array.isArray(converted)) {
      values.push(
        converted.map((item) => (typeof item === "number" ? String(item) : item)),
      );
    } else {
      values.push(converted);
    }
  }
  const outcomes: unknown[] = [];
  for (const [i, v] of outcomeValues.entries()) {
    const converted = jikuValueToJs(v, ctx, `${path}.outcomes.${i}`);
    if (converted !== TBD_SENTINEL) outcomes.push(converted);
  }
  const attrs = parseInlineAttrsRecord(stmtAttrs, ctx, path);
  recordSpan(ctx, path, span);
  const out: Record<string, unknown> = { values, outcomes };
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmtAttrs?.span ?? span,
    RULE_PROTECTED,
  );
  return out;
}

function parsePipeRuleStmt(
  stmt: JikuPipeRowStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  if (stmt.outcomes === undefined) {
    addConvertError(
      ctx,
      "JIKU_DECISION_PIPE_ARROW",
      'decision_table のルール行には => で条件と結果を区切ってください（例: | "条件" => "結果" |）。',
      path,
      stmt.span,
    );
    return null;
  }
  return parseRuleLike(
    stmt.cells,
    stmt.outcomes,
    stmt.attrs,
    stmt.span,
    ctx,
    path,
  );
}

function convertPipeValues(
  values: readonly JikuValue[],
  ctx: JikuConvertContext,
  path: string,
  span: JikuSpan | undefined,
): unknown[] {
  const out: unknown[] = [];
  for (const [i, v] of values.entries()) {
    const converted = jikuValueToJs(v, ctx, `${path}.${i}`);
    if (converted !== TBD_SENTINEL) out.push(converted);
  }
  recordSpan(ctx, path, span);
  return out;
}

export function jikuToDecisionTable(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["pipe_row", "pipe_sep"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);
  for (const key of ["conditions", "outcome_columns", "rules"] as const) {
    if (obj[key] === undefined) continue;
    addConvertError(
      ctx,
      "JIKU_DECISION_PROPERTY",
      `decision_table ブロックの ${key} はプロパティではなくパイプ判定表（| "条件" => "結果" | と | --- => --- |）で記述してください。`,
      `${basePath}.${key}`,
      ctx.spanMap.get(`${basePath}.${key}`) ?? node.span,
    );
    delete obj[key];
  }
  const rules: Record<string, unknown>[] = [];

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
      "JIKU_DECISION_DUPLICATE_SEP",
      "decision_table ブロック内にパイプ区切り行（| --- => --- |）を複数記述できません。",
      basePath,
      extra?.span,
    );
  }

  const sepIdx = sepIndices[0];
  if (sepIdx === undefined) {
    const firstPipe = node.statements.find((s) => s.kind === "pipe_row");
    addConvertError(
      ctx,
      firstPipe ? "JIKU_DECISION_MISSING_SEP" : "JIKU_DECISION_MISSING_HEADER",
      firstPipe
        ? "decision_table のパイプ見出し行の直後に区切り行（| --- => --- |）を記述してください。"
        : 'decision_table ブロックには見出し行（| "条件" => "結果" |）と区切り行（| --- => --- |）を記述してください。',
      `${basePath}.conditions`,
      firstPipe?.span ?? node.span,
    );
  } else {
    const sep = node.statements[sepIdx] as JikuPipeSeparatorStatement;
    const preRows = node.statements
      .slice(0, sepIdx)
      .filter((stmt): stmt is JikuPipeRowStatement => stmt.kind === "pipe_row");
    const header = preRows[0];
    if (!header) {
      addConvertError(
        ctx,
        "JIKU_DECISION_MISSING_HEADER",
        "パイプ区切り行（| --- => --- |）の直前に見出し行を指定してください。",
        basePath,
        sep.span,
      );
    } else if (preRows.length > 1) {
      addConvertError(
        ctx,
        "JIKU_DECISION_HEADER_ROWS",
        "パイプ区切り行（| --- => --- |）の前に記述できる見出し行はパイプ行 1 行のみです。",
        basePath,
        preRows.at(-1)?.span,
      );
    } else {
      if (header.attrs) {
        addConvertError(
          ctx,
          "JIKU_DECISION_HEADER_ATTRS",
          "decision_table のパイプ見出し行には末尾属性 { ... } を指定できません。",
          `${basePath}.conditions`,
          header.attrs.span ?? header.span,
        );
      }
      if (sep.leftCount !== header.cells.length) {
        addConvertError(
          ctx,
          "JIKU_DECISION_SEP_MISMATCH",
          `パイプ区切り行の条件列数（${sep.leftCount}）が見出し条件列数（${header.cells.length}）と一致しません。`,
          `${basePath}.conditions`,
          sep.span,
        );
      }
      if (header.outcomes && header.outcomes.length > 0) {
        if (sep.rightCount !== header.outcomes.length) {
          addConvertError(
            ctx,
            "JIKU_DECISION_SEP_MISMATCH",
            `パイプ区切り行の結果列数（${sep.rightCount ?? 0}）が見出し結果列数（${header.outcomes.length}）と一致しません。`,
            `${basePath}.outcome_columns`,
            sep.span,
          );
        }
      } else if (sep.rightCount !== undefined && sep.rightCount > 1) {
        addConvertError(
          ctx,
          "JIKU_DECISION_SEP_MISMATCH",
          `結果見出し省略時のパイプ区切り行の結果列数は 0 または 1 列（推奨: 1 列）にしてください（指定: ${sep.rightCount}）。`,
          `${basePath}.outcome_columns`,
          sep.span,
        );
      }
      obj.conditions = convertPipeValues(
        header.cells,
        ctx,
        `${basePath}.conditions`,
        header.span,
      );
      if (header.outcomes && header.outcomes.length > 0) {
        obj.outcome_columns = convertPipeValues(
          header.outcomes,
          ctx,
          `${basePath}.outcome_columns`,
          header.span,
        );
      }
    }
    for (const stmt of node.statements.slice(sepIdx + 1)) {
      if (stmt.kind !== "pipe_row") continue;
      const parsed = parsePipeRuleStmt(
        stmt,
        ctx,
        `${basePath}.rules.${rules.length}`,
      );
      if (parsed) rules.push(parsed);
    }
  }

  for (const sec of node.sections) {
    addConvertError(
      ctx,
      "JIKU_UNKNOWN_SECTION",
      `decision_table ブロックでは未対応のセクション [${sec.kind ?? ""}] です。`,
      basePath,
      sec.span,
    );
  }

  obj.rules = rules;
  return obj;
}

const DECISION_RANGE_RE = /^(-?\d+(?:\.\d+)?)(\.\.<?)(-?\d+(?:\.\d+)?)$/;
const DECISION_NUM_PRED_RE = /^(<=|>=|<|>|!=)\s*(-?\d+(?:\.\d+)?)$/;
const DECISION_STR_NEQ_RE = /^!=\s*"((?:[^"\\]|\\.)*)"$/;

function encodeDecisionCellValue(cell: string): JikuValue {
  const rangeMatch = DECISION_RANGE_RE.exec(cell);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[3]);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return {
        kind: "range",
        min,
        max,
        exclusive: rangeMatch[2] === "..<",
      };
    }
  }
  const numPredMatch = DECISION_NUM_PRED_RE.exec(cell);
  if (numPredMatch) {
    const num = Number(numPredMatch[2]);
    if (Number.isFinite(num)) {
      return {
        kind: "predicate",
        op: numPredMatch[1] as "<" | "<=" | ">" | ">=" | "!=",
        value: { kind: "number", value: num },
      };
    }
  }
  const strNeqMatch = DECISION_STR_NEQ_RE.exec(cell);
  if (strNeqMatch) {
    try {
      const parsed = JSON.parse(`"${strNeqMatch[1]}"`) as string;
      return {
        kind: "predicate",
        op: "!=",
        value: { kind: "string", value: parsed },
      };
    } catch {
      // Fall through to string encoding.
    }
  }
  return encodeString(cell);
}

export function decisionTableToJiku(block: DecisionTableBlock): JikuBlockNode {
  const stmts: JikuStatement[] = [];
  if (block.description !== undefined) {
    stmts.push(prop("description", encodeString(block.description)));
  }
  if (block.hit_policy !== undefined) {
    stmts.push(prop("hit_policy", encodeSymbolOrString(block.hit_policy)));
  }
  if (block.condition_domains) {
    for (const col of block.conditions) {
      const domain = block.condition_domains[col];
      if (!domain) continue;
      stmts.push(
        prop(["condition_domains", col], {
          kind: "list",
          items: domain.map((v) => encodeDecisionCellValue(v)),
        }),
      );
    }
  }
  stmts.push({
    kind: "pipe_row",
    cells: block.conditions.map((c) => encodeString(c)),
    outcomes: block.outcome_columns
      ? block.outcome_columns.map((c) => encodeString(c))
      : [],
  });
  stmts.push({
    kind: "pipe_sep",
    leftCount: block.conditions.length,
    rightCount: block.outcome_columns ? block.outcome_columns.length : 1,
  });
  for (const rule of block.rules) {
    const attrs = formatInlineObjectFromEntries(
      rule.reason !== undefined
        ? [entry("reason", encodeString(rule.reason))]
        : [],
    );
    stmts.push({
      kind: "pipe_row",
      cells: rule.values.map((v) =>
        Array.isArray(v)
          ? { kind: "list", items: v.map((item) => encodeDecisionCellValue(item)) }
          : encodeDecisionCellValue(v),
      ),
      outcomes: rule.outcomes.map((o) => encodeString(o)),
      ...(attrs ? { attrs } : {}),
    });
  }
  return makeBlockNode(block, stmts);
}
