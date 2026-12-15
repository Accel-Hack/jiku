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
          ref: c.ref,
        })),
        transitions: block.transitions.map((t) => ({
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

function requiresSatisfied(
  requires: TransitionRequires | undefined,
  currentByAxis: Readonly<Record<string, string | null>>,
  fixedFlags: Readonly<Record<string, boolean>> | undefined,
): boolean {
  if (!requires) return true;
  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {
    const actual = currentByAxis[axisId] ?? null;
    if (!actual || !expectedStates.includes(actual)) return false;
  }
  if (fixedFlags !== undefined) {
    for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
      if (Boolean(fixedFlags[flagId]) !== expected) return false;
    }
  }
  return true;
}

function matchesForbiddenInvariant(
  invariant: StateMachineInvariant,
  currentByAxis: Readonly<Record<string, string | null>>,
  fixedFlags: Readonly<Record<string, boolean>> | undefined,
): boolean {
  const axisEntries = Object.entries(invariant.forbid.axes ?? {});
  const flagEntries = Object.entries(invariant.forbid.flags ?? {});
  if (axisEntries.length === 0 && flagEntries.length === 0) return false;
  for (const [axisId, forbiddenValues] of axisEntries) {
    const actual = currentByAxis[axisId] ?? null;
    if (!forbiddenValues.includes(actual)) return false;
  }
  if (flagEntries.length > 0) {
    if (!fixedFlags) return false;
    for (const [flagId, expected] of flagEntries) {
      if (Boolean(fixedFlags[flagId]) !== expected) return false;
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
  for (const axis of model.axes) {
    for (const edge of axis.creations) {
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

  const visited = new Set<string>([
    encodeCompositeAxes(model.axes, initialAxes),
  ]);
  const queue: {
    axes: Record<string, string | null>;
    trace: StateMachineTraceStep[];
  }[] = [{ axes: initialAxes, trace: [] }];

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
    for (const axis of model.axes) {
      const value = current.axes[axis.id];
      if (value !== null && value !== undefined) {
        reachableSets.get(axis.id)?.add(value);
      }
    }

    for (const inv of invariants) {
      if (violatedInvariantIds.has(inv.id)) continue;
      if (matchesForbiddenInvariant(inv, current.axes, fixedFlags)) {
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
            flags: { ...baseFlags },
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
        if (!requiresSatisfied(edge.requires, current.axes, fixedFlags)) {
          continue;
        }
        exitCount += 1;
        const step: StateMachineTraceStep = {
          axisId: axis.id,
          kind,
          from: edge.from,
          to: edge.to,
          event: edge.event,
        };
        if (!firedKeys.has(tKey)) {
          firedKeys.add(tKey);
          coveringTraces[tKey] = [...current.trace, step];
        }
        const nextAxes: Record<string, string | null> = {
          ...current.axes,
          [axis.id]: edge.to,
        };
        const encoded = encodeCompositeAxes(model.axes, nextAxes);
        if (!visited.has(encoded)) {
          if (visited.size >= maxStates) {
            truncated = true;
          } else {
            visited.add(encoded);
            queue.push({ axes: nextAxes, trace: [...current.trace, step] });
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

  // When fixedFlags is omitted, invariants that constrain flags (forbid.flags)
  // were previously skipped entirely. Check each still-unviolated flag-scoped
  // invariant under its forbidden flag assignment (leaving unspecified flags
  // unconstrained) so lint catches reachable flag-dependent violations unless
  // every path is guarded by a contradicting requires.flags constraint.
  if (fixedFlags === undefined) {
    for (const inv of invariants) {
      if (violatedInvariantIds.has(inv.id)) continue;
      const invFlags = inv.forbid.flags;
      if (!invFlags || Object.keys(invFlags).length === 0) continue;

      const flagRequiresOk = (
        requires: TransitionRequires | undefined,
        axesSnapshot: Readonly<Record<string, string | null>>,
      ): boolean => {
        if (!requires) return true;
        for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {
          const actual = axesSnapshot[axisId] ?? null;
          if (!actual || !expectedStates.includes(actual)) return false;
        }
        for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
          if (Object.hasOwn(invFlags, flagId) && invFlags[flagId] !== expected) {
            return false;
          }
        }
        return true;
      };

      const subVisited = new Set<string>([
        encodeCompositeAxes(model.axes, initialAxes),
      ]);
      const subQueue: {
        axes: Record<string, string | null>;
        trace: StateMachineTraceStep[];
      }[] = [{ axes: initialAxes, trace: [] }];

      for (let subHead = 0; subHead < subQueue.length; subHead += 1) {
        const cur = subQueue[subHead]!;
        if (matchesForbiddenInvariant(inv, cur.axes, invFlags)) {
          violatedInvariantIds.add(inv.id);
          invariantViolations.push({
            invariantId: inv.id,
            ...(inv.description ? { description: inv.description } : {}),
            snapshot: { ...cur.axes },
            trace: [...cur.trace],
          });
          break;
        }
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
            if (!flagRequiresOk(edge.requires, cur.axes)) continue;
            const nextAxes: Record<string, string | null> = {
              ...cur.axes,
              [axis.id]: edge.to,
            };
            const encoded = encodeCompositeAxes(model.axes, nextAxes);
            if (!subVisited.has(encoded) && subVisited.size < maxStates) {
              subVisited.add(encoded);
              subQueue.push({
                axes: nextAxes,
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

export function collectConditionChoices(
  block: DecisionTableBlock,
): DecisionConditionChoice[] {
  return block.conditions.map((label, index) => {
    const seen = new Set<string>();
    const choices: string[] = [];
    const add = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || trimmed === "*" || seen.has(trimmed)) return;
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

function intersectRuleRows(
  valuesA: readonly DecisionConditionCell[],
  valuesB: readonly DecisionConditionCell[],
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
  const conflicts: DecisionTableConflict[] = [];
  for (let i = 0; i < block.rules.length; i += 1) {
    const ruleA = block.rules[i]!;
    for (let j = i + 1; j < block.rules.length; j += 1) {
      const ruleB = block.rules[j]!;
      const witness = intersectRuleRows(ruleA.values, ruleB.values);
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
