/**
 * Pure immutable block edit operations for Jiku standard blocks.
 * Framework-free and DOM-free: usable from browsers, Node/Bun, React/Vue/Svelte,
 * `jiku studio`, and external platforms such as ADeT X.
 */
import type { BlockOf, SpecBlock } from "@jiku-lang/jiku/document";

type DecisionHitPolicy = NonNullable<BlockOf<"decision_table">["hit_policy"]>;

export type StateConditionEditInput = {
  states?: string[];
  axes?: Record<string, string[]>;
  flags?: Record<string, boolean>;
};

export type StateInvariantEditInput = {
  id: string;
  description?: string;
  kind: "forbid" | "precedence" | "eventually" | "irreversible";
  forbid?: StateConditionEditInput;
  precedence?: {
    target: StateConditionEditInput;
    requires: StateConditionEditInput;
  };
  eventually?: {
    from: StateConditionEditInput;
    target: StateConditionEditInput;
  };
  irreversible?: {
    when: StateConditionEditInput;
    forbid_after?: StateConditionEditInput;
  };
};

export type TransitionPatchInput = {
  from?: string;
  to?: string;
  event?: string;
  guard?: string | null;
  requiresAxes?: Record<string, string[]> | null;
  requiresFlags?: Record<string, boolean> | null;
  setFlags?: Record<string, boolean> | null;
  sync?: string | null;
  decisionRef?: string | null;
  decisionOutcome?: string | null;
  allowedRoles?: string[] | null;
};

export type JikuBlockEditOp =
  | { type: "set_title"; title: string }
  | { type: "set_description"; description?: string }
  | { type: "replace_block"; block: SpecBlock }
  // decision_table
  | { type: "dt_set_hit_policy"; hitPolicy: DecisionHitPolicy }
  | { type: "dt_set_condition_header"; colIndex: number; header: string }
  | { type: "dt_set_outcome_header"; colIndex: number; header: string }
  | { type: "dt_set_condition_domain"; column: string; values: string[] | null }
  | { type: "dt_add_condition_column"; header: string; defaultValue?: string }
  | { type: "dt_remove_condition_column"; colIndex: number }
  | { type: "dt_add_outcome_column"; header: string; defaultValue?: string }
  | { type: "dt_remove_outcome_column"; colIndex: number }
  | { type: "dt_set_cell"; rowIndex: number; colIndex: number; value: string | string[] }
  | { type: "dt_set_outcome"; rowIndex: number; colIndex: number; value: string }
  | { type: "dt_set_rule_reason"; rowIndex: number; reason?: string }
  | {
      type: "dt_add_rule";
      values?: (string | string[])[];
      outcomes?: string[];
      reason?: string;
      insertAt?: number;
    }
  | { type: "dt_remove_rule"; rowIndex: number }
  | { type: "dt_move_rule"; fromIndex: number; toIndex: number }
  // state_transitions
  | { type: "st_set_initial"; state: string | null; axisId?: string }
  | { type: "st_toggle_terminal"; state: string; axisId?: string }
  | {
      type: "st_add_transition";
      from: string;
      to: string;
      event: string;
      axisId?: string;
      guard?: string;
      decisionRef?: string;
      decisionOutcome?: string;
      allowedRoles?: string[];
    }
  | {
      type: "st_update_transition";
      index: number;
      axisId?: string;
      patch: TransitionPatchInput;
    }
  | { type: "st_remove_transition"; index: number; axisId?: string }
  | { type: "st_upsert_invariant"; invariant: StateInvariantEditInput }
  | { type: "st_remove_invariant"; invariantId: string }
  | { type: "st_add_flag"; id: string; label: string; defaultValue?: boolean }
  | { type: "st_remove_flag"; id: string }
  // permission_matrix
  | {
      type: "pm_set_permission";
      actionIndex: number;
      roleId: string;
      level: "allow" | "conditional" | "deny";
      condition?: string;
    }
  | {
      type: "pm_add_role";
      id: string;
      title: string;
      description?: string;
      defaultLevel?: "allow" | "deny";
    }
  | { type: "pm_update_role"; roleId: string; title?: string; description?: string | null }
  | { type: "pm_remove_role"; roleId: string }
  | {
      type: "pm_add_action";
      action: string;
      resource?: string;
      ref?: string;
      defaultLevel?: "allow" | "deny";
    }
  | {
      type: "pm_update_action";
      actionIndex: number;
      patch: {
        action?: string;
        resource?: string | null;
        condition?: string | null;
        ref?: string | null;
      };
    }
  | { type: "pm_remove_action"; actionIndex: number }
  // acceptance_criteria
  | {
      type: "ac_add_scenario";
      title: string;
      given: string;
      when: string;
      then: string;
      ref?: string;
    }
  | {
      type: "ac_update_scenario";
      scenarioIndex: number;
      patch: {
        title?: string;
        given?: string;
        when?: string;
        then?: string;
        ref?: string | null;
      };
    }
  | { type: "ac_remove_scenario"; scenarioIndex: number }
  | {
      type: "ac_add_case";
      scenarioIndex: number;
      id: string;
      inputs: { name: string; value: unknown }[];
      expected: string;
      requirementRef?: string;
    }
  | {
      type: "ac_update_case";
      scenarioIndex: number;
      caseIndex: number;
      patch: {
        id?: string;
        inputs?: { name: string; value: unknown }[];
        expected?: string;
        requirementRef?: string | null;
      };
    }
  | { type: "ac_remove_case"; scenarioIndex: number; caseIndex: number };

function cloneBlock<T>(value: T): T {
  return structuredClone(value);
}

function normalizeRefInput(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("&") && trimmed.length > 1) {
    const body = trimmed.slice(1);
    return body.startsWith("#") ? trimmed : `spec://${body}`;
  }
  return trimmed;
}

function cleanStringList(list: readonly string[] | undefined): string[] | undefined {
  if (!list) return undefined;
  const deduped = [...new Set(list.map((s) => s.trim()).filter(Boolean))];
  return deduped.length > 0 ? deduped : undefined;
}

function cleanAxesRecord(
  axes: Record<string, string[]> | undefined,
): Record<string, string[]> | undefined {
  if (!axes) return undefined;
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(axes)) {
    const clean = cleanStringList(v);
    if (clean) out[k] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function cleanFlagsRecord(
  flags: Record<string, boolean> | undefined,
): Record<string, boolean> | undefined {
  if (!flags) return undefined;
  return Object.keys(flags).length > 0 ? { ...flags } : undefined;
}

function buildCondition(
  input: StateConditionEditInput | undefined,
  multi: boolean,
): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const out: Record<string, unknown> = {};
  if (multi) {
    const axes = cleanAxesRecord(input.axes);
    if (axes) out.axes = axes;
  } else {
    const states = cleanStringList(input.states);
    if (states) out.states = states;
  }
  const flags = cleanFlagsRecord(input.flags);
  if (flags) out.flags = flags;
  return Object.keys(out).length > 0 ? out : undefined;
}

function applyDecisionTableOp(
  dt: BlockOf<"decision_table">,
  op: JikuBlockEditOp,
): BlockOf<"decision_table"> {
  const next = cloneBlock(dt);
  switch (op.type) {
    case "dt_set_hit_policy":
      next.hit_policy = op.hitPolicy;
      return next;
    case "dt_set_condition_header": {
      if (op.colIndex < 0 || op.colIndex >= next.conditions.length) return next;
      const oldName = next.conditions[op.colIndex]!;
      const newName = op.header.trim() || oldName;
      next.conditions[op.colIndex] = newName;
      if (next.condition_domains && oldName !== newName && oldName in next.condition_domains) {
        const val = next.condition_domains[oldName]!;
        delete next.condition_domains[oldName];
        next.condition_domains[newName] = val;
      }
      return next;
    }
    case "dt_set_outcome_header": {
      const outcomeCount = next.outcome_columns?.length ?? next.rules[0]?.outcomes.length ?? 1;
      if (op.colIndex < 0 || op.colIndex >= outcomeCount) return next;
      const headers = next.outcome_columns
        ? [...next.outcome_columns]
        : Array.from({ length: outcomeCount }, (_, i) => (outcomeCount === 1 ? "Outcome" : `Outcome ${i + 1}`));
      headers[op.colIndex] = op.header.trim() || headers[op.colIndex]!;
      next.outcome_columns = headers;
      return next;
    }
    case "dt_set_condition_domain": {
      const cleaned = op.values ? cleanStringList(op.values) : undefined;
      if (!cleaned) {
        if (next.condition_domains) {
          delete next.condition_domains[op.column];
          if (Object.keys(next.condition_domains).length === 0) {
            delete next.condition_domains;
          }
        }
        return next;
      }
      next.condition_domains = { ...(next.condition_domains ?? {}), [op.column]: cleaned };
      return next;
    }
    case "dt_add_condition_column": {
      const name = op.header.trim() || `condition_${next.conditions.length + 1}`;
      next.conditions.push(name);
      const def = op.defaultValue ?? "*";
      for (const rule of next.rules) rule.values.push(def);
      return next;
    }
    case "dt_remove_condition_column": {
      if (next.conditions.length <= 1 || op.colIndex < 0 || op.colIndex >= next.conditions.length) {
        return next;
      }
      const [removed] = next.conditions.splice(op.colIndex, 1);
      for (const rule of next.rules) rule.values.splice(op.colIndex, 1);
      if (removed && next.condition_domains && removed in next.condition_domains) {
        delete next.condition_domains[removed];
        if (Object.keys(next.condition_domains).length === 0) {
          delete next.condition_domains;
        }
      }
      return next;
    }
    case "dt_add_outcome_column": {
      const existingCount = next.outcome_columns?.length ?? next.rules[0]?.outcomes.length ?? 1;
      const headers = next.outcome_columns
        ? [...next.outcome_columns]
        : Array.from({ length: existingCount }, (_, i) =>
            existingCount === 1 ? "Outcome" : `Outcome ${i + 1}`,
          );
      headers.push(op.header.trim() || `Outcome ${headers.length + 1}`);
      next.outcome_columns = headers;
      const def = op.defaultValue ?? "";
      for (const rule of next.rules) rule.outcomes.push(def);
      return next;
    }
    case "dt_remove_outcome_column": {
      const existingCount = next.outcome_columns?.length ?? next.rules[0]?.outcomes.length ?? 1;
      if (existingCount <= 1 || op.colIndex < 0 || op.colIndex >= existingCount) return next;
      if (next.outcome_columns) {
        next.outcome_columns.splice(op.colIndex, 1);
        if (next.outcome_columns.length === 0) delete next.outcome_columns;
      }
      for (const rule of next.rules) rule.outcomes.splice(op.colIndex, 1);
      return next;
    }
    case "dt_set_cell": {
      const rule = next.rules[op.rowIndex];
      if (!rule || op.colIndex < 0 || op.colIndex >= next.conditions.length) return next;
      rule.values[op.colIndex] = Array.isArray(op.value)
        ? op.value.map((v) => v.trim()).filter(Boolean)
        : op.value.trim();
      return next;
    }
    case "dt_set_outcome": {
      const rule = next.rules[op.rowIndex];
      if (!rule || op.colIndex < 0 || op.colIndex >= rule.outcomes.length) return next;
      rule.outcomes[op.colIndex] = op.value.trim();
      return next;
    }
    case "dt_set_rule_reason": {
      const rule = next.rules[op.rowIndex];
      if (!rule) return next;
      const trimmed = op.reason?.trim();
      if (trimmed) rule.reason = trimmed;
      else delete rule.reason;
      return next;
    }
    case "dt_add_rule": {
      const outcomeCount = next.outcome_columns?.length ?? next.rules[0]?.outcomes.length ?? 1;
      const values = Array.from({ length: next.conditions.length }, (_, i) => op.values?.[i] ?? "*");
      const outcomes = Array.from({ length: outcomeCount }, (_, i) => op.outcomes?.[i] ?? "TBD");
      const rule: BlockOf<"decision_table">["rules"][number] = {
        values,
        outcomes,
        ...(op.reason?.trim() ? { reason: op.reason.trim() } : {}),
      };
      if (op.insertAt !== undefined && op.insertAt >= 0 && op.insertAt <= next.rules.length) {
        next.rules.splice(op.insertAt, 0, rule);
      } else {
        next.rules.push(rule);
      }
      return next;
    }
    case "dt_remove_rule": {
      if (next.rules.length <= 1 || op.rowIndex < 0 || op.rowIndex >= next.rules.length) {
        return next;
      }
      next.rules.splice(op.rowIndex, 1);
      return next;
    }
    case "dt_move_rule": {
      if (
        op.fromIndex < 0 ||
        op.fromIndex >= next.rules.length ||
        op.toIndex < 0 ||
        op.toIndex >= next.rules.length ||
        op.fromIndex === op.toIndex
      ) {
        return next;
      }
      const [moved] = next.rules.splice(op.fromIndex, 1);
      if (moved) next.rules.splice(op.toIndex, 0, moved);
      return next;
    }
    default:
      return next;
  }
}

function patchTransitionEdge(
  edge: Record<string, unknown>,
  patch: TransitionPatchInput,
  multi: boolean,
): void {
  if (patch.from !== undefined && patch.from.trim()) edge.from = patch.from.trim();
  if (patch.to !== undefined && patch.to.trim()) edge.to = patch.to.trim();
  if (patch.event !== undefined && patch.event.trim()) edge.event = patch.event.trim();
  if (patch.guard !== undefined) {
    const g = patch.guard?.trim();
    if (g) edge.guard = g;
    else delete edge.guard;
  }
  if (patch.requiresAxes !== undefined || patch.requiresFlags !== undefined) {
    const existing = (edge.requires as Record<string, unknown> | undefined) ?? {};
    const nextReq: Record<string, unknown> = { ...existing };
    if (multi && patch.requiresAxes !== undefined) {
      const cleaned = patch.requiresAxes ? cleanAxesRecord(patch.requiresAxes) : undefined;
      if (cleaned) nextReq.axes = cleaned;
      else delete nextReq.axes;
    }
    if (patch.requiresFlags !== undefined) {
      const cleaned = patch.requiresFlags ? cleanFlagsRecord(patch.requiresFlags) : undefined;
      if (cleaned) nextReq.flags = cleaned;
      else delete nextReq.flags;
    }
    if (Object.keys(nextReq).length > 0) edge.requires = nextReq;
    else delete edge.requires;
  }
  if (patch.setFlags !== undefined) {
    const cleaned = patch.setFlags ? cleanFlagsRecord(patch.setFlags) : undefined;
    if (cleaned) edge.set_flags = cleaned;
    else delete edge.set_flags;
  }
  if (multi && patch.sync !== undefined) {
    const s = patch.sync?.trim();
    if (s) edge.sync = s;
    else delete edge.sync;
  }
  if (patch.decisionRef !== undefined) {
    const ref = normalizeRefInput(patch.decisionRef ?? undefined);
    if (ref) edge.decision_ref = ref;
    else {
      delete edge.decision_ref;
      delete edge.decision_outcome;
    }
  }
  if (patch.decisionOutcome !== undefined) {
    const out = patch.decisionOutcome?.trim();
    if (out && edge.decision_ref) edge.decision_outcome = out;
    else delete edge.decision_outcome;
  }
  if (patch.allowedRoles !== undefined) {
    const cleaned = patch.allowedRoles ? cleanStringList(patch.allowedRoles) : undefined;
    if (cleaned) edge.allowed_roles = cleaned;
    else delete edge.allowed_roles;
  }
}

function applyStateTransitionsOp(
  st: BlockOf<"state_transitions">,
  op: JikuBlockEditOp,
): BlockOf<"state_transitions"> {
  const next = cloneBlock(st);
  const multi = next.mode === "multi";
  const targetAxis = (axisId?: string) => {
    if (next.mode !== "multi") return undefined;
    return (axisId ? next.axes.find((a) => a.id === axisId) : next.axes[0]) ?? next.axes[0];
  };

  switch (op.type) {
    case "st_set_initial": {
      const container = next.mode === "multi" ? targetAxis(op.axisId) : next;
      if (!container) return next;
      const val = op.state?.trim();
      if (val) container.initial = val;
      else delete container.initial;
      return next;
    }
    case "st_toggle_terminal": {
      const container = next.mode === "multi" ? targetAxis(op.axisId) : next;
      if (!container) return next;
      const state = op.state.trim();
      if (!state) return next;
      const list = new Set(container.terminal ?? []);
      if (list.has(state)) list.delete(state);
      else list.add(state);
      if (list.size > 0) container.terminal = [...list];
      else delete container.terminal;
      return next;
    }
    case "st_add_transition": {
      const container = next.mode === "multi" ? targetAxis(op.axisId) : next;
      if (!container) return next;
      const edge: Record<string, unknown> = {
        from: op.from.trim(),
        to: op.to.trim(),
        event: op.event.trim(),
      };
      if (op.guard?.trim()) edge.guard = op.guard.trim();
      const normRef = normalizeRefInput(op.decisionRef);
      if (normRef) {
        edge.decision_ref = normRef;
        if (op.decisionOutcome?.trim()) edge.decision_outcome = op.decisionOutcome.trim();
      }
      const roles = cleanStringList(op.allowedRoles);
      if (roles) edge.allowed_roles = roles;
      (container.transitions as Record<string, unknown>[]).push(edge);
      return next;
    }
    case "st_update_transition": {
      const container = next.mode === "multi" ? targetAxis(op.axisId) : next;
      if (!container) return next;
      const edge = (container.transitions as Record<string, unknown>[])[op.index];
      if (!edge) return next;
      patchTransitionEdge(edge, op.patch, multi);
      return next;
    }
    case "st_remove_transition": {
      const container = next.mode === "multi" ? targetAxis(op.axisId) : next;
      if (!container || container.transitions.length <= 1) return next;
      if (op.index < 0 || op.index >= container.transitions.length) return next;
      container.transitions.splice(op.index, 1);
      return next;
    }
    case "st_upsert_invariant": {
      const inv: Record<string, unknown> = {
        id: op.invariant.id.trim(),
        ...(op.invariant.description?.trim()
          ? { description: op.invariant.description.trim() }
          : {}),
      };
      if (op.invariant.kind === "forbid") {
        const cond = buildCondition(op.invariant.forbid, multi);
        if (!cond) return next;
        inv.forbid = cond;
      } else if (op.invariant.kind === "precedence") {
        const target = buildCondition(op.invariant.precedence?.target, multi);
        const requires = buildCondition(op.invariant.precedence?.requires, multi);
        if (!target || !requires) return next;
        inv.precedence = { target, requires };
      } else if (op.invariant.kind === "eventually") {
        const from = buildCondition(op.invariant.eventually?.from, multi);
        const target = buildCondition(op.invariant.eventually?.target, multi);
        if (!from || !target) return next;
        inv.eventually = { from, target };
      } else if (op.invariant.kind === "irreversible") {
        const when = buildCondition(op.invariant.irreversible?.when, multi);
        if (!when) return next;
        const forbidAfter = buildCondition(op.invariant.irreversible?.forbid_after, multi);
        inv.irreversible = forbidAfter ? { when, forbid_after: forbidAfter } : { when };
      }
      const list = [...((next.invariants as Record<string, unknown>[] | undefined) ?? [])];
      const existingIdx = list.findIndex((i) => i.id === inv.id);
      if (existingIdx >= 0) list[existingIdx] = inv;
      else list.push(inv);
      (next as Record<string, unknown>).invariants = list;
      return next;
    }
    case "st_remove_invariant": {
      if (!next.invariants) return next;
      const filtered = next.invariants.filter((i) => i.id !== op.invariantId);
      if (filtered.length > 0) (next as Record<string, unknown>).invariants = filtered;
      else delete next.invariants;
      return next;
    }
    case "st_add_flag": {
      const id = op.id.trim();
      if (!id) return next;
      const flags = [...(next.flags ?? [])];
      if (flags.some((f) => f.id === id)) return next;
      flags.push({
        id,
        title: op.label.trim() || id,
        default: op.defaultValue ?? false,
      });
      next.flags = flags;
      return next;
    }
    case "st_remove_flag": {
      if (!next.flags) return next;
      const filtered = next.flags.filter((f) => f.id !== op.id);
      if (filtered.length > 0) next.flags = filtered;
      else delete next.flags;
      return next;
    }
    default:
      return next;
  }
}

function applyPermissionMatrixOp(
  pm: BlockOf<"permission_matrix">,
  op: JikuBlockEditOp,
): BlockOf<"permission_matrix"> {
  const next = cloneBlock(pm);
  switch (op.type) {
    case "pm_set_permission": {
      const action = next.actions[op.actionIndex];
      if (!action) return next;
      action.permissions[op.roleId] = op.level;
      if (op.level === "conditional") {
        const cond = op.condition?.trim();
        if (cond) action.condition = cond;
        else if (!action.condition && !action.role_conditions?.[op.roleId]) {
          action.condition = "Conditional access rule";
        }
      }
      return next;
    }
    case "pm_add_role": {
      const id = op.id.trim();
      if (!id || next.roles.some((r) => r.id === id)) return next;
      next.roles.push({
        id,
        title: op.title.trim() || id,
        ...(op.description?.trim() ? { description: op.description.trim() } : {}),
      });
      const def = op.defaultLevel ?? "deny";
      for (const action of next.actions) action.permissions[id] = def;
      return next;
    }
    case "pm_update_role": {
      const role = next.roles.find((r) => r.id === op.roleId);
      if (!role) return next;
      if (op.title !== undefined && op.title.trim()) role.title = op.title.trim();
      if (op.description !== undefined) {
        const desc = op.description?.trim();
        if (desc) role.description = desc;
        else delete role.description;
      }
      return next;
    }
    case "pm_remove_role": {
      if (next.roles.length <= 1) return next;
      next.roles = next.roles.filter((r) => r.id !== op.roleId);
      for (const action of next.actions) {
        delete action.permissions[op.roleId];
        if (action.role_conditions) {
          delete action.role_conditions[op.roleId];
          if (Object.keys(action.role_conditions).length === 0) delete action.role_conditions;
        }
      }
      return next;
    }
    case "pm_add_action": {
      const permissions: Record<string, "allow" | "conditional" | "deny"> = {};
      const def = op.defaultLevel ?? "deny";
      for (const role of next.roles) permissions[role.id] = def;
      const normRef = normalizeRefInput(op.ref);
      next.actions.push({
        action: op.action.trim() || `action_${next.actions.length + 1}`,
        permissions,
        ...(op.resource?.trim() ? { resource: op.resource.trim() } : {}),
        ...(normRef ? { ref: normRef } : {}),
      });
      return next;
    }
    case "pm_update_action": {
      const action = next.actions[op.actionIndex];
      if (!action) return next;
      if (op.patch.action !== undefined && op.patch.action.trim()) {
        action.action = op.patch.action.trim();
      }
      if (op.patch.resource !== undefined) {
        const r = op.patch.resource?.trim();
        if (r) action.resource = r;
        else delete action.resource;
      }
      if (op.patch.condition !== undefined) {
        const c = op.patch.condition?.trim();
        if (c) action.condition = c;
        else delete action.condition;
      }
      if (op.patch.ref !== undefined) {
        const ref = normalizeRefInput(op.patch.ref ?? undefined);
        if (ref) action.ref = ref;
        else delete action.ref;
      }
      return next;
    }
    case "pm_remove_action": {
      if (next.actions.length <= 1 || op.actionIndex < 0 || op.actionIndex >= next.actions.length) {
        return next;
      }
      next.actions.splice(op.actionIndex, 1);
      return next;
    }
    default:
      return next;
  }
}

function applyAcceptanceCriteriaOp(
  ac: BlockOf<"acceptance_criteria">,
  op: JikuBlockEditOp,
): BlockOf<"acceptance_criteria"> {
  const next = cloneBlock(ac);
  switch (op.type) {
    case "ac_add_scenario": {
      const normRef = normalizeRefInput(op.ref);
      next.scenarios.push({
        title: op.title.trim() || `Scenario ${next.scenarios.length + 1}`,
        given: op.given.trim() || "Given precondition",
        when: op.when.trim() || "When action occurs",
        then: op.then.trim() || "Then expected outcome holds",
        ...(normRef ? { ref: normRef } : {}),
      });
      return next;
    }
    case "ac_update_scenario": {
      const sc = next.scenarios[op.scenarioIndex];
      if (!sc) return next;
      if (op.patch.title !== undefined && op.patch.title.trim()) sc.title = op.patch.title.trim();
      if (op.patch.given !== undefined && op.patch.given.trim()) sc.given = op.patch.given.trim();
      if (op.patch.when !== undefined && op.patch.when.trim()) sc.when = op.patch.when.trim();
      if (op.patch.then !== undefined && op.patch.then.trim()) sc.then = op.patch.then.trim();
      if (op.patch.ref !== undefined) {
        const ref = normalizeRefInput(op.patch.ref ?? undefined);
        if (ref) sc.ref = ref;
        else delete sc.ref;
      }
      return next;
    }
    case "ac_remove_scenario": {
      if (
        next.scenarios.length <= 1 ||
        op.scenarioIndex < 0 ||
        op.scenarioIndex >= next.scenarios.length
      ) {
        return next;
      }
      next.scenarios.splice(op.scenarioIndex, 1);
      return next;
    }
    case "ac_add_case": {
      const sc = next.scenarios[op.scenarioIndex];
      if (!sc) return next;
      const cases = [...(sc.cases ?? [])];
      const normReqRef = normalizeRefInput(op.requirementRef);
      cases.push({
        id: op.id.trim() || `AC-${cases.length + 1}`,
        inputs: op.inputs.map((inp) => ({
          name: inp.name.trim(),
          value: inp.value as BlockOf<"acceptance_criteria">["scenarios"][number]["cases"] extends
            | (infer C)[]
            | undefined
            ? C extends { inputs: (infer I)[] }
              ? I extends { value: infer V }
                ? V
                : never
              : never
            : never,
        })),
        expected: op.expected.trim(),
        ...(normReqRef ? { requirement_ref: normReqRef } : {}),
      });
      sc.cases = cases;
      return next;
    }
    case "ac_update_case": {
      const sc = next.scenarios[op.scenarioIndex];
      const c = sc?.cases?.[op.caseIndex];
      if (!c) return next;
      if (op.patch.id !== undefined && op.patch.id.trim()) c.id = op.patch.id.trim();
      if (op.patch.inputs !== undefined) {
        c.inputs = op.patch.inputs.map((inp) => ({
          name: inp.name.trim(),
          value: inp.value as (typeof c.inputs)[number]["value"],
        }));
      }
      if (op.patch.expected !== undefined) c.expected = op.patch.expected.trim();
      if (op.patch.requirementRef !== undefined) {
        const ref = normalizeRefInput(op.patch.requirementRef ?? undefined);
        if (ref) c.requirement_ref = ref;
        else delete c.requirement_ref;
      }
      return next;
    }
    case "ac_remove_case": {
      const sc = next.scenarios[op.scenarioIndex];
      if (!sc?.cases || op.caseIndex < 0 || op.caseIndex >= sc.cases.length) return next;
      sc.cases.splice(op.caseIndex, 1);
      if (sc.cases.length === 0) delete sc.cases;
      return next;
    }
    default:
      return next;
  }
}

/**
 * Pure immutable block edit reducer. Never mutates the input block.
 * Works identically for standalone `SpecBlock` JSON (e.g. ADeT X / external CMS)
 * and full `.jiku` / `.md` document sessions.
 */
export function applyBlockEditOp(block: SpecBlock, op: JikuBlockEditOp): SpecBlock {
  if (op.type === "replace_block") return cloneBlock(op.block);
  if (op.type === "set_title") {
    const next = cloneBlock(block);
    const trimmed = op.title.trim();
    if (trimmed) next.title = trimmed;
    return next;
  }
  if (op.type === "set_description") {
    const next = cloneBlock(block) as SpecBlock & { description?: string };
    const trimmed = op.description?.trim();
    if (trimmed) next.description = trimmed;
    else delete next.description;
    return next;
  }

  switch (block.type) {
    case "decision_table":
      return applyDecisionTableOp(block, op);
    case "state_transitions":
      return applyStateTransitionsOp(block, op);
    case "permission_matrix":
      return applyPermissionMatrixOp(block, op);
    case "acceptance_criteria":
      return applyAcceptanceCriteriaOp(block, op);
    default:
      return cloneBlock(block);
  }
}
