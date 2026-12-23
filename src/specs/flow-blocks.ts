import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  id,
  jsonValue,
  noReservedRecordKeys,
  nonemptyStrings,
  reservedObjectKeys,
  text,
  unique,
} from "./block-fields";

export const acceptanceCriteria = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("acceptance_criteria"),
    scenarios: v.pipe(
      v.array(
        v.strictObject({
          title: text,
          cases: v.optional(
            entries(
              v.strictObject({
                id,
                inputs: v.pipe(
                  entries(
                    v.strictObject({
                      name: text,
                      value: jsonValue,
                    }),
                  ),
                  v.check(
                    (fields) => unique(fields.map((f) => f.name)),
                    "テスト入力名が重複しています。",
                  ),
                ),
                expected: text,
                requirement_ref: v.optional(extendedRef),
              }),
            ),
          ),
          given: text,
          when: text,
          // biome-ignore lint/suspicious/noThenProperty: Given/When/Then uses a string-valued spec field.
          then: text,
          ref: v.optional(extendedRef),
        }),
      ),
      v.minLength(1),
      v.check(
        (scenarios) => distinctIds(scenarios.flatMap((scenario) => scenario.cases ?? [])),
        "同じ受け入れ条件ブロック内でケース ID が重複しています。",
      ),
      v.description(
        "Given / When / Then 形式の受け入れシナリオとテストケース表一覧。",
      ),
    ),
  }),
  v.description(
    "受け入れ条件（BDD Given/When/Then シナリオと具体テストケース表）。",
  ),
);

function allStatesReachableFromStarts(
  initial: string | undefined,
  creations: readonly { to: string }[] | undefined,
  edges: readonly { from: string; to: string }[],
): boolean {
  const starts = new Set<string>([
    ...(initial ? [initial] : []),
    ...(creations ?? []).map((edge) => edge.to),
  ]);
  if (starts.size === 0) return true;
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    const next = adj.get(edge.from) ?? [];
    next.push(edge.to);
    adj.set(edge.from, next);
  }
  const visited = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return edges.every((edge) => visited.has(edge.from) && visited.has(edge.to));
}

const maxStateAxes = 8;
const maxStateFlags = 50;
const maxStateInvariants = 50;

const safeStateId = v.pipe(
  id,
  v.check(
    (value) => !reservedObjectKeys.has(value),
    "予約キー（__proto__・prototype・constructor）は ID として使用できません。",
  ),
);

const uniqueRequireStates = v.pipe(
  nonemptyStrings,
  v.check(unique, "前提条件の状態名が重複しています。"),
);

const flagRecord = v.intersect([
  v.pipe(v.record(safeStateId, v.boolean()), v.minEntries(1)),
  noReservedRecordKeys,
]);

const singleTransitionRequires = v.strictObject({
  flags: flagRecord,
});

const multiTransitionRequires = v.pipe(
  v.strictObject({
    axes: v.optional(
      v.intersect([
        v.pipe(v.record(safeStateId, uniqueRequireStates), v.minEntries(1)),
        noReservedRecordKeys,
      ]),
    ),
    flags: v.optional(flagRecord),
  }),
  v.check(
    (req) => req.axes !== undefined || req.flags !== undefined,
    "requires には axes または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["axes"] }, { required: ["flags"] }],
  }),
);

const singleStateCondition = v.pipe(
  v.strictObject({
    states: v.optional(uniqueRequireStates),
    flags: v.optional(flagRecord),
  }),
  v.check(
    (f) => f.states !== undefined || f.flags !== undefined,
    "条件には states または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["states"] }, { required: ["flags"] }],
  }),
);

function hasExactlyOneInvariantKind(inv: {
  forbid?: unknown;
  precedence?: unknown;
  eventually?: unknown;
  irreversible?: unknown;
}): boolean {
  const count =
    Number(inv.forbid !== undefined) +
    Number(inv.precedence !== undefined) +
    Number(inv.eventually !== undefined) +
    Number(inv.irreversible !== undefined);
  return count === 1;
}

const singleStateInvariant = v.pipe(
  v.strictObject({
    id: safeStateId,
    description: v.optional(text),
    forbid: v.optional(singleStateCondition),
    precedence: v.optional(
      v.strictObject({
        target: singleStateCondition,
        requires: singleStateCondition,
      }),
    ),
    eventually: v.optional(
      v.strictObject({
        from: singleStateCondition,
        target: singleStateCondition,
      }),
    ),
    irreversible: v.optional(
      v.strictObject({
        when: singleStateCondition,
        forbid_after: v.optional(singleStateCondition),
      }),
    ),
  }),
  v.check(
    (inv) => hasExactlyOneInvariantKind(inv),
    "不変条件には forbid・precedence・eventually・irreversible のいずれか 1 つを指定してください。",
  ),
  v.metadata({
    oneOf: [
      { required: ["forbid"] },
      { required: ["precedence"] },
      { required: ["eventually"] },
      { required: ["irreversible"] },
    ],
  }),
);

const multiStateCondition = v.pipe(
  v.strictObject({
    axes: v.optional(
      v.intersect([
        v.pipe(v.record(safeStateId, uniqueRequireStates), v.minEntries(1)),
        noReservedRecordKeys,
      ]),
    ),
    flags: v.optional(flagRecord),
  }),
  v.check(
    (f) => f.axes !== undefined || f.flags !== undefined,
    "条件には axes または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["axes"] }, { required: ["flags"] }],
  }),
);

const multiStateInvariant = v.pipe(
  v.strictObject({
    id: safeStateId,
    description: v.optional(text),
    forbid: v.optional(multiStateCondition),
    precedence: v.optional(
      v.strictObject({
        target: multiStateCondition,
        requires: multiStateCondition,
      }),
    ),
    eventually: v.optional(
      v.strictObject({
        from: multiStateCondition,
        target: multiStateCondition,
      }),
    ),
    irreversible: v.optional(
      v.strictObject({
        when: multiStateCondition,
        forbid_after: v.optional(multiStateCondition),
      }),
    ),
  }),
  v.check(
    (inv) => hasExactlyOneInvariantKind(inv),
    "不変条件には forbid・precedence・eventually・irreversible のいずれか 1 つを指定してください。",
  ),
  v.metadata({
    oneOf: [
      { required: ["forbid"] },
      { required: ["precedence"] },
      { required: ["eventually"] },
      { required: ["irreversible"] },
    ],
  }),
);

const stateDefinitionEntry = v.strictObject({
  name: text,
  description: text,
  attributes: v.optional(nonemptyStrings),
});

const allowedRolesList = v.pipe(
  v.array(safeStateId),
  v.minLength(1),
  v.check(unique, "allowed_roles に重複したロール ID があります。"),
  v.metadata({ uniqueItems: true }),
);

const hasDecisionRefIfOutcome = (edge: {
  decision_ref?: string;
  decision_outcome?: string;
}): boolean =>
  edge.decision_outcome === undefined || edge.decision_ref !== undefined;

const singleCreationTransitionEntry = v.pipe(
  v.strictObject({
    event: text,
    to: text,
    guard: v.optional(text),
    requires: v.optional(singleTransitionRequires),
    set_flags: v.optional(flagRecord),
    decision_ref: v.optional(extendedRef),
    decision_outcome: v.optional(text),
    allowed_roles: v.optional(allowedRolesList),
    ref: v.optional(extendedRef),
  }),
  v.check(
    (edge) => hasDecisionRefIfOutcome(edge),
    "decision_outcome を指定する場合は decision_ref も指定してください。",
  ),
);

const singleTransitionEntry = v.pipe(
  v.strictObject({
    from: text,
    event: text,
    to: text,
    guard: v.optional(text),
    requires: v.optional(singleTransitionRequires),
    set_flags: v.optional(flagRecord),
    decision_ref: v.optional(extendedRef),
    decision_outcome: v.optional(text),
    allowed_roles: v.optional(allowedRolesList),
    ref: v.optional(extendedRef),
  }),
  v.check(
    (edge) => hasDecisionRefIfOutcome(edge),
    "decision_outcome を指定する場合は decision_ref も指定してください。",
  ),
);

const multiCreationTransitionEntry = v.pipe(
  v.strictObject({
    event: text,
    to: text,
    guard: v.optional(text),
    requires: v.optional(multiTransitionRequires),
    set_flags: v.optional(flagRecord),
    sync: v.optional(safeStateId),
    decision_ref: v.optional(extendedRef),
    decision_outcome: v.optional(text),
    allowed_roles: v.optional(allowedRolesList),
    ref: v.optional(extendedRef),
  }),
  v.check(
    (edge) => hasDecisionRefIfOutcome(edge),
    "decision_outcome を指定する場合は decision_ref も指定してください。",
  ),
);

const multiTransitionEntry = v.pipe(
  v.strictObject({
    from: text,
    event: text,
    to: text,
    guard: v.optional(text),
    requires: v.optional(multiTransitionRequires),
    set_flags: v.optional(flagRecord),
    sync: v.optional(safeStateId),
    decision_ref: v.optional(extendedRef),
    decision_outcome: v.optional(text),
    allowed_roles: v.optional(allowedRolesList),
    ref: v.optional(extendedRef),
  }),
  v.check(
    (edge) => hasDecisionRefIfOutcome(edge),
    "decision_outcome を指定する場合は decision_ref も指定してください。",
  ),
);

const stateFlag = v.strictObject({
  id: safeStateId,
  title: text,
  default: v.optional(v.boolean()),
  description: v.optional(text),
  set_when: v.optional(text),
  clear_when: v.optional(text),
  impact: v.optional(text),
});

type StateGraphLike = {
  initial?: string;
  terminal?: readonly string[];
  states?: readonly { name: string }[];
  creation_transitions?: readonly { to: string }[];
  transitions: readonly { from: string; to: string }[];
};

function knownStatesOf(
  graph: Pick<StateGraphLike, "creation_transitions" | "transitions">,
): Set<string> {
  return new Set<string>([
    ...graph.transitions.flatMap((edge) => [edge.from, edge.to]),
    ...(graph.creation_transitions ?? []).map((edge) => edge.to),
  ]);
}

function hasOnlyKnownStates(graph: StateGraphLike): boolean {
  const known = knownStatesOf(graph);
  if (graph.initial && !known.has(graph.initial)) return false;
  if (graph.terminal && !graph.terminal.every((state) => known.has(state)))
    return false;
  if (graph.states && !graph.states.every((s) => known.has(s.name)))
    return false;
  return true;
}

function hasNoOutgoingFromTerminal(
  graph: Pick<StateGraphLike, "terminal" | "transitions">,
): boolean {
  if (!graph.terminal) return true;
  const end = new Set(graph.terminal);
  return graph.transitions.every((edge) => !end.has(edge.from));
}

type TransitionRequiresLike = {
  axes?: Record<string, readonly string[]>;
  flags?: Record<string, boolean>;
};

type TransitionEdgeConstraintLike = {
  requires?: TransitionRequiresLike;
  set_flags?: Record<string, boolean>;
};

function hasValidTransitionRequires(block: {
  creation_transitions?: readonly TransitionEdgeConstraintLike[];
  transitions?: readonly TransitionEdgeConstraintLike[];
  axes?: readonly {
    id: string;
    creation_transitions?: readonly ({
      to: string;
    } & TransitionEdgeConstraintLike)[];
    transitions: readonly ({
      from: string;
      to: string;
    } & TransitionEdgeConstraintLike)[];
  }[];
  flags?: readonly { id: string }[];
}): boolean {
  const flagIds = new Set((block.flags ?? []).map((flag) => flag.id));
  const axisStates = new Map<string, Set<string>>();
  for (const axis of block.axes ?? []) {
    axisStates.set(axis.id, knownStatesOf(axis));
  }
  const validateEdges = (
    edges: readonly TransitionEdgeConstraintLike[],
    currentAxisId?: string,
  ): boolean =>
    edges.every((edge) => {
      if (edge.set_flags) {
        for (const flagId of Object.keys(edge.set_flags)) {
          if (!flagIds.has(flagId)) return false;
        }
      }
      const req = edge.requires;
      if (!req) return true;
      if (req.flags) {
        for (const flagId of Object.keys(req.flags)) {
          if (!flagIds.has(flagId)) return false;
        }
      }
      if (req.axes) {
        for (const [axisId, states] of Object.entries(req.axes)) {
          if (axisId === currentAxisId) return false;
          const known = axisStates.get(axisId);
          if (!known || !states.every((state) => known.has(state))) {
            return false;
          }
        }
      }
      return true;
    });

  if (block.axes) {
    return block.axes.every(
      (axis) =>
        validateEdges(axis.creation_transitions ?? [], axis.id) &&
        validateEdges(axis.transitions, axis.id),
    );
  }
  return (
    validateEdges(block.creation_transitions ?? []) &&
    validateEdges(block.transitions ?? [])
  );
}

type StateConditionLike = {
  states?: readonly string[];
  axes?: Record<string, readonly string[]>;
  flags?: Record<string, boolean>;
};

function invariantConditions(inv: {
  forbid?: StateConditionLike;
  precedence?: { target: StateConditionLike; requires: StateConditionLike };
  eventually?: { from: StateConditionLike; target: StateConditionLike };
  irreversible?: { when: StateConditionLike; forbid_after?: StateConditionLike };
}): StateConditionLike[] {
  const out: StateConditionLike[] = [];
  if (inv.forbid) out.push(inv.forbid);
  if (inv.precedence) out.push(inv.precedence.target, inv.precedence.requires);
  if (inv.eventually) out.push(inv.eventually.from, inv.eventually.target);
  if (inv.irreversible) {
    out.push(inv.irreversible.when);
    if (inv.irreversible.forbid_after) out.push(inv.irreversible.forbid_after);
  }
  return out;
}

function hasValidStateInvariants(block: {
  creation_transitions?: readonly { to: string }[];
  transitions?: readonly { from: string; to: string }[];
  axes?: readonly {
    id: string;
    creation_transitions?: readonly { to: string }[];
    transitions: readonly { from: string; to: string }[];
  }[];
  flags?: readonly { id: string }[];
  invariants?: readonly {
    forbid?: StateConditionLike;
    precedence?: { target: StateConditionLike; requires: StateConditionLike };
    eventually?: { from: StateConditionLike; target: StateConditionLike };
    irreversible?: { when: StateConditionLike; forbid_after?: StateConditionLike };
  }[];
}): boolean {
  if (!block.invariants?.length) return true;
  const flagIds = new Set((block.flags ?? []).map((flag) => flag.id));
  if (block.axes) {
    const axisStates = new Map<string, Set<string>>();
    for (const axis of block.axes) {
      axisStates.set(axis.id, knownStatesOf(axis));
    }
    return block.invariants.every((inv) =>
      invariantConditions(inv).every((cond) => {
        if (cond.flags) {
          for (const flagId of Object.keys(cond.flags)) {
            if (!flagIds.has(flagId)) return false;
          }
        }
        if (cond.axes) {
          for (const [axisId, states] of Object.entries(cond.axes)) {
            const known = axisStates.get(axisId);
            if (!known || !states.every((state) => known.has(state))) {
              return false;
            }
          }
        }
        return true;
      }),
    );
  }
  const known = knownStatesOf({
    creation_transitions: block.creation_transitions,
    transitions: block.transitions ?? [],
  });
  return block.invariants.every((inv) =>
    invariantConditions(inv).every((cond) => {
      if (cond.flags) {
        for (const flagId of Object.keys(cond.flags)) {
          if (!flagIds.has(flagId)) return false;
        }
      }
      if (cond.states) {
        if (!cond.states.every((state) => known.has(state))) return false;
      }
      return true;
    }),
  );
}

const stateGraphMetaFields = {
  initial: v.optional(text),
  terminal: v.optional(
    v.pipe(nonemptyStrings, v.check(unique, "終端状態が重複しています。")),
  ),
  states: v.optional(
    v.pipe(
      entries(stateDefinitionEntry),
      v.check(
        (rows) => unique(rows.map((s) => s.name)),
        "状態定義の name が重複しています。",
      ),
    ),
  ),
};

const stateFlagsField = v.optional(
  v.pipe(
    entries(stateFlag, maxStateFlags),
    v.check((flags) => distinctIds(flags), "フラグ ID が重複しています。"),
  ),
);

const stateDisplayBase = baseWithDisplay({
  view: v.optional(
    v.pipe(
      v.picklist(["simulator", "diagram", "table"]),
      v.description("初期表示モード（simulator / diagram / table）。"),
    ),
  ),
});

const stateAxis = v.pipe(
  v.strictObject({
    id: safeStateId,
    title: text,
    description: v.optional(text),
    ...stateGraphMetaFields,
    creation_transitions: v.optional(entries(multiCreationTransitionEntry)),
    transitions: v.pipe(v.array(multiTransitionEntry), v.minLength(1)),
  }),
  v.check(
    (axis) => hasOnlyKnownStates(axis),
    "初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。",
  ),
  v.check(
    (axis) => hasNoOutgoingFromTerminal(axis),
    "終端状態から出ていく遷移は指定できません。",
  ),
  v.check(
    ({ initial, creation_transitions: creations, transitions: edges }) =>
      allStatesReachableFromStarts(initial, creations, edges),
    "初期状態または作成遷移から到達できない状態が遷移表に含まれています。",
  ),
);

const stateTransitionsSingle = v.pipe(
  v.strictObject({
    ...stateDisplayBase,
    type: v.literal("state_transitions"),
    mode: v.literal("single"),
    ...stateGraphMetaFields,
    creation_transitions: v.optional(
      v.pipe(
        entries(singleCreationTransitionEntry),
        v.description("エンティティ新規作成時の初期遷移一覧。"),
      ),
    ),
    transitions: v.pipe(
      v.array(singleTransitionEntry),
      v.minLength(1),
      v.description(
        "状態間の遷移ルール一覧（from / event / to / guard / requires）。",
      ),
    ),
    flags: stateFlagsField,
    invariants: v.optional(
      v.pipe(
        entries(singleStateInvariant, maxStateInvariants),
        v.check((invs) => distinctIds(invs), "不変条件 ID が重複しています。"),
        v.description("到達を禁止する状態・フラグ組み合わせの不変条件一覧。"),
      ),
    ),
  }),
  v.description(
    "単一軸の状態遷移図・シミュレーター（初期/終端状態・作成遷移・補助フラグ）。",
  ),
  v.check(
    (b) => hasOnlyKnownStates(b),
    "初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。",
  ),
  v.check(
    (b) => hasNoOutgoingFromTerminal(b),
    "終端状態から出ていく遷移は指定できません。",
  ),
  v.check(
    ({ initial, creation_transitions: creations, transitions: edges }) =>
      allStatesReachableFromStarts(initial, creations, edges),
    "初期状態または作成遷移から到達できない状態が遷移表に含まれています。",
  ),
  v.check(
    (b) => hasValidTransitionRequires(b),
    "遷移の requires に指定したフラグ ID がブロック内の定義と一致しません。",
  ),
  v.check(
    (b) => hasValidStateInvariants(b),
    "不変条件の forbid に指定した状態名またはフラグ ID がブロック内の定義と一致しません。",
  ),
);

const stateTransitionsMulti = v.pipe(
  v.strictObject({
    ...stateDisplayBase,
    type: v.literal("state_transitions"),
    mode: v.literal("multi"),
    axes: v.pipe(
      v.array(stateAxis),
      v.minLength(2, "axes には 2 件以上の状態軸を指定してください。"),
      v.maxLength(
        maxStateAxes,
        `axes は最大 ${maxStateAxes} 件まで指定できます。`,
      ),
      v.description("連動して変化する 2〜8 件の独立状態軸定義一覧。"),
      v.check((axes) => distinctIds(axes), "状態軸 ID が重複しています。"),
    ),
    flags: stateFlagsField,
    invariants: v.optional(
      v.pipe(
        entries(multiStateInvariant, maxStateInvariants),
        v.check((invs) => distinctIds(invs), "不変条件 ID が重複しています。"),
        v.description("到達を禁止する軸・フラグ組み合わせの不変条件一覧。"),
      ),
    ),
  }),
  v.description(
    "複数軸の状態遷移図・シミュレーター（軸間の前提条件 requires・補助フラグ対応）。",
  ),
  v.check(
    (b) =>
      !b.flags ||
      unique([...b.axes.map((a) => a.id), ...b.flags.map((f) => f.id)]),
    "軸 ID とフラグ ID はブロック内で重複しないように指定してください。",
  ),
  v.check(
    (b) => hasValidTransitionRequires(b),
    "遷移の requires に指定した軸 ID・状態名・フラグ ID がブロック内の定義と一致しません（自軸参照や未定義参照はできません）。",
  ),
  v.check(
    (b) => hasValidStateInvariants(b),
    "不変条件の forbid に指定した軸 ID・状態名・フラグ ID がブロック内の定義と一致しません。",
  ),
);

export const transitions = v.variant("mode", [
  stateTransitionsSingle,
  stateTransitionsMulti,
]);

