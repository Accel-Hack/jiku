import type {
  BlockOf,
  ItemScope,
  ScreenFlowView,
  ScreenTransitionTrigger,
} from "@jiku-lang/jiku/document";
import { specAssetContentTypeForFilename } from "@jiku-lang/jiku/asset";
import {
  formatCodeReference,
  isHttpReference,
  parseCodeReference,
  parseExternalReference,
  parseSpecReference,
} from "@jiku-lang/jiku/spec-link";
import {
  screenKindLabels,
  screenScopeLabels,
  screenTransitionTriggerLabels,
} from "@jiku-lang/jiku/presentation";
import type {
  DiagramInspectorPayload,
  InspectorField,
  InspectorItem,
  InspectorLink,
  InspectorTable,
  ResolveInspectorHref,
} from "./inspector-model";

type ScreenFlow = BlockOf<"screen_flow">;

export const UNGROUPED_AREA_ID = "__ungrouped__";
export const SCREEN_FLOW_AUTO_OVERVIEW_MIN_SCREENS = 16;
export const SCREEN_FLOW_SEARCH_MIN_SCREENS = 8;

export const screenProgressLabels: Record<string, string> = {
  todo: "未着手",
  in_progress: "実装中",
  done: "実装済",
};

export const transitionToneLabels: Record<string, string> = {
  normal: "通常遷移",
  error: "エラー・異常系",
  secondary: "補助・戻り",
};

export const screenFlowViewLabels: Record<ScreenFlowView, string> = {
  overview: "領域マップ",
  interactive: "画面マップ",
  focus: "紙芝居",
  matrix: "画面・遷移一覧",
};

export type ResolvedJourneyStep = {
  screenId: string;
  screenTitle: string;
  edgeIndex: number | null;
  condition?: string;
};

export type HtmlMockAction = {
  label: string;
  goto?: string;
  specRef?: string;
};

export type ScreenFlowAreaSummary = {
  id: string;
  title: string;
  description?: string;
  colorIndex: number;
  screenIds: string[];
  screenCount: number;
  pageCount: number;
  overlayCount: number;
  hubCount: number;
  doneCount: number;
  inProgressCount: number;
  todoCount: number;
  internalTransitionCount: number;
  externalOutCount: number;
  externalInCount: number;
  externalRefCount: number;
};

export type ScreenFlowAreaEdgeTransition = {
  index: number;
  from: string;
  fromTitle: string;
  to: string;
  toTitle: string;
  condition: string;
  action?: string;
  tone: "normal" | "error" | "secondary";
  trigger: ScreenTransitionTrigger;
  isHub: boolean;
  isOverlay: boolean;
};

export type ScreenFlowAreaEdge = {
  key: string;
  fromArea: string;
  toArea: string;
  count: number;
  normalCount: number;
  errorCount: number;
  secondaryCount: number;
  hubCount: number;
  transitions: ScreenFlowAreaEdgeTransition[];
};

export type ScreenFlowAreaModel = {
  areas: ScreenFlowAreaSummary[];
  areaByScreenId: Map<string, string>;
  areaTitleById: Map<string, string>;
  areaEdges: ScreenFlowAreaEdge[];
};

export type ScreenFlowClientMockAction = {
  label: string;
  goto: string;
  tone?: "primary" | "secondary" | "danger";
  x?: number;
  y?: number;
};

type ScreenFlowClientHotspot = {
  x: number;
  y: number;
  width?: number;
  height?: number;
  label?: string;
};

export type ScreenFlowClientScreen = {
  id: string;
  title: string;
  area?: string;
  areaTitle?: string;
  areaColorIndex?: number;
  scope: ItemScope;
  path?: string;
  kind?: string;
  kindLabel?: string;
  summary?: string;
  roles?: string[];
  progress?: string;
  progressLabel?: string;
  imageUrl?: string;
  imageAlt?: string;
  preview?: { heading: string; body: string };
  ref?: string;
  refHref?: string;
  refLabel?: string;
  href: string;
  mockActions: ScreenFlowClientMockAction[];
};

export type ScreenFlowClientTransition = {
  index: number;
  from: string;
  to?: string;
  toRef?: string;
  toHref?: string;
  toLabel: string;
  condition: string;
  action?: string;
  tone: "normal" | "error" | "secondary";
  trigger: ScreenTransitionTrigger;
  triggerLabel: string;
  hotspot?: ScreenFlowClientHotspot;
  isExternal: boolean;
};

function isOverlayKind(kind?: string): boolean {
  return kind === "modal" || kind === "drawer" || kind === "dialog";
}

export function formatExternalTargetLabel(ref: string, label?: string): string {
  if (label) return label;
  const spec = parseSpecReference(ref);
  if (spec) {
    return spec.anchor ? `${spec.key}#${spec.anchor}` : spec.key;
  }
  const external = parseExternalReference(ref);
  if (external) {
    const path = external.subkey
      ? `${external.key}/${external.subkey}`
      : external.key;
    return external.anchor ? `${path}#${external.anchor}` : path;
  }
  const code = parseCodeReference(ref);
  if (code) {
    return formatCodeReference(code);
  }
  return ref;
}

export function resolveScreenFlowAreas(block: ScreenFlow): ScreenFlowAreaModel {
  const hasExplicitAreas = Boolean(block.groups && block.groups.length > 0);
  if (!hasExplicitAreas) {
    return {
      areas: [],
      areaByScreenId: new Map(),
      areaTitleById: new Map(),
      areaEdges: [],
    };
  }

  const orderedDefs: { id: string; title: string; description?: string }[] = [];
  const seen = new Set<string>();
  for (const area of block.groups ?? []) {
    orderedDefs.push({
      id: area.id,
      title: area.title,
      description: area.description,
    });
    seen.add(area.id);
  }

  const hasUngrouped = block.screens.some((s) => !s.group);
  if (hasUngrouped && !seen.has(UNGROUPED_AREA_ID)) {
    orderedDefs.push({ id: UNGROUPED_AREA_ID, title: "未分類" });
    seen.add(UNGROUPED_AREA_ID);
  }

  const areaByScreenId = new Map<string, string>();
  const screenById = new Map(block.screens.map((s) => [s.id, s]));
  const areaTitleById = new Map<string, string>();
  const summaryById = new Map<string, ScreenFlowAreaSummary>();

  orderedDefs.forEach((def, idx) => {
    areaTitleById.set(def.id, def.title);
    summaryById.set(def.id, {
      id: def.id,
      title: def.title,
      ...(def.description ? { description: def.description } : {}),
      colorIndex: idx % 8,
      screenIds: [],
      screenCount: 0,
      pageCount: 0,
      overlayCount: 0,
      hubCount: 0,
      doneCount: 0,
      inProgressCount: 0,
      todoCount: 0,
      internalTransitionCount: 0,
      externalOutCount: 0,
      externalInCount: 0,
      externalRefCount: 0,
    });
  });

  for (const screen of block.screens) {
    const areaId = screen.group ?? UNGROUPED_AREA_ID;
    areaByScreenId.set(screen.id, areaId);
    const summary = summaryById.get(areaId);
    if (!summary) continue;
    summary.screenIds.push(screen.id);
    summary.screenCount += 1;
    if (isOverlayKind(screen.kind)) summary.overlayCount += 1;
    else summary.pageCount += 1;
    if (screen.scope === "shared") summary.hubCount += 1;
    if (screen.progress === "done") summary.doneCount += 1;
    else if (screen.progress === "in_progress") summary.inProgressCount += 1;
    else if (screen.progress === "todo") summary.todoCount += 1;
  }

  const edgeMap = new Map<string, ScreenFlowAreaEdge>();
  block.transitions.forEach((tr, index) => {
    const fromArea = areaByScreenId.get(tr.from);
    if (!fromArea) return;
    const fromScreen = screenById.get(tr.from);
    const fromSummary = summaryById.get(fromArea);

    if (tr.to_ref) {
      if (fromSummary) fromSummary.externalRefCount += 1;
      return;
    }
    if (!tr.to) return;
    const toArea = areaByScreenId.get(tr.to);
    if (!toArea) return;

    if (fromArea === toArea) {
      if (fromSummary) fromSummary.internalTransitionCount += 1;
      return;
    }

    const toScreen = screenById.get(tr.to);
    const toSummary = summaryById.get(toArea);
    if (fromSummary) fromSummary.externalOutCount += 1;
    if (toSummary) toSummary.externalInCount += 1;

    const key = `${fromArea}->${toArea}`;
    const tone = tr.tone ?? "normal";
    const isHub =
      fromScreen?.scope === "shared" || toScreen?.scope === "shared";
    const isOverlay =
      isOverlayKind(fromScreen?.kind) || isOverlayKind(toScreen?.kind);

    let edge = edgeMap.get(key);
    if (!edge) {
      edge = {
        key,
        fromArea,
        toArea,
        count: 0,
        normalCount: 0,
        errorCount: 0,
        secondaryCount: 0,
        hubCount: 0,
        transitions: [],
      };
      edgeMap.set(key, edge);
    }
    edge.count += 1;
    if (tone === "error") edge.errorCount += 1;
    else if (tone === "secondary") edge.secondaryCount += 1;
    else edge.normalCount += 1;
    if (isHub) edge.hubCount += 1;
    edge.transitions.push({
      index,
      from: tr.from,
      fromTitle: fromScreen?.title ?? tr.from,
      to: tr.to,
      toTitle: toScreen?.title ?? tr.to,
      condition: tr.condition,
      ...(tr.action ? { action: tr.action } : {}),
      tone,
      trigger: tr.trigger ?? "ui",
      isHub,
      isOverlay,
    });
  });

  // Preserve defined order; exclude empty areas unless explicitly declared in block.groups
  const areas = orderedDefs.flatMap((def) => {
    const summary = summaryById.get(def.id);
    if (!summary) return [];
    return hasExplicitAreas || summary.screenCount > 0 ? [summary] : [];
  });

  return {
    areas,
    areaByScreenId,
    areaTitleById,
    areaEdges: [...edgeMap.values()],
  };
}

export function resolveDefaultScreenFlowView(
  block: ScreenFlow,
  areaCount: number,
): ScreenFlowView {
  const preferredView = block.display?.view;
  if (preferredView) {
    if (preferredView === "overview" && areaCount < 2) {
      return "interactive";
    }
    return preferredView;
  }
  if (
    areaCount >= 2 &&
    block.screens.length >= SCREEN_FLOW_AUTO_OVERVIEW_MIN_SCREENS
  ) {
    return "overview";
  }
  return "interactive";
}

function buildExternalRefInspectorLink(
  label: string,
  ref: string,
  resolveLink: ResolveInspectorHref,
): InspectorLink | null {
  const spec = parseSpecReference(ref);
  if (spec) {
    return {
      label,
      href: resolveLink(ref),
      specRef: ref,
      actionType: "spec",
    };
  }
  if (isHttpReference(ref)) {
    return {
      label,
      href: ref,
      actionType: "external",
    };
  }
  return null;
}

export function buildScreenFlowInspectorPayload(
  block: ScreenFlow,
  resolveLink: ResolveInspectorHref,
  hrefForScreen: (screenId: string) => string,
  resolveImage?: (asset: string) => string,
): DiagramInspectorPayload {
  const titles = new Map(block.screens.map((s) => [s.id, s.title]));
  const areaModel = resolveScreenFlowAreas(block);
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const screen of block.screens) {
    const incoming = block.transitions.filter((t) => t.to === screen.id);
    const outgoing = block.transitions.filter((t) => t.from === screen.id);
    const areaId = areaModel.areaByScreenId.get(screen.id);
    const areaTitle = areaId ? areaModel.areaTitleById.get(areaId) : undefined;
    const fields: InspectorField[] = [
      { label: "画面 ID", value: screen.id, code: true },
    ];
    if (areaTitle) {
      fields.push({ label: "領域", value: areaTitle });
    }
    if (screen.scope === "shared") {
      fields.push({ label: "スコープ", value: screenScopeLabels.shared });
    }
    if (screen.path) {
      fields.push({ label: "パス", value: screen.path, code: true });
    }
    if (screen.kind) {
      fields.push({ label: "種別", value: screenKindLabels[screen.kind] });
    }
    if (screen.progress) {
      fields.push({
        label: "進捗",
        value: screenProgressLabels[screen.progress] ?? screen.progress,
      });
    }
    if (screen.roles?.length) {
      fields.push({ label: "対象ロール", value: screen.roles.join(" / ") });
    }
    if (screen.ref) {
      const codeRef = parseCodeReference(screen.ref);
      if (codeRef) {
        fields.push({
          label: "実装参照",
          value: formatCodeReference(codeRef),
          code: true,
        });
      }
    }

    const tables: InspectorTable[] = [];
    if (incoming.length) {
      tables.push({
        title: `この画面への遷移（${incoming.length}件）`,
        columns: ["遷移元", "条件", "種別"],
        rows: incoming.map((t) => [
          titles.get(t.from) ?? t.from,
          t.condition,
          transitionToneLabels[t.tone ?? "normal"] ?? "通常遷移",
        ]),
      });
    }
    if (outgoing.length) {
      tables.push({
        title: `この画面からの遷移（${outgoing.length}件）`,
        columns: ["操作 / 条件", "遷移先", "種別"],
        rows: outgoing.map((t) => [
          t.action ? `${t.action}（${t.condition}）` : t.condition,
          t.to
            ? (titles.get(t.to) ?? t.to)
            : formatExternalTargetLabel(t.to_ref ?? "", t.to_title),
          transitionToneLabels[t.tone ?? "normal"] ?? "通常遷移",
        ]),
      });
    }

    const links: InspectorLink[] = [];
    const seenScreens = new Set<string>();
    for (const ma of screen.mock_actions ?? []) {
      const targetTitle = titles.get(ma.goto) ?? ma.goto;
      seenScreens.add(`${ma.title}\0${ma.goto}`);
      links.push({
        label: `${ma.title}（${targetTitle}へ）`,
        href: hrefForScreen(ma.goto),
        nodeKey: ma.goto,
        actionType: "screen",
      });
    }
    for (const t of outgoing) {
      if (t.to) {
        if (!t.action) continue;
        const key = `${t.action}\0${t.to}`;
        if (seenScreens.has(key)) continue;
        const targetTitle = titles.get(t.to) ?? t.to;
        links.push({
          label: `${t.action}（${targetTitle}へ）`,
          href: hrefForScreen(t.to),
          nodeKey: t.to,
          actionType: "screen",
        });
      } else if (t.to_ref) {
        const targetLabel = formatExternalTargetLabel(t.to_ref, t.to_title);
        const linkLabel = t.action
          ? `${t.action}（外部: ${targetLabel}）`
          : `外部遷移: ${targetLabel}`;
        const extLink = buildExternalRefInspectorLink(
          linkLabel,
          t.to_ref,
          resolveLink,
        );
        if (extLink) links.push(extLink);
      }
    }
    if (screen.ref) {
      const spec = parseSpecReference(screen.ref);
      const label = spec
        ? `詳細仕様: ${spec.anchor ? `${spec.key}#${spec.anchor}` : spec.key}`
        : "詳細仕様リンク";
      const refLink = buildExternalRefInspectorLink(
        label,
        screen.ref,
        resolveLink,
      );
      if (refLink) links.push(refLink);
    }

    const badgeParts = [
      areaTitle ?? null,
      screen.scope === "shared" ? screenScopeLabels.shared : null,
      screen.kind ? screenKindLabels[screen.kind] : null,
      screen.progress ? screenProgressLabels[screen.progress] : null,
    ].filter(Boolean);

    const imageUrl =
      screen.asset &&
      resolveImage &&
      specAssetContentTypeForFilename(screen.asset) !== null
        ? resolveImage(screen.asset)
        : undefined;

    nodes[screen.id] = {
      key: `${block.id}:screen:${screen.id}`,
      kind: "画面",
      title: screen.title,
      subtitle: screen.path,
      badge: badgeParts.length ? badgeParts.join(" · ") : undefined,
      imageUrl,
      imageAlt: screen.preview?.heading ?? screen.title,
      summary:
        screen.summary ??
        screen.preview?.body ??
        `遷移元 ${incoming.length} 件 / 遷移先 ${outgoing.length} 件`,
      details:
        screen.preview && screen.summary
          ? `${screen.preview.heading}\n${screen.preview.body}`
          : undefined,
      fields,
      tables: tables.length ? tables : undefined,
      links: links.length ? links : undefined,
    };
  }

  block.transitions.forEach((t, idx) => {
    const fromTitle = titles.get(t.from) ?? t.from;
    const toTitle = t.to
      ? (titles.get(t.to) ?? t.to)
      : formatExternalTargetLabel(t.to_ref ?? "", t.to_title);
    const edgeLinks: InspectorLink[] = [
      {
        label: `遷移元: ${fromTitle}`,
        href: hrefForScreen(t.from),
        nodeKey: t.from,
        actionType: "screen",
      },
    ];
    if (t.to) {
      edgeLinks.push({
        label: `遷移先: ${toTitle}`,
        href: hrefForScreen(t.to),
        nodeKey: t.to,
        actionType: "screen",
      });
    } else if (t.to_ref) {
      const extLink = buildExternalRefInspectorLink(
        `外部遷移先: ${toTitle}`,
        t.to_ref,
        resolveLink,
      );
      if (extLink) edgeLinks.push(extLink);
    }

    const trTrigger = t.trigger ?? "ui";
    const trTriggerLabel = screenTransitionTriggerLabels[trTrigger];
    const toneLabel = transitionToneLabels[t.tone ?? "normal"] ?? "通常遷移";
    edges[String(idx)] = {
      key: `${block.id}:transition:${idx}`,
      kind: t.to_ref ? "外部画面遷移" : "画面遷移",
      title: `${fromTitle} → ${toTitle}`,
      badge:
        trTrigger !== "ui" ? `${trTriggerLabel} · ${toneLabel}` : toneLabel,
      summary: t.action ? `操作「${t.action}」: ${t.condition}` : t.condition,
      fields: [
        { label: "遷移元", value: fromTitle },
        {
          label: "遷移先",
          value: toTitle,
          code: Boolean(t.to_ref && !t.to_title),
        },
        ...(trTrigger !== "ui"
          ? [{ label: "トリガー", value: trTriggerLabel }]
          : []),
        { label: "条件", value: t.condition },
        ...(t.action ? [{ label: "操作ラベル", value: t.action }] : []),
        ...(t.to_ref
          ? [{ label: "外部参照", value: t.to_ref, code: true }]
          : []),
      ],
      links: edgeLinks,
    };
  });

  return {
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    nodes,
    edges,
  };
}

export function buildScreenFlowAreaEdgeInspectors(
  block: ScreenFlow,
  areaModel: ScreenFlowAreaModel,
  hrefForScreen: (screenId: string) => string,
): Record<string, InspectorItem> {
  const result: Record<string, InspectorItem> = {};
  for (const edge of areaModel.areaEdges) {
    const fromTitle =
      areaModel.areaTitleById.get(edge.fromArea) ?? edge.fromArea;
    const toTitle = areaModel.areaTitleById.get(edge.toArea) ?? edge.toArea;
    const seenTargets = new Set<string>();
    const links: InspectorLink[] = [];
    for (const tr of edge.transitions) {
      if (!seenTargets.has(tr.from) && links.length < 12) {
        seenTargets.add(tr.from);
        links.push({
          label: `起点: ${tr.fromTitle}`,
          href: hrefForScreen(tr.from),
          nodeKey: tr.from,
          actionType: "screen",
        });
      }
      if (!seenTargets.has(tr.to) && links.length < 12) {
        seenTargets.add(tr.to);
        links.push({
          label: `遷移先: ${tr.toTitle}`,
          href: hrefForScreen(tr.to),
          nodeKey: tr.to,
          actionType: "screen",
        });
      }
    }
    result[edge.key] = {
      key: `${block.id}:area-edge:${edge.key}`,
      kind: "領域間遷移",
      title: `${fromTitle} → ${toTitle}`,
      badge: `${edge.count} 件の遷移`,
      summary: `${fromTitle} 領域から ${toTitle} 領域へ向かう画面遷移の一覧です。`,
      fields: [
        { label: "遷移元領域", value: fromTitle },
        { label: "遷移先領域", value: toTitle },
        { label: "合計遷移数", value: `${edge.count} 件` },
        ...(edge.errorCount > 0
          ? [{ label: "エラー遷移", value: `${edge.errorCount} 件` }]
          : []),
        ...(edge.hubCount > 0
          ? [{ label: "共通ハブ経由", value: `${edge.hubCount} 件` }]
          : []),
      ],
      tables: [
        {
          title: `画面遷移の内訳（${edge.transitions.length}件）`,
          columns: ["遷移元画面", "操作 / 条件", "遷移先画面", "種別"],
          rows: edge.transitions.map((tr) => [
            tr.fromTitle,
            tr.action ? `${tr.action}（${tr.condition}）` : tr.condition,
            tr.toTitle,
            transitionToneLabels[tr.tone] ?? "通常遷移",
          ]),
        },
      ],
      links: links.length ? links : undefined,
    };
  }
  return result;
}

export function buildScreenFlowClientRecords(
  block: ScreenFlow,
  areaModel: ScreenFlowAreaModel,
  resolveLink: ResolveInspectorHref,
  hrefForScreen: (screenId: string) => string,
  resolveImage?: (asset: string) => string,
): {
  screens: Record<string, ScreenFlowClientScreen>;
  screenOrder: string[];
  transitions: ScreenFlowClientTransition[];
} {
  const areaColorById = new Map(
    areaModel.areas.map((a) => [a.id, a.colorIndex]),
  );
  const titleById = new Map(block.screens.map((s) => [s.id, s.title]));
  const screens: Record<string, ScreenFlowClientScreen> = {};
  const screenOrder: string[] = [];

  for (const screen of block.screens) {
    screenOrder.push(screen.id);
    const areaId = areaModel.areaByScreenId.get(screen.id);
    const areaTitle = areaId ? areaModel.areaTitleById.get(areaId) : undefined;
    const imageUrl =
      screen.asset &&
      resolveImage &&
      specAssetContentTypeForFilename(screen.asset) !== null
        ? resolveImage(screen.asset)
        : undefined;

    let refHref: string | undefined;
    let refLabel: string | undefined;
    if (screen.ref) {
      const parsed = parseSpecReference(screen.ref);
      const external = parsed ? undefined : parseExternalReference(screen.ref);
      if (parsed) {
        refHref = resolveLink(screen.ref);
        refLabel = parsed.anchor
          ? `${parsed.key}#${parsed.anchor}`
          : parsed.key;
      } else if (external) {
        refHref = resolveLink(screen.ref) || undefined;
        refLabel = formatExternalTargetLabel(screen.ref);
      } else if (isHttpReference(screen.ref)) {
        refHref = screen.ref;
        refLabel = screen.ref;
      } else {
        const codeRef = parseCodeReference(screen.ref);
        if (codeRef) {
          refLabel = formatCodeReference(codeRef);
        }
      }
    }

    screens[screen.id] = {
      id: screen.id,
      title: screen.title,
      ...(areaId ? { area: areaId } : {}),
      ...(areaTitle ? { areaTitle } : {}),
      ...(areaId !== undefined
        ? { areaColorIndex: areaColorById.get(areaId) ?? 0 }
        : {}),
      scope: screen.scope ?? "local",
      ...(screen.path ? { path: screen.path } : {}),
      ...(screen.kind
        ? { kind: screen.kind, kindLabel: screenKindLabels[screen.kind] }
        : {}),
      ...(screen.summary ? { summary: screen.summary } : {}),
      ...(screen.roles?.length ? { roles: [...screen.roles] } : {}),
      ...(screen.progress
        ? {
            progress: screen.progress,
            progressLabel:
              screenProgressLabels[screen.progress] ?? screen.progress,
          }
        : {}),
      ...(imageUrl
        ? { imageUrl, imageAlt: screen.preview?.heading ?? screen.title }
        : {}),
      ...(screen.preview ? { preview: screen.preview } : {}),
      ...(screen.ref ? { ref: screen.ref } : {}),
      ...(refHref ? { refHref } : {}),
      ...(refLabel ? { refLabel } : {}),
      href: hrefForScreen(screen.id),
      mockActions: (screen.mock_actions ?? []).map((ma) => ({
        label: ma.title,
        goto: ma.goto,
        ...(ma.tone ? { tone: ma.tone } : {}),
        ...(ma.x !== undefined && ma.y !== undefined
          ? { x: ma.x, y: ma.y }
          : {}),
      })),
    };
  }

  const transitions: ScreenFlowClientTransition[] = block.transitions.map(
    (tr, index) => {
      const trigger = tr.trigger ?? "ui";
      const triggerLabel = screenTransitionTriggerLabels[trigger];
      let hotspot: ScreenFlowClientHotspot | undefined = tr.hotspot
        ? {
            x: tr.hotspot.x,
            y: tr.hotspot.y,
            ...(tr.hotspot.width !== undefined
              ? { width: tr.hotspot.width }
              : {}),
            ...(tr.hotspot.height !== undefined
              ? { height: tr.hotspot.height }
              : {}),
            ...(tr.hotspot.title ? { label: tr.hotspot.title } : {}),
          }
        : undefined;
      if (!hotspot && trigger === "ui" && tr.to) {
        const srcMockActions = screens[tr.from]?.mockActions ?? [];
        const withCoords = srcMockActions.filter(
          (ma) => ma.goto === tr.to && ma.x !== undefined && ma.y !== undefined,
        );
        const matched =
          withCoords.find((ma) => !tr.action || ma.label === tr.action) ??
          (withCoords.length === 1 ? withCoords[0] : undefined);
        if (matched && matched.x !== undefined && matched.y !== undefined) {
          hotspot = { x: matched.x, y: matched.y, label: matched.label };
        }
      }
      if (tr.to_ref) {
        const parsed = parseSpecReference(tr.to_ref);
        const external = parsed ? undefined : parseExternalReference(tr.to_ref);
        const toHref = parsed
          ? resolveLink(tr.to_ref)
          : external
            ? resolveLink(tr.to_ref) || undefined
            : isHttpReference(tr.to_ref)
              ? tr.to_ref
              : undefined;
        return {
          index,
          from: tr.from,
          toRef: tr.to_ref,
          ...(toHref ? { toHref } : {}),
          toLabel: formatExternalTargetLabel(tr.to_ref, tr.to_title),
          condition: tr.condition,
          ...(tr.action ? { action: tr.action } : {}),
          tone: tr.tone ?? "normal",
          trigger,
          triggerLabel,
          ...(hotspot ? { hotspot } : {}),
          isExternal: true,
        };
      }
      const targetId = tr.to ?? "";
      return {
        index,
        from: tr.from,
        to: targetId,
        toLabel: titleById.get(targetId) ?? targetId,
        condition: tr.condition,
        ...(tr.action ? { action: tr.action } : {}),
        tone: tr.tone ?? "normal",
        trigger,
        triggerLabel,
        ...(hotspot ? { hotspot } : {}),
        isExternal: false,
      };
    },
  );

  return { screens, screenOrder, transitions };
}

export function resolveJourneySteps(
  block: ScreenFlow,
  journeyId: string,
): ResolvedJourneyStep[] {
  const journey = block.journeys?.find((j) => j.id === journeyId);
  if (!journey) return [];
  const titles = new Map(block.screens.map((s) => [s.id, s.title]));
  const result: ResolvedJourneyStep[] = [];
  for (let i = 0; i < journey.steps.length; i++) {
    const screenId = journey.steps[i]!;
    let edgeIndex: number | null = null;
    let condition: string | undefined;
    if (i > 0) {
      const prev = journey.steps[i - 1]!;
      const idx = block.transitions.findIndex(
        (t) => t.from === prev && t.to === screenId,
      );
      if (idx !== -1) {
        edgeIndex = idx;
        condition = block.transitions[idx]?.condition;
      }
    }
    result.push({
      screenId,
      screenTitle: titles.get(screenId) ?? screenId,
      edgeIndex,
      condition,
    });
  }
  return result;
}

const VALID_GOTO_ID = /^[A-Za-z][A-Za-z0-9_-]*$/;
const HTML_TAG_WITH_ATTRS =
  /<([a-z][a-z0-9-]*)\b([^>]*)\b(data-goto|data-spec-ref)\s*=\s*(?:"([^"]+)"|'([^']+)')([^>]*)>([\s\S]*?)<\/\1>/gi;

export function extractHtmlMockActions(source: string): HtmlMockAction[] {
  const actions: HtmlMockAction[] = [];
  const seen = new Set<string>();
  for (const match of source.matchAll(HTML_TAG_WITH_ATTRS)) {
    const attrName = (match[3] ?? "").toLowerCase();
    const attrVal = (match[4] ?? match[5] ?? "").trim();
    const innerText = (match[7] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!attrVal) continue;
    if (attrName === "data-goto") {
      if (!VALID_GOTO_ID.test(attrVal)) continue;
      const key = `goto:${attrVal}:${innerText}`;
      if (seen.has(key)) continue;
      seen.add(key);
      actions.push({
        label: innerText || `画面 ${attrVal} へ`,
        goto: attrVal,
      });
    } else if (attrName === "data-spec-ref") {
      const parsed = parseSpecReference(attrVal);
      if (!parsed) continue;
      const key = `ref:${attrVal}:${innerText}`;
      if (seen.has(key)) continue;
      seen.add(key);
      actions.push({
        label:
          innerText ||
          (parsed.anchor ? `${parsed.key}#${parsed.anchor}` : parsed.key),
        specRef: attrVal,
      });
    }
  }
  return actions;
}
