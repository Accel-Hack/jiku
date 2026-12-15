import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  groupDefinition,
  hasValidGroupRefs,
  htmlMockSource,
  id,
  itemScope,
  jsonValue,
  noReservedRecordKeys,
  nonemptyStrings,
  percent,
  reservedObjectKeys,
  specAssetFilename,
  text,
  unique,
} from "./block-fields";

export const maxScreenFlowScreens = 300;
export const maxScreenFlowTransitions = 1000;
export const maxScreenFlowGroups = 50;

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
export const fieldDefinitions = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("field_definitions"),
    fields: v.pipe(
      v.array(
        v.strictObject({
          name: text,
          type: text,
          id: v.optional(id),
          region: v.optional(text),
          example: v.optional(text),
          visible_when: v.optional(text),
          editable_when: v.optional(text),
          source: v.optional(text),
          action: v.optional(text),
          required: v.boolean(),
          constraint: v.optional(text),
          error: v.optional(text),
          ref: v.optional(extendedRef),
        }),
      ),
      v.minLength(1),
      v.description(
        "画面・フォーム・入力項目ごとの型・必須・制約・エラー定義一覧。",
      ),
    ),
  }),
  v.description(
    "画面項目定義表（型・表示/編集条件・制約・エラー文言・参照）。",
  ),
  v.check(
    (b) => unique(b.fields.flatMap((f) => (f.id ? [f.id] : []))),
    "画面項目 ID が重複しています。",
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

const singleInvariantForbid = v.pipe(
  v.strictObject({
    states: v.optional(uniqueRequireStates),
    flags: v.optional(flagRecord),
  }),
  v.check(
    (f) => f.states !== undefined || f.flags !== undefined,
    "forbid には states または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["states"] }, { required: ["flags"] }],
  }),
);

const singleStateInvariant = v.strictObject({
  id: safeStateId,
  description: v.optional(text),
  forbid: singleInvariantForbid,
});

const multiInvariantForbid = v.pipe(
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
    "forbid には axes または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["axes"] }, { required: ["flags"] }],
  }),
);

const multiStateInvariant = v.strictObject({
  id: safeStateId,
  description: v.optional(text),
  forbid: multiInvariantForbid,
});

const stateDefinitionEntry = v.strictObject({
  name: text,
  description: text,
  attributes: v.optional(nonemptyStrings),
});

const singleCreationTransitionEntry = v.strictObject({
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(singleTransitionRequires),
  set_flags: v.optional(flagRecord),
  ref: v.optional(extendedRef),
});

const singleTransitionEntry = v.strictObject({
  from: text,
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(singleTransitionRequires),
  set_flags: v.optional(flagRecord),
  ref: v.optional(extendedRef),
});

const multiCreationTransitionEntry = v.strictObject({
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(multiTransitionRequires),
  set_flags: v.optional(flagRecord),
  sync: v.optional(safeStateId),
  ref: v.optional(extendedRef),
});

const multiTransitionEntry = v.strictObject({
  from: text,
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(multiTransitionRequires),
  set_flags: v.optional(flagRecord),
  sync: v.optional(safeStateId),
  ref: v.optional(extendedRef),
});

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
    forbid: {
      states?: readonly string[];
      axes?: Record<string, readonly string[]>;
      flags?: Record<string, boolean>;
    };
  }[];
}): boolean {
  if (!block.invariants?.length) return true;
  const flagIds = new Set((block.flags ?? []).map((flag) => flag.id));
  if (block.axes) {
    const axisStates = new Map<string, Set<string>>();
    for (const axis of block.axes) {
      axisStates.set(axis.id, knownStatesOf(axis));
    }
    return block.invariants.every((inv) => {
      if (inv.forbid.flags) {
        for (const flagId of Object.keys(inv.forbid.flags)) {
          if (!flagIds.has(flagId)) return false;
        }
      }
      if (inv.forbid.axes) {
        for (const [axisId, states] of Object.entries(inv.forbid.axes)) {
          const known = axisStates.get(axisId);
          if (!known || !states.every((state) => known.has(state))) {
            return false;
          }
        }
      }
      return true;
    });
  }
  const known = knownStatesOf({
    creation_transitions: block.creation_transitions,
    transitions: block.transitions ?? [],
  });
  return block.invariants.every((inv) => {
    if (inv.forbid.flags) {
      for (const flagId of Object.keys(inv.forbid.flags)) {
        if (!flagIds.has(flagId)) return false;
      }
    }
    if (inv.forbid.states) {
      if (!inv.forbid.states.every((state) => known.has(state))) return false;
    }
    return true;
  });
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

export const screenKinds = ["page", "modal", "drawer", "dialog"] as const;
export type ScreenKind = (typeof screenKinds)[number];
export const screenFlowViews = [
  "overview",
  "interactive",
  "focus",
  "matrix",
] as const;
export type ScreenFlowView = (typeof screenFlowViews)[number];
export const screenTransitionTriggers = [
  "ui",
  "auto",
  "timer",
  "system",
  "external",
  "browser",
] as const;
export type ScreenTransitionTrigger = (typeof screenTransitionTriggers)[number];
const screenKind = v.picklist(screenKinds);
const screenTransitionTrigger = v.picklist(screenTransitionTriggers);
const screenProgress = v.picklist(["todo", "in_progress", "done"]);
const positivePercent = v.pipe(v.number(), v.gtValue(0), v.maxValue(100));
const screenMockAction = v.pipe(
  v.strictObject({
    title: text,
    goto: id,
    tone: v.optional(v.picklist(["primary", "secondary", "danger"])),
    x: v.optional(percent),
    y: v.optional(percent),
  }),
  v.check(
    (a) => (a.x === undefined) === (a.y === undefined),
    "mock_actions の x と y はペアで指定してください。",
  ),
  v.metadata({
    dependentRequired: {
      x: ["y"],
      y: ["x"],
    },
  }),
);
const screenTransitionHotspot = v.pipe(
  v.strictObject({
    x: percent,
    y: percent,
    width: v.optional(positivePercent),
    height: v.optional(positivePercent),
    title: v.optional(text),
  }),
  v.check(
    (h) => (h.width === undefined) === (h.height === undefined),
    "hotspot の width と height はペアで指定してください。",
  ),
  v.metadata({
    dependentRequired: {
      width: ["height"],
      height: ["width"],
    },
  }),
);
const screenJourney = v.strictObject({
  id,
  title: text,
  description: v.optional(text),
  steps: v.pipe(v.array(id), v.minLength(2), v.maxLength(50)),
});
const screenTransition = v.pipe(
  v.strictObject({
    from: id,
    to: v.optional(id),
    to_ref: v.optional(extendedRef),
    to_title: v.optional(text),
    condition: text,
    action: v.optional(text),
    tone: v.optional(v.picklist(["normal", "error", "secondary"])),
    trigger: v.optional(screenTransitionTrigger),
    hotspot: v.optional(screenTransitionHotspot),
  }),
  v.check(
    (t) =>
      Boolean(t.to) !== Boolean(t.to_ref) &&
      (t.to_title === undefined || t.to_ref !== undefined),
    "遷移には同一ブロック内の to または外部参照 to_ref のどちらか一方を指定してください（to_title は to_ref 指定時のみ使用できます）。",
  ),
  v.check(
    (t) =>
      t.hotspot === undefined || t.trigger === undefined || t.trigger === "ui",
    "hotspot は画面操作による遷移（trigger: ui または省略時）のみ指定できます。",
  ),
  v.metadata({
    allOf: [
      {
        oneOf: [
          {
            required: ["to"],
            not: {
              anyOf: [{ required: ["to_ref"] }, { required: ["to_title"] }],
            },
          },
          {
            required: ["to_ref"],
            not: { required: ["to"] },
          },
        ],
      },
      {
        not: {
          required: ["hotspot", "trigger"],
          properties: {
            trigger: {
              enum: ["auto", "timer", "system", "external", "browser"],
            },
          },
        },
      },
    ],
  }),
);
export const screenFlow = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(screenFlowViews),
          v.description(
            "初期表示モード（overview / interactive / focus / matrix）。",
          ),
        ),
      ),
    }),
    type: v.literal("screen_flow"),
    initial: v.optional(
      v.pipe(id, v.description("最初に表示される起点画面の ID。")),
    ),
    groups: v.optional(
      v.pipe(
        entries(groupDefinition, maxScreenFlowGroups),
        v.description("画面を業務領域・機能群単位でまとめるグループ定義一覧。"),
        v.check(
          (groups) => distinctIds(groups),
          "グループ ID が重複しています。",
        ),
      ),
    ),
    screens: v.pipe(
      entries(
        v.strictObject({
          id,
          title: text,
          group: v.optional(id),
          scope: v.optional(itemScope),
          path: v.optional(text),
          kind: v.optional(screenKind),
          summary: v.optional(text),
          roles: v.optional(nonemptyStrings),
          ref: v.optional(extendedRef),
          progress: v.optional(screenProgress),
          asset: v.optional(specAssetFilename),
          preview: v.optional(v.strictObject({ heading: text, body: text })),
          mock_actions: v.optional(entries(screenMockAction, 20)),
        }),
        maxScreenFlowScreens,
      ),
      v.description("画面・モーダル・ドロワー・ダイアログの定義一覧。"),
    ),
    transitions: v.pipe(
      v.array(screenTransition),
      v.maxLength(maxScreenFlowTransitions),
      v.description("画面間の遷移条件・トリガー・ホットスポット一覧。"),
    ),
    journeys: v.optional(
      v.pipe(
        entries(screenJourney, 30),
        v.description(
          "代表的なユーザー導線をハイライト再生するジャーニー一覧。",
        ),
        v.check(
          (journeys) => distinctIds(journeys),
          "ジャーニー ID が重複しています。",
        ),
      ),
    ),
  }),
  v.description(
    "画面遷移図・対話型プレビュー（大規模領域マップ・紙芝居・マトリクス対応）。",
  ),
  v.check(({ screens }) => distinctIds(screens), "画面 ID が重複しています。"),
  v.check(
    ({ groups, screens }) => hasValidGroupRefs(groups, screens),
    "画面の group には groups で定義したグループ ID を指定してください。",
  ),
  v.check(({ screens, initial, transitions, journeys }) => {
    const ids = new Set(screens.map((s) => s.id));
    return (
      (!initial || ids.has(initial)) &&
      transitions.every(
        (t) => ids.has(t.from) && (t.to === undefined || ids.has(t.to)),
      ) &&
      screens.every((s) =>
        (s.mock_actions ?? []).every((a) => ids.has(a.goto)),
      ) &&
      (journeys ?? []).every((j) => j.steps.every((step) => ids.has(step)))
    );
  }, "初期画面・遷移・モック操作・ジャーニーの参照先には、このブロック内の画面 ID を指定してください。"),
);

import {
  maxScreenLayoutCols,
  maxScreenLayoutRows,
  orderScreenLayoutRegions,
  type ParsedScreenLayoutAreas,
  parseScreenLayoutAreas,
  type ScreenLayoutAreaRect,
} from "./screen-layout-areas";

export {
  maxScreenLayoutCols,
  maxScreenLayoutRows,
  orderScreenLayoutRegions,
  type ParsedScreenLayoutAreas,
  parseScreenLayoutAreas,
  type ScreenLayoutAreaRect,
};
export const maxScreenLayoutRegions = 50;

export const screenLayoutStandardRegionKinds = [
  "header",
  "toolbar",
  "form",
  "table",
  "card",
  "summary",
  "actions",
  "sidebar",
  "footer",
] as const;

export const screenLayoutRegionKinds = [
  ...screenLayoutStandardRegionKinds,
  "custom",
] as const;
export type ScreenLayoutRegionKind = (typeof screenLayoutRegionKinds)[number];

export const minScreenLayoutCustomHeight = 40;
export const maxScreenLayoutCustomHeight = 2000;

export const screenLayoutAlignments = [
  "start",
  "center",
  "end",
  "stretch",
] as const;
export type ScreenLayoutAlignment = (typeof screenLayoutAlignments)[number];

export const screenLayoutNumberingModes = ["flat", "by_region"] as const;
export type ScreenLayoutNumberingMode =
  (typeof screenLayoutNumberingModes)[number];

function hasValidScreenLayoutAreas(
  areas: readonly string[],
  regions: readonly { id: string }[],
): boolean {
  const parsed = parseScreenLayoutAreas(areas);
  if (!parsed) return false;
  if (parsed.regionIds.size !== regions.length) return false;
  return regions.every((region) => parsed.regionIds.has(region.id));
}

const screenLayoutItem = v.strictObject({
  field: v.pipe(
    id,
    v.description("参照先 field_definitions の項目 ID。"),
  ),
  span: v.optional(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.maxValue(maxScreenLayoutCols),
      v.description("領域グリッド内で占有する横方向の列数（1〜12）。"),
    ),
  ),
  note: v.optional(
    v.pipe(text, v.description("この配置箇所固有の短い補足。")),
  ),
});

const screenLayoutStandardRegion = v.pipe(
  v.strictObject({
    id,
    title: text,
    kind: v.pipe(
      v.picklist(screenLayoutStandardRegionKinds),
      v.description(
        "標準領域の役割（header / toolbar / form / table / card / summary / actions / sidebar / footer）。",
      ),
    ),
    cols: v.optional(
      v.pipe(
        v.number(),
        v.integer(),
        v.minValue(1),
        v.maxValue(maxScreenLayoutCols),
        v.description("領域内のグリッド列数（1〜12）。"),
      ),
    ),
    align: v.optional(
      v.pipe(
        v.picklist(screenLayoutAlignments),
        v.description("領域内の整列方向（start / center / end / stretch）。"),
      ),
    ),
    items: v.pipe(
      entries(screenLayoutItem),
      v.description("この領域に配置する項目一覧（上から順・左から順に自動採番）。"),
    ),
  }),
  v.check(
    (region) =>
      region.cols === undefined ||
      region.items.every(
        (item) => item.span === undefined || item.span <= region.cols!,
      ),
    "items[].span は領域の cols 以下にしてください。",
  ),
);

const screenLayoutCustomRegion = v.strictObject({
  id,
  title: text,
  kind: v.pipe(
    v.literal("custom"),
    v.description(
      '局所 HTML スロット領域（sandbox="" iframe + data-field-id 自動バッジ注入）。',
    ),
  ),
  display: v.optional(
    v.pipe(
      v.strictObject({
        height: v.optional(
          v.pipe(
            v.number(),
            v.integer(),
            v.minValue(minScreenLayoutCustomHeight),
            v.maxValue(maxScreenLayoutCustomHeight),
            v.description("スロット iframe の表示高さ（px、40〜2000）。"),
          ),
        ),
      }),
      v.description("局所 HTML スロットの表示設定。"),
    ),
  ),
  source: htmlMockSource,
});

const screenLayoutRegion = v.variant("kind", [
  screenLayoutStandardRegion,
  screenLayoutCustomRegion,
]);

export const screenLayout = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      numbering: v.optional(
        v.pipe(
          v.picklist(screenLayoutNumberingModes),
          v.description(
            "自動採番方式（flat: 1, 2, 3…［既定］ / by_region: 1-1, 1-2, 2-1…）。",
          ),
        ),
      ),
    }),
    type: v.literal("screen_layout"),
    fields: v.optional(
      v.pipe(
        id,
        v.description(
          "同一ページ内の field_definitions ブロック ID（省略時は split_view の対向ブロックから自動解決）。",
        ),
      ),
    ),
    description: v.optional(
      v.pipe(text, v.description("画面レイアウトの補足説明。")),
    ),
    areas: v.pipe(
      v.array(text),
      v.minLength(1),
      v.maxLength(maxScreenLayoutRows),
      v.description(
        "CSS Grid 風の領域配置行（空白区切りの領域 ID または空セル `.`、各行同列数・矩形のみ）。",
      ),
    ),
    regions: v.pipe(
      entries(screenLayoutRegion, maxScreenLayoutRegions),
      v.description("areas の各領域 ID に対応する領域定義一覧。"),
    ),
  }),
  v.description(
    "構造化画面レイアウト（CSS Grid 風 areas と領域ごとの項目配置からワイヤーフレームを自動描画し、field_definitions と自動採番・双方向連動）。",
  ),
  v.check((b) => distinctIds(b.regions), "領域 ID が重複しています。"),
  v.check(
    (b) => hasValidScreenLayoutAreas(b.areas, b.regions),
    "areas は各行同列数（1〜12 列）・矩形の領域 ID（または `.`）で構成し、regions の ID と過不足なく一致させてください。",
  ),
);
