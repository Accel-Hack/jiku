import { isBareIdent } from "../../../core/formatter";
import type {
  JikuBlockNode,
  JikuEdgeStatement,
  JikuObjectValue,
  JikuPropertyEntry,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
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
  encodeAssetValue,
  encodeRefValue,
  encodeString,
  encodeSymbolOrString,
  entry,
  formatInlineObjectFromEntries,
  makeBlockNode,
  mergeSafeAttrs,
  parseInlineAttrsRecord,
  prop,
  readArrayProperty,
  readRecordList,
  recordSpan,
  requireDirectedEdge,
  resolveJikuRef,
} from "./shared";

type StateTransitionsBlock = BlockOf<"state_transitions">;
type ScreenFlowBlock = BlockOf<"screen_flow">;

const STATE_CREATION_PROTECTED = new Set(["to", "event"]);
const STATE_EDGE_PROTECTED = new Set(["from", "to", "event"]);
const SCREEN_EDGE_PROTECTED = new Set(["from", "to", "to_ref", "condition"]);
const EXTENDED_REF_URI_PATTERN = /^(?:spec|code|https?):\/\//i;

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
  if (graph.creation_transitions) {
    for (const edge of graph.creation_transitions) {
      const attrEntries: JikuPropertyEntry[] = [];
      if (edge.guard !== undefined) {
        attrEntries.push(entry("guard", encodeString(edge.guard)));
      }
      encodeRequiresEntries(edge.requires, attrEntries);
      encodeSetFlagsEntries(edge.set_flags, attrEntries);
      if (edge.sync !== undefined) {
        attrEntries.push(entry("sync", encodeSymbolOrString(edge.sync)));
      }
      if (edge.ref !== undefined) {
        attrEntries.push(entry("ref", encodeRefValue(edge.ref)));
      }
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
    if (edge.guard !== undefined) {
      attrEntries.push(entry("guard", encodeString(edge.guard)));
    }
    encodeRequiresEntries(edge.requires, attrEntries);
    encodeSetFlagsEntries(edge.set_flags, attrEntries);
    if (edge.sync !== undefined) {
      attrEntries.push(entry("sync", encodeSymbolOrString(edge.sync)));
    }
    if (edge.ref !== undefined) {
      attrEntries.push(entry("ref", encodeRefValue(edge.ref)));
    }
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
    for (const inv of block.invariants) {
      const stmts: JikuStatement[] = [];
      if ("states" in inv.forbid && inv.forbid.states) {
        stmts.push(
          prop(["forbid", "states"], {
            kind: "list",
            items: inv.forbid.states.map(encodeSymbolOrString),
          }),
        );
      }
      if ("axes" in inv.forbid && inv.forbid.axes) {
        for (const [axisId, axisStates] of Object.entries(inv.forbid.axes)) {
          stmts.push(
            prop(["forbid", "axes", axisId], {
              kind: "list",
              items: axisStates.map(encodeSymbolOrString),
            }),
          );
        }
      }
      if (inv.forbid.flags) {
        for (const [flagId, flagVal] of Object.entries(inv.forbid.flags)) {
          stmts.push(
            prop(["forbid", "flags", flagId], {
              kind: "boolean",
              value: flagVal,
            }),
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

function normalizeHotspot(
  raw: unknown,
  ctx: JikuConvertContext,
  path: string,
  span?: JikuObjectValue["span"],
): unknown {
  if (Array.isArray(raw)) {
    if (raw.length === 2) {
      return { x: raw[0], y: raw[1] };
    }
    if (raw.length === 4) {
      return { x: raw[0], y: raw[1], width: raw[2], height: raw[3] };
    }
    if (raw.length === 5) {
      return {
        x: raw[0],
        y: raw[1],
        width: raw[2],
        height: raw[3],
        title: raw[4],
      };
    }
    addConvertError(
      ctx,
      "JIKU_HOTSPOT_TUPLE",
      "hotspot タプルは (x, y) または (x, y, width, height) 形式で指定してください。",
      path,
      span,
    );
    return raw;
  }
  return raw;
}

function parseScreenEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (!requireDirectedEdge(stmt, ctx, path)) return null;
  if (stmt.from.kind !== "node") {
    addConvertError(
      ctx,
      "JIKU_SCREEN_EDGE_FROM",
      "画面遷移の遷移元には画面 ID を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  if (attrs.hotspot !== undefined) {
    attrs.hotspot = normalizeHotspot(
      attrs.hotspot,
      ctx,
      `${path}.hotspot`,
      stmt.attrs?.span,
    );
  }
  const condition =
    stmt.label ??
    (typeof attrs.condition === "string" ? attrs.condition : undefined);
  if (stmt.label === undefined) {
    delete attrs.condition;
  }

  const out: Record<string, unknown> = {
    from: stmt.from.value,
  };
  if (stmt.to.kind === "node") {
    if (EXTENDED_REF_URI_PATTERN.test(stmt.to.value)) {
      ctx.references.push({
        path: `${path}.to_ref`,
        raw: stmt.to.value,
        resolved: stmt.to.value,
        ...(stmt.span ? { span: stmt.span } : {}),
      });
      out.to_ref = stmt.to.value;
    } else {
      out.to = stmt.to.value;
    }
  } else if (stmt.to.kind === "ref") {
    const resolved = resolveJikuRef(stmt.to.value, false, ctx.currentSpecKey);
    ctx.references.push({
      path: `${path}.to_ref`,
      raw: `&${stmt.to.value}`,
      resolved,
      ...(stmt.span ? { span: stmt.span } : {}),
    });
    out.to_ref = resolved;
  } else {
    addConvertError(
      ctx,
      "JIKU_SCREEN_EDGE_TO",
      "画面遷移の遷移先には画面 ID または &参照 を指定してください。",
      path,
      stmt.span,
    );
    return null;
  }
  if (condition !== undefined) out.condition = condition;
  mergeSafeAttrs(
    out,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    SCREEN_EDGE_PROTECTED,
  );
  return out;
}

export function jikuToScreenFlow(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowed = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowed);

  const groups = readRecordList(obj, "groups", ctx, basePath);
  const screens = readRecordList(obj, "screens", ctx, basePath);
  const transitions = readRecordList(obj, "transitions", ctx, basePath);
  const journeys = readRecordList(obj, "journeys", ctx, basePath);

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      const parsed = parseScreenEdge(
        stmt,
        ctx,
        `${basePath}.transitions.${transitions.length}`,
      );
      if (parsed) transitions.push(parsed);
    }
  }

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "group") {
      const gPath = `${basePath}.groups.${groups.length}`;
      const grp = lowerSectionHeader(sec, idAndTitleFields, ctx, gPath);
      applyEntriesAndProperties(grp, sec.attrs, sec.statements, ctx, gPath);
      groups.push(grp);
    } else if (kind === "screen") {
      const sPath = `${basePath}.screens.${screens.length}`;
      const scr = lowerSectionHeader(sec, idAndTitleFields, ctx, sPath);
      // Allow trailing edges directly after the last [screen] as shorthand
      applyEntriesAndProperties(scr, sec.attrs, sec.statements, ctx, sPath, {
        allowedKinds: allowed,
      });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseScreenEdge(
            stmt,
            ctx,
            `${basePath}.transitions.${transitions.length}`,
          );
          if (parsed) transitions.push(parsed);
        }
      }
      screens.push(scr);
    } else if (kind === "mock_action") {
      const lastScreen = screens[screens.length - 1];
      if (!lastScreen) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_MOCK_ACTION",
          "[mock_action] は [screen #id] の直後に記述してください。",
          basePath,
          sec.span,
        );
        continue;
      }
      const list = readArrayProperty(lastScreen, "mock_actions", ctx, `${basePath}.screens.${screens.length - 1}`);
      const maPath = `${basePath}.screens.${screens.length - 1}.mock_actions.${list.length}`;
      const ma = lowerSectionHeader(sec, { title: "title" }, ctx, maPath);
      applyEntriesAndProperties(ma, sec.attrs, sec.statements, ctx, maPath);
      list.push(ma);
      lastScreen.mock_actions = list;
    } else if (kind === "journey") {
      const jPath = `${basePath}.journeys.${journeys.length}`;
      const journey = lowerSectionHeader(sec, idAndTitleFields, ctx, jPath);
      applyEntriesAndProperties(journey, sec.attrs, sec.statements, ctx, jPath);
      journeys.push(journey);
    } else if (kind === "transitions") {
      validateEdgeSectionHeader(sec, ctx, basePath);
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseScreenEdge(
            stmt,
            ctx,
            `${basePath}.transitions.${transitions.length}`,
          );
          if (parsed) transitions.push(parsed);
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
        `screen_flow ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (groups.length > 0) obj.groups = groups;
  obj.screens = screens;
  obj.transitions = transitions;
  if (journeys.length > 0) obj.journeys = journeys;
  return obj;
}

function encodeHotspotValue(
  hotspot: NonNullable<ScreenFlowBlock["transitions"][number]["hotspot"]>,
): JikuValue {
  if (hotspot.title === undefined) {
    if (hotspot.width !== undefined && hotspot.height !== undefined) {
      return {
        kind: "tuple",
        items: [
          { kind: "number", value: hotspot.x },
          { kind: "number", value: hotspot.y },
          { kind: "number", value: hotspot.width },
          { kind: "number", value: hotspot.height },
        ],
      };
    }
    return {
      kind: "tuple",
      items: [
        { kind: "number", value: hotspot.x },
        { kind: "number", value: hotspot.y },
      ],
    };
  }
  const entries: JikuPropertyEntry[] = [
    entry("x", { kind: "number", value: hotspot.x }),
    entry("y", { kind: "number", value: hotspot.y }),
  ];
  if (hotspot.width !== undefined) {
    entries.push(entry("width", { kind: "number", value: hotspot.width }));
  }
  if (hotspot.height !== undefined) {
    entries.push(entry("height", { kind: "number", value: hotspot.height }));
  }
  entries.push(entry("title", encodeString(hotspot.title)));
  return { kind: "object", entries };
}

export function screenFlowToJiku(block: ScreenFlowBlock): JikuBlockNode {
  const topStatements: JikuStatement[] = [];
  if (block.initial !== undefined) {
    topStatements.push(prop("initial", encodeSymbolOrString(block.initial)));
  }

  const sections: JikuSectionNode[] = [];

  if (block.groups) {
    for (const grp of block.groups) {
      const attrs = formatInlineObjectFromEntries(
        grp.description !== undefined
          ? [entry("description", encodeString(grp.description))]
          : [],
      );
      sections.push({
        kind: "group",
        id: grp.id,
        title: grp.title,
        ...(attrs ? { attrs } : {}),
        statements: [],
      });
    }
  }

  for (const scr of block.screens) {
    const stmts: JikuStatement[] = [];
    if (scr.group !== undefined) {
      stmts.push(prop("group", encodeSymbolOrString(scr.group)));
    }
    if (scr.scope !== undefined) {
      stmts.push(prop("scope", encodeSymbolOrString(scr.scope)));
    }
    if (scr.path !== undefined) {
      stmts.push(prop("path", encodeString(scr.path)));
    }
    if (scr.kind !== undefined) {
      stmts.push(prop("kind", encodeSymbolOrString(scr.kind)));
    }
    if (scr.summary !== undefined) {
      stmts.push(prop("summary", encodeString(scr.summary)));
    }
    if (scr.roles) {
      stmts.push(
        prop("roles", {
          kind: "list",
          items: scr.roles.map((r) => encodeString(r)),
        }),
      );
    }
    if (scr.ref !== undefined) {
      stmts.push(prop("ref", encodeRefValue(scr.ref)));
    }
    if (scr.progress !== undefined) {
      stmts.push(prop("progress", encodeSymbolOrString(scr.progress)));
    }
    if (scr.asset !== undefined) {
      stmts.push(prop("asset", encodeAssetValue(scr.asset)));
    }
    if (scr.preview) {
      stmts.push(
        prop(["preview", "heading"], encodeString(scr.preview.heading)),
      );
      stmts.push(prop(["preview", "body"], encodeString(scr.preview.body)));
    }
    if (scr.mock_actions) {
      stmts.push(
        prop("mock_actions", {
          kind: "list",
          items: scr.mock_actions.map((ma) => {
            const maEntries: JikuPropertyEntry[] = [
              entry("title", encodeString(ma.title)),
              entry("goto", encodeSymbolOrString(ma.goto)),
            ];
            if (ma.tone !== undefined) {
              maEntries.push(entry("tone", encodeSymbolOrString(ma.tone)));
            }
            if (ma.x !== undefined) {
              maEntries.push(entry("x", { kind: "number", value: ma.x }));
            }
            if (ma.y !== undefined) {
              maEntries.push(entry("y", { kind: "number", value: ma.y }));
            }
            return { kind: "object", entries: maEntries };
          }),
        }),
      );
    }

    sections.push({
      kind: "screen",
      id: scr.id,
      title: scr.title,
      statements: stmts,
    });
  }

  if (block.transitions.length > 0) {
    const transitionStmts: JikuStatement[] = block.transitions.map((t) => {
      const attrEntries: JikuPropertyEntry[] = [];
      if (t.action !== undefined) {
        attrEntries.push(entry("action", encodeString(t.action)));
      }
      if (t.trigger !== undefined) {
        attrEntries.push(entry("trigger", encodeSymbolOrString(t.trigger)));
      }
      if (t.tone !== undefined) {
        attrEntries.push(entry("tone", encodeSymbolOrString(t.tone)));
      }
      if (t.to_title !== undefined) {
        attrEntries.push(entry("to_title", encodeString(t.to_title)));
      }
      if (t.hotspot !== undefined) {
        attrEntries.push(entry("hotspot", encodeHotspotValue(t.hotspot)));
      }
      const attrs = formatInlineObjectFromEntries(attrEntries);
      let toEndpoint: JikuEdgeStatement["to"];
      if (t.to !== undefined) {
        toEndpoint = { kind: "node", value: t.to };
      } else {
        const refVal = t.to_ref ?? "";
        const encoded = encodeRefValue(refVal);
        toEndpoint =
          encoded.kind === "ref"
            ? { kind: "ref", value: encoded.value }
            : { kind: "node", value: refVal };
      }
      return {
        kind: "edge",
        op: "->",
        from: { kind: "node", value: t.from },
        to: toEndpoint,
        label: t.condition,
        ...(attrs ? { attrs } : {}),
      };
    });
    sections.push({ kind: "transitions", statements: transitionStmts });
  }

  if (block.journeys && block.journeys.length > 0) {
    for (const j of block.journeys) {
      const stepsValue: JikuValue = {
        kind: "list",
        items: j.steps.map(encodeSymbolOrString),
      };
      if (j.description === undefined && j.steps.length <= 8) {
        sections.push({
          kind: "journey",
          id: j.id,
          title: j.title,
          attrs: { kind: "object", entries: [entry("steps", stepsValue)] },
          statements: [],
        });
      } else {
        const stmts: JikuStatement[] = [];
        if (j.description !== undefined) {
          stmts.push(prop("description", encodeString(j.description)));
        }
        stmts.push(prop("steps", stepsValue));
        sections.push({
          kind: "journey",
          id: j.id,
          title: j.title,
          statements: stmts,
        });
      }
    }
  }

  return makeBlockNode(block, topStatements, sections);
}
