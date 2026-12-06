import type { BlockOf } from "@jiku-lang/jiku/document";

type StateTransitionsBlock = BlockOf<"state_transitions">;
type MultiAxisStateTransitions = Extract<
  StateTransitionsBlock,
  { mode: "multi" }
>;
type StateTransitionAxis = MultiAxisStateTransitions["axes"][number];
type TransitionRequires = {
  axes?: Record<string, string[]>;
  flags?: Record<string, boolean>;
};

export type StateMachineTransitionEdge = {
  from: string | null;
  to: string;
  event: string;
  guard?: string;
  requires?: TransitionRequires;
  ref?: string;
};

export type StateMachineAxisModel = {
  id: string;
  title: string;
  description?: string;
  initial: string | null;
  terminal: string[];
  states: { name: string; description?: string; attributes?: string[] }[];
  creations: StateMachineTransitionEdge[];
  transitions: StateMachineTransitionEdge[];
};

export type StateMachineFlagModel = {
  id: string;
  label: string;
  defaultValue: boolean;
  description?: string;
  setWhen?: string;
  clearWhen?: string;
  impact?: string;
};

export type StateMachineModel = {
  multiAxis: boolean;
  axes: StateMachineAxisModel[];
  flags: StateMachineFlagModel[];
};

export type StateMachineSnapshot = {
  currentByAxis: Record<string, string | null>;
  flags: Record<string, boolean>;
};

export type StateTransitionAction = {
  axisId: string;
  axisTitle: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  guard?: string;
  ref?: string;
  allowed: boolean;
  blockedReasons: string[];
};

export type StateMachineAxisEvaluation = {
  id: string;
  title: string;
  current: string | null;
  isTerminal: boolean;
  actions: StateTransitionAction[];
};

export type StateMachineEvaluation = {
  axes: StateMachineAxisEvaluation[];
  allowedCount: number;
  blockedCount: number;
};

function collectAxisStates(graph: {
  initial?: string;
  terminal?: readonly string[];
  states?: readonly {
    name: string;
    description?: string;
    attributes?: string[];
  }[];
  creation_transitions?: readonly { to: string }[];
  transitions: readonly { from: string; to: string }[];
}): { name: string; description?: string; attributes?: string[] }[] {
  const byName = new Map<
    string,
    { name: string; description?: string; attributes?: string[] }
  >();
  for (const s of graph.states ?? []) {
    byName.set(s.name, {
      name: s.name,
      description: s.description,
      attributes: s.attributes,
    });
  }
  const add = (name: string | undefined) => {
    if (name && !byName.has(name)) byName.set(name, { name });
  };
  add(graph.initial);
  for (const c of graph.creation_transitions ?? []) add(c.to);
  for (const t of graph.transitions) {
    add(t.from);
    add(t.to);
  }
  for (const term of graph.terminal ?? []) add(term);
  return [...byName.values()];
}

export function buildStateMachineModel(
  block: StateTransitionsBlock,
): StateMachineModel {
  const flags: StateMachineFlagModel[] = (block.flags ?? []).map((flag) => ({
    id: flag.id,
    label: flag.title,
    defaultValue: flag.default ?? false,
    description: flag.description,
    setWhen: flag.set_when,
    clearWhen: flag.clear_when,
    impact: flag.impact,
  }));

  if (block.mode === "multi") {
    return {
      multiAxis: true,
      axes: block.axes.map((axis: StateTransitionAxis) => {
        const states = collectAxisStates(axis);
        const initial =
          axis.initial ??
          (axis.creation_transitions?.length
            ? null
            : (states[0]?.name ?? null));
        return {
          id: axis.id,
          title: axis.title,
          description: axis.description,
          initial,
          terminal: [...(axis.terminal ?? [])],
          states,
          creations: (axis.creation_transitions ?? []).map((c) => ({
            from: null,
            to: c.to,
            event: c.event,
            guard: c.guard,
            requires: c.requires,
            ref: c.ref,
          })),
          transitions: axis.transitions.map((t) => ({
            from: t.from,
            to: t.to,
            event: t.event,
            guard: t.guard,
            requires: t.requires,
            ref: t.ref,
          })),
        };
      }),
      flags,
    };
  }

  const transitions = block.transitions;
  const states = collectAxisStates({
    initial: block.initial,
    terminal: block.terminal,
    states: block.states,
    creation_transitions: block.creation_transitions,
    transitions,
  });
  const initial =
    block.initial ??
    (block.creation_transitions?.length ? null : (states[0]?.name ?? null));

  return {
    multiAxis: false,
    axes: [
      {
        id: "main",
        title: block.title,
        initial,
        terminal: [...(block.terminal ?? [])],
        states,
        creations: (block.creation_transitions ?? []).map((c) => ({
          from: null,
          to: c.to,
          event: c.event,
          guard: c.guard,
          requires: c.requires,
          ref: c.ref,
        })),
        transitions: transitions.map((t) => ({
          from: t.from,
          to: t.to,
          event: t.event,
          guard: t.guard,
          requires: t.requires,
          ref: t.ref,
        })),
      },
    ],
    flags,
  };
}

export function initialStateMachineSnapshot(
  block: StateTransitionsBlock,
): StateMachineSnapshot {
  const model = buildStateMachineModel(block);
  const currentByAxis: Record<string, string | null> = {};
  for (const axis of model.axes) {
    currentByAxis[axis.id] = axis.initial;
  }
  const flags: Record<string, boolean> = {};
  for (const flag of model.flags) {
    flags[flag.id] = flag.defaultValue;
  }
  return { currentByAxis, flags };
}

function checkRequires(
  requires: TransitionRequires | undefined,
  snapshot: StateMachineSnapshot,
  axisTitleById: ReadonlyMap<string, string>,
  flagLabelById: ReadonlyMap<string, string>,
): string[] {
  if (!requires) return [];
  const reasons: string[] = [];
  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {
    const actual = snapshot.currentByAxis[axisId] ?? null;
    if (!actual || !expectedStates.includes(actual)) {
      const title = axisTitleById.get(axisId) ?? axisId;
      reasons.push(
        `軸「${title}」が「${expectedStates.join(" / ")}」である必要があります（現在: ${actual ?? "未作成"}）`,
      );
    }
  }
  for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
    const actual = Boolean(snapshot.flags[flagId]);
    if (actual !== expected) {
      const label = flagLabelById.get(flagId) ?? flagId;
      reasons.push(
        `フラグ「${label}」が ${expected ? "ON" : "OFF"} である必要があります（現在: ${actual ? "ON" : "OFF"}）`,
      );
    }
  }
  return reasons;
}

export function evaluateStateMachine(
  block: StateTransitionsBlock,
  snapshot: StateMachineSnapshot,
): StateMachineEvaluation {
  const model = buildStateMachineModel(block);
  const axisTitleById = new Map(model.axes.map((a) => [a.id, a.title]));
  const flagLabelById = new Map(model.flags.map((f) => [f.id, f.label]));

  let allowedCount = 0;
  let blockedCount = 0;

  const axes: StateMachineAxisEvaluation[] = model.axes.map((axis) => {
    const current = snapshot.currentByAxis[axis.id] ?? null;
    const isTerminal = current !== null && axis.terminal.includes(current);
    const candidates =
      current === null
        ? axis.creations.map((edge) => ({ kind: "create" as const, edge }))
        : axis.transitions
            .filter((edge) => edge.from === current)
            .map((edge) => ({ kind: "transition" as const, edge }));

    const actions: StateTransitionAction[] = candidates.map(
      ({ kind, edge }) => {
        const blockedReasons = checkRequires(
          edge.requires,
          snapshot,
          axisTitleById,
          flagLabelById,
        );
        const allowed = blockedReasons.length === 0;
        if (allowed) allowedCount += 1;
        else blockedCount += 1;
        return {
          axisId: axis.id,
          axisTitle: axis.title,
          kind,
          from: edge.from,
          to: edge.to,
          event: edge.event,
          guard: edge.guard,
          ref: edge.ref,
          allowed,
          blockedReasons,
        };
      },
    );

    return {
      id: axis.id,
      title: axis.title,
      current,
      isTerminal,
      actions,
    };
  });

  return { axes, allowedCount, blockedCount };
}

export function applyStateTransition(
  block: StateTransitionsBlock,
  snapshot: StateMachineSnapshot,
  axisId: string,
  event: string,
  to?: string,
): {
  applied: boolean;
  next: StateMachineSnapshot;
  action?: StateTransitionAction;
  reason?: string;
} {
  const evaluation = evaluateStateMachine(block, snapshot);
  const axisEval = evaluation.axes.find((a) => a.id === axisId);
  if (!axisEval) {
    return {
      applied: false,
      next: snapshot,
      reason: `指定された状態軸「${axisId}」が見つかりません。`,
    };
  }
  const action = axisEval.actions.find(
    (a) => a.event === event && (to === undefined || a.to === to),
  );
  if (!action) {
    return {
      applied: false,
      next: snapshot,
      reason: `現在の状態（${axisEval.current ?? "未作成"}）から「${event}」は実行できません。`,
    };
  }
  if (!action.allowed) {
    return {
      applied: false,
      next: snapshot,
      action,
      reason: action.blockedReasons.join(" / "),
    };
  }
  return {
    applied: true,
    action,
    next: {
      currentByAxis: {
        ...snapshot.currentByAxis,
        [axisId]: action.to,
      },
      flags: { ...snapshot.flags },
    },
  };
}

// ============================================================================
// Decision Table What-If Evaluator
// ============================================================================

type DecisionTableBlock = BlockOf<"decision_table">;

const DECISION_WILDCARDS = new Set([
  "*",
  "-",
  "—",
  "–",
  "任意",
  "不問",
  "any",
  "n/a",
  "すべて",
  "全て",
  "該当なし",
]);

export function isDecisionWildcard(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return DECISION_WILDCARDS.has(trimmed.toLowerCase());
}

export type DecisionConditionChoice = {
  index: number;
  label: string;
  choices: string[];
};

export function collectConditionChoices(
  block: DecisionTableBlock,
): DecisionConditionChoice[] {
  return block.conditions.map((label, index) => {
    const seen = new Set<string>();
    const choices: string[] = [];
    for (const rule of block.rules) {
      const raw = (rule.values[index] ?? "").trim();
      if (!raw || isDecisionWildcard(raw) || seen.has(raw)) continue;
      seen.add(raw);
      choices.push(raw);
    }
    return { index, label, choices };
  });
}

export type DecisionTableEvaluation = {
  matchedIndices: number[];
  activeIndices: number[];
  outcomes: string[][];
  reasons: string[];
  warnings: string[];
  uncovered: boolean;
  hitPolicy: NonNullable<DecisionTableBlock["hit_policy"]>;
};

function ruleMatchesSelection(
  ruleValues: readonly string[],
  selectedValues: readonly (string | null | undefined)[],
): boolean {
  for (let i = 0; i < ruleValues.length; i += 1) {
    const selected = selectedValues[i]?.trim();
    if (!selected || isDecisionWildcard(selected)) continue;
    const cell = (ruleValues[i] ?? "").trim();
    if (isDecisionWildcard(cell)) continue;
    if (cell !== selected) return false;
  }
  return true;
}

export function evaluateDecisionTable(
  block: DecisionTableBlock,
  selectedValues: readonly (string | null | undefined)[],
): DecisionTableEvaluation {
  const hitPolicy = block.hit_policy ?? "first";
  const matchedIndices: number[] = [];

  block.rules.forEach((rule, index) => {
    if (ruleMatchesSelection(rule.values, selectedValues)) {
      matchedIndices.push(index);
    }
  });

  const warnings: string[] = [];
  if (matchedIndices.length === 0) {
    return {
      matchedIndices: [],
      activeIndices: [],
      outcomes: [],
      reasons: [],
      warnings: [
        "一致するルールがありません（条件の網羅漏れ、または想定外の組合せです）。",
      ],
      uncovered: true,
      hitPolicy,
    };
  }

  let activeIndices = matchedIndices;
  const formatRuleNumbers = (indices: readonly number[]) =>
    indices.map((i) => `#${i + 1}`).join("・");

  if (hitPolicy === "first" && matchedIndices.length > 1) {
    activeIndices = [matchedIndices[0]!];
    warnings.push(
      `複数ルール（${formatRuleNumbers(matchedIndices)}）が一致したため、先頭のルール #${matchedIndices[0]! + 1} を採用しています。`,
    );
  } else if (hitPolicy === "unique" && matchedIndices.length > 1) {
    warnings.push(
      `重複ルールを検出（unique 違反）: ルール ${formatRuleNumbers(matchedIndices)} が同時に一致しています。`,
    );
  } else if (hitPolicy === "any" && matchedIndices.length > 1) {
    const serialized = new Set(
      matchedIndices.map((idx) => {
        const rule = block.rules[idx]!;
        return JSON.stringify(rule.outcomes);
      }),
    );
    if (serialized.size > 1) {
      warnings.push(
        `競合ルールを検出（any 違反）: 一致したルール ${formatRuleNumbers(matchedIndices)} の結果が一致しません。`,
      );
    }
  }

  const outcomes = activeIndices.map((idx) => [...block.rules[idx]!.outcomes]);
  const reasons = activeIndices
    .map((idx) => block.rules[idx]?.reason)
    .filter((r): r is string => Boolean(r));

  return {
    matchedIndices,
    activeIndices,
    outcomes,
    reasons,
    warnings,
    uncovered: false,
    hitPolicy,
  };
}

export type DecisionTableGapSummary = {
  checked: boolean;
  totalCombinations: number;
  uncoveredCount: number;
  sampleUncovered: string[][];
};

const MAX_COMBINATION_CHECK = 64;

export function detectDecisionTableGaps(
  block: DecisionTableBlock,
): DecisionTableGapSummary {
  const columns = collectConditionChoices(block);
  if (columns.some((c) => c.choices.length === 0)) {
    return {
      checked: false,
      totalCombinations: 0,
      uncoveredCount: 0,
      sampleUncovered: [],
    };
  }
  let total = 1;
  for (const col of columns) {
    total *= col.choices.length;
    if (total > MAX_COMBINATION_CHECK) {
      return {
        checked: false,
        totalCombinations: total,
        uncoveredCount: 0,
        sampleUncovered: [],
      };
    }
  }

  const uncovered: string[][] = [];
  let uncoveredCount = 0;
  const current: string[] = new Array(columns.length);

  const walk = (depth: number) => {
    if (depth === columns.length) {
      const matched = block.rules.some((rule) =>
        ruleMatchesSelection(rule.values, current),
      );
      if (!matched) {
        uncoveredCount += 1;
        if (uncovered.length < 3) uncovered.push([...current]);
      }
      return;
    }
    for (const choice of columns[depth]!.choices) {
      current[depth] = choice;
      walk(depth + 1);
    }
  };
  walk(0);

  return {
    checked: true,
    totalCombinations: total,
    uncoveredCount,
    sampleUncovered: uncovered,
  };
}

// ============================================================================
// JSON Schema Tree & API Operation curl Generator
// ============================================================================

export type JsonSchemaRow = {
  path: string;
  name: string;
  depth: number;
  type: string;
  required: boolean;
  constraints: string[];
  description?: string;
  example?: string;
};

const MAX_SCHEMA_ROWS = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function summarizeSchemaType(schema: Record<string, unknown>): string {
  const rawType = schema.type;
  const format = typeof schema.format === "string" ? schema.format : undefined;
  let base = Array.isArray(rawType)
    ? rawType.map(String).join(" | ")
    : typeof rawType === "string"
      ? rawType
      : undefined;

  if (!base) {
    if (Array.isArray(schema.enum)) base = "enum";
    else if (isRecord(schema.properties)) base = "object";
    else if (isRecord(schema.items)) base = "array";
    else if (Array.isArray(schema.oneOf)) base = "oneOf";
    else if (Array.isArray(schema.anyOf)) base = "anyOf";
    else if (Array.isArray(schema.allOf)) base = "allOf";
    else base = "any";
  }

  if (base === "array" && isRecord(schema.items)) {
    const itemType = summarizeSchemaType(schema.items);
    base = `array<${itemType}>`;
  }
  if (format && !base.includes(format)) {
    base = `${base} (${format})`;
  }
  if (schema.nullable === true && !base.includes("null")) {
    base = `${base} | null`;
  }
  return base;
}

function collectSchemaConstraints(schema: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const values = schema.enum.slice(0, 6).map((v) => JSON.stringify(v));
    out.push(
      `列挙: ${values.join(" / ")}${schema.enum.length > 6 ? " …" : ""}`,
    );
  }
  if ("const" in schema && schema.const !== undefined) {
    out.push(`固定値: ${JSON.stringify(schema.const)}`);
  }
  if (
    typeof schema.minLength === "number" ||
    typeof schema.maxLength === "number"
  ) {
    const min = typeof schema.minLength === "number" ? schema.minLength : "";
    const max = typeof schema.maxLength === "number" ? schema.maxLength : "";
    out.push(`文字数: ${min}..${max}`);
  }
  if (
    typeof schema.minimum === "number" ||
    typeof schema.maximum === "number"
  ) {
    const min = typeof schema.minimum === "number" ? schema.minimum : "";
    const max = typeof schema.maximum === "number" ? schema.maximum : "";
    out.push(`範囲: ${min}..${max}`);
  }
  if (
    typeof schema.minItems === "number" ||
    typeof schema.maxItems === "number"
  ) {
    const min = typeof schema.minItems === "number" ? schema.minItems : "";
    const max = typeof schema.maxItems === "number" ? schema.maxItems : "";
    out.push(`件数: ${min}..${max}`);
  }
  if (typeof schema.pattern === "string") {
    out.push(`形式: /${schema.pattern}/`);
  }
  if ("default" in schema && schema.default !== undefined) {
    out.push(`既定: ${JSON.stringify(schema.default)}`);
  }
  return out;
}

export function buildJsonSchemaRows(
  schema: unknown,
  maxDepth = 5,
): JsonSchemaRow[] {
  if (!isRecord(schema)) return [];
  const rows: JsonSchemaRow[] = [];
  const visited = new Set<unknown>();

  const visitObjectProperties = (
    obj: Record<string, unknown>,
    prefix: string,
    depth: number,
  ) => {
    if (depth > maxDepth || rows.length >= MAX_SCHEMA_ROWS) return;
    const props = isRecord(obj.properties) ? obj.properties : null;
    const reqSet = new Set(
      Array.isArray(obj.required)
        ? obj.required.filter((v): v is string => typeof v === "string")
        : [],
    );

    if (props) {
      for (const [key, child] of Object.entries(props)) {
        if (rows.length >= MAX_SCHEMA_ROWS) break;
        const path = prefix ? `${prefix}.${key}` : key;
        if (!isRecord(child)) {
          rows.push({
            path,
            name: key,
            depth,
            type: child === true ? "any" : "never",
            required: reqSet.has(key),
            constraints: [],
          });
          continue;
        }
        rows.push({
          path,
          name: key,
          depth,
          type: summarizeSchemaType(child),
          required: reqSet.has(key),
          constraints: collectSchemaConstraints(child),
          description:
            typeof child.description === "string"
              ? child.description
              : undefined,
          example:
            child.example !== undefined
              ? JSON.stringify(child.example)
              : undefined,
        });
        if (!visited.has(child)) {
          visited.add(child);
          if (isRecord(child.properties)) {
            visitObjectProperties(child, path, depth + 1);
          } else if (
            isRecord(child.items) &&
            isRecord(child.items.properties)
          ) {
            visitObjectProperties(child.items, `${path}[]`, depth + 1);
          } else if (Array.isArray(child.allOf)) {
            for (const sub of child.allOf) {
              if (isRecord(sub) && isRecord(sub.properties)) {
                visitObjectProperties(sub, path, depth + 1);
              }
            }
          }
          visited.delete(child);
        }
      }
    } else if (isRecord(obj.items)) {
      const items = obj.items;
      const itemPath = prefix ? `${prefix}[]` : "[]";
      if (isRecord(items.properties)) {
        visitObjectProperties(items, itemPath, depth);
      } else {
        rows.push({
          path: itemPath,
          name: "[]",
          depth,
          type: summarizeSchemaType(items),
          required: false,
          constraints: collectSchemaConstraints(items),
          description:
            typeof items.description === "string"
              ? items.description
              : undefined,
        });
      }
    } else if (Array.isArray(obj.allOf)) {
      for (const sub of obj.allOf) {
        if (isRecord(sub)) visitObjectProperties(sub, prefix, depth);
      }
    }
  };

  visitObjectProperties(schema, "", 0);
  return rows;
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function synthesizeExampleFromSchema(schema: unknown, depth = 0): unknown {
  if (depth > 3 || !isRecord(schema)) return undefined;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  if (isRecord(schema.properties)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out[k] = synthesizeExampleFromSchema(v, depth + 1);
    }
    return out;
  }
  if (schema.type === "array") {
    const item = synthesizeExampleFromSchema(schema.items, depth + 1);
    return item === undefined ? [] : [item];
  }
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return true;
  if (schema.type === "string") {
    if (schema.format === "date-time") return "2026-01-01T00:00:00Z";
    if (schema.format === "date") return "2026-01-01";
    if (schema.format === "email") return "user@example.com";
    if (schema.format === "uuid") return "00000000-0000-4000-8000-000000000000";
    return "string";
  }
  return undefined;
}

export function generateApiCurl(
  block: BlockOf<"api_operation">,
  baseUrl = "https://api.example.com",
): string {
  const params = block.parameters ?? [];
  let path = block.path;
  for (const param of params) {
    if (param.in !== "path") continue;
    const replacement = encodeURIComponent(param.example ?? `<${param.name}>`);
    path = path.replaceAll(`{${param.name}}`, replacement);
  }

  const queryParts: string[] = [];
  for (const param of params) {
    if (param.in !== "query") continue;
    if (!param.required && !param.example) continue;
    queryParts.push(
      `${encodeURIComponent(param.name)}=${encodeURIComponent(param.example ?? `<${param.name}>`)}`,
    );
  }
  const url = `${baseUrl.replace(/\/$/, "")}${path}${queryParts.length ? `?${queryParts.join("&")}` : ""}`;

  const lines: string[] = [`curl -X ${block.method} ${shellSingleQuote(url)}`];

  const hasAuthHeader = params.some(
    (p) => p.in === "header" && p.name.toLowerCase() === "authorization",
  );
  if (block.authentication && !hasAuthHeader) {
    lines.push(`  -H 'Authorization: Bearer <TOKEN>'`);
  }

  for (const param of params) {
    if (param.in === "header") {
      lines.push(
        `  -H ${shellSingleQuote(`${param.name}: ${param.example ?? `<${param.name}>`}`)}`,
      );
    } else if (param.in === "cookie") {
      lines.push(
        `  -b ${shellSingleQuote(`${param.name}=${param.example ?? `<${param.name}>`}`)}`,
      );
    }
  }

  if (block.request_body) {
    const entries = Object.entries(block.request_body.content);
    const preferred =
      entries.find(([k]) => k === "application/json") ?? entries[0];
    if (preferred) {
      const [mediaType, media] = preferred;
      lines.push(`  -H ${shellSingleQuote(`Content-Type: ${mediaType}`)}`);
      const bodyValue =
        media.example !== undefined
          ? media.example
          : synthesizeExampleFromSchema(media.schema);
      if (bodyValue !== undefined) {
        const serialized =
          mediaType !== "application/json" && typeof bodyValue === "string"
            ? bodyValue
            : JSON.stringify(bodyValue, null, 2);
        lines.push(`  -d ${shellSingleQuote(serialized)}`);
      }
    }
  }

  return lines.join(" \\\n");
}
