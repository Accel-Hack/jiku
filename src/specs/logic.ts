import type { BlockOf, SpecDocument } from "./document";
import { parseSpecReference } from "./spec-link";

// ============================================================================
// State Machine Evaluation & Lightweight Model Checking
// ============================================================================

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

type StateMachineTransitionEdge = {
  from: string | null;
  to: string;
  event: string;
  guard?: string;
  requires?: TransitionRequires;
  setFlags?: Record<string, boolean>;
  sync?: string;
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
  setFlags?: Record<string, boolean>;
  sync?: string;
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
            ...(c.set_flags ? { setFlags: { ...c.set_flags } } : {}),
            ...(c.sync ? { sync: c.sync } : {}),
            ref: c.ref,
          })),
          transitions: axis.transitions.map((t) => ({
            from: t.from,
            to: t.to,
            event: t.event,
            guard: t.guard,
            requires: t.requires,
            ...(t.set_flags ? { setFlags: { ...t.set_flags } } : {}),
            ...(t.sync ? { sync: t.sync } : {}),
            ref: t.ref,
          })),
        };
      }),
      flags,
    };
  }

  const states = collectAxisStates(block);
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
          ...(c.set_flags ? { setFlags: { ...c.set_flags } } : {}),
          ref: c.ref,
        })),
        transitions: block.transitions.map((t) => ({
          from: t.from,
          to: t.to,
          event: t.event,
          guard: t.guard,
          requires: t.requires,
          ...(t.set_flags ? { setFlags: { ...t.set_flags } } : {}),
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
          ...(edge.setFlags ? { setFlags: { ...edge.setFlags } } : {}),
          ...(edge.sync ? { sync: edge.sync } : {}),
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

  const nextByAxis: Record<string, string | null> = {
    ...snapshot.currentByAxis,
    [axisId]: action.to,
  };
  const nextFlags: Record<string, boolean> = {
    ...snapshot.flags,
    ...(action.setFlags ?? {}),
  };

  if (action.sync) {
    const model = buildStateMachineModel(block);
    const participatingAxes = model.axes.filter(
      (a) =>
        a.id !== axisId &&
        (a.creations.some((e) => e.sync === action.sync) ||
          a.transitions.some((e) => e.sync === action.sync)),
    );
    for (const partnerAxis of participatingAxes) {
      const partnerEval = evaluation.axes.find((a) => a.id === partnerAxis.id);
      const partnerAction = partnerEval?.actions.find(
        (a) => a.sync === action.sync && a.allowed,
      );
      if (!partnerAction) {
        return {
          applied: false,
          next: snapshot,
          action,
          reason: `同期遷移「${action.sync}」に必要な軸「${partnerAxis.title}」の遷移が実行できません。`,
        };
      }
      nextByAxis[partnerAxis.id] = partnerAction.to;
      if (partnerAction.setFlags) {
        Object.assign(nextFlags, partnerAction.setFlags);
      }
    }
  }

  return {
    applied: true,
    action,
    next: {
      currentByAxis: nextByAxis,
      flags: nextFlags,
    },
  };
}

export type StateMachineInvariant = {
  id: string;
  description?: string;
  forbid: {
    axes?: Record<string, readonly (string | null)[]>;
    flags?: Record<string, boolean>;
  };
};

export type StateMachineTraceStep = {
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  sync?: string;
};

export type StateMachineTransitionKey = {
  key: string;
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
};

export type StateMachineInvariantViolation = {
  invariantId: string;
  description?: string;
  snapshot: Record<string, string | null>;
  trace: StateMachineTraceStep[];
};

export type StateMachineDeadlockWitness = {
  snapshot: Record<string, string | null>;
  trace: StateMachineTraceStep[];
};

export type StateMachineAnalysisOptions = {
  maxStates?: number;
  fixedFlags?: Record<string, boolean>;
  invariants?: readonly StateMachineInvariant[];
};

export type StateMachineAnalysis = {
  reachableStateCount: number;
  truncated: boolean;
  reachableByAxis: Record<string, string[]>;
  unreachableByAxis: Record<string, string[]>;
  reachableTransitions: StateMachineTransitionKey[];
  unreachableTransitions: StateMachineTransitionKey[];
  deadlockSnapshots: Record<string, string | null>[];
  deadlockTraces: StateMachineDeadlockWitness[];
  invariantViolations: StateMachineInvariantViolation[];
  coveringTraces: Record<string, StateMachineTraceStep[]>;
};

const DEFAULT_MAX_STATE_EXPLORATION = 2048;

export function formatStateTransitionKey(
  axisId: string,
  from: string | null,
  to: string,
  event: string,
): string {
  return `${axisId}:${from ?? "*"}->${to}:${event}`;
}

function encodeCompositeAxes(
  axes: readonly StateMachineAxisModel[],
  currentByAxis: Readonly<Record<string, string | null>>,
): string {
  return axes
    .map((axis) => {
      const value = currentByAxis[axis.id];
      return value === null || value === undefined ? "\x01NULL" : value;
    })
    .join("\0");
}

function encodeCompositeState(
  axes: readonly StateMachineAxisModel[],
  currentByAxis: Readonly<Record<string, string | null>>,
  dynamicFlagIds: readonly string[],
  flags: Readonly<Record<string, boolean>>,
): string {
  const axesPart = encodeCompositeAxes(axes, currentByAxis);
  if (dynamicFlagIds.length === 0) return axesPart;
  const flagBits = dynamicFlagIds.map((id) => (flags[id] ? "1" : "0")).join("");
  return `${axesPart}\x02${flagBits}`;
}

function requiresSatisfied(
  requires: TransitionRequires | undefined,
  currentByAxis: Readonly<Record<string, string | null>>,
  fixedFlags: Readonly<Record<string, boolean>> | undefined,
  dynamicFlags?: Readonly<Record<string, boolean>>,
): boolean {
  if (!requires) return true;
  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {
    const actual = currentByAxis[axisId] ?? null;
    if (!actual || !expectedStates.includes(actual)) return false;
  }
  for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
    if (fixedFlags !== undefined) {
      const actual =
        dynamicFlags && Object.hasOwn(dynamicFlags, flagId)
          ? Boolean(dynamicFlags[flagId])
          : Boolean(fixedFlags[flagId]);
      if (actual !== expected) return false;
    } else if (dynamicFlags && Object.hasOwn(dynamicFlags, flagId)) {
      if (Boolean(dynamicFlags[flagId]) !== expected) return false;
    }
  }
  return true;
}

function matchesForbiddenInvariant(
  invariant: StateMachineInvariant,
  currentByAxis: Readonly<Record<string, string | null>>,
  fixedFlags: Readonly<Record<string, boolean>> | undefined,
  dynamicFlags?: Readonly<Record<string, boolean>>,
): boolean {
  const axisEntries = Object.entries(invariant.forbid.axes ?? {});
  const flagEntries = Object.entries(invariant.forbid.flags ?? {});
  if (axisEntries.length === 0 && flagEntries.length === 0) return false;
  for (const [axisId, forbiddenValues] of axisEntries) {
    const actual = currentByAxis[axisId] ?? null;
    if (!forbiddenValues.includes(actual)) return false;
  }
  if (flagEntries.length > 0) {
    for (const [flagId, expected] of flagEntries) {
      if (dynamicFlags && Object.hasOwn(dynamicFlags, flagId)) {
        if (Boolean(dynamicFlags[flagId]) !== expected) return false;
      } else if (fixedFlags !== undefined) {
        if (Boolean(fixedFlags[flagId]) !== expected) return false;
      } else {
        return false;
      }
    }
  }
  return true;
}

export function declaredStateMachineInvariants(
  block: StateTransitionsBlock,
): StateMachineInvariant[] {
  if (!block.invariants?.length) return [];
  return block.invariants.map((inv) => {
    const axes: Record<string, string[]> = {};
    if ("axes" in inv.forbid && inv.forbid.axes) {
      for (const [axisId, states] of Object.entries(inv.forbid.axes)) {
        axes[axisId] = [...states];
      }
    }
    if ("states" in inv.forbid && inv.forbid.states) {
      axes.main = [...inv.forbid.states];
    }
    return {
      id: inv.id,
      ...(inv.description ? { description: inv.description } : {}),
      forbid: {
        ...(Object.keys(axes).length > 0 ? { axes } : {}),
        ...(inv.forbid.flags ? { flags: { ...inv.forbid.flags } } : {}),
      },
    };
  });
}

function mergeInvariants(
  declared: readonly StateMachineInvariant[],
  supplied: readonly StateMachineInvariant[] | undefined,
): StateMachineInvariant[] {
  if (!supplied?.length) return [...declared];
  if (!declared.length) return [...supplied];
  const byId = new Map<string, StateMachineInvariant>();
  for (const inv of declared) byId.set(inv.id, inv);
  for (const inv of supplied) byId.set(inv.id, inv);
  return [...byId.values()];
}

type ExploredStateMachine = {
  analysis: StateMachineAnalysis;
  initialSnapshot: StateMachineSnapshot;
  negativeCases: StateMachineNegativeCase[];
};

type SyncEdgeCandidate = {
  axisId: string;
  kind: "create" | "transition";
  edge: StateMachineTransitionEdge;
  tKey: string;
};

function expandSyncCombinations(
  perAxis: readonly SyncEdgeCandidate[][],
  maxCombos = 32,
): SyncEdgeCandidate[][] {
  const out: SyncEdgeCandidate[][] = [];
  const acc: SyncEdgeCandidate[] = [];
  const walk = (idx: number) => {
    if (out.length >= maxCombos) return;
    if (idx === perAxis.length) {
      out.push([...acc]);
      return;
    }
    for (const cand of perAxis[idx]!) {
      acc.push(cand);
      walk(idx + 1);
      acc.pop();
    }
  };
  walk(0);
  return out;
}

function exploreStateMachine(
  block: StateTransitionsBlock,
  options: StateMachineAnalysisOptions = {},
  collectNegativeCases = false,
): ExploredStateMachine {
  const model = buildStateMachineModel(block);
  const maxStates = Math.max(
    1,
    Math.floor(options.maxStates ?? DEFAULT_MAX_STATE_EXPLORATION),
  );
  const fixedFlags = options.fixedFlags;
  const invariants = mergeInvariants(
    declaredStateMachineInvariants(block),
    options.invariants,
  );
  const axisTitleById = new Map(model.axes.map((a) => [a.id, a.title]));
  const flagLabelById = new Map(model.flags.map((f) => [f.id, f.label]));

  const allTransitions: StateMachineTransitionKey[] = [];
  const seenTransitionKeys = new Set<string>();
  const mutatedFlagSet = new Set<string>();
  const syncAxesByTag = new Map<string, string[]>();

  const registerEdgeMeta = (axisId: string, edge: StateMachineTransitionEdge) => {
    if (edge.setFlags) {
      for (const fId of Object.keys(edge.setFlags)) {
        if (!fixedFlags || !Object.hasOwn(fixedFlags, fId)) {
          mutatedFlagSet.add(fId);
        }
      }
    }
    if (edge.sync) {
      const list = syncAxesByTag.get(edge.sync) ?? [];
      if (!list.includes(axisId)) {
        list.push(axisId);
        syncAxesByTag.set(edge.sync, list);
      }
    }
  };

  for (const axis of model.axes) {
    for (const edge of axis.creations) {
      registerEdgeMeta(axis.id, edge);
      const key = formatStateTransitionKey(axis.id, null, edge.to, edge.event);
      if (seenTransitionKeys.has(key)) continue;
      seenTransitionKeys.add(key);
      allTransitions.push({
        key,
        axisId: axis.id,
        kind: "create",
        from: null,
        to: edge.to,
        event: edge.event,
      });
    }
    for (const edge of axis.transitions) {
      registerEdgeMeta(axis.id, edge);
      const key = formatStateTransitionKey(
        axis.id,
        edge.from,
        edge.to,
        edge.event,
      );
      if (seenTransitionKeys.has(key)) continue;
      seenTransitionKeys.add(key);
      allTransitions.push({
        key,
        axisId: axis.id,
        kind: "transition",
        from: edge.from,
        to: edge.to,
        event: edge.event,
      });
    }
  }

  const dynamicFlagIds = [...mutatedFlagSet].sort();
  const dynamicFlagSet = new Set(dynamicFlagIds);

  const initialAxes: Record<string, string | null> = {};
  for (const axis of model.axes) {
    initialAxes[axis.id] = axis.creations.length > 0 ? null : axis.initial;
  }
  const baseFlags: Record<string, boolean> = {};
  for (const flag of model.flags) {
    baseFlags[flag.id] = flag.defaultValue;
  }
  if (fixedFlags) {
    for (const [flagId, value] of Object.entries(fixedFlags)) {
      baseFlags[flagId] = Boolean(value);
    }
  }
  const initialSnapshot: StateMachineSnapshot = {
    currentByAxis: { ...initialAxes },
    flags: { ...baseFlags },
  };

  const extractDynamicFlags = (
    flags: Readonly<Record<string, boolean>>,
  ): Record<string, boolean> | undefined => {
    if (dynamicFlagIds.length === 0) return undefined;
    const out: Record<string, boolean> = {};
    for (const fId of dynamicFlagIds) out[fId] = Boolean(flags[fId]);
    return out;
  };

  const applyEdgeFlags = (
    flags: Readonly<Record<string, boolean>>,
    setFlags: Readonly<Record<string, boolean>> | undefined,
  ): Record<string, boolean> => {
    if (!setFlags || dynamicFlagIds.length === 0) return { ...flags };
    const next = { ...flags };
    for (const [fId, val] of Object.entries(setFlags)) {
      if (dynamicFlagSet.has(fId)) next[fId] = Boolean(val);
    }
    return next;
  };

  const visited = new Set<string>([
    encodeCompositeState(model.axes, initialAxes, dynamicFlagIds, baseFlags),
  ]);
  const queue: {
    axes: Record<string, string | null>;
    flags: Record<string, boolean>;
    trace: StateMachineTraceStep[];
  }[] = [{ axes: initialAxes, flags: { ...baseFlags }, trace: [] }];

  const reachableSets = new Map<string, Set<string>>(
    model.axes.map((axis) => [axis.id, new Set<string>()]),
  );
  const firedKeys = new Set<string>();
  const coveringTraces: Record<string, StateMachineTraceStep[]> = {};
  const deadlockSnapshots: Record<string, string | null>[] = [];
  const deadlockTraces: StateMachineDeadlockWitness[] = [];
  const invariantViolations: StateMachineInvariantViolation[] = [];
  const violatedInvariantIds = new Set<string>();
  const negativeCases: StateMachineNegativeCase[] = [];
  const seenNegativeKeys = new Set<string>();
  const hasAnyTerminalAxis = model.axes.some((axis) => axis.terminal.length > 0);
  let truncated = false;

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const currentDynamicFlags = extractDynamicFlags(current.flags);

    for (const axis of model.axes) {
      const value = current.axes[axis.id];
      if (value !== null && value !== undefined) {
        reachableSets.get(axis.id)?.add(value);
      }
    }

    for (const inv of invariants) {
      if (violatedInvariantIds.has(inv.id)) continue;
      if (matchesForbiddenInvariant(inv, current.axes, fixedFlags, currentDynamicFlags)) {
        violatedInvariantIds.add(inv.id);
        invariantViolations.push({
          invariantId: inv.id,
          ...(inv.description ? { description: inv.description } : {}),
          snapshot: { ...current.axes },
          trace: [...current.trace],
        });
      }
    }

    let exitCount = 0;
    const syncBuckets = new Map<string, Map<string, SyncEdgeCandidate[]>>();

    for (const axis of model.axes) {
      const currentState = current.axes[axis.id] ?? null;
      const candidates: {
        kind: "create" | "transition";
        edge: StateMachineTransitionEdge;
      }[] =
        currentState === null
          ? axis.creations.map((edge) => ({ kind: "create", edge }))
          : axis.transitions
              .filter((edge) => edge.from === currentState)
              .map((edge) => ({ kind: "transition", edge }));

      for (const { kind, edge } of candidates) {
        const tKey = formatStateTransitionKey(
          axis.id,
          edge.from,
          edge.to,
          edge.event,
        );
        if (
          collectNegativeCases &&
          !seenNegativeKeys.has(tKey) &&
          edge.requires
        ) {
          const snapshot: StateMachineSnapshot = {
            currentByAxis: { ...current.axes },
            flags: { ...current.flags },
          };
          const blockedReasons = checkRequires(
            edge.requires,
            snapshot,
            axisTitleById,
            flagLabelById,
          );
          if (blockedReasons.length > 0) {
            seenNegativeKeys.add(tKey);
            negativeCases.push({
              snapshot,
              axisId: axis.id,
              kind,
              from: edge.from,
              to: edge.to,
              event: edge.event,
              blockedReasons,
            });
          }
        }
        if (
          !requiresSatisfied(
            edge.requires,
            current.axes,
            fixedFlags,
            currentDynamicFlags,
          )
        ) {
          continue;
        }
        if (edge.sync && (syncAxesByTag.get(edge.sync)?.length ?? 0) > 1) {
          let byAxis = syncBuckets.get(edge.sync);
          if (!byAxis) {
            byAxis = new Map();
            syncBuckets.set(edge.sync, byAxis);
          }
          const list = byAxis.get(axis.id) ?? [];
          list.push({ axisId: axis.id, kind, edge, tKey });
          byAxis.set(axis.id, list);
          continue;
        }
        exitCount += 1;
        const step: StateMachineTraceStep = {
          axisId: axis.id,
          kind,
          from: edge.from,
          to: edge.to,
          event: edge.event,
          ...(edge.sync ? { sync: edge.sync } : {}),
        };
        if (!firedKeys.has(tKey)) {
          firedKeys.add(tKey);
          coveringTraces[tKey] = [...current.trace, step];
        }
        const nextAxes: Record<string, string | null> = {
          ...current.axes,
          [axis.id]: edge.to,
        };
        const nextFlags = applyEdgeFlags(current.flags, edge.setFlags);
        const encoded = encodeCompositeState(
          model.axes,
          nextAxes,
          dynamicFlagIds,
          nextFlags,
        );
        if (!visited.has(encoded)) {
          if (visited.size >= maxStates) {
            truncated = true;
          } else {
            visited.add(encoded);
            queue.push({
              axes: nextAxes,
              flags: nextFlags,
              trace: [...current.trace, step],
            });
          }
        }
      }
    }

    // Fire atomic multi-axis synchronized transitions (`sync` tag shared across axes).
    for (const [tag, requiredAxes] of syncAxesByTag.entries()) {
      if (requiredAxes.length <= 1) continue;
      const byAxis = syncBuckets.get(tag);
      if (!byAxis) continue;
      if (!requiredAxes.every((aId) => (byAxis.get(aId)?.length ?? 0) > 0)) {
        continue;
      }
      const perAxis = requiredAxes.map((aId) => byAxis.get(aId)!);
      for (const combo of expandSyncCombinations(perAxis)) {
        exitCount += 1;
        const nextAxes: Record<string, string | null> = { ...current.axes };
        let nextFlags = { ...current.flags };
        const steps: StateMachineTraceStep[] = [];
        for (const item of combo) {
          nextAxes[item.axisId] = item.edge.to;
          nextFlags = applyEdgeFlags(nextFlags, item.edge.setFlags);
          steps.push({
            axisId: item.axisId,
            kind: item.kind,
            from: item.edge.from,
            to: item.edge.to,
            event: item.edge.event,
            sync: tag,
          });
        }
        const combinedTrace = [...current.trace, ...steps];
        for (const item of combo) {
          if (!firedKeys.has(item.tKey)) {
            firedKeys.add(item.tKey);
            coveringTraces[item.tKey] = combinedTrace;
          }
        }
        const encoded = encodeCompositeState(
          model.axes,
          nextAxes,
          dynamicFlagIds,
          nextFlags,
        );
        if (!visited.has(encoded)) {
          if (visited.size >= maxStates) {
            truncated = true;
          } else {
            visited.add(encoded);
            queue.push({
              axes: nextAxes,
              flags: nextFlags,
              trace: combinedTrace,
            });
          }
        }
      }
    }

    if (exitCount === 0 && hasAnyTerminalAxis) {
      const anyNonTerminal = model.axes.some((axis) => {
        const value = current.axes[axis.id] ?? null;
        if (value === null) return true;
        return axis.terminal.length > 0 && !axis.terminal.includes(value);
      });
      if (anyNonTerminal) {
        const snapshot = { ...current.axes };
        deadlockSnapshots.push(snapshot);
        deadlockTraces.push({
          snapshot,
          trace: [...current.trace],
        });
      }
    }
  }

  // When fixedFlags is omitted, check any still-unviolated invariant that constrains
  // non-dynamic external flags under its forbidden external flag assignment (while
  // continuing to track dynamic set_flags & atomic sync transitions accurately).
  if (fixedFlags === undefined) {
    for (const inv of invariants) {
      if (violatedInvariantIds.has(inv.id)) continue;
      const invFlags = inv.forbid.flags;
      if (!invFlags || Object.keys(invFlags).length === 0) continue;
      const externalInvFlags: Record<string, boolean> = {};
      for (const [fId, expected] of Object.entries(invFlags)) {
        if (!dynamicFlagSet.has(fId)) externalInvFlags[fId] = expected;
      }
      if (Object.keys(externalInvFlags).length === 0) continue;

      const flagRequiresOk = (
        requires: TransitionRequires | undefined,
        axesSnapshot: Readonly<Record<string, string | null>>,
        curDynamic: Readonly<Record<string, boolean>> | undefined,
      ): boolean => {
        if (!requires) return true;
        for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {
          const actual = axesSnapshot[axisId] ?? null;
          if (!actual || !expectedStates.includes(actual)) return false;
        }
        for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
          if (curDynamic && Object.hasOwn(curDynamic, flagId)) {
            if (Boolean(curDynamic[flagId]) !== expected) return false;
          } else if (
            Object.hasOwn(externalInvFlags, flagId) &&
            externalInvFlags[flagId] !== expected
          ) {
            return false;
          }
        }
        return true;
      };

      const subVisited = new Set<string>([
        encodeCompositeState(model.axes, initialAxes, dynamicFlagIds, baseFlags),
      ]);
      const subQueue: {
        axes: Record<string, string | null>;
        flags: Record<string, boolean>;
        trace: StateMachineTraceStep[];
      }[] = [{ axes: initialAxes, flags: { ...baseFlags }, trace: [] }];

      for (let subHead = 0; subHead < subQueue.length; subHead += 1) {
        const cur = subQueue[subHead]!;
        const curDynamic = extractDynamicFlags(cur.flags);
        if (matchesForbiddenInvariant(inv, cur.axes, externalInvFlags, curDynamic)) {
          violatedInvariantIds.add(inv.id);
          invariantViolations.push({
            invariantId: inv.id,
            ...(inv.description ? { description: inv.description } : {}),
            snapshot: { ...cur.axes },
            trace: [...cur.trace],
          });
          break;
        }
        const subSyncBuckets = new Map<string, Map<string, SyncEdgeCandidate[]>>();
        for (const axis of model.axes) {
          const currentState = cur.axes[axis.id] ?? null;
          const candidates: {
            kind: "create" | "transition";
            edge: StateMachineTransitionEdge;
          }[] =
            currentState === null
              ? axis.creations.map((edge) => ({ kind: "create", edge }))
              : axis.transitions
                  .filter((edge) => edge.from === currentState)
                  .map((edge) => ({ kind: "transition", edge }));
          for (const { kind, edge } of candidates) {
            if (!flagRequiresOk(edge.requires, cur.axes, curDynamic)) continue;
            if (edge.sync && (syncAxesByTag.get(edge.sync)?.length ?? 0) > 1) {
              let byAxis = subSyncBuckets.get(edge.sync);
              if (!byAxis) {
                byAxis = new Map();
                subSyncBuckets.set(edge.sync, byAxis);
              }
              const list = byAxis.get(axis.id) ?? [];
              list.push({
                axisId: axis.id,
                kind,
                edge,
                tKey: formatStateTransitionKey(axis.id, edge.from, edge.to, edge.event),
              });
              byAxis.set(axis.id, list);
              continue;
            }
            const nextAxes: Record<string, string | null> = {
              ...cur.axes,
              [axis.id]: edge.to,
            };
            const nextFlags = applyEdgeFlags(cur.flags, edge.setFlags);
            const encoded = encodeCompositeState(
              model.axes,
              nextAxes,
              dynamicFlagIds,
              nextFlags,
            );
            if (!subVisited.has(encoded) && subVisited.size < maxStates) {
              subVisited.add(encoded);
              subQueue.push({
                axes: nextAxes,
                flags: nextFlags,
                trace: [
                  ...cur.trace,
                  {
                    axisId: axis.id,
                    kind,
                    from: edge.from,
                    to: edge.to,
                    event: edge.event,
                  },
                ],
              });
            }
          }
        }
        for (const [tag, requiredAxes] of syncAxesByTag.entries()) {
          if (requiredAxes.length <= 1) continue;
          const byAxis = subSyncBuckets.get(tag);
          if (!byAxis) continue;
          if (!requiredAxes.every((aId) => (byAxis.get(aId)?.length ?? 0) > 0)) {
            continue;
          }
          const perAxis = requiredAxes.map((aId) => byAxis.get(aId)!);
          for (const combo of expandSyncCombinations(perAxis)) {
            const nextAxes: Record<string, string | null> = { ...cur.axes };
            let nextFlags = { ...cur.flags };
            const steps: StateMachineTraceStep[] = [];
            for (const item of combo) {
              nextAxes[item.axisId] = item.edge.to;
              nextFlags = applyEdgeFlags(nextFlags, item.edge.setFlags);
              steps.push({
                axisId: item.axisId,
                kind: item.kind,
                from: item.edge.from,
                to: item.edge.to,
                event: item.edge.event,
                sync: tag,
              });
            }
            const encoded = encodeCompositeState(
              model.axes,
              nextAxes,
              dynamicFlagIds,
              nextFlags,
            );
            if (!subVisited.has(encoded) && subVisited.size < maxStates) {
              subVisited.add(encoded);
              subQueue.push({
                axes: nextAxes,
                flags: nextFlags,
                trace: [...cur.trace, ...steps],
              });
            }
          }
        }
      }
    }
  }

  const reachableByAxis: Record<string, string[]> = {};
  const unreachableByAxis: Record<string, string[]> = {};
  for (const axis of model.axes) {
    const reached = reachableSets.get(axis.id) ?? new Set<string>();
    const declaredOrder = axis.states.map((s) => s.name);
    reachableByAxis[axis.id] = declaredOrder.filter((name) =>
      reached.has(name),
    );
    unreachableByAxis[axis.id] = declaredOrder.filter(
      (name) => !reached.has(name),
    );
  }

  const reachableTransitions = allTransitions.filter((t) =>
    firedKeys.has(t.key),
  );
  const unreachableTransitions = allTransitions.filter(
    (t) => !firedKeys.has(t.key),
  );

  return {
    analysis: {
      reachableStateCount: visited.size,
      truncated,
      reachableByAxis,
      unreachableByAxis,
      reachableTransitions,
      unreachableTransitions,
      deadlockSnapshots,
      deadlockTraces,
      invariantViolations,
      coveringTraces,
    },
    initialSnapshot,
    negativeCases,
  };
}

/**
 * Performs deterministic BFS state-space exploration over a `state_transitions`
 * block (single- or multi-axis) to find reachable states, unreachable
 * transitions (e.g. due to cross-axis `requires.axes` deadlocks), composite
 * deadlocks, covering traces, and shortest counterexample traces for
 * caller-supplied forbidden-state invariants.
 */
export function analyzeStateMachine(
  block: StateTransitionsBlock,
  options: StateMachineAnalysisOptions = {},
): StateMachineAnalysis {
  return exploreStateMachine(block, options, false).analysis;
}

// ============================================================================
// Decision Table Evaluation, Conflict Detection & Gap Analysis
// ============================================================================

type DecisionTableBlock = BlockOf<"decision_table">;
export type DecisionConditionCell = string | string[];

export function isDecisionWildcard(value: DecisionConditionCell): boolean {
  return typeof value === "string" && value.trim() === "*";
}

function normalizeDecisionCell(cell: DecisionConditionCell | undefined): string[] | "*" {
  if (cell === undefined) return [];
  if (Array.isArray(cell)) {
    return cell.map((v) => v.trim()).filter((v) => v.length > 0);
  }
  const trimmed = cell.trim();
  if (trimmed === "*") return "*";
  return trimmed ? [trimmed] : [];
}

export type DecisionConditionChoice = {
  index: number;
  label: string;
  choices: string[];
};

type NumericInterval = {
  low: number;
  lowClosed: boolean;
  high: number;
  highClosed: boolean;
};

const RANGE_ATOM_RE = /^(-?\d+(?:\.\d+)?)(\.\.<?)(-?\d+(?:\.\d+)?)$/;
const NUM_PRED_ATOM_RE = /^(<=|>=|<|>|!=)\s*(-?\d+(?:\.\d+)?)$/;
const STR_NEQ_ATOM_RE = /^!=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.-]*))$/;
const PLAIN_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;

function isIntervalNonEmpty(iv: NumericInterval): boolean {
  return iv.low < iv.high || (iv.low === iv.high && iv.lowClosed && iv.highClosed);
}

function intersectTwoIntervals(
  a: NumericInterval,
  b: NumericInterval,
): NumericInterval | null {
  let low: number;
  let lowClosed: boolean;
  if (a.low > b.low) {
    low = a.low;
    lowClosed = a.lowClosed;
  } else if (b.low > a.low) {
    low = b.low;
    lowClosed = b.lowClosed;
  } else {
    low = a.low;
    lowClosed = a.lowClosed && b.lowClosed;
  }

  let high: number;
  let highClosed: boolean;
  if (a.high < b.high) {
    high = a.high;
    highClosed = a.highClosed;
  } else if (b.high < a.high) {
    high = b.high;
    highClosed = b.highClosed;
  } else {
    high = a.high;
    highClosed = a.highClosed && b.highClosed;
  }

  const res: NumericInterval = { low, lowClosed, high, highClosed };
  return isIntervalNonEmpty(res) ? res : null;
}

function intervalContains(iv: NumericInterval, x: number): boolean {
  const lowOk = iv.lowClosed ? x >= iv.low : x > iv.low;
  const highOk = iv.highClosed ? x <= iv.high : x < iv.high;
  return lowOk && highOk;
}

function pickIntervalWitness(iv: NumericInterval): number {
  if (Number.isFinite(iv.low) && Number.isFinite(iv.high)) {
    if (iv.low === iv.high) return iv.low;
    if (iv.lowClosed) return iv.low;
    if (iv.highClosed) return iv.high;
    const diff = iv.high - iv.low;
    if (diff >= 2 && Number.isInteger(iv.low) && Number.isInteger(iv.high)) {
      return Math.floor((iv.low + iv.high) / 2);
    }
    return (iv.low + iv.high) / 2;
  }
  if (Number.isFinite(iv.low)) {
    return iv.lowClosed ? iv.low : iv.low + 1;
  }
  if (Number.isFinite(iv.high)) {
    return iv.highClosed ? iv.high : iv.high - 1;
  }
  return 0;
}

function parseNumericPredicateIntervals(atom: string): NumericInterval[] | null {
  const trimmed = atom.trim();
  const rangeMatch = RANGE_ATOM_RE.exec(trimmed);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[3]);
    const exclusive = rangeMatch[2] === "..<";
    const iv: NumericInterval = {
      low: min,
      lowClosed: true,
      high: max,
      highClosed: !exclusive,
    };
    return isIntervalNonEmpty(iv) ? [iv] : [];
  }
  const predMatch = NUM_PRED_ATOM_RE.exec(trimmed);
  if (predMatch) {
    const op = predMatch[1]!;
    const val = Number(predMatch[2]);
    switch (op) {
      case "<":
        return [{ low: -Infinity, lowClosed: false, high: val, highClosed: false }];
      case "<=":
        return [{ low: -Infinity, lowClosed: false, high: val, highClosed: true }];
      case ">":
        return [{ low: val, lowClosed: false, high: Infinity, highClosed: false }];
      case ">=":
        return [{ low: val, lowClosed: true, high: Infinity, highClosed: false }];
      case "!=":
        return [
          { low: -Infinity, lowClosed: false, high: val, highClosed: false },
          { low: val, lowClosed: false, high: Infinity, highClosed: false },
        ];
    }
  }
  return null;
}

function parseNumericAtomIntervals(atom: string): NumericInterval[] | null {
  const pred = parseNumericPredicateIntervals(atom);
  if (pred !== null) return pred;
  const trimmed = atom.trim();
  if (PLAIN_NUMBER_RE.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      return [{ low: num, lowClosed: true, high: num, highClosed: true }];
    }
  }
  return null;
}

function parseStringNeqAtom(atom: string): string | null {
  const trimmed = atom.trim();
  if (NUM_PRED_ATOM_RE.test(trimmed)) return null;
  const m = STR_NEQ_ATOM_RE.exec(trimmed);
  if (!m) return null;
  if (m[1] !== undefined) {
    try {
      return JSON.parse(`"${m[1]}"`) as string;
    } catch {
      return null;
    }
  }
  return m[2] ?? null;
}

function atomIsPredicateOrRange(atom: string): boolean {
  return (
    parseNumericPredicateIntervals(atom) !== null ||
    parseStringNeqAtom(atom) !== null
  );
}

function cellHasPredicateOrRange(atoms: readonly string[]): boolean {
  return atoms.some(atomIsPredicateOrRange);
}

/** Matches a single concrete input string against a decision table condition cell (discrete, wildcard, list, numeric predicate/range, or `!=`). */
export function matchesDecisionConditionCell(
  cell: DecisionConditionCell | undefined,
  selectedValue: string,
): boolean {
  const selected = selectedValue.trim();
  if (!selected) return true;
  const normalized = normalizeDecisionCell(cell);
  if (normalized === "*") return true;
  const numericInput = PLAIN_NUMBER_RE.test(selected) ? Number(selected) : NaN;
  for (const atom of normalized) {
    if (atom === "*") return true;
    const intervals = parseNumericPredicateIntervals(atom);
    if (intervals !== null) {
      if (Number.isFinite(numericInput) && intervals.some((iv) => intervalContains(iv, numericInput))) {
        return true;
      }
      if (atom === selected) return true;
      continue;
    }
    const neqTarget = parseStringNeqAtom(atom);
    if (neqTarget !== null) {
      if (selected !== neqTarget) return true;
      continue;
    }
    if (atom === selected) return true;
    if (
      Number.isFinite(numericInput) &&
      PLAIN_NUMBER_RE.test(atom) &&
      Number(atom) === numericInput
    ) {
      return true;
    }
  }
  return false;
}

function collectColumnAtoms(
  block: DecisionTableBlock,
  colIdx: number,
): { atoms: string[]; domainAtoms: string[] } {
  const label = block.conditions[colIdx]!;
  const domainAtoms = (block.condition_domains?.[label] ?? []).map((v) => v.trim());
  const atoms: string[] = [...domainAtoms];
  for (const rule of block.rules) {
    const cell = rule.values[colIdx];
    if (cell === undefined) continue;
    if (Array.isArray(cell)) {
      for (const item of cell) atoms.push(item.trim());
    } else if (cell.trim() !== "*") {
      atoms.push(cell.trim());
    }
  }
  return { atoms, domainAtoms };
}

function isNumericAtomsSet(atoms: readonly string[]): boolean {
  const nonEmpty = atoms.filter((a) => a.length > 0 && a !== "*");
  if (nonEmpty.length === 0) return false;
  let hasPredicateOrRange = false;
  for (const atom of nonEmpty) {
    if (parseNumericPredicateIntervals(atom) !== null) {
      hasPredicateOrRange = true;
      continue;
    }
    if (!PLAIN_NUMBER_RE.test(atom)) return false;
  }
  return hasPredicateOrRange;
}

function buildElementaryNumericWitnesses(
  atoms: readonly string[],
  domainAtoms: readonly string[],
): string[] {
  const boundaries = new Set<number>();
  const addBounds = (list: readonly string[]) => {
    for (const atom of list) {
      const ivs = parseNumericAtomIntervals(atom);
      if (!ivs) continue;
      for (const iv of ivs) {
        if (Number.isFinite(iv.low)) boundaries.add(iv.low);
        if (Number.isFinite(iv.high)) boundaries.add(iv.high);
      }
    }
  };
  addBounds(atoms);
  addBounds(domainAtoms);

  const sorted = [...boundaries].sort((a, b) => a - b);
  if (sorted.length === 0) return [];

  const domainIntervals: NumericInterval[] = [];
  for (const atom of domainAtoms) {
    const ivs = parseNumericAtomIntervals(atom);
    if (ivs) domainIntervals.push(...ivs);
  }
  const hasDomain = domainIntervals.length > 0;
  const inDomain = (x: number): boolean =>
    !hasDomain || domainIntervals.some((iv) => intervalContains(iv, x));

  const elementary: NumericInterval[] = [];
  elementary.push({
    low: -Infinity,
    lowClosed: false,
    high: sorted[0]!,
    highClosed: false,
  });
  for (let i = 0; i < sorted.length; i += 1) {
    const b = sorted[i]!;
    elementary.push({ low: b, lowClosed: true, high: b, highClosed: true });
    if (i + 1 < sorted.length) {
      elementary.push({
        low: b,
        lowClosed: false,
        high: sorted[i + 1]!,
        highClosed: false,
      });
    }
  }
  elementary.push({
    low: sorted[sorted.length - 1]!,
    lowClosed: false,
    high: Infinity,
    highClosed: false,
  });

  const seen = new Set<string>();
  const witnesses: string[] = [];
  for (const iv of elementary) {
    const w = pickIntervalWitness(iv);
    if (!inDomain(w)) continue;
    const str = String(w);
    if (seen.has(str)) continue;
    seen.add(str);
    witnesses.push(str);
  }
  return witnesses;
}

export function collectConditionChoices(
  block: DecisionTableBlock,
): DecisionConditionChoice[] {
  return block.conditions.map((label, index) => {
    const { atoms, domainAtoms } = collectColumnAtoms(block, index);
    if (isNumericAtomsSet(atoms)) {
      return {
        index,
        label,
        choices: buildElementaryNumericWitnesses(atoms, domainAtoms),
      };
    }

    const seen = new Set<string>();
    const choices: string[] = [];
    let sawNegated = false;
    const add = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || trimmed === "*") return;
      const neqTarget = parseStringNeqAtom(trimmed);
      if (neqTarget !== null) {
        sawNegated = true;
        if (!seen.has(neqTarget)) {
          seen.add(neqTarget);
          choices.push(neqTarget);
        }
        return;
      }
      if (seen.has(trimmed)) return;
      seen.add(trimmed);
      choices.push(trimmed);
    };
    const declared = block.condition_domains?.[label];
    if (declared) {
      for (const value of declared) add(value);
    }
    for (const rule of block.rules) {
      const cell = rule.values[index];
      if (cell === undefined) continue;
      if (Array.isArray(cell)) {
        for (const item of cell) add(item);
      } else {
        add(cell);
      }
    }
    if (sawNegated && !declared && choices.length === 1) {
      choices.push("__other__");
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
  ruleValues: readonly DecisionConditionCell[],
  selectedValues: readonly (string | null | undefined)[],
): boolean {
  for (let i = 0; i < ruleValues.length; i += 1) {
    const selected = selectedValues[i]?.trim();
    if (!selected) continue;
    const normalized = normalizeDecisionCell(ruleValues[i]);
    if (normalized === "*") continue;
    if (cellHasPredicateOrRange(normalized)) {
      if (!matchesDecisionConditionCell(ruleValues[i], selected)) return false;
      continue;
    }
    if (!normalized.includes(selected)) return false;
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

export type DecisionTableConflict = {
  rowA: number;
  rowB: number;
  targetId: string;
  policy: "unique" | "any";
  witness: string[];
  outcomesA: string[];
  outcomesB: string[];
};

function intersectPredicateCells(
  a: readonly string[],
  b: readonly string[],
  columnChoices?: readonly string[],
): string | null {
  // Try numeric interval intersection first if both sides parse as numeric atoms/intervals.
  const aIntervals: NumericInterval[] = [];
  const bIntervals: NumericInterval[] = [];
  let aAllNum = true;
  let bAllNum = true;
  for (const atom of a) {
    const ivs = parseNumericAtomIntervals(atom);
    if (!ivs) {
      aAllNum = false;
      break;
    }
    aIntervals.push(...ivs);
  }
  for (const atom of b) {
    const ivs = parseNumericAtomIntervals(atom);
    if (!ivs) {
      bAllNum = false;
      break;
    }
    bIntervals.push(...ivs);
  }
  if (aAllNum && bAllNum && aIntervals.length > 0 && bIntervals.length > 0) {
    for (const ivA of aIntervals) {
      for (const ivB of bIntervals) {
        const overlap = intersectTwoIntervals(ivA, ivB);
        if (overlap) return String(pickIntervalWitness(overlap));
      }
    }
    return null;
  }

  // Discrete + `!=` intersection.
  const candidates = new Set<string>(columnChoices ?? []);
  for (const atom of [...a, ...b]) {
    const neq = parseStringNeqAtom(atom);
    if (neq === null && atom !== "*") candidates.add(atom);
  }
  for (const candidate of candidates) {
    if (
      matchesDecisionConditionCell(a as string[], candidate) &&
      matchesDecisionConditionCell(b as string[], candidate)
    ) {
      return candidate;
    }
  }
  // Two negated predicates `!= "x"` and `!= "y"` always overlap on some other value if unconstrained.
  if (
    a.some((atom) => parseStringNeqAtom(atom) !== null) &&
    b.some((atom) => parseStringNeqAtom(atom) !== null) &&
    (!columnChoices || columnChoices.length === 0)
  ) {
    return "__other__";
  }
  return null;
}

function intersectRuleRows(
  valuesA: readonly DecisionConditionCell[],
  valuesB: readonly DecisionConditionCell[],
  columnChoices?: readonly (readonly string[])[],
): string[] | null {
  if (valuesA.length !== valuesB.length) return null;
  const witness: string[] = new Array(valuesA.length);
  for (let i = 0; i < valuesA.length; i += 1) {
    const a = normalizeDecisionCell(valuesA[i]);
    const b = normalizeDecisionCell(valuesB[i]);
    if (a === "*") {
      witness[i] = b === "*" ? "*" : (b[0] ?? "");
    } else if (b === "*") {
      witness[i] = a[0] ?? "";
    } else if (cellHasPredicateOrRange(a) || cellHasPredicateOrRange(b)) {
      const common = intersectPredicateCells(a, b, columnChoices?.[i]);
      if (common === null) return null;
      witness[i] = common;
    } else {
      const common = a.find((val) => b.includes(val));
      if (common === undefined) return null;
      witness[i] = common;
    }
  }
  return witness;
}

/**
 * Exhaustively checks every pair of rule rows in O(R^2 * C) for `unique` or
 * `any` hit-policy violations without combination explosion.
 */
export function detectDecisionTableConflicts(
  block: DecisionTableBlock,
): DecisionTableConflict[] {
  const policy = block.hit_policy ?? "first";
  if (policy !== "unique" && policy !== "any") return [];
  const choicesByCol = collectConditionChoices(block).map((c) => c.choices);
  const conflicts: DecisionTableConflict[] = [];
  for (let i = 0; i < block.rules.length; i += 1) {
    const ruleA = block.rules[i]!;
    for (let j = i + 1; j < block.rules.length; j += 1) {
      const ruleB = block.rules[j]!;
      const witness = intersectRuleRows(ruleA.values, ruleB.values, choicesByCol);
      if (!witness) continue;
      if (
        policy === "any" &&
        JSON.stringify(ruleA.outcomes) === JSON.stringify(ruleB.outcomes)
      ) {
        continue;
      }
      conflicts.push({
        rowA: i,
        rowB: j,
        targetId: `${i + 1}-${j + 1}`,
        policy,
        witness,
        outcomesA: [...ruleA.outcomes],
        outcomesB: [...ruleB.outcomes],
      });
    }
  }
  return conflicts;
}

// ============================================================================
// Intra-Spec Cross-Execution (acceptance_criteria -> decision_table)
// ============================================================================

export type AcceptanceDecisionCheckStatus =
  | "pass"
  | "uncovered"
  | "conflict"
  | "mismatch"
  | "skipped";

export type AcceptanceDecisionCheckResult = {
  blockId: string;
  blockTitle: string;
  scenarioTitle: string;
  caseId: string;
  targetSpecKey: string;
  targetBlockId: string;
  status: AcceptanceDecisionCheckStatus;
  selection?: string[];
  matchedIndices?: number[];
  actualOutcomes?: string[][];
  expected: string;
  message: string;
};

export type AcceptanceDecisionReport = {
  checkedCases: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  results: AcceptanceDecisionCheckResult[];
};

function stringifyCaseInputValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function outcomesMatchExpected(
  outcomes: readonly (readonly string[])[],
  expected: string,
): boolean {
  const normExpected = expected.trim();
  if (!normExpected) return false;
  for (const row of outcomes) {
    const cells = row.map((cell) => cell.trim()).filter((cell) => cell.length > 0);
    if (cells.length === 0) continue;
    if (
      normExpected === cells.join(" / ") ||
      normExpected === cells.join(", ") ||
      normExpected === cells.join(" | ")
    ) {
      return true;
    }
  }
  return false;
}

function toDocLookup(
  doc: Pick<SpecDocument, "spec_key" | "blocks">,
  relatedDocs?:
    | ReadonlyMap<string, Pick<SpecDocument, "spec_key" | "blocks">>
    | readonly Pick<SpecDocument, "spec_key" | "blocks">[],
): Map<string, Pick<SpecDocument, "spec_key" | "blocks">> {
  const map = new Map<string, Pick<SpecDocument, "spec_key" | "blocks">>();
  if (relatedDocs instanceof Map) {
    for (const [k, v] of relatedDocs.entries()) map.set(k, v);
  } else if (Array.isArray(relatedDocs)) {
    for (const item of relatedDocs) map.set(item.spec_key, item);
  }
  map.set(doc.spec_key, doc);
  return map;
}

/**
 * Cross-executes `acceptance_criteria` cases against referenced `decision_table`
 * blocks (same-page by default, or across pages when `relatedDocs` is passed).
 */
export function verifyAcceptanceAgainstDecisionTables(
  doc: Pick<SpecDocument, "spec_key" | "blocks">,
  relatedDocs?:
    | ReadonlyMap<string, Pick<SpecDocument, "spec_key" | "blocks">>
    | readonly Pick<SpecDocument, "spec_key" | "blocks">[],
): AcceptanceDecisionReport {
  const docs = toDocLookup(doc, relatedDocs);
  const results: AcceptanceDecisionCheckResult[] = [];
  let checkedCases = 0;
  let passedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (const block of doc.blocks) {
    if (block.type !== "acceptance_criteria") continue;
    for (const scenario of block.scenarios) {
      for (const testCase of scenario.cases ?? []) {
        const candidateRefs = [
          testCase.requirement_ref,
          scenario.ref,
        ].filter((href): href is string => Boolean(href));
        let targetSpecKey: string | null = null;
        let targetBlock: DecisionTableBlock | null = null;
        for (const refHref of candidateRefs) {
          const parsed = parseSpecReference(refHref);
          if (!parsed?.anchor || parsed.anchor.includes(".")) continue;
          const targetDoc = docs.get(parsed.key);
          if (!targetDoc) continue;
          const candidate = targetDoc.blocks.find(
            (b) => b.id === parsed.anchor,
          );
          if (candidate?.type === "decision_table") {
            targetSpecKey = parsed.key;
            targetBlock = candidate;
            break;
          }
        }
        if (!targetSpecKey || !targetBlock) continue;

        const inputByName = new Map<string, string>();
        for (const item of testCase.inputs) {
          const str = stringifyCaseInputValue(item.value);
          if (str !== null) inputByName.set(item.name.trim(), str);
        }

        const selection: string[] = [];
        let missingColumn = false;
        for (const cond of targetBlock.conditions) {
          const value = inputByName.get(cond.trim());
          if (value === undefined || value.trim() === "") {
            missingColumn = true;
            break;
          }
          selection.push(value);
        }

        if (missingColumn) {
          skippedCount += 1;
          results.push({
            blockId: block.id,
            blockTitle: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            targetSpecKey,
            targetBlockId: targetBlock.id,
            status: "skipped",
            expected: testCase.expected,
            message: `ケース #${testCase.id} は判定表 (#${targetBlock.id}) の全条件列を備えていないため評価を省略しました。`,
          });
          continue;
        }

        checkedCases += 1;
        const evaluation = evaluateDecisionTable(targetBlock, selection);
        if (evaluation.uncovered) {
          failedCount += 1;
          results.push({
            blockId: block.id,
            blockTitle: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            targetSpecKey,
            targetBlockId: targetBlock.id,
            status: "uncovered",
            selection,
            matchedIndices: [],
            actualOutcomes: [],
            expected: testCase.expected,
            message: `受け入れケース「${testCase.id}」の入力（${selection.join(" / ")}）は参照先判定表「${targetBlock.title}」(#${targetBlock.id}) のどのルールにも一致しません。`,
          });
          continue;
        }

        const hasPolicyConflict =
          (evaluation.hitPolicy === "unique" &&
            evaluation.matchedIndices.length > 1) ||
          (evaluation.hitPolicy === "any" && evaluation.warnings.length > 0);
        if (hasPolicyConflict) {
          failedCount += 1;
          results.push({
            blockId: block.id,
            blockTitle: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            targetSpecKey,
            targetBlockId: targetBlock.id,
            status: "conflict",
            selection,
            matchedIndices: evaluation.matchedIndices,
            actualOutcomes: evaluation.outcomes,
            expected: testCase.expected,
            message: `受け入れケース「${testCase.id}」の入力（${selection.join(" / ")}）が参照先判定表「${targetBlock.title}」(#${targetBlock.id}) で ${evaluation.hitPolicy} 違反を引き起こしました。`,
          });
          continue;
        }

        if (outcomesMatchExpected(evaluation.outcomes, testCase.expected)) {
          passedCount += 1;
          results.push({
            blockId: block.id,
            blockTitle: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            targetSpecKey,
            targetBlockId: targetBlock.id,
            status: "pass",
            selection,
            matchedIndices: evaluation.matchedIndices,
            actualOutcomes: evaluation.outcomes,
            expected: testCase.expected,
            message: `受け入れケース「${testCase.id}」は参照先判定表 (#${targetBlock.id}) の結果と一致しました。`,
          });
        } else {
          failedCount += 1;
          const actualSummary = evaluation.outcomes
            .map((row) => row.join(" / "))
            .join(" ; ");
          results.push({
            blockId: block.id,
            blockTitle: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            targetSpecKey,
            targetBlockId: targetBlock.id,
            status: "mismatch",
            selection,
            matchedIndices: evaluation.matchedIndices,
            actualOutcomes: evaluation.outcomes,
            expected: testCase.expected,
            message: `受け入れケース「${testCase.id}」の期待値「${testCase.expected}」が参照先判定表「${targetBlock.title}」(#${targetBlock.id}) の結果「${actualSummary}」と一致しません。`,
          });
        }
      }
    }
  }

  return {
    checkedCases,
    passedCount,
    failedCount,
    skippedCount,
    results,
  };
}

// ============================================================================
// Behavioral Diff (Decision Tables, State Machines, Permission Matrices)
// ============================================================================

export type DecisionTableBehaviorDiffOptions = {
  maxCombinations?: number;
};

export type DecisionTableBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  conditionLabels: string[];
  outcomeLabels: string[];
  comparable: boolean;
  reason?: "condition_count_changed" | "no_concrete_choices" | "combination_limit_exceeded";
  totalCombinations: number;
  changedOutcomes: {
    inputs: string[];
    beforeOutcomes: string[][];
    afterOutcomes: string[][];
  }[];
  newlyCovered: {
    inputs: string[];
    afterOutcomes: string[][];
  }[];
  newlyUncovered: {
    inputs: string[];
    beforeOutcomes: string[][];
  }[];
  addedConflicts: DecisionTableConflict[];
  removedConflicts: DecisionTableConflict[];
};

const DEFAULT_MAX_BEHAVIOR_DIFF_COMBINATIONS = 256;

export function diffDecisionTableBehavior(
  before: DecisionTableBlock,
  after: DecisionTableBlock,
  options: DecisionTableBehaviorDiffOptions = {},
): DecisionTableBehaviorDiff {
  const conditionLabels = [...after.conditions];
  const outcomeLabels = [...(after.outcome_columns ?? ["結果"])];
  const beforeConflicts = detectDecisionTableConflicts(before);
  const afterConflicts = detectDecisionTableConflicts(after);
  const conflictSig = (c: DecisionTableConflict) =>
    `${c.policy}:${JSON.stringify(c.witness)}:${JSON.stringify(c.outcomesA)}:${JSON.stringify(c.outcomesB)}`;
  const beforeConflictSigs = new Set(beforeConflicts.map(conflictSig));
  const afterConflictSigs = new Set(afterConflicts.map(conflictSig));
  const addedConflicts = afterConflicts.filter(
    (c) => !beforeConflictSigs.has(conflictSig(c)),
  );
  const removedConflicts = beforeConflicts.filter(
    (c) => !afterConflictSigs.has(conflictSig(c)),
  );

  if (before.conditions.length !== after.conditions.length) {
    return {
      blockId: after.id,
      blockTitle: after.title,
      conditionLabels,
      outcomeLabels,
      comparable: false,
      reason: "condition_count_changed",
      totalCombinations: 0,
      changedOutcomes: [],
      newlyCovered: [],
      newlyUncovered: [],
      addedConflicts,
      removedConflicts,
    };
  }

  const beforeChoices = collectConditionChoices(before);
  const afterChoices = collectConditionChoices(after);
  const unionChoices: string[][] = beforeChoices.map((col, idx) => {
    const beforeCol = collectColumnAtoms(before, idx);
    const afterCol = collectColumnAtoms(after, idx);
    const combinedAtoms = [...beforeCol.atoms, ...afterCol.atoms];
    if (isNumericAtomsSet(combinedAtoms)) {
      const combinedDomains =
        beforeCol.domainAtoms.length > 0 && afterCol.domainAtoms.length > 0
          ? [...beforeCol.domainAtoms, ...afterCol.domainAtoms]
          : [];
      return buildElementaryNumericWitnesses(combinedAtoms, combinedDomains);
    }
    const seen = new Set<string>();
    const merged: string[] = [];
    for (const value of [...col.choices, ...(afterChoices[idx]?.choices ?? [])]) {
      if (seen.has(value)) continue;
      seen.add(value);
      merged.push(value);
    }
    return merged;
  });

  if (unionChoices.some((choices) => choices.length === 0)) {
    return {
      blockId: after.id,
      blockTitle: after.title,
      conditionLabels,
      outcomeLabels,
      comparable: false,
      reason: "no_concrete_choices",
      totalCombinations: 0,
      changedOutcomes: [],
      newlyCovered: [],
      newlyUncovered: [],
      addedConflicts,
      removedConflicts,
    };
  }

  const limit = Math.max(
    1,
    Math.floor(options.maxCombinations ?? DEFAULT_MAX_BEHAVIOR_DIFF_COMBINATIONS),
  );
  let total = 1;
  for (const choices of unionChoices) {
    total *= choices.length;
    if (total > limit) {
      return {
        blockId: after.id,
        blockTitle: after.title,
        conditionLabels,
        outcomeLabels,
        comparable: false,
        reason: "combination_limit_exceeded",
        totalCombinations: total,
        changedOutcomes: [],
        newlyCovered: [],
        newlyUncovered: [],
        addedConflicts,
        removedConflicts,
      };
    }
  }

  const changedOutcomes: DecisionTableBehaviorDiff["changedOutcomes"] = [];
  const newlyCovered: DecisionTableBehaviorDiff["newlyCovered"] = [];
  const newlyUncovered: DecisionTableBehaviorDiff["newlyUncovered"] = [];
  const current: string[] = new Array(unionChoices.length);

  const walk = (depth: number) => {
    if (depth === unionChoices.length) {
      const prev = evaluateDecisionTable(before, current);
      const next = evaluateDecisionTable(after, current);
      if (prev.uncovered && !next.uncovered) {
        newlyCovered.push({ inputs: [...current], afterOutcomes: next.outcomes });
      } else if (!prev.uncovered && next.uncovered) {
        newlyUncovered.push({
          inputs: [...current],
          beforeOutcomes: prev.outcomes,
        });
      } else if (
        !prev.uncovered &&
        !next.uncovered &&
        JSON.stringify(prev.outcomes) !== JSON.stringify(next.outcomes)
      ) {
        changedOutcomes.push({
          inputs: [...current],
          beforeOutcomes: prev.outcomes,
          afterOutcomes: next.outcomes,
        });
      }
      return;
    }
    for (const choice of unionChoices[depth]!) {
      current[depth] = choice;
      walk(depth + 1);
    }
  };
  walk(0);

  return {
    blockId: after.id,
    blockTitle: after.title,
    conditionLabels,
    outcomeLabels,
    comparable: true,
    totalCombinations: total,
    changedOutcomes,
    newlyCovered,
    newlyUncovered,
    addedConflicts,
    removedConflicts,
  };
}

export type StateMachineBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  truncated: boolean;
  addedReachableStates: Record<string, string[]>;
  removedReachableStates: Record<string, string[]>;
  addedTransitions: StateMachineTransitionKey[];
  removedTransitions: StateMachineTransitionKey[];
  newlyUnreachableTransitions: StateMachineTransitionKey[];
  resolvedUnreachableTransitions: StateMachineTransitionKey[];
  newlyDeadlocked: Record<string, string | null>[];
  resolvedDeadlocks: Record<string, string | null>[];
  newlyViolatedInvariants: StateMachineInvariantViolation[];
  resolvedInvariantViolations: StateMachineInvariantViolation[];
};

function canonicalSnapshotKey(snapshot: Record<string, string | null>): string {
  const keys = Object.keys(snapshot).sort();
  return JSON.stringify(keys.map((k) => [k, snapshot[k] ?? null]));
}

export function diffStateMachineBehavior(
  before: StateTransitionsBlock,
  after: StateTransitionsBlock,
  options: StateMachineAnalysisOptions = {},
): StateMachineBehaviorDiff {
  const prev = analyzeStateMachine(before, options);
  const next = analyzeStateMachine(after, options);

  const allAxisIds = [
    ...new Set([
      ...Object.keys(prev.reachableByAxis),
      ...Object.keys(next.reachableByAxis),
    ]),
  ];
  const addedReachableStates: Record<string, string[]> = {};
  const removedReachableStates: Record<string, string[]> = {};
  for (const axisId of allAxisIds) {
    const prevSet = new Set(prev.reachableByAxis[axisId] ?? []);
    const nextSet = new Set(next.reachableByAxis[axisId] ?? []);
    const added = (next.reachableByAxis[axisId] ?? []).filter(
      (s) => !prevSet.has(s),
    );
    const removed = (prev.reachableByAxis[axisId] ?? []).filter(
      (s) => !nextSet.has(s),
    );
    if (added.length > 0) addedReachableStates[axisId] = added;
    if (removed.length > 0) removedReachableStates[axisId] = removed;
  }

  const prevReachableKeys = new Set(prev.reachableTransitions.map((t) => t.key));
  const nextReachableKeys = new Set(next.reachableTransitions.map((t) => t.key));
  const addedTransitions = next.reachableTransitions.filter(
    (t) => !prevReachableKeys.has(t.key),
  );
  const removedTransitions = prev.reachableTransitions.filter(
    (t) => !nextReachableKeys.has(t.key),
  );

  const prevUnreachKeys = new Set(
    prev.unreachableTransitions.map((t) => t.key),
  );
  const nextUnreachKeys = new Set(
    next.unreachableTransitions.map((t) => t.key),
  );
  const newlyUnreachableTransitions = next.unreachableTransitions.filter(
    (t) => !prevUnreachKeys.has(t.key),
  );
  const resolvedUnreachableTransitions = prev.unreachableTransitions.filter(
    (t) => !nextUnreachKeys.has(t.key),
  );

  const prevDeadlocks = new Set(
    prev.deadlockSnapshots.map(canonicalSnapshotKey),
  );
  const nextDeadlocks = new Set(
    next.deadlockSnapshots.map(canonicalSnapshotKey),
  );
  const newlyDeadlocked = next.deadlockSnapshots.filter(
    (s) => !prevDeadlocks.has(canonicalSnapshotKey(s)),
  );
  const resolvedDeadlocks = prev.deadlockSnapshots.filter(
    (s) => !nextDeadlocks.has(canonicalSnapshotKey(s)),
  );

  const prevViolatedIds = new Set(
    prev.invariantViolations.map((v) => v.invariantId),
  );
  const nextViolatedIds = new Set(
    next.invariantViolations.map((v) => v.invariantId),
  );
  const newlyViolatedInvariants = next.invariantViolations.filter(
    (v) => !prevViolatedIds.has(v.invariantId),
  );
  const resolvedInvariantViolations = prev.invariantViolations.filter(
    (v) => !nextViolatedIds.has(v.invariantId),
  );

  return {
    blockId: after.id,
    blockTitle: after.title,
    truncated: prev.truncated || next.truncated,
    addedReachableStates,
    removedReachableStates,
    addedTransitions,
    removedTransitions,
    newlyUnreachableTransitions,
    resolvedUnreachableTransitions,
    newlyDeadlocked,
    resolvedDeadlocks,
    newlyViolatedInvariants,
    resolvedInvariantViolations,
  };
}

type PermissionMatrixBlock = BlockOf<"permission_matrix">;

export type PermissionMatrixBehaviorChange = {
  action: string;
  resource?: string;
  roleId: string;
  kind: "added" | "removed" | "changed";
  beforeLevel?: string;
  afterLevel?: string;
};

export type PermissionMatrixBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  changes: PermissionMatrixBehaviorChange[];
};

export function diffPermissionMatrixBehavior(
  before: PermissionMatrixBlock,
  after: PermissionMatrixBlock,
): PermissionMatrixBehaviorDiff {
  const beforeMap = new Map<
    string,
    { action: string; resource?: string; roleId: string; level: string }
  >();
  for (const act of before.actions) {
    for (const [roleId, level] of Object.entries(act.permissions)) {
      const key = `${act.action}\0${act.resource ?? ""}\0${roleId}`;
      beforeMap.set(key, {
        action: act.action,
        resource: act.resource,
        roleId,
        level,
      });
    }
  }

  const afterMap = new Map<
    string,
    { action: string; resource?: string; roleId: string; level: string }
  >();
  for (const act of after.actions) {
    for (const [roleId, level] of Object.entries(act.permissions)) {
      const key = `${act.action}\0${act.resource ?? ""}\0${roleId}`;
      afterMap.set(key, {
        action: act.action,
        resource: act.resource,
        roleId,
        level,
      });
    }
  }

  const changes: PermissionMatrixBehaviorChange[] = [];
  for (const [key, prev] of beforeMap.entries()) {
    const next = afterMap.get(key);
    if (!next) {
      changes.push({
        action: prev.action,
        ...(prev.resource ? { resource: prev.resource } : {}),
        roleId: prev.roleId,
        kind: "removed",
        beforeLevel: prev.level,
      });
    } else if (prev.level !== next.level) {
      changes.push({
        action: next.action,
        ...(next.resource ? { resource: next.resource } : {}),
        roleId: next.roleId,
        kind: "changed",
        beforeLevel: prev.level,
        afterLevel: next.level,
      });
    }
  }
  for (const [key, next] of afterMap.entries()) {
    if (!beforeMap.has(key)) {
      changes.push({
        action: next.action,
        ...(next.resource ? { resource: next.resource } : {}),
        roleId: next.roleId,
        kind: "added",
        afterLevel: next.level,
      });
    }
  }

  return {
    blockId: after.id,
    blockTitle: after.title,
    changes,
  };
}

export type SpecBehaviorDiff = {
  specKey: string;
  decisionTables: DecisionTableBehaviorDiff[];
  stateMachines: StateMachineBehaviorDiff[];
  permissionMatrices: PermissionMatrixBehaviorDiff[];
};

export function diffSpecBehavior(
  beforeDoc: Pick<SpecDocument, "spec_key" | "blocks">,
  afterDoc: Pick<SpecDocument, "spec_key" | "blocks">,
  options: {
    decisionTable?: DecisionTableBehaviorDiffOptions;
    stateMachine?: StateMachineAnalysisOptions;
  } = {},
): SpecBehaviorDiff {
  const beforeById = new Map(beforeDoc.blocks.map((b) => [b.id, b]));
  const decisionTables: DecisionTableBehaviorDiff[] = [];
  const stateMachines: StateMachineBehaviorDiff[] = [];
  const permissionMatrices: PermissionMatrixBehaviorDiff[] = [];

  for (const afterBlock of afterDoc.blocks) {
    const beforeBlock = beforeById.get(afterBlock.id);
    if (!beforeBlock || beforeBlock.type !== afterBlock.type) continue;
    if (
      beforeBlock.type === "decision_table" &&
      afterBlock.type === "decision_table"
    ) {
      const diff = diffDecisionTableBehavior(
        beforeBlock,
        afterBlock,
        options.decisionTable,
      );
      if (
        !diff.comparable ||
        diff.changedOutcomes.length > 0 ||
        diff.newlyCovered.length > 0 ||
        diff.newlyUncovered.length > 0 ||
        diff.addedConflicts.length > 0 ||
        diff.removedConflicts.length > 0
      ) {
        decisionTables.push(diff);
      }
    } else if (
      beforeBlock.type === "state_transitions" &&
      afterBlock.type === "state_transitions"
    ) {
      const diff = diffStateMachineBehavior(
        beforeBlock,
        afterBlock,
        options.stateMachine,
      );
      if (
        Object.keys(diff.addedReachableStates).length > 0 ||
        Object.keys(diff.removedReachableStates).length > 0 ||
        diff.addedTransitions.length > 0 ||
        diff.removedTransitions.length > 0 ||
        diff.newlyUnreachableTransitions.length > 0 ||
        diff.resolvedUnreachableTransitions.length > 0 ||
        diff.newlyDeadlocked.length > 0 ||
        diff.resolvedDeadlocks.length > 0 ||
        diff.newlyViolatedInvariants.length > 0 ||
        diff.resolvedInvariantViolations.length > 0
      ) {
        stateMachines.push(diff);
      }
    } else if (
      beforeBlock.type === "permission_matrix" &&
      afterBlock.type === "permission_matrix"
    ) {
      const diff = diffPermissionMatrixBehavior(beforeBlock, afterBlock);
      if (diff.changes.length > 0) {
        permissionMatrices.push(diff);
      }
    }
  }

  return {
    specKey: afterDoc.spec_key,
    decisionTables,
    stateMachines,
    permissionMatrices,
  };
}

// ============================================================================
// Test Oracle Extraction (Spec -> Executable Test Fixtures)
// ============================================================================

export type DecisionTableOracle = {
  blockId: string;
  title: string;
  hitPolicy: NonNullable<DecisionTableBlock["hit_policy"]>;
  conditions: string[];
  conditionDomains?: Record<string, string[]>;
  outcomeColumns?: string[];
  rules: {
    index: number;
    values: DecisionConditionCell[];
    outcomes: string[];
    reason?: string;
  }[];
  conflicts: DecisionTableConflict[];
  gaps: DecisionTableGapSummary;
};

export type StateMachineNegativeCase = {
  snapshot: StateMachineSnapshot;
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  blockedReasons: string[];
};

export type StateMachineOracle = {
  blockId: string;
  title: string;
  mode: StateTransitionsBlock["mode"];
  initialSnapshot: StateMachineSnapshot;
  coveringTraces: {
    target: string;
    trace: StateMachineTraceStep[];
  }[];
  negativeCases: StateMachineNegativeCase[];
  unreachableTransitions: StateMachineTransitionKey[];
};

export type AcceptanceCaseOracle = {
  blockId: string;
  title: string;
  scenarioTitle: string;
  caseId: string;
  inputs: Record<string, unknown>;
  expected: string;
  ref?: string;
  requirementRef?: string;
};

export type PermissionCheckOracle = {
  blockId: string;
  title: string;
  roleId: string;
  roleTitle: string;
  action: string;
  resource?: string;
  expectedLevel: string;
  condition?: string;
};

export type SpecTestOracle = {
  specKey: string;
  title: string;
  decisionTables: DecisionTableOracle[];
  stateMachines: StateMachineOracle[];
  acceptanceCases: AcceptanceCaseOracle[];
  permissionChecks: PermissionCheckOracle[];
};

/**
 * Extracts deterministic test-oracle fixtures from a validated `SpecDocument`
 * so implementation test suites can execute against the specification directly.
 */
export function extractSpecTestOracle(
  doc: Pick<SpecDocument, "spec_key" | "title" | "blocks">,
  options: { stateMachine?: StateMachineAnalysisOptions } = {},
): SpecTestOracle {
  const decisionTables: DecisionTableOracle[] = [];
  const stateMachines: StateMachineOracle[] = [];
  const acceptanceCases: AcceptanceCaseOracle[] = [];
  const permissionChecks: PermissionCheckOracle[] = [];

  for (const block of doc.blocks) {
    if (block.type === "decision_table") {
      decisionTables.push({
        blockId: block.id,
        title: block.title,
        hitPolicy: block.hit_policy ?? "first",
        conditions: [...block.conditions],
        ...(block.condition_domains
          ? {
              conditionDomains: Object.fromEntries(
                Object.entries(block.condition_domains).map(([k, vals]) => [
                  k,
                  [...vals],
                ]),
              ),
            }
          : {}),
        ...(block.outcome_columns
          ? { outcomeColumns: [...block.outcome_columns] }
          : {}),
        rules: block.rules.map((rule, index) => ({
          index,
          values: rule.values.map((cell) =>
            Array.isArray(cell) ? [...cell] : cell,
          ),
          outcomes: [...rule.outcomes],
          ...(rule.reason ? { reason: rule.reason } : {}),
        })),
        conflicts: detectDecisionTableConflicts(block),
        gaps: detectDecisionTableGaps(block),
      });
    } else if (block.type === "state_transitions") {
      const { analysis, initialSnapshot, negativeCases } = exploreStateMachine(
        block,
        options.stateMachine,
        true,
      );
      const coveringTraces = Object.entries(analysis.coveringTraces).map(
        ([target, trace]) => ({ target, trace }),
      );
      stateMachines.push({
        blockId: block.id,
        title: block.title,
        mode: block.mode,
        initialSnapshot,
        coveringTraces,
        negativeCases,
        unreachableTransitions: analysis.unreachableTransitions,
      });
    } else if (block.type === "acceptance_criteria") {
      for (const scenario of block.scenarios) {
        for (const testCase of scenario.cases ?? []) {
          const inputs: Record<string, unknown> = {};
          for (const input of testCase.inputs) {
            inputs[input.name] = input.value;
          }
          acceptanceCases.push({
            blockId: block.id,
            title: block.title,
            scenarioTitle: scenario.title,
            caseId: testCase.id,
            inputs,
            expected: testCase.expected,
            ...(scenario.ref ? { ref: scenario.ref } : {}),
            ...(testCase.requirement_ref
              ? { requirementRef: testCase.requirement_ref }
              : {}),
          });
        }
      }
    } else if (block.type === "permission_matrix") {
      const roleTitleById = new Map(block.roles.map((r) => [r.id, r.title]));
      for (const act of block.actions) {
        for (const [roleId, level] of Object.entries(act.permissions)) {
          permissionChecks.push({
            blockId: block.id,
            title: block.title,
            roleId,
            roleTitle: roleTitleById.get(roleId) ?? roleId,
            action: act.action,
            ...(act.resource ? { resource: act.resource } : {}),
            expectedLevel: level,
            ...(act.condition ? { condition: act.condition } : {}),
          });
        }
      }
    }
  }

  return {
    specKey: doc.spec_key,
    title: doc.title,
    decisionTables,
    stateMachines,
    acceptanceCases,
    permissionChecks,
  };
}
