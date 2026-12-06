import type { BlockOf } from "../../document";
import type {
  JikuBlockNode,
  JikuEdgeStatement,
  JikuObjectValue,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuRuleStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "../../../core/types";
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
  mergeSafeAttrs,
  parseInlineAttrsRecord,
  prop,
  recordSpan,
  TBD_SENTINEL,
} from "./shared";

type JobFlowBlock = BlockOf<"job_flow">;
type CrudMatrixBlock = BlockOf<"crud_matrix">;
type PermissionMatrixBlock = BlockOf<"permission_matrix">;
type DecisionTableBlock = BlockOf<"decision_table">;
type ArchitectureBlock = BlockOf<"architecture">;
type SwimlaneBlock = BlockOf<"swimlane">;
type DataFlowBlock = BlockOf<"data_flow">;

const JOB_TRIGGER_PROTECTED = new Set(["target", "match", "after"]);
const RULE_PROTECTED = new Set(["values", "outcomes"]);
const ARCH_CONN_PROTECTED = new Set(["from", "to"]);
const HANDOFF_PROTECTED = new Set(["from", "to"]);
const FLOW_PROTECTED = new Set(["from", "to"]);

// ── job_flow ───────────────────────────────────────────────────────────────

function parseJobTriggerEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (stmt.to.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_JOB_TRIGGER_TO",
      "ジョブトリガーの起動先にはジョブ ID を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const hasExplicitMatch = Object.hasOwn(attrs, "match");
  let match = hasExplicitMatch ? attrs.match : "all";
  let after: Array<{ job: string; exit: string }>;

  if (stmt.from.kind === "join") {
    if (stmt.from.items.length > 1) {
      if (hasExplicitMatch && match !== stmt.from.op) {
        addConvertError(
          ctx,
          "JIKU_CONFLICTING_ATTR",
          `合流演算子と match が矛盾しています。この合流には match = ${stmt.from.op} を指定してください。`,
          `${path}.match`,
          ctx.spanMap.get(`${path}.match`) ?? stmt.attrs?.span,
        );
      }
      match = stmt.from.op;
    }
    after = stmt.from.items.map((item) => ({
      job: item.id,
      exit: item.exit ?? "success",
    }));
  } else if (stmt.from.kind === "node") {
    after = [{ job: stmt.from.value, exit: "success" }];
  } else {
    addConvertError(
      ctx,
      "JIKU_JOB_TRIGGER_FROM",
      "ジョブトリガーの先行条件にはジョブ ID または合流式（a & b / a:failure | b:failure）を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  delete attrs.match;
  const out: Record<string, unknown> = {
    target: stmt.to.value,
    match,
    after,
  };
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    JOB_TRIGGER_PROTECTED,
  );
  return out;
}

export function jikuToJobFlow(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);

  const groups: Record<string, unknown>[] = Array.isArray(obj.groups)
    ? [...(obj.groups as Record<string, unknown>[])]
    : [];
  const jobs: Record<string, unknown>[] = Array.isArray(obj.jobs)
    ? [...(obj.jobs as Record<string, unknown>[])]
    : [];
  const triggers: Record<string, unknown>[] = Array.isArray(obj.triggers)
    ? [...(obj.triggers as Record<string, unknown>[])]
    : [];
  const jobsById = new Map<string, Record<string, unknown>>();
  for (const job of jobs) {
    if (typeof job.id === "string") jobsById.set(job.id, job);
  }

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      const parsed = parseJobTriggerEdge(
        stmt,
        ctx,
        `${basePath}.triggers.${triggers.length}`,
      );
      if (parsed) triggers.push(parsed);
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "group") {
      const gPath = `${basePath}.groups.${groups.length}`;
      const grp: Record<string, unknown> = {};
      if (sec.id) grp.id = sec.id;
      if (sec.title !== undefined) grp.title = sec.title;
      recordSpan(ctx, gPath, sec.span);
      applyEntriesAndProperties(grp, sec.attrs, sec.statements, ctx, gPath);
      groups.push(grp);
    } else if (kind === "job") {
      const jPath = `${basePath}.jobs.${jobs.length}`;
      const job: Record<string, unknown> = {};
      if (sec.id) job.id = sec.id;
      if (sec.title !== undefined) job.title = sec.title;
      recordSpan(ctx, jPath, sec.span);
      applyEntriesAndProperties(job, sec.attrs, sec.statements, ctx, jPath, {
        allowedKinds: allowed,
      });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseJobTriggerEdge(
            stmt,
            ctx,
            `${basePath}.triggers.${triggers.length}`,
          );
          if (parsed) triggers.push(parsed);
        }
      }
      jobs.push(job);
      if (typeof job.id === "string") jobsById.set(job.id, job);
    } else if (kind === "step") {
      let targetJob: Record<string, unknown> | undefined;
      let stepId = sec.id;
      if (stepId?.includes(".")) {
        const dotIdx = stepId.indexOf(".");
        const jobId = stepId.slice(0, dotIdx);
        stepId = stepId.slice(dotIdx + 1);
        targetJob = jobsById.get(jobId);
      } else {
        targetJob = jobs[jobs.length - 1];
      }
      if (!targetJob) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_JOB_STEP",
          `ジョブステップの親ジョブが見つかりません（[job #id] の後ろに記述するか [step #job_id.step_id] で指定してください）。`,
          basePath,
          sec.span,
        );
        continue;
      }
      const steps = Array.isArray(targetJob.steps)
        ? (targetJob.steps as Record<string, unknown>[])
        : [];
      const jobIdx = jobs.indexOf(targetJob);
      const stPath = `${basePath}.jobs.${jobIdx}.steps.${steps.length}`;
      const step: Record<string, unknown> = {};
      if (stepId) step.id = stepId;
      if (sec.title !== undefined) step.title = sec.title;
      recordSpan(ctx, stPath, sec.span);
      applyEntriesAndProperties(step, sec.attrs, sec.statements, ctx, stPath);
      steps.push(step);
      targetJob.steps = steps;
    } else if (kind === "triggers") {
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseJobTriggerEdge(
            stmt,
            ctx,
            `${basePath}.triggers.${triggers.length}`,
          );
          if (parsed) triggers.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[triggers] 内では合流トリガー文（a & b -> target）のみ記述できます。",
            basePath,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `job_flow ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (groups.length > 0) obj.groups = groups;
  obj.jobs = jobs;
  if (triggers.length > 0) obj.triggers = triggers;
  return obj;
}

export function jobFlowToJiku(block: JobFlowBlock): JikuBlockNode {
  const sections: JikuSectionNode[] = [];

  if (block.groups) {
    for (const grp of block.groups) {
      const entries: JikuPropertyEntry[] = [];
      if (grp.description !== undefined) {
        entries.push(entry("description", encodeString(grp.description)));
      }
      if (grp.schedule !== undefined) {
        entries.push(entry("schedule", encodeString(grp.schedule)));
      }
      const attrs = formatInlineObjectFromEntries(entries);
      sections.push({
        kind: "group",
        id: grp.id,
        title: grp.title,
        ...(attrs ? { attrs } : {}),
        statements: [],
      });
    }
  }

  for (const job of block.jobs) {
    const stmts: JikuStatement[] = [];
    if (job.group !== undefined) {
      stmts.push(prop("group", encodeSymbolOrString(job.group)));
    }
    if (job.kind !== undefined) {
      stmts.push(prop("kind", encodeSymbolOrString(job.kind)));
    }
    if (job.service !== undefined) {
      stmts.push(prop("service", encodeSymbolOrString(job.service)));
    }
    if (job.schedule !== undefined) {
      stmts.push(prop("schedule", encodeString(job.schedule)));
    }
    if (job.timezone !== undefined) {
      stmts.push(prop("timezone", encodeString(job.timezone)));
    }
    if (job.start_time !== undefined) {
      stmts.push(prop("start_time", encodeString(job.start_time)));
    }
    if (job.duration_min !== undefined) {
      stmts.push(
        prop("duration_min", { kind: "number", value: job.duration_min }),
      );
    }
    if (job.cron !== undefined) {
      stmts.push(prop("cron", encodeString(job.cron)));
    }
    if (job.sla !== undefined) {
      stmts.push(prop("sla", encodeString(job.sla)));
    }
    if (job.target !== undefined) {
      stmts.push(prop("target", encodeString(job.target)));
    }
    if (job.inputs !== undefined) {
      stmts.push(prop("inputs", encodeString(job.inputs)));
    }
    if (job.outputs !== undefined) {
      stmts.push(prop("outputs", encodeString(job.outputs)));
    }
    if (job.dependencies) {
      stmts.push(
        prop("dependencies", {
          kind: "list",
          items: job.dependencies.map((d) => encodeString(d)),
        }),
      );
    }
    if (job.run_key !== undefined) {
      stmts.push(prop("run_key", encodeString(job.run_key)));
    }
    if (job.idempotency !== undefined) {
      stmts.push(prop("idempotency", encodeString(job.idempotency)));
    }
    if (job.monitoring) {
      stmts.push(
        prop("monitoring", {
          kind: "list",
          items: job.monitoring.map((m) => encodeString(m)),
        }),
      );
    }
    if (job.error_ref !== undefined) {
      stmts.push(prop("error_ref", encodeRefValue(job.error_ref)));
    }
    if (job.runbook_ref !== undefined) {
      stmts.push(prop("runbook_ref", encodeRefValue(job.runbook_ref)));
    }
    if (job.ref !== undefined) {
      stmts.push(prop("ref", encodeRefValue(job.ref)));
    }

    sections.push({
      kind: "job",
      id: job.id,
      title: job.title,
      statements: stmts,
    });

    if (job.steps) {
      for (const step of job.steps) {
        sections.push({
          kind: "step",
          id: `${job.id}.${step.id}`,
          title: step.title,
          statements: [
            prop("inputs", encodeString(step.inputs)),
            prop("outputs", encodeString(step.outputs)),
            prop("commit_unit", encodeString(step.commit_unit)),
            prop("restart_key", encodeString(step.restart_key)),
            prop("exit_codes", {
              kind: "list",
              items: step.exit_codes.map((c) => encodeString(c)),
            }),
          ],
        });
      }
    }
  }

  if (block.triggers && block.triggers.length > 0) {
    const trigStmts: JikuStatement[] = block.triggers.map((trig) => {
      const items = trig.after.map((a) => ({ job: a.job, exit: a.exit }));
      const needsExplicitMatch = items.length === 1 && trig.match === "any";
      const attrs = formatInlineObjectFromEntries(
        needsExplicitMatch
          ? [entry("match", encodeSymbolOrString(trig.match))]
          : [],
      );
      const singleItem = items.length === 1 ? items[0] : undefined;
      if (singleItem && singleItem.exit === "success") {
        return {
          kind: "edge",
          from: { kind: "node", value: singleItem.job },
          to: { kind: "node", value: trig.target },
          ...(attrs ? { attrs } : {}),
        };
      }
      return {
        kind: "edge",
        from: {
          kind: "join",
          op: trig.match,
          items: items.map((a) =>
            a.exit === "success" ? { id: a.job } : { id: a.job, exit: a.exit },
          ),
        },
        to: { kind: "node", value: trig.target },
        ...(attrs ? { attrs } : {}),
      };
    });
    sections.push({ kind: "triggers", statements: trigStmts });
  }

  return makeBlockNode(block, [], sections);
}

// ── crud_matrix ────────────────────────────────────────────────────────────

export function jikuToCrudMatrix(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const resources: Record<string, unknown>[] = Array.isArray(obj.resources)
    ? [...(obj.resources as Record<string, unknown>[])]
    : [];
  const functions: Record<string, unknown>[] = Array.isArray(obj.functions)
    ? [...(obj.functions as Record<string, unknown>[])]
    : [];

  const fnAllowed = new Set<JikuStatement["kind"]>(["crud"]);

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "resource") {
      const rPath = `${basePath}.resources.${resources.length}`;
      const res: Record<string, unknown> = {};
      if (sec.id) res.id = sec.id;
      if (sec.title !== undefined) res.title = sec.title;
      recordSpan(ctx, rPath, sec.span);
      applyEntriesAndProperties(res, sec.attrs, sec.statements, ctx, rPath);
      resources.push(res);
    } else if (kind === "function") {
      const fPath = `${basePath}.functions.${functions.length}`;
      const fn: Record<string, unknown> = {};
      if (sec.id) fn.id = sec.id;
      if (sec.title !== undefined) fn.title = sec.title;
      recordSpan(ctx, fPath, sec.span);
      applyEntriesAndProperties(fn, sec.attrs, sec.statements, ctx, fPath, {
        allowedKinds: fnAllowed,
      });
      const access: Record<string, unknown>[] = Array.isArray(fn.access)
        ? [...(fn.access as Record<string, unknown>[])]
        : [];
      for (const stmt of sec.statements) {
        if (stmt.kind === "crud") {
          for (const item of stmt.entries) {
            const accPath = `${fPath}.access.${access.length}`;
            recordSpan(ctx, accPath, stmt.span);
            access.push({
              resource: item.resource,
              operations: [...item.operations],
            });
          }
        }
      }
      fn.access = access;
      functions.push(fn);
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `crud_matrix ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  obj.resources = resources;
  obj.functions = functions;
  return obj;
}

export function crudMatrixToJiku(block: CrudMatrixBlock): JikuBlockNode {
  const sections: JikuSectionNode[] = [];

  for (const res of block.resources) {
    const attrs = formatInlineObjectFromEntries(
      res.ref !== undefined ? [entry("ref", encodeRefValue(res.ref))] : [],
    );
    sections.push({
      kind: "resource",
      id: res.id,
      title: res.title,
      ...(attrs ? { attrs } : {}),
      statements: [],
    });
  }

  for (const fn of block.functions) {
    const attrs = formatInlineObjectFromEntries(
      fn.ref !== undefined ? [entry("ref", encodeRefValue(fn.ref))] : [],
    );
    const stmts: JikuStatement[] = fn.access.map((acc) => ({
      kind: "crud",
      entries: [
        {
          resource: acc.resource,
          operations: acc.operations.join(""),
        },
      ],
    }));
    sections.push({
      kind: "function",
      id: fn.id,
      title: fn.title,
      ...(attrs ? { attrs } : {}),
      statements: stmts,
    });
  }

  return makeBlockNode(block, [], sections);
}

// ── permission_matrix ──────────────────────────────────────────────────────

export function jikuToPermissionMatrix(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const roles: Record<string, unknown>[] = Array.isArray(obj.roles)
    ? [...(obj.roles as Record<string, unknown>[])]
    : [];
  const actions: Record<string, unknown>[] = Array.isArray(obj.actions)
    ? [...(obj.actions as Record<string, unknown>[])]
    : [];

  const actionAllowed = new Set<JikuStatement["kind"]>(["perm"]);

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "role") {
      const rPath = `${basePath}.roles.${roles.length}`;
      const role: Record<string, unknown> = {};
      if (sec.id) role.id = sec.id;
      if (sec.title !== undefined) role.title = sec.title;
      recordSpan(ctx, rPath, sec.span);
      applyEntriesAndProperties(role, sec.attrs, sec.statements, ctx, rPath);
      roles.push(role);
    } else if (kind === "action") {
      const aPath = `${basePath}.actions.${actions.length}`;
      const act: Record<string, unknown> = {};
      if (sec.title !== undefined) act.action = sec.title;
      recordSpan(ctx, aPath, sec.span);
      applyEntriesAndProperties(act, sec.attrs, sec.statements, ctx, aPath, {
        allowedKinds: actionAllowed,
      });
      const perms: Record<string, unknown> =
        typeof act.permissions === "object" &&
        act.permissions !== null &&
        !Array.isArray(act.permissions)
          ? { ...(act.permissions as Record<string, unknown>) }
          : {};
      for (const stmt of sec.statements) {
        if (stmt.kind === "perm") {
          recordSpan(ctx, `${aPath}.permissions.${stmt.role}`, stmt.span);
          defineProp(perms, stmt.role, stmt.level);
        }
      }
      act.permissions = perms;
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
      stmts.push({ kind: "perm", role: roleId, level });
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
    if (converted !== TBD_SENTINEL) values.push(converted);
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

function parseRuleStmt(
  stmt: JikuRuleStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  return parseRuleLike(
    stmt.conditions,
    stmt.outcomes,
    stmt.attrs,
    stmt.span,
    ctx,
    path,
  );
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
  const allowed = new Set<JikuStatement["kind"]>([
    "rule",
    "pipe_row",
    "pipe_sep",
  ]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);
  if (obj.rules !== undefined && !Array.isArray(obj.rules)) {
    addConvertError(
      ctx,
      "JIKU_INVALID_TYPE",
      "decision_table ブロックの rules は配列で指定してください。",
      `${basePath}.rules`,
      ctx.spanMap.get(`${basePath}.rules`) ?? node.span,
    );
  }
  const rules: Record<string, unknown>[] = Array.isArray(obj.rules)
    ? [...(obj.rules as Record<string, unknown>[])]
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
      "JIKU_DECISION_DUPLICATE_SEP",
      "decision_table ブロック内にパイプ区切り行（| --- => --- |）を複数記述できません。",
      basePath,
      extra?.span,
    );
  }

  const sepIdx = sepIndices[0];
  if (sepIdx !== undefined) {
    const sep = node.statements[sepIdx] as JikuPipeSeparatorStatement;
    if (obj.conditions !== undefined || obj.outcome_columns !== undefined) {
      addConvertError(
        ctx,
        "JIKU_DECISION_DUPLICATE_HEADER",
        "conditions / outcome_columns プロパティとパイプ見出し行を同時に指定できません。",
        obj.conditions !== undefined
          ? `${basePath}.conditions`
          : `${basePath}.outcome_columns`,
        sep.span,
      );
    }
    const preRows: Array<JikuRuleStatement | JikuPipeRowStatement> = [];
    for (const stmt of node.statements.slice(0, sepIdx)) {
      if (stmt.kind === "pipe_row" || stmt.kind === "rule") {
        preRows.push(stmt);
      }
    }
    const firstPreRow = preRows[0];
    if (!firstPreRow) {
      addConvertError(
        ctx,
        "JIKU_DECISION_MISSING_HEADER",
        "パイプ区切り行（| --- => --- |）の直前に見出し行を指定してください。",
        basePath,
        sep.span,
      );
    } else if (preRows.length > 1 || firstPreRow.kind !== "pipe_row") {
      addConvertError(
        ctx,
        "JIKU_DECISION_HEADER_ROWS",
        "パイプ区切り行（| --- => --- |）の前に記述できる見出し行はパイプ行 1 行のみです。",
        basePath,
        preRows.at(-1)?.span,
      );
    } else {
      const header = firstPreRow;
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
      if (stmt.kind === "rule") {
        rules.push(
          parseRuleStmt(stmt, ctx, `${basePath}.rules.${rules.length}`),
        );
      } else if (stmt.kind === "pipe_row") {
        const parsed = parsePipeRuleStmt(
          stmt,
          ctx,
          `${basePath}.rules.${rules.length}`,
        );
        if (parsed) rules.push(parsed);
      }
    }
  } else {
    const hasPipeRow = node.statements.some((s) => s.kind === "pipe_row");
    if (hasPipeRow && obj.conditions === undefined) {
      const firstPipe = node.statements.find((s) => s.kind === "pipe_row");
      addConvertError(
        ctx,
        "JIKU_DECISION_MISSING_SEP",
        "decision_table のパイプ見出し行の直後に区切り行（| --- => --- |）を記述するか、conditions = [...] を指定してください。",
        `${basePath}.conditions`,
        firstPipe?.span,
      );
    } else {
      for (const stmt of node.statements) {
        if (stmt.kind === "rule") {
          rules.push(
            parseRuleStmt(stmt, ctx, `${basePath}.rules.${rules.length}`),
          );
        } else if (stmt.kind === "pipe_row") {
          const parsed = parsePipeRuleStmt(
            stmt,
            ctx,
            `${basePath}.rules.${rules.length}`,
          );
          if (parsed) rules.push(parsed);
        }
      }
    }
  }

  for (const sec of node.sections) {
    if (sec.kind === "rules") {
      for (const stmt of sec.statements) {
        if (stmt.kind === "rule") {
          rules.push(
            parseRuleStmt(stmt, ctx, `${basePath}.rules.${rules.length}`),
          );
        } else if (stmt.kind === "pipe_row") {
          const parsed = parsePipeRuleStmt(
            stmt,
            ctx,
            `${basePath}.rules.${rules.length}`,
          );
          if (parsed) rules.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[rules] 内ではパイプ判定ルール（| ... => ... |）または [...] => [...] 文のみ記述できます。",
            basePath,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `decision_table ブロックでは未対応のセクション [${sec.kind ?? ""}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  obj.rules = rules;
  return obj;
}

export function decisionTableToJiku(block: DecisionTableBlock): JikuBlockNode {
  const stmts: JikuStatement[] = [];
  if (block.description !== undefined) {
    stmts.push(prop("description", encodeString(block.description)));
  }
  if (block.hit_policy !== undefined) {
    stmts.push(prop("hit_policy", encodeSymbolOrString(block.hit_policy)));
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
      cells: rule.values.map((v) => encodeString(v)),
      outcomes: rule.outcomes.map((o) => encodeString(o)),
      ...(attrs ? { attrs } : {}),
    });
  }
  return makeBlockNode(block, stmts);
}

// ── architecture ───────────────────────────────────────────────────────────

function parseArchConnection(
  stmt: JikuEdgeStatement,
  isEnvMode: boolean,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (stmt.from.kind !== "node" || stmt.to.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_ARCH_EDGE",
      "構成図の接続ではノード ID 同士を -> で結んでください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const conn: Record<string, unknown> = {
    from: stmt.from.value,
    to: stmt.to.value,
  };
  if (stmt.label !== undefined) {
    if (isEnvMode) conn.protocol = stmt.label;
    else conn.title = stmt.label;
  }
  mergeSafeAttrs(
    conn,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    ARCH_CONN_PROTECTED,
  );
  return conn;
}

export function jikuToArchitecture(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);

  const hasEnvs =
    obj.mode === "environments" ||
    node.sections.some((s) => s.kind === "env" || s.kind === "environment");
  if (obj.mode === undefined) {
    obj.mode = hasEnvs ? "environments" : "logical";
  }

  if (obj.mode === "environments") {
    for (const stmt of node.statements) {
      if (stmt.kind === "edge") {
        addConvertError(
          ctx,
          "JIKU_UNEXPECTED_STATEMENT",
          'architecture（environments）では接続文をブロック直下に書けません（[env "環境名"] または [connections] 内に記述してください）。',
          basePath,
          stmt.span,
        );
      }
    }

    const environments: Record<string, unknown>[] = Array.isArray(
      obj.environments,
    )
      ? [...(obj.environments as Record<string, unknown>[])]
      : [];
    let currentEnv: Record<string, unknown> | null =
      environments[environments.length - 1] ?? null;

    for (const sec of node.sections) {
      const kind = sec.kind ?? "";
      if (kind === "env" || kind === "environment") {
        const ePath = `${basePath}.environments.${environments.length}`;
        const env: Record<string, unknown> = {};
        if (sec.title !== undefined) env.title = sec.title;
        else if (sec.key !== undefined) env.title = sec.key;
        recordSpan(ctx, ePath, sec.span);
        applyEntriesAndProperties(env, sec.attrs, sec.statements, ctx, ePath, {
          allowedKinds: allowed,
        });
        if (env.nodes === undefined) {
          env.nodes = [];
        } else if (!Array.isArray(env.nodes)) {
          addConvertError(
            ctx,
            "JIKU_INVALID_TYPE",
            "nodes には配列を指定してください。",
            `${ePath}.nodes`,
            sec.span,
          );
          env.nodes = [];
        }
        if (env.connections === undefined) {
          env.connections = [];
        } else if (!Array.isArray(env.connections)) {
          addConvertError(
            ctx,
            "JIKU_INVALID_TYPE",
            "connections には配列を指定してください。",
            `${ePath}.connections`,
            sec.span,
          );
          env.connections = [];
        }
        const conns = env.connections as Record<string, unknown>[];
        for (const stmt of sec.statements) {
          if (stmt.kind === "edge") {
            const parsed = parseArchConnection(
              stmt,
              true,
              ctx,
              `${ePath}.connections.${conns.length}`,
            );
            if (parsed) conns.push(parsed);
          }
        }
        environments.push(env);
        currentEnv = env;
      } else if (kind === "node") {
        if (!currentEnv) {
          addConvertError(
            ctx,
            "JIKU_ORPHAN_ENV_NODE",
            '[node #id] の前に [env "環境名"] を宣言してください。',
            basePath,
            sec.span,
          );
          continue;
        }
        const envIdx = environments.indexOf(currentEnv);
        if (!Array.isArray(currentEnv.nodes)) {
          addConvertError(
            ctx,
            "JIKU_INVALID_TYPE",
            "nodes には配列を指定してください。",
            `${basePath}.environments.${envIdx}.nodes`,
            sec.span,
          );
          currentEnv.nodes = [];
        }
        if (!Array.isArray(currentEnv.connections)) {
          addConvertError(
            ctx,
            "JIKU_INVALID_TYPE",
            "connections には配列を指定してください。",
            `${basePath}.environments.${envIdx}.connections`,
            sec.span,
          );
          currentEnv.connections = [];
        }
        const nodes = currentEnv.nodes as Record<string, unknown>[];
        const conns = currentEnv.connections as Record<string, unknown>[];
        const nPath = `${basePath}.environments.${envIdx}.nodes.${nodes.length}`;
        const archNode: Record<string, unknown> = {};
        if (sec.id) archNode.id = sec.id;
        if (sec.title !== undefined) archNode.title = sec.title;
        recordSpan(ctx, nPath, sec.span);
        applyEntriesAndProperties(
          archNode,
          sec.attrs,
          sec.statements,
          ctx,
          nPath,
          { allowedKinds: allowed },
        );
        for (const stmt of sec.statements) {
          if (stmt.kind === "edge") {
            const parsed = parseArchConnection(
              stmt,
              true,
              ctx,
              `${basePath}.environments.${envIdx}.connections.${conns.length}`,
            );
            if (parsed) conns.push(parsed);
          }
        }
        nodes.push(archNode);
      } else if (kind === "connections") {
        if (!currentEnv) {
          addConvertError(
            ctx,
            "JIKU_ORPHAN_ENV_CONN",
            '[connections] の前に [env "環境名"] を宣言してください。',
            basePath,
            sec.span,
          );
          continue;
        }
        const envIdx = environments.indexOf(currentEnv);
        if (!Array.isArray(currentEnv.connections)) {
          addConvertError(
            ctx,
            "JIKU_INVALID_TYPE",
            "connections には配列を指定してください。",
            `${basePath}.environments.${envIdx}.connections`,
            sec.span,
          );
          currentEnv.connections = [];
        }
        const conns = currentEnv.connections as Record<string, unknown>[];
        for (const stmt of sec.statements) {
          if (stmt.kind === "edge") {
            const parsed = parseArchConnection(
              stmt,
              true,
              ctx,
              `${basePath}.environments.${envIdx}.connections.${conns.length}`,
            );
            if (parsed) conns.push(parsed);
          } else {
            addConvertError(
              ctx,
              "JIKU_UNEXPECTED_STATEMENT",
              "[connections] 内では接続文（a -> b）のみ記述できます。",
              `${basePath}.environments.${envIdx}.connections`,
              stmt.span,
            );
          }
        }
      } else {
        addConvertError(
          ctx,
          "JIKU_UNKNOWN_SECTION",
          `architecture（environments）では未対応のセクション [${kind}] です。`,
          basePath,
          sec.span,
        );
      }
    }

    obj.environments = environments;
    return obj;
  }

  // logical mode
  const nodes: Record<string, unknown>[] = Array.isArray(obj.nodes)
    ? [...(obj.nodes as Record<string, unknown>[])]
    : [];
  const connections: Record<string, unknown>[] = Array.isArray(obj.connections)
    ? [...(obj.connections as Record<string, unknown>[])]
    : [];

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      const parsed = parseArchConnection(
        stmt,
        false,
        ctx,
        `${basePath}.connections.${connections.length}`,
      );
      if (parsed) connections.push(parsed);
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "node") {
      const nPath = `${basePath}.nodes.${nodes.length}`;
      const archNode: Record<string, unknown> = {};
      if (sec.id) archNode.id = sec.id;
      if (sec.title !== undefined) archNode.title = sec.title;
      recordSpan(ctx, nPath, sec.span);
      applyEntriesAndProperties(
        archNode,
        sec.attrs,
        sec.statements,
        ctx,
        nPath,
        { allowedKinds: allowed },
      );
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseArchConnection(
            stmt,
            false,
            ctx,
            `${basePath}.connections.${connections.length}`,
          );
          if (parsed) connections.push(parsed);
        }
      }
      nodes.push(archNode);
    } else if (kind === "connections") {
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseArchConnection(
            stmt,
            false,
            ctx,
            `${basePath}.connections.${connections.length}`,
          );
          if (parsed) connections.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[connections] 内では接続文（a -> b）のみ記述できます。",
            `${basePath}.connections`,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `architecture（logical）では未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  obj.nodes = nodes;
  obj.connections = connections;
  return obj;
}

function encodeArchNodeSection(n: {
  id: string;
  title: string;
  parent?: string;
  zone?: string;
  kind?: string;
  service?: string;
  asset?: string;
  responsibility?: string;
  spec?: string;
  instances?: number;
  status?: string;
  ref?: string;
}): JikuSectionNode {
  const stmts: JikuStatement[] = [];
  if (n.parent !== undefined) {
    stmts.push(prop("parent", encodeSymbolOrString(n.parent)));
  }
  if (n.kind !== undefined) {
    stmts.push(prop("kind", encodeSymbolOrString(n.kind)));
  }
  if (n.service !== undefined) {
    stmts.push(prop("service", encodeSymbolOrString(n.service)));
  }
  if (n.asset !== undefined) {
    stmts.push(prop("asset", encodeAssetValue(n.asset)));
  }
  if (n.zone !== undefined) {
    stmts.push(prop("zone", encodeString(n.zone)));
  }
  if (n.responsibility !== undefined) {
    stmts.push(prop("responsibility", encodeString(n.responsibility)));
  }
  if (n.spec !== undefined) {
    stmts.push(prop("spec", encodeString(n.spec)));
  }
  if (n.instances !== undefined) {
    stmts.push(prop("instances", { kind: "number", value: n.instances }));
  }
  if (n.status !== undefined) {
    stmts.push(prop("status", encodeSymbolOrString(n.status)));
  }
  if (n.ref !== undefined) {
    stmts.push(prop("ref", encodeRefValue(n.ref)));
  }
  return { kind: "node", id: n.id, title: n.title, statements: stmts };
}

export function architectureToJiku(block: ArchitectureBlock): JikuBlockNode {
  const topStatements: JikuStatement[] = [
    prop("mode", encodeSymbolOrString(block.mode)),
  ];
  const sections: JikuSectionNode[] = [];

  if (block.mode === "logical") {
    for (const n of block.nodes) sections.push(encodeArchNodeSection(n));
    if (block.connections.length > 0) {
      sections.push({
        kind: "connections",
        statements: block.connections.map((c) => {
          const attrEntries: JikuPropertyEntry[] = [];
          if (c.transport !== undefined) {
            attrEntries.push(
              entry("transport", encodeSymbolOrString(c.transport)),
            );
          }
          if (c.protocol !== undefined) {
            attrEntries.push(entry("protocol", encodeString(c.protocol)));
          }
          if (c.port !== undefined) {
            attrEntries.push(entry("port", encodeString(c.port)));
          }
          if (c.order !== undefined) {
            attrEntries.push(
              entry("order", { kind: "number", value: c.order }),
            );
          }
          if (c.ref !== undefined) {
            attrEntries.push(entry("ref", encodeRefValue(c.ref)));
          }
          const attrs = formatInlineObjectFromEntries(attrEntries);
          return {
            kind: "edge",
            from: { kind: "node", value: c.from },
            to: { kind: "node", value: c.to },
            label: c.title,
            ...(attrs ? { attrs } : {}),
          };
        }),
      });
    }
  } else {
    for (const env of block.environments) {
      sections.push({ kind: "env", title: env.title, statements: [] });
      for (const n of env.nodes) sections.push(encodeArchNodeSection(n));
      if (env.connections.length > 0) {
        sections.push({
          kind: "connections",
          statements: env.connections.map((c) => {
            const attrEntries: JikuPropertyEntry[] = [];
            if (c.title !== undefined) {
              attrEntries.push(entry("title", encodeString(c.title)));
            }
            if (c.port !== undefined) {
              attrEntries.push(entry("port", encodeString(c.port)));
            }
            if (c.transport !== undefined) {
              attrEntries.push(
                entry("transport", encodeSymbolOrString(c.transport)),
              );
            }
            if (c.order !== undefined) {
              attrEntries.push(
                entry("order", { kind: "number", value: c.order }),
              );
            }
            if (c.ref !== undefined) {
              attrEntries.push(entry("ref", encodeRefValue(c.ref)));
            }
            const attrs = formatInlineObjectFromEntries(attrEntries);
            return {
              kind: "edge",
              from: { kind: "node", value: c.from },
              to: { kind: "node", value: c.to },
              label: c.protocol,
              ...(attrs ? { attrs } : {}),
            };
          }),
        });
      }
    }
  }

  return makeBlockNode(block, topStatements, sections);
}

// ── swimlane ───────────────────────────────────────────────────────────────

function parseHandoffEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (stmt.from.kind !== "node" || stmt.to.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_SWIMLANE_EDGE",
      "引き渡しでは手順 ID 同士を -> で結んでください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const out: Record<string, unknown> = {
    from: stmt.from.value,
    to: stmt.to.value,
  };
  if (stmt.label !== undefined) out.deliverable = stmt.label;
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    HANDOFF_PROTECTED,
  );
  return out;
}

export function jikuToSwimlane(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);
  const steps: Record<string, unknown>[] = Array.isArray(obj.steps)
    ? [...(obj.steps as Record<string, unknown>[])]
    : [];
  const handoffs: Record<string, unknown>[] = Array.isArray(obj.handoffs)
    ? [...(obj.handoffs as Record<string, unknown>[])]
    : [];

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      const parsed = parseHandoffEdge(
        stmt,
        ctx,
        `${basePath}.handoffs.${handoffs.length}`,
      );
      if (parsed) handoffs.push(parsed);
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "step") {
      const sPath = `${basePath}.steps.${steps.length}`;
      const step: Record<string, unknown> = {};
      if (sec.id) step.id = sec.id;
      if (sec.title !== undefined) step.title = sec.title;
      recordSpan(ctx, sPath, sec.span);
      applyEntriesAndProperties(step, sec.attrs, sec.statements, ctx, sPath, {
        allowedKinds: allowed,
      });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseHandoffEdge(
            stmt,
            ctx,
            `${basePath}.handoffs.${handoffs.length}`,
          );
          if (parsed) handoffs.push(parsed);
        }
      }
      steps.push(step);
    } else if (kind === "handoffs") {
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseHandoffEdge(
            stmt,
            ctx,
            `${basePath}.handoffs.${handoffs.length}`,
          );
          if (parsed) handoffs.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[handoffs] 内では引き渡し文（a -> b）のみ記述できます。",
            `${basePath}.handoffs`,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `swimlane ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  obj.steps = steps;
  obj.handoffs = handoffs;
  return obj;
}

export function swimlaneToJiku(block: SwimlaneBlock): JikuBlockNode {
  const sections: JikuSectionNode[] = block.steps.map((step) => ({
    kind: "step",
    id: step.id,
    title: step.title,
    attrs: {
      kind: "object",
      entries: [entry("actor", encodeString(step.actor))],
    },
    statements: [],
  }));
  if (block.handoffs.length > 0) {
    sections.push({
      kind: "handoffs",
      statements: block.handoffs.map((h) => {
        const attrs = formatInlineObjectFromEntries(
          h.condition !== undefined
            ? [entry("condition", encodeString(h.condition))]
            : [],
        );
        return {
          kind: "edge",
          from: { kind: "node", value: h.from },
          to: { kind: "node", value: h.to },
          label: h.deliverable,
          ...(attrs ? { attrs } : {}),
        };
      }),
    });
  }
  return makeBlockNode(block, [], sections);
}

// ── data_flow ──────────────────────────────────────────────────────────────

function parseFlowEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (stmt.from.kind !== "node" || stmt.to.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_DATAFLOW_EDGE",
      "データ遷移フローではステージ ID 同士を -> で結んでください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const out: Record<string, unknown> = {
    from: stmt.from.value,
    to: stmt.to.value,
  };
  if (stmt.label !== undefined) out.title = stmt.label;
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    FLOW_PROTECTED,
  );
  return out;
}

export function jikuToDataFlow(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);

  const stages: Record<string, unknown>[] = Array.isArray(obj.stages)
    ? [...(obj.stages as Record<string, unknown>[])]
    : [];
  const flows: Record<string, unknown>[] = Array.isArray(obj.flows)
    ? [...(obj.flows as Record<string, unknown>[])]
    : [];
  const mappings: Record<string, unknown>[] = Array.isArray(obj.mappings)
    ? [...(obj.mappings as Record<string, unknown>[])]
    : [];

  const pipelineItems: Array<{ label: string; span?: JikuSpan }> = [];
  const mappingItems: Array<{ label: string; span?: JikuSpan }> = [];

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      pipelineItems.push({ label: "フロー文（->）", span: stmt.span });
      const parsed = parseFlowEdge(
        stmt,
        ctx,
        `${basePath}.flows.${flows.length}`,
      );
      if (parsed) flows.push(parsed);
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "stage") {
      pipelineItems.push({ label: "[stage]", span: sec.span });
      const sPath = `${basePath}.stages.${stages.length}`;
      const stg: Record<string, unknown> = {};
      if (sec.id) stg.id = sec.id;
      if (sec.title !== undefined) stg.title = sec.title;
      recordSpan(ctx, sPath, sec.span);
      applyEntriesAndProperties(stg, sec.attrs, sec.statements, ctx, sPath, {
        allowedKinds: allowed,
      });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseFlowEdge(
            stmt,
            ctx,
            `${basePath}.flows.${flows.length}`,
          );
          if (parsed) flows.push(parsed);
        }
      }
      stages.push(stg);
    } else if (kind === "flows") {
      pipelineItems.push({ label: "[flows]", span: sec.span });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseFlowEdge(
            stmt,
            ctx,
            `${basePath}.flows.${flows.length}`,
          );
          if (parsed) flows.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[flows] 内ではフロー文（a -> b）のみ記述できます。",
            `${basePath}.flows`,
            stmt.span,
          );
        }
      }
    } else if (kind === "mapping") {
      mappingItems.push({ label: "[mapping]", span: sec.span });
      const mPath = `${basePath}.mappings.${mappings.length}`;
      const mp: Record<string, unknown> = {};
      recordSpan(ctx, mPath, sec.span);
      applyEntriesAndProperties(mp, sec.attrs, sec.statements, ctx, mPath);
      mappings.push(mp);
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `data_flow ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (obj.mode === undefined) {
    obj.mode =
      mappings.length > 0 && stages.length === 0 && flows.length === 0
        ? "mapping"
        : "pipeline";
  }

  if (obj.mode === "mapping") {
    for (const item of pipelineItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = mapping では ${item.label} を使用できません（mode = pipeline を指定してください）。`,
        basePath,
        item.span,
      );
    }
    obj.mappings = mappings;
  } else if (obj.mode === "pipeline") {
    for (const item of mappingItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = pipeline では ${item.label} を使用できません（mode = mapping を指定してください）。`,
        basePath,
        item.span,
      );
    }
    obj.stages = stages;
    obj.flows = flows;
  }
  return obj;
}

export function dataFlowToJiku(block: DataFlowBlock): JikuBlockNode {
  const topStatements: JikuStatement[] = [
    prop("mode", encodeSymbolOrString(block.mode)),
  ];
  const sections: JikuSectionNode[] = [];

  if (block.mode === "pipeline") {
    if (block.entity !== undefined) {
      topStatements.push(prop("entity", encodeString(block.entity)));
    }
    for (const stg of block.stages) {
      const stmts: JikuStatement[] = [
        prop("kind", encodeSymbolOrString(stg.kind)),
      ];
      if (stg.format !== undefined) {
        stmts.push(prop("format", encodeString(stg.format)));
      }
      if (stg.summary !== undefined) {
        stmts.push(prop("summary", encodeString(stg.summary)));
      }
      if (stg.fields) {
        stmts.push(
          prop("fields", {
            kind: "list",
            items: stg.fields.map((f) => encodeString(f)),
          }),
        );
      }
      if (stg.transforms) {
        stmts.push(
          prop("transforms", {
            kind: "list",
            items: stg.transforms.map((t) => encodeString(t)),
          }),
        );
      }
      if (stg.pii !== undefined) {
        stmts.push(prop("pii", { kind: "boolean", value: stg.pii }));
      }
      if (stg.encrypted !== undefined) {
        stmts.push(
          prop("encrypted", { kind: "boolean", value: stg.encrypted }),
        );
      }
      if (stg.sample !== undefined) {
        stmts.push(prop("sample", encodeJsonValue(stg.sample)));
      }
      if (stg.ref !== undefined) {
        stmts.push(prop("ref", encodeRefValue(stg.ref)));
      }
      sections.push({
        kind: "stage",
        id: stg.id,
        title: stg.title,
        statements: stmts,
      });
    }
    if (block.flows.length > 0) {
      sections.push({
        kind: "flows",
        statements: block.flows.map((f) => {
          const attrEntries: JikuPropertyEntry[] = [];
          if (f.protocol !== undefined) {
            attrEntries.push(entry("protocol", encodeString(f.protocol)));
          }
          if (f.condition !== undefined) {
            attrEntries.push(entry("condition", encodeString(f.condition)));
          }
          if (f.tone !== undefined) {
            attrEntries.push(entry("tone", encodeSymbolOrString(f.tone)));
          }
          const attrs = formatInlineObjectFromEntries(attrEntries);
          return {
            kind: "edge",
            from: { kind: "node", value: f.from },
            to: { kind: "node", value: f.to },
            ...(f.title !== undefined ? { label: f.title } : {}),
            ...(attrs ? { attrs } : {}),
          };
        }),
      });
    }
  } else {
    for (const mp of block.mappings) {
      const stmts: JikuStatement[] = [
        prop("sources", {
          kind: "list",
          items: mp.sources.map((s) => encodeString(s)),
        }),
      ];
      if (mp.source_refs) {
        stmts.push(
          prop("source_refs", {
            kind: "list",
            items: mp.source_refs.map(encodeRefValue),
          }),
        );
      }
      stmts.push(prop("target", encodeString(mp.target)));
      if (mp.target_ref !== undefined) {
        stmts.push(prop("target_ref", encodeRefValue(mp.target_ref)));
      }
      stmts.push(prop("transform", encodeString(mp.transform)));
      if (mp.on_missing !== undefined) {
        stmts.push(prop("on_missing", encodeString(mp.on_missing)));
      }
      if (mp.verify !== undefined) {
        stmts.push(prop("verify", encodeString(mp.verify)));
      }
      if (mp.before !== undefined) {
        stmts.push(prop("before", encodeString(mp.before)));
      }
      if (mp.after !== undefined) {
        stmts.push(prop("after", encodeString(mp.after)));
      }
      sections.push({ kind: "mapping", statements: stmts });
    }
  }

  return makeBlockNode(block, topStatements, sections);
}
