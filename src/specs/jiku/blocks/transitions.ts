import { isBareIdent } from "../../../core/formatter";
import type {
  JikuBlockNode,
  JikuEdgeStatement,
  JikuPropertyEntry,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
} from "../../../core/types";
import type { BlockOf } from "../../document";
import {
  type JikuConvertContext,
  addConvertError,
  idAndTitleFields,
  lowerSectionHeader,
  validateEdgeSectionHeader,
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
  requireDirectedEdge,
} from "./shared";

type StateTransitionsBlock = BlockOf<"state_transitions">;

const STATE_CREATION_PROTECTED = new Set(["to", "event"]);
const STATE_EDGE_PROTECTED = new Set(["from", "to", "event"]);

function parseStateEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): {
  isCreation: boolean;
  entry: Record<string, unknown>;
} | null {
  recordSpan(ctx, path, stmt.span);
  if (!requireDirectedEdge(stmt, ctx, path)) return null;
  if (stmt.to.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_STATE_EDGE_TO",
      "状態遷移の遷移先には状態名（識別子または文字列）を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  if (stmt.from.kind !== "wildcard" && stmt.from.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_STATE_EDGE_FROM",
      "状態遷移の遷移元には状態名または *（作成遷移）を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const event =
    stmt.label ?? (typeof attrs.event === "string" ? attrs.event : undefined);
  if (event === undefined) {
    addConvertError(
      ctx,
      "JIKU_STATE_EDGE_EVENT",
      '状態遷移にはイベント名（: "イベント"）を指定してください。',
      path,
      stmt.span,
    );
    return null;
  }
  if (stmt.label === undefined) {
    delete attrs.event;
  }
  if (stmt.from.kind === "wildcard") {
    const out: Record<string, unknown> = {
      event,
      to: stmt.to.value,
    };
    mergeSafeAttrs(
      out,
      attrs,
      ctx,
      path,
      stmt.attrs?.span ?? stmt.span,
      STATE_CREATION_PROTECTED,
    );
    return { isCreation: true, entry: out };
  }
  const out: Record<string, unknown> = {
    from: stmt.from.value,
    event,
    to: stmt.to.value,
  };
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    STATE_EDGE_PROTECTED,
  );
  return { isCreation: false, entry: out };
}

function formatStateSections(
  states:
    | readonly {
        name: string;
        description: string;
        attributes?: readonly string[];
      }[]
    | undefined,
  out: JikuSectionNode[],
): void {
  if (!states) return;
  for (const st of states) {
    const attrs = formatInlineObjectFromEntries(
      st.attributes
        ? [
            entry("attributes", {
              kind: "list",
              items: st.attributes.map((a) => encodeString(a)),
            }),
          ]
        : [],
    );
    out.push({
      kind: "state",
      ...(isBareIdent(st.name) ? { id: st.name } : { key: st.name }),
      title: st.description,
      ...(attrs ? { attrs } : {}),
      statements: [],
    });
  }
}

function encodeRequiresEntries(
  requires:
    | {
        axes?: Record<string, readonly string[]>;
        flags?: Record<string, boolean>;
      }
    | undefined,
  out: JikuPropertyEntry[],
): void {
  if (!requires) return;
  if (requires.axes) {
    for (const [axisId, states] of Object.entries(requires.axes)) {
      out.push(
        entry(["requires", "axes", axisId], {
          kind: "list",
          items: states.map(encodeSymbolOrString),
        }),
      );
    }
  }
  if (requires.flags) {
    for (const [flagId, flagVal] of Object.entries(requires.flags)) {
      out.push(
        entry(["requires", "flags", flagId], {
          kind: "boolean",
          value: flagVal,
        }),
      );
    }
  }
}

function encodeSetFlagsEntries(
  setFlags: Record<string, boolean> | undefined,
  out: JikuPropertyEntry[],
): void {
  if (!setFlags) return;
  for (const [flagId, flagVal] of Object.entries(setFlags)) {
    out.push(
      entry(["set_flags", flagId], {
        kind: "boolean",
        value: flagVal,
      }),
    );
  }
}

function formatStateGraphStatements(
  graph: {
    initial?: string;
    terminal?: readonly string[];
    creation_transitions?: readonly {
      event: string;
      to: string;
      guard?: string;
      requires?: {
        axes?: Record<string, readonly string[]>;
        flags?: Record<string, boolean>;
      };
      set_flags?: Record<string, boolean>;
      sync?: string;
      decision_ref?: string;
      decision_outcome?: string;
      allowed_roles?: readonly string[];
      ref?: string;
    }[];
    transitions: readonly {
      from: string;
      event: string;
      to: string;
      guard?: string;
      requires?: {
        axes?: Record<string, readonly string[]>;
        flags?: Record<string, boolean>;
      };
      set_flags?: Record<string, boolean>;
      sync?: string;
      decision_ref?: string;
      decision_outcome?: string;
      allowed_roles?: readonly string[];
      ref?: string;
    }[];
  },
  out: JikuStatement[],
): void {
  if (graph.initial !== undefined) {
    out.push(prop("initial", encodeSymbolOrString(graph.initial)));
  }
  if (graph.terminal) {
    out.push(
      prop("terminal", {
        kind: "list",
        items: graph.terminal.map(encodeSymbolOrString),
      }),
    );
  }
  const appendCommonEdgeAttrs = (
    edge: {
      guard?: string;
      requires?: {
        axes?: Record<string, readonly string[]>;
        flags?: Record<string, boolean>;
      };
      set_flags?: Record<string, boolean>;
      sync?: string;
      decision_ref?: string;
      decision_outcome?: string;
      allowed_roles?: readonly string[];
      ref?: string;
    },
    attrEntries: JikuPropertyEntry[],
  ) => {
    if (edge.guard !== undefined) {
      attrEntries.push(entry("guard", encodeString(edge.guard)));
    }
    encodeRequiresEntries(edge.requires, attrEntries);
    encodeSetFlagsEntries(edge.set_flags, attrEntries);
    if (edge.sync !== undefined) {
      attrEntries.push(entry("sync", encodeSymbolOrString(edge.sync)));
    }
    if (edge.decision_ref !== undefined) {
      attrEntries.push(entry("decision_ref", encodeRefValue(edge.decision_ref)));
    }
    if (edge.decision_outcome !== undefined) {
      attrEntries.push(entry("decision_outcome", encodeString(edge.decision_outcome)));
    }
    if (edge.allowed_roles !== undefined) {
      attrEntries.push(
        entry("allowed_roles", {
          kind: "list",
          items: edge.allowed_roles.map(encodeSymbolOrString),
        }),
      );
    }
    if (edge.ref !== undefined) {
      attrEntries.push(entry("ref", encodeRefValue(edge.ref)));
    }
  };
  if (graph.creation_transitions) {
    for (const edge of graph.creation_transitions) {
      const attrEntries: JikuPropertyEntry[] = [];
      appendCommonEdgeAttrs(edge, attrEntries);
      const attrs = formatInlineObjectFromEntries(attrEntries);
      out.push({
        kind: "edge",
        op: "->",
        from: { kind: "wildcard" },
        to: { kind: "node", value: edge.to },
        label: edge.event,
        ...(attrs ? { attrs } : {}),
      });
    }
  }
  for (const edge of graph.transitions) {
    const attrEntries: JikuPropertyEntry[] = [];
    appendCommonEdgeAttrs(edge, attrEntries);
    const attrs = formatInlineObjectFromEntries(attrEntries);
    out.push({
      kind: "edge",
      op: "->",
      from: { kind: "node", value: edge.from },
      to: { kind: "node", value: edge.to },
      label: edge.event,
      ...(attrs ? { attrs } : {}),
    });
  }
}

export function jikuToStateTransitions(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);

  const states = readRecordList(obj, "states", ctx, basePath);
  const creations = readRecordList(obj, "creation_transitions", ctx, basePath);
  const transitions = readRecordList(obj, "transitions", ctx, basePath);
  const axes = readRecordList(obj, "axes", ctx, basePath);
  const flags = readRecordList(obj, "flags", ctx, basePath);
  const invariants = readRecordList(obj, "invariants", ctx, basePath);

  const singleModeItems: Array<{ label: string; span?: JikuSpan }> = [];
  const multiModeItems: Array<{ label: string; span?: JikuSpan }> = [];
  const topLevelStateSpans: Array<JikuSpan | undefined> = [];
  let lastAxis: { axis: Record<string, unknown>; path: string; states: Record<string, unknown>[] } | undefined;

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      singleModeItems.push({ label: "遷移文（->）", span: stmt.span });
      const edgePath =
        stmt.from.kind === "wildcard"
          ? `${basePath}.creation_transitions.${creations.length}`
          : `${basePath}.transitions.${transitions.length}`;
      const parsed = parseStateEdge(stmt, ctx, edgePath);
      if (parsed) {
        if (parsed.isCreation) creations.push(parsed.entry);
        else transitions.push(parsed.entry);
      }
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "flag") {
      const flagPath = `${basePath}.flags.${flags.length}`;
      const flag = lowerSectionHeader(sec, idAndTitleFields, ctx, flagPath);
      applyEntriesAndProperties(flag, sec.attrs, sec.statements, ctx, flagPath);
      flags.push(flag);
    } else if (kind === "invariant") {
      const invPath = `${basePath}.invariants.${invariants.length}`;
      const inv = lowerSectionHeader(
        sec,
        { id: "id", title: "description" },
        ctx,
        invPath,
      );
      applyEntriesAndProperties(inv, sec.attrs, sec.statements, ctx, invPath);
      invariants.push(inv);
    } else if (kind === "axis") {
      multiModeItems.push({ label: "[axis]", span: sec.span });
      const axisPath = `${basePath}.axes.${axes.length}`;
      const axis = lowerSectionHeader(sec, idAndTitleFields, ctx, axisPath);
      applyEntriesAndProperties(
        axis,
        sec.attrs,
        sec.statements,
        ctx,
        axisPath,
        {
          allowedKinds: allowed,
        },
      );
      const axisStates = readRecordList(axis, "states", ctx, axisPath);
      const axisCreations = readRecordList(axis, "creation_transitions", ctx, axisPath);
      const axisTransitions = readRecordList(axis, "transitions", ctx, axisPath);
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const edgePath =
            stmt.from.kind === "wildcard"
              ? `${axisPath}.creation_transitions.${axisCreations.length}`
              : `${axisPath}.transitions.${axisTransitions.length}`;
          const parsed = parseStateEdge(stmt, ctx, edgePath);
          if (parsed) {
            if (parsed.isCreation) axisCreations.push(parsed.entry);
            else axisTransitions.push(parsed.entry);
          }
        }
      }
      if (axisStates.length > 0) axis.states = axisStates;
      if (axisCreations.length > 0) axis.creation_transitions = axisCreations;
      axis.transitions = axisTransitions;
      axes.push(axis);
      lastAxis = { axis, path: axisPath, states: axisStates };
    } else if (kind === "state") {
      const stateName = sec.id ?? sec.key;
      if (lastAxis) {
        const list = lastAxis.states;
        const stPath = `${lastAxis.path}.states.${list.length}`;
        const st: Record<string, unknown> = {};
        if (stateName !== undefined) st.name = stateName;
        if (sec.title !== undefined) st.description = sec.title;
        recordSpan(ctx, stPath, sec.span);
        applyEntriesAndProperties(st, sec.attrs, sec.statements, ctx, stPath);
        list.push(st);
        lastAxis.axis.states = list;
      } else if (obj.mode === "multi") {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_STATE",
          "mode = multi では [state] を [axis #id] の後ろに記述してください。",
          basePath,
          sec.span,
        );
      } else {
        const stPath = `${basePath}.states.${states.length}`;
        const st: Record<string, unknown> = {};
        if (stateName !== undefined) st.name = stateName;
        if (sec.title !== undefined) st.description = sec.title;
        recordSpan(ctx, stPath, sec.span);
        applyEntriesAndProperties(st, sec.attrs, sec.statements, ctx, stPath);
        states.push(st);
        topLevelStateSpans.push(sec.span);
      }
    } else if (kind === "transitions") {
      validateEdgeSectionHeader(sec, ctx, basePath);
      singleModeItems.push({ label: "[transitions]", span: sec.span });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const edgePath =
            stmt.from.kind === "wildcard"
              ? `${basePath}.creation_transitions.${creations.length}`
              : `${basePath}.transitions.${transitions.length}`;
          const parsed = parseStateEdge(stmt, ctx, edgePath);
          if (parsed) {
            if (parsed.isCreation) creations.push(parsed.entry);
            else transitions.push(parsed.entry);
          }
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            "[transitions] 内では遷移（->）のみ記述できます。",
            basePath,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `state_transitions ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (obj.mode === undefined) {
    obj.mode = axes.length > 0 ? "multi" : "single";
  }

  if (obj.mode === "multi") {
    for (const span of topLevelStateSpans) {
      addConvertError(
        ctx,
        "JIKU_ORPHAN_STATE",
        "mode = multi では [state] を [axis #id] の後ろに記述してください。",
        basePath,
        span,
      );
    }
    for (const item of singleModeItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = multi ではトップレベルの ${item.label} を使用できません（[axis #id] 内に記述してください）。`,
        basePath,
        item.span,
      );
    }
    obj.axes = axes;
  } else if (obj.mode === "single") {
    for (const item of multiModeItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = single では ${item.label} を使用できません（mode = multi を指定してください）。`,
        basePath,
        item.span,
      );
    }
    if (states.length > 0) obj.states = states;
    if (creations.length > 0) obj.creation_transitions = creations;
    obj.transitions = transitions;
  }
  if (flags.length > 0) obj.flags = flags;
  if (invariants.length > 0) obj.invariants = invariants;

  return obj;
}

export function stateTransitionsToJiku(
  block: StateTransitionsBlock,
): JikuBlockNode {
  const topStatements: JikuStatement[] = [
    prop("mode", encodeSymbolOrString(block.mode)),
  ];
  const sections: JikuSectionNode[] = [];

  if (block.flags) {
    for (const flag of block.flags) {
      const stmts: JikuStatement[] = [];
      if (flag.default !== undefined) {
        stmts.push(prop("default", { kind: "boolean", value: flag.default }));
      }
      if (flag.description !== undefined) {
        stmts.push(prop("description", encodeString(flag.description)));
      }
      if (flag.set_when !== undefined) {
        stmts.push(prop("set_when", encodeString(flag.set_when)));
      }
      if (flag.clear_when !== undefined) {
        stmts.push(prop("clear_when", encodeString(flag.clear_when)));
      }
      if (flag.impact !== undefined) {
        stmts.push(prop("impact", encodeString(flag.impact)));
      }
      sections.push({
        kind: "flag",
        id: flag.id,
        title: flag.title,
        statements: stmts,
      });
    }
  }

  if (block.mode === "single") {
    formatStateGraphStatements(block, topStatements);
    formatStateSections(block.states, sections);
  } else {
    for (const axis of block.axes) {
      const axisStmts: JikuStatement[] = [];
      if (axis.description !== undefined) {
        axisStmts.push(prop("description", encodeString(axis.description)));
      }
      formatStateGraphStatements(axis, axisStmts);
      sections.push({
        kind: "axis",
        id: axis.id,
        title: axis.title,
        statements: axisStmts,
      });
      formatStateSections(axis.states, sections);
    }
  }

  if (block.invariants) {
    const pushCondition = (
      prefix: string[],
      cond: {
        states?: readonly string[];
        axes?: Record<string, readonly string[]>;
        flags?: Record<string, boolean>;
      },
      stmts: JikuStatement[],
    ) => {
      if (cond.states) {
        stmts.push(
          prop([...prefix, "states"], {
            kind: "list",
            items: cond.states.map(encodeSymbolOrString),
          }),
        );
      }
      if (cond.axes) {
        for (const [axisId, axisStates] of Object.entries(cond.axes)) {
          stmts.push(
            prop([...prefix, "axes", axisId], {
              kind: "list",
              items: axisStates.map(encodeSymbolOrString),
            }),
          );
        }
      }
      if (cond.flags) {
        for (const [flagId, flagVal] of Object.entries(cond.flags)) {
          stmts.push(
            prop([...prefix, "flags", flagId], {
              kind: "boolean",
              value: flagVal,
            }),
          );
        }
      }
    };

    for (const inv of block.invariants) {
      const stmts: JikuStatement[] = [];
      if (inv.forbid) {
        pushCondition(["forbid"], inv.forbid, stmts);
      }
      if (inv.precedence) {
        pushCondition(["precedence", "target"], inv.precedence.target, stmts);
        pushCondition(["precedence", "requires"], inv.precedence.requires, stmts);
      }
      if (inv.eventually) {
        pushCondition(["eventually", "from"], inv.eventually.from, stmts);
        pushCondition(["eventually", "target"], inv.eventually.target, stmts);
      }
      if (inv.irreversible) {
        pushCondition(["irreversible", "when"], inv.irreversible.when, stmts);
        if (inv.irreversible.forbid_after) {
          pushCondition(
            ["irreversible", "forbid_after"],
            inv.irreversible.forbid_after,
            stmts,
          );
        }
      }
      sections.push({
        kind: "invariant",
        id: inv.id,
        ...(inv.description !== undefined ? { title: inv.description } : {}),
        statements: stmts,
      });
    }
  }

  return makeBlockNode(block, topStatements, sections);
}
