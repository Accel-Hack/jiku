import type {
  Block,
  BlockOf,
  SpecBlock,
  SpecDocument,
} from "@jiku-lang/jiku/document";
import { isExtensionBlock } from "@jiku-lang/jiku/protocol";
import { extractHtmlFieldIds } from "@jiku-lang/jiku/field-numbering";
import { stripInlineMarkdown } from "@jiku-lang/jiku/inline-markdown";
import {
  parseExternalReference,
  parseSpecReference,
} from "@jiku-lang/jiku/spec-link";
import {
  cloudServiceCatalog,
  componentStatusLabels,
  connectionTransportLabels,
  dataFlowStageKindLabels,
  infraNodeKindLabels,
  jobKindLabels,
  screenKindLabels,
  tableScopeLabels,
} from "@jiku-lang/jiku/presentation";

export type InspectorField = {
  label: string;
  value: string;
  code?: boolean;
};

export type InspectorLink = {
  label: string;
  href: string;
  specRef?: string;
  externalRef?: string;
  nodeKey?: string;
  actionType?: "spec" | "node" | "screen" | "external" | "ref";
};

export type InspectorTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

export type InspectorItem = {
  key: string;
  kind: string;
  title: string;
  subtitle?: string;
  badge?: string;
  summary?: string;
  details?: string;
  imageUrl?: string;
  imageAlt?: string;
  fields?: InspectorField[];
  tables?: InspectorTable[];
  links?: InspectorLink[];
};

export type DiagramInspectorPayload = {
  blockId: string;
  blockTitle: string;
  blockType: Block["type"];
  nodes: Record<string, InspectorItem>;
  edges: Record<string, InspectorItem>;
};

export type ResolveInspectorHref = (href: string) => string;

export function serializeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function makeRefLink(
  href: string | undefined,
  resolveLink: ResolveInspectorHref,
  label?: string,
): InspectorLink | null {
  if (!href) return null;
  const spec = parseSpecReference(href);
  if (spec) {
    return {
      label: label ?? (spec.anchor ? `${spec.key}#${spec.anchor}` : spec.key),
      href: resolveLink(href),
      specRef: href,
      actionType: "spec",
    };
  }
  const ext = parseExternalReference(href);
  if (ext) {
    const path = ext.subkey ? `${ext.key}/${ext.subkey}` : ext.key;
    const fallback = ext.anchor ? `${path}#${ext.anchor}` : path;
    const target = resolveLink(href);
    const trimmedTarget = typeof target === "string" ? target.trim() : "";
    const safeTarget =
      trimmedTarget.length > 0 &&
      !/[\u0000-\u001f\u007f]/.test(trimmedTarget) &&
      /^(?:https?:\/\/|\/(?![/\\])|\.\.?\/|#)/i.test(trimmedTarget)
        ? trimmedTarget
        : "";
    return {
      label: label ?? fallback,
      href: safeTarget,
      externalRef: href,
      actionType: "ref",
    };
  }
  if (/^https?:\/\//i.test(href)) {
    return {
      label: label ?? href,
      href,
      actionType: "external",
    };
  }
  return null;
}

function pushRef(
  out: InspectorLink[],
  href: string | undefined,
  resolveLink: ResolveInspectorHref,
  label?: string,
) {
  const link = makeRefLink(href, resolveLink, label);
  if (link) out.push(link);
}

const diagramStatusLabels: Record<string, string> = {
  current: "現行",
  planned: "移行後・予定",
  deprecated: "廃止予定",
  warning: "注意",
  danger: "重要警告",
};

function buildFreeDiagramPayload(
  block: BlockOf<"diagram">,
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};
  for (const [nodeId, meta] of Object.entries(block.nodes ?? {})) {
    const links: InspectorLink[] = [];
    pushRef(links, meta.ref, resolveLink);
    nodes[nodeId] = {
      key: `${block.id}:node:${nodeId}`,
      kind: "フローノード",
      title: nodeId,
      badge:
        meta.badge ??
        (meta.status ? diagramStatusLabels[meta.status] : undefined),
      summary: meta.summary,
      details: meta.details,
      fields: meta.status
        ? [
            {
              label: "状態",
              value: diagramStatusLabels[meta.status] ?? meta.status,
            },
          ]
        : undefined,
      links: links.length ? links : undefined,
    };
  }
  for (const [edgeKey, meta] of Object.entries(block.edges ?? {})) {
    const links: InspectorLink[] = [];
    pushRef(links, meta.ref, resolveLink);
    edges[edgeKey] = {
      key: `${block.id}:edge:${edgeKey}`,
      kind: "フローエッジ",
      title: edgeKey,
      badge:
        meta.badge ??
        (meta.status ? diagramStatusLabels[meta.status] : undefined),
      summary: meta.summary,
      details: meta.details,
      links: links.length ? links : undefined,
    };
  }
  return {
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    nodes,
    edges,
  };
}

function buildPhysicalDataModelPayload(
  block: Extract<BlockOf<"data_model">, { mode: "physical" }>,
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};
  const incomingByTable = new Map<string, string[]>();
  let edgeIndex = 0;

  for (const table of block.tables) {
    for (const fk of table.foreign_keys ?? []) {
      const list = incomingByTable.get(fk.table) ?? [];
      list.push(
        `${table.name}(${fk.columns.join(", ")}) → ${fk.references.join(", ")}${fk.on_delete ? ` [ON DELETE ${fk.on_delete}]` : ""}`,
      );
      incomingByTable.set(fk.table, list);
    }
  }

  const groupTitleById = new Map(
    (block.groups ?? []).map((d) => [d.id, d.title]),
  );

  for (const table of block.tables) {
    const pkSet = new Set(table.primary_key);
    const fkCols = new Set(
      (table.foreign_keys ?? []).flatMap((fk) => fk.columns),
    );
    const links: InspectorLink[] = [];
    for (const fk of table.foreign_keys ?? []) {
      links.push({
        label: `親テーブル: ${fk.table}`,
        href: resolveLink(`#${block.id}.${fk.table}`),
        nodeKey: fk.table,
        actionType: "node",
      });
      const fkFields: InspectorField[] = [
        { label: "親テーブル", value: fk.table, code: true },
        { label: "子テーブル", value: table.name, code: true },
        {
          label: "結合カラム",
          value: `${table.name}.${fk.columns.join(", ")} → ${fk.table}.${fk.references.join(", ")}`,
          code: true,
        },
      ];
      if (fk.on_delete) {
        fkFields.push({ label: "ON DELETE", value: fk.on_delete, code: true });
      }
      if (fk.on_update) {
        fkFields.push({ label: "ON UPDATE", value: fk.on_update, code: true });
      }
      edges[String(edgeIndex)] = {
        key: `${block.id}:edge:${edgeIndex}`,
        kind: "外部キー (FK)",
        title: `${fk.table} → ${table.name}`,
        badge: fk.on_delete ? `ON DELETE ${fk.on_delete}` : "FK",
        summary: `${table.name}(${fk.columns.join(", ")}) が ${fk.table}(${fk.references.join(", ")}) を参照`,
        fields: fkFields,
        links: [
          {
            label: `親: ${fk.table}`,
            href: resolveLink(`#${block.id}.${fk.table}`),
            nodeKey: fk.table,
            actionType: "node",
          },
          {
            label: `子: ${table.name}`,
            href: resolveLink(`#${block.id}.${table.name}`),
            nodeKey: table.name,
            actionType: "node",
          },
        ],
      };
      edgeIndex++;
    }

    const tables: InspectorTable[] = [
      {
        title: `カラム辞書（${table.columns.length}列）`,
        columns: ["カラム", "型", "NULL", "説明"],
        rows: table.columns.map((c) => {
          const tags = [
            ...(pkSet.has(c.name) ? ["PK"] : []),
            ...(fkCols.has(c.name) ? ["FK"] : []),
          ];
          const extra = [
            ...(c.default !== undefined ? [`既定: ${c.default}`] : []),
            ...(c.check ? [`CHECK: ${c.check}`] : []),
            ...(c.enum?.length ? [`値: ${c.enum.join(" / ")}`] : []),
          ].join(" · ");
          const desc = [c.description ?? "未記載", extra]
            .filter(Boolean)
            .join(" — ");
          return [
            tags.length ? `${c.name} [${tags.join(",")}]` : c.name,
            c.type,
            c.nullable ? "可" : "不可",
            desc,
          ];
        }),
      },
    ];
    if (table.indexes?.length) {
      tables.push({
        title: `索引（${table.indexes.length}件）`,
        columns: ["索引名", "対象", "種別"],
        rows: table.indexes.map((ix) => [
          ix.name,
          (ix.columns ? ix.columns.join(", ") : (ix.expression ?? "")) +
            (ix.where ? ` WHERE ${ix.where}` : ""),
          ix.unique ? "UNIQUE" : "INDEX",
        ]),
      });
    }
    const referencedBy = incomingByTable.get(table.name) ?? [];
    const fields: InspectorField[] = [
      ...(table.group
        ? [
            {
              label: "グループ",
              value: groupTitleById.get(table.group) ?? table.group,
            },
          ]
        : []),
      ...(table.scope
        ? [{ label: "スコープ", value: tableScopeLabels[table.scope] }]
        : []),
      { label: "主キー (PK)", value: table.primary_key.join(", "), code: true },
      { label: "カラム数", value: `${table.columns.length} 列` },
      { label: "外部キー", value: `${table.foreign_keys?.length ?? 0} 件` },
      { label: "索引", value: `${table.indexes?.length ?? 0} 件` },
    ];
    if (referencedBy.length) {
      fields.push({
        label: "被参照元",
        value: referencedBy.join(" / "),
      });
    }

    nodes[table.name] = {
      key: `${block.id}:node:${table.name}`,
      kind: "テーブル (data_model)",
      title: table.name,
      badge: `PK: ${table.primary_key.join(", ")}`,
      summary:
        table.description ??
        `${table.columns.length} カラム・主キー (${table.primary_key.join(", ")})`,
      fields,
      tables,
      links: links.length ? links : undefined,
    };
  }

  return {
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    nodes,
    edges,
  };
}

function buildLogicalDataModelPayload(
  block: Extract<BlockOf<"data_model">, { mode: "logical" }>,
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const byId = new Map(block.entities.map((e) => [e.id, e]));
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const entity of block.entities) {
    const links: InspectorLink[] = [];
    pushRef(links, entity.ref, resolveLink, "対応する物理モデル");
    const rels = block.relations.filter(
      (r) => r.from === entity.id || r.to === entity.id,
    );
    const fields: InspectorField[] = [
      { label: "ID", value: entity.id, code: true },
    ];
    if (entity.attributes?.length) {
      fields.push({ label: "主要属性", value: entity.attributes.join("、") });
    }
    const tables: InspectorTable[] = rels.length
      ? [
          {
            title: "関連",
            columns: ["起点", "関連名", "終点", "多重度"],
            rows: rels.map((r) => [
              byId.get(r.from)?.title ?? r.from,
              r.title,
              byId.get(r.to)?.title ?? r.to,
              `${r.from_count} : ${r.to_count}`,
            ]),
          },
        ]
      : [];
    nodes[entity.id] = {
      key: `${block.id}:node:${entity.id}`,
      kind: "論理エンティティ",
      title: entity.title,
      subtitle: entity.id,
      summary:
        entity.description ??
        (entity.attributes?.length
          ? `主要属性: ${entity.attributes.join("、")}`
          : `${rels.length} 件の関連を持つエンティティ`),
      fields,
      tables: tables.length ? tables : undefined,
      links: links.length ? links : undefined,
    };
  }

  block.relations.forEach((r, idx) => {
    const fromLabel = byId.get(r.from)?.title ?? r.from;
    const toLabel = byId.get(r.to)?.title ?? r.to;
    edges[String(idx)] = {
      key: `${block.id}:edge:${idx}`,
      kind: "エンティティ関連",
      title: `${fromLabel} — ${r.title} — ${toLabel}`,
      badge: `${r.from_count} : ${r.to_count}`,
      summary: `${fromLabel} (${r.from_count}) から ${toLabel} (${r.to_count}) への関連「${r.title}」`,
      fields: [
        { label: "起点", value: `${fromLabel} (${r.from_count})` },
        { label: "終点", value: `${toLabel} (${r.to_count})` },
        { label: "関連名", value: r.title },
      ],
      links: [
        {
          label: fromLabel,
          href: resolveLink(`#${block.id}.${r.from}`),
          nodeKey: r.from,
          actionType: "node",
        },
        {
          label: toLabel,
          href: resolveLink(`#${block.id}.${r.to}`),
          nodeKey: r.to,
          actionType: "node",
        },
      ],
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

function buildArchitectureLogicalPayload(
  block: Extract<BlockOf<"architecture">, { mode: "logical" }>,
  resolveLink: ResolveInspectorHref,
  resolveImage?: (asset: string) => string,
): DiagramInspectorPayload {
  const byId = new Map(block.nodes.map((c) => [c.id, c]));
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const c of block.nodes) {
    const links: InspectorLink[] = [];
    pushRef(links, c.ref, resolveLink, "詳細仕様を開く");
    const related = block.connections.filter(
      (conn) => conn.from === c.id || conn.to === c.id,
    );
    const fields: InspectorField[] = [
      ...(c.zone ? [{ label: "境界 / ゾーン", value: c.zone }] : []),
      ...(c.kind
        ? [{ label: "種別", value: infraNodeKindLabels[c.kind] }]
        : []),
      ...(c.service
        ? [{ label: "サービス", value: cloudServiceCatalog[c.service].name }]
        : []),
      ...(c.spec ? [{ label: "スペック", value: c.spec, code: true }] : []),
      ...(c.instances ? [{ label: "台数", value: `×${c.instances}` }] : []),
      {
        label: "状態",
        value: c.status ? componentStatusLabels[c.status] : "現行",
      },
    ];
    if (c.parent) {
      fields.push({
        label: "親要素",
        value: byId.get(c.parent)?.title ?? c.parent,
      });
    }
    nodes[c.id] = {
      key: `${block.id}:node:${c.id}`,
      kind: "構成要素",
      title: c.title,
      subtitle: c.id,
      badge: c.service
        ? cloudServiceCatalog[c.service].shortLabel
        : c.status
          ? componentStatusLabels[c.status]
          : c.zone,
      summary:
        c.responsibility ??
        (c.zone ? `${c.zone} 内の構成要素（責務未記載）` : "構成要素"),
      imageUrl: c.asset && resolveImage ? resolveImage(c.asset) : undefined,
      imageAlt: c.asset ? c.title : undefined,
      fields,
      tables: related.length
        ? [
            {
              title: "接続インターフェース",
              columns: ["方向", "相手", "目的"],
              rows: related.map((conn) => [
                conn.from === c.id ? "呼び出し →" : "← 受信",
                byId.get(conn.from === c.id ? conn.to : conn.from)?.title ??
                  (conn.from === c.id ? conn.to : conn.from),
                conn.order !== undefined
                  ? `${conn.order}. ${conn.title}`
                  : conn.title,
              ]),
            },
          ]
        : undefined,
      links: links.length ? links : undefined,
    };
  }

  block.connections.forEach((conn, idx) => {
    const fromLabel = byId.get(conn.from)?.title ?? conn.from;
    const toLabel = byId.get(conn.to)?.title ?? conn.to;
    const links: InspectorLink[] = [];
    pushRef(links, conn.ref, resolveLink, "インターフェース仕様");
    edges[String(idx)] = {
      key: `${block.id}:edge:${idx}`,
      kind: "インターフェース",
      title: `${fromLabel} → ${toLabel}`,
      badge:
        conn.transport && conn.transport !== "sync"
          ? connectionTransportLabels[conn.transport]
          : conn.order !== undefined
            ? `順序 ${conn.order}`
            : undefined,
      summary: conn.title,
      fields: [
        { label: "呼び出し元", value: fromLabel },
        { label: "接続先", value: toLabel },
        { label: "目的", value: conn.title },
        ...(conn.protocol
          ? [{ label: "プロトコル", value: conn.protocol, code: true }]
          : []),
        ...(conn.port
          ? [{ label: "ポート", value: conn.port, code: true }]
          : []),
        ...(conn.transport
          ? [
              {
                label: "通信方式",
                value: connectionTransportLabels[conn.transport],
              },
            ]
          : []),
        ...(conn.order !== undefined
          ? [{ label: "処理順序", value: String(conn.order) }]
          : []),
      ],
      links: links.length ? links : undefined,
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

function buildDeploymentEnvPayload(
  blockId: string,
  blockTitle: string,
  env: Extract<
    BlockOf<"architecture">,
    { mode: "environments" }
  >["environments"][number],
  resolveLink: ResolveInspectorHref,
  resolveImage?: (asset: string) => string,
): DiagramInspectorPayload {
  const byId = new Map(env.nodes.map((n) => [n.id, n]));
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const n of env.nodes) {
    const links: InspectorLink[] = [];
    pushRef(links, n.ref, resolveLink, "論理構成要素");
    nodes[n.id] = {
      key: `${blockId}:${env.title}:node:${n.id}`,
      kind: `配置ノード (${env.title})`,
      title: n.title,
      subtitle: n.id,
      badge: n.instances
        ? `×${n.instances}`
        : n.service
          ? cloudServiceCatalog[n.service].shortLabel
          : env.title,
      summary:
        n.responsibility ??
        `${env.title} 環境の配置要素${n.spec ? `（${n.spec}）` : ""}${n.instances ? ` · 台数 ×${n.instances}` : ""}`,
      imageUrl: n.asset && resolveImage ? resolveImage(n.asset) : undefined,
      imageAlt: n.asset ? n.title : undefined,
      fields: [
        { label: "環境", value: env.title },
        {
          label: "配置先",
          value: n.parent ? (byId.get(n.parent)?.title ?? n.parent) : env.title,
        },
        ...(n.kind
          ? [{ label: "種別", value: infraNodeKindLabels[n.kind] }]
          : []),
        ...(n.service
          ? [{ label: "サービス", value: cloudServiceCatalog[n.service].name }]
          : []),
        ...(n.zone ? [{ label: "ゾーン", value: n.zone, code: true }] : []),
        ...(n.spec ? [{ label: "スペック", value: n.spec, code: true }] : []),
        ...(n.instances ? [{ label: "台数", value: `×${n.instances}` }] : []),
        ...(n.status
          ? [{ label: "状態", value: componentStatusLabels[n.status] }]
          : []),
      ],
      links: links.length ? links : undefined,
    };
  }

  env.connections.forEach((c, idx) => {
    const fromLabel = byId.get(c.from)?.title ?? c.from;
    const toLabel = byId.get(c.to)?.title ?? c.to;
    const links: InspectorLink[] = [];
    pushRef(links, c.ref, resolveLink, "接続仕様");
    edges[String(idx)] = {
      key: `${blockId}:${env.title}:edge:${idx}`,
      kind: `通信経路 (${env.title})`,
      title: `${fromLabel} → ${toLabel}`,
      badge: [
        c.order !== undefined ? `順序 ${c.order}` : undefined,
        c.protocol,
        c.port,
        c.transport && c.transport !== "sync"
          ? connectionTransportLabels[c.transport]
          : undefined,
      ]
        .filter(Boolean)
        .join(" / "),
      summary:
        c.title ?? `${fromLabel} から ${toLabel} への ${c.protocol} 通信`,
      fields: [
        ...(c.order !== undefined
          ? [{ label: "順序", value: String(c.order) }]
          : []),
        { label: "送信元", value: fromLabel },
        { label: "受信先", value: toLabel },
        { label: "プロトコル", value: c.protocol, code: true },
        ...(c.port ? [{ label: "ポート", value: c.port, code: true }] : []),
        ...(c.transport
          ? [
              {
                label: "通信方式",
                value: connectionTransportLabels[c.transport],
              },
            ]
          : []),
      ],
      links: links.length ? links : undefined,
    };
  });

  return {
    blockId,
    blockTitle: `${blockTitle} (${env.title})`,
    blockType: "architecture",
    nodes,
    edges,
  };
}

function buildSwimlanePayload(
  block: BlockOf<"swimlane">,
): DiagramInspectorPayload {
  const byId = new Map(block.steps.map((s) => [s.id, s]));
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const step of block.steps) {
    const incoming = block.handoffs.filter((h) => h.to === step.id);
    const outgoing = block.handoffs.filter((h) => h.from === step.id);
    const tables: InspectorTable[] = [];
    if (incoming.length) {
      tables.push({
        title: "受け取る引き継ぎ",
        columns: ["元手順", "成果物", "条件"],
        rows: incoming.map((h) => [
          byId.get(h.from)?.title ?? h.from,
          h.deliverable,
          h.condition ?? "—",
        ]),
      });
    }
    if (outgoing.length) {
      tables.push({
        title: "渡す引き継ぎ",
        columns: ["先手順", "成果物", "条件"],
        rows: outgoing.map((h) => [
          byId.get(h.to)?.title ?? h.to,
          h.deliverable,
          h.condition ?? "—",
        ]),
      });
    }
    nodes[step.id] = {
      key: `${block.id}:node:${step.id}`,
      kind: "業務手順",
      title: step.title,
      subtitle: step.id,
      badge: step.actor,
      summary: `担当: ${step.actor}（受入 ${incoming.length} / 引き渡し ${outgoing.length}）`,
      fields: [
        { label: "担当レーン", value: step.actor },
        { label: "手順 ID", value: step.id, code: true },
      ],
      tables: tables.length ? tables : undefined,
    };
  }

  block.handoffs.forEach((h, idx) => {
    const fromStep = byId.get(h.from);
    const toStep = byId.get(h.to);
    edges[String(idx)] = {
      key: `${block.id}:edge:${idx}`,
      kind: "引き継ぎ",
      title: `${fromStep?.title ?? h.from} → ${toStep?.title ?? h.to}`,
      badge: h.condition,
      summary: `成果物: ${h.deliverable}`,
      fields: [
        {
          label: "引き渡し元",
          value: fromStep ? `${fromStep.actor} / ${fromStep.title}` : h.from,
        },
        {
          label: "引き渡し先",
          value: toStep ? `${toStep.actor} / ${toStep.title}` : h.to,
        },
        { label: "成果物", value: h.deliverable },
        ...(h.condition ? [{ label: "条件", value: h.condition }] : []),
      ],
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

function buildJobFlowPayload(
  block: BlockOf<"job_flow">,
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const byId = new Map(block.jobs.map((j) => [j.id, j]));
  const groupTitleById = new Map(
    (block.groups ?? []).map((g) => [g.id, g.title]),
  );
  const triggers = block.triggers ?? [];
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const job of block.jobs) {
    const links: InspectorLink[] = [];
    pushRef(links, job.ref, resolveLink, "ジョブ仕様を開く");
    pushRef(links, job.error_ref, resolveLink, "エラー定義");
    pushRef(links, job.runbook_ref, resolveLink, "運用手順 (Runbook)");
    const trigger = triggers.find((t) => t.target === job.id);
    const downstream = triggers.filter((t) =>
      t.after.some((a) => a.job === job.id),
    );
    const fields: InspectorField[] = [
      { label: "ジョブ ID", value: job.id, code: true },
      ...(job.group
        ? [
            {
              label: "フェーズ / グループ",
              value: groupTitleById.get(job.group) ?? job.group,
            },
          ]
        : []),
      ...(job.kind ? [{ label: "種別", value: jobKindLabels[job.kind] }] : []),
      ...(job.service
        ? [
            {
              label: "実行基盤 / サービス",
              value: cloudServiceCatalog[job.service].name,
            },
          ]
        : []),
      ...(job.schedule ? [{ label: "スケジュール", value: job.schedule }] : []),
      ...(job.timezone ? [{ label: "タイムゾーン", value: job.timezone }] : []),
      ...(job.start_time
        ? [
            {
              label: "開始時刻 / 所要時間",
              value: job.duration_min
                ? `${job.start_time}（約 ${job.duration_min} 分）`
                : job.start_time,
            },
          ]
        : job.duration_min
          ? [{ label: "所要時間", value: `約 ${job.duration_min} 分` }]
          : []),
      ...(job.cron ? [{ label: "Cron 式", value: job.cron, code: true }] : []),
      ...(job.sla ? [{ label: "SLA", value: job.sla }] : []),
      ...(job.target ? [{ label: "対象", value: job.target }] : []),
      ...(job.run_key
        ? [{ label: "実行キー", value: job.run_key, code: true }]
        : []),
    ];
    if (trigger) {
      fields.push({
        label: "起動合流",
        value:
          trigger.match === "all" ? "すべて成立 (AND)" : "いずれか成立 (OR)",
      });
    }
    nodes[job.id] = {
      key: `${block.id}:node:${job.id}`,
      kind: job.kind ? jobKindLabels[job.kind] : "ジョブ",
      title: job.title,
      subtitle: job.id,
      badge: job.kind
        ? jobKindLabels[job.kind]
        : trigger
          ? `合流: ${trigger.match.toUpperCase()}`
          : "起点ジョブ",
      summary: trigger
        ? `先行 ${trigger.after.length} 件の条件 (${trigger.match}) で起動`
        : job.target
          ? `対象: ${job.target}`
          : `後続トリガー ${downstream.length} 件へ連携`,
      fields,
      tables: trigger
        ? [
            {
              title: "先行条件",
              columns: ["先行ジョブ", "終了条件"],
              rows: trigger.after.map((c) => [
                byId.get(c.job)?.title ?? c.job,
                c.exit,
              ]),
            },
          ]
        : undefined,
      links: links.length ? links : undefined,
    };
  }

  let edgeIdx = 0;
  triggers.forEach((t, idx) => {
    const gateId = `gate_${idx}`;
    nodes[gateId] = {
      key: `${block.id}:node:${gateId}`,
      kind: "合流ゲート",
      title: `${byId.get(t.target)?.title ?? t.target} の起動条件`,
      badge: t.match === "all" ? "AND（すべて成立）" : "OR（いずれか成立）",
      summary: t.after.map((c) => `${c.job}=${c.exit}`).join(" / "),
    };
    for (const c of t.after) {
      edges[String(edgeIdx)] = {
        key: `${block.id}:edge:${edgeIdx}`,
        kind: "起動条件",
        title: `${byId.get(c.job)?.title ?? c.job} → ${byId.get(t.target)?.title ?? t.target}`,
        badge: c.exit,
        summary: `先行ジョブ「${byId.get(c.job)?.title ?? c.job}」が ${c.exit} で終了したとき`,
      };
      edgeIdx++;
    }
    edgeIdx++;
  });

  return {
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    nodes,
    edges,
  };
}

export function buildStateGraphInspectorPayload(
  diagramId: string,
  title: string,
  graph: {
    initial?: string;
    terminal?: readonly string[];
    states?: readonly {
      name: string;
      description: string;
      attributes?: readonly string[];
    }[];
    creation_transitions?: readonly {
      event: string;
      to: string;
      guard?: string;
      ref?: string;
    }[];
    transitions: readonly {
      from: string;
      event: string;
      to: string;
      guard?: string;
      ref?: string;
    }[];
  },
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const states = new Map<string, string>();
  const register = (name: string) => {
    let id = states.get(name);
    if (!id) {
      id = `S${states.size}`;
      states.set(name, id);
    }
    return id;
  };
  for (const edge of graph.transitions) {
    register(edge.from);
    register(edge.to);
  }
  for (const edge of graph.creation_transitions ?? []) register(edge.to);
  if (graph.initial) register(graph.initial);
  for (const term of graph.terminal ?? []) register(term);

  const defByName = new Map((graph.states ?? []).map((s) => [s.name, s]));
  const terminals = new Set(graph.terminal ?? []);
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};

  for (const [name, id] of states) {
    const def = defByName.get(name);
    const outgoing = graph.transitions.filter((t) => t.from === name);
    const incoming = graph.transitions.filter((t) => t.to === name);
    const role =
      name === graph.initial
        ? "開始状態"
        : terminals.has(name)
          ? "終端状態"
          : "通常状態";
    const fields: InspectorField[] = [{ label: "役割", value: role }];
    if (def?.attributes?.length) {
      fields.push({ label: "主な属性", value: def.attributes.join("、") });
    }
    const tables: InspectorTable[] = [];
    if (outgoing.length) {
      tables.push({
        title: "この状態からの遷移",
        columns: ["イベント", "条件", "遷移先"],
        rows: outgoing.map((t) => [t.event, t.guard ?? "—", t.to]),
      });
    }
    if (incoming.length) {
      tables.push({
        title: "この状態への遷移",
        columns: ["遷移元", "イベント", "条件"],
        rows: incoming.map((t) => [t.from, t.event, t.guard ?? "—"]),
      });
    }
    nodes[id] = {
      key: `${diagramId}:node:${id}`,
      kind: "状態 (state_transitions)",
      title: name,
      badge: role,
      summary:
        def?.description ??
        `遷移元 ${incoming.length} 件 / 遷移先 ${outgoing.length} 件`,
      fields,
      tables: tables.length ? tables : undefined,
    };
  }

  let edgeIdx = 0;
  for (const edge of graph.creation_transitions ?? []) {
    const links: InspectorLink[] = [];
    pushRef(links, edge.ref, resolveLink, "関連仕様");
    edges[String(edgeIdx)] = {
      key: `${diagramId}:edge:${edgeIdx}`,
      kind: "作成遷移",
      title: `作成 → ${edge.to}`,
      badge: edge.event,
      summary: edge.guard ? `${edge.event} [${edge.guard}]` : edge.event,
      links: links.length ? links : undefined,
    };
    edgeIdx++;
  }
  for (const edge of graph.transitions) {
    const links: InspectorLink[] = [];
    pushRef(links, edge.ref, resolveLink, "関連仕様");
    edges[String(edgeIdx)] = {
      key: `${diagramId}:edge:${edgeIdx}`,
      kind: "状態遷移",
      title: `${edge.from} → ${edge.to}`,
      badge: edge.event,
      summary: edge.guard ? `${edge.event} [${edge.guard}]` : edge.event,
      fields: [
        { label: "変更前", value: edge.from },
        { label: "イベント", value: edge.event },
        { label: "変更後", value: edge.to },
        ...(edge.guard ? [{ label: "条件 (guard)", value: edge.guard }] : []),
      ],
      links: links.length ? links : undefined,
    };
    edgeIdx++;
  }

  return {
    blockId: diagramId,
    blockTitle: title,
    blockType: "state_transitions",
    nodes,
    edges,
  };
}

function buildDataFlowPipelinePayload(
  block: Extract<BlockOf<"data_flow">, { mode: "pipeline" }>,
  resolveLink: ResolveInspectorHref,
): DiagramInspectorPayload {
  const nodes: Record<string, InspectorItem> = {};
  const edges: Record<string, InspectorItem> = {};
  const stageById = new Map(block.stages.map((s) => [s.id, s]));

  for (const stage of block.stages) {
    const links: InspectorLink[] = [];
    pushRef(links, stage.ref, resolveLink, "関連仕様を開く");
    const fields: InspectorField[] = [
      { label: "ステージ種別", value: dataFlowStageKindLabels[stage.kind] },
      ...(stage.format
        ? [{ label: "形式", value: stage.format, code: true }]
        : []),
      ...(stage.fields?.length
        ? [{ label: "項目一覧", value: stage.fields.join(", "), code: true }]
        : []),
      ...(stage.transforms?.length
        ? [{ label: "変換・加工", value: stage.transforms.join(" / ") }]
        : []),
      ...(stage.pii ? [{ label: "個人情報 (PII)", value: "含む" }] : []),
      ...(stage.encrypted
        ? [{ label: "暗号化・保護", value: "保護あり" }]
        : []),
    ];
    nodes[stage.id] = {
      key: `${block.id}:stage:${stage.id}`,
      kind: "データ遷移ステージ",
      title: stage.title,
      subtitle: stage.format,
      badge: dataFlowStageKindLabels[stage.kind],
      summary:
        stage.summary ??
        (stage.fields?.length
          ? `${stage.fields.length} 項目を処理`
          : undefined),
      fields,
      links: links.length ? links : undefined,
    };
  }

  block.flows.forEach((flow, idx) => {
    const fromLabel = stageById.get(flow.from)?.title ?? flow.from;
    const toLabel = stageById.get(flow.to)?.title ?? flow.to;
    edges[String(idx)] = {
      key: `${block.id}:flow:${idx}`,
      kind: "データ遷移",
      title: flow.title ?? `${fromLabel} → ${toLabel}`,
      subtitle: `${fromLabel} → ${toLabel}`,
      badge: flow.protocol ?? (flow.tone === "async" ? "非同期" : undefined),
      summary: flow.condition,
      fields: [
        { label: "遷移元", value: fromLabel },
        { label: "遷移先", value: toLabel },
        ...(flow.protocol
          ? [{ label: "プロトコル", value: flow.protocol, code: true }]
          : []),
        ...(flow.condition ? [{ label: "条件", value: flow.condition }] : []),
      ],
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

type DiagramInspectorCacheEntry = {
  resolveLink: ResolveInspectorHref;
  resolveImage?: (asset: string) => string;
  payload: DiagramInspectorPayload;
};

const diagramInspectorPayloadCache = new WeakMap<
  object,
  DiagramInspectorCacheEntry[]
>();

export function buildDiagramInspectorPayload(
  block:
    | BlockOf<"diagram">
    | BlockOf<"data_model">
    | Extract<BlockOf<"architecture">, { mode: "logical" }>
    | BlockOf<"swimlane">
    | BlockOf<"job_flow">
    | Extract<BlockOf<"data_flow">, { mode: "pipeline" }>,
  resolveLink: ResolveInspectorHref,
  resolveImage?: (asset: string) => string,
): DiagramInspectorPayload {
  const cachedList = diagramInspectorPayloadCache.get(block);
  if (cachedList) {
    for (const entry of cachedList) {
      if (
        entry.resolveLink === resolveLink &&
        entry.resolveImage === resolveImage
      ) {
        return entry.payload;
      }
    }
  }
  let payload: DiagramInspectorPayload;
  switch (block.type) {
    case "diagram":
      payload = buildFreeDiagramPayload(block, resolveLink);
      break;
    case "data_model":
      payload =
        block.mode === "physical"
          ? buildPhysicalDataModelPayload(block, resolveLink)
          : buildLogicalDataModelPayload(block, resolveLink);
      break;
    case "architecture":
      payload = buildArchitectureLogicalPayload(block, resolveLink, resolveImage);
      break;
    case "swimlane":
      payload = buildSwimlanePayload(block);
      break;
    case "job_flow":
      payload = buildJobFlowPayload(block, resolveLink);
      break;
    case "data_flow":
      payload = buildDataFlowPipelinePayload(block, resolveLink);
      break;
  }
  const nextList = cachedList ? cachedList.slice(-3) : [];
  nextList.push({ resolveLink, resolveImage, payload });
  diagramInspectorPayloadCache.set(block, nextList);
  return payload;
}

export { buildDeploymentEnvPayload };

function blockSummaryText(block: Block): string {
  switch (block.type) {
    case "api_operation":
      return `${block.method} ${block.path}${block.description ? ` — ${block.description}` : ""}`;
    case "error_definition":
      return `${block.id}: ${block.cause}（${block.message}）`;
    case "data_model":
      return block.mode === "physical"
        ? `${block.tables.length} テーブル: ${block.tables.map((t) => t.name).join(", ")}`
        : `${block.entities.length} エンティティ・${block.relations.length} 関連`;
    case "screen_flow":
      return `${block.groups?.length ? `${block.groups.length} 領域・` : ""}${block.screens.length} 画面・${block.transitions.length} 遷移`;
    case "field_definitions":
      return `${block.fields.length} 画面項目（必須 ${block.fields.filter((f) => f.required).length} 件）`;
    case "decision_table":
      return (
        block.description ??
        `${block.conditions.length} 条件・${block.rules.length} ルール`
      );
    case "state_transitions":
      return block.mode === "multi"
        ? `${block.axes.length} 状態軸${block.flags?.length ? `・${block.flags.length} フラグ` : ""}`
        : `${block.transitions.length} 遷移`;
    case "requirements":
      return `${block.items.length} 要件`;
    case "architecture":
      return block.mode === "logical"
        ? `${block.nodes.length} 構成要素・${block.connections.length} インターフェース`
        : `${block.environments.length} 環境: ${block.environments.map((e) => e.title).join(" / ")}`;
    case "data_flow":
      return block.mode === "pipeline"
        ? `${block.entity ? `${block.entity}: ` : ""}${block.stages.length} ステージ・${block.flows.length} 遷移`
        : `${block.mappings.length} 件のマッピング`;
    case "job_flow":
      return `${block.jobs.length} ジョブ${block.triggers?.length ? `・${block.triggers.length} トリガー` : ""}`;
    case "event_contract":
      return `${block.event_name}: ${block.producer} → ${block.consumer}`;
    case "decision_record":
      return `[${block.status}] ${block.decision}`;
    case "callout":
    case "markdown":
      return block.body
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);
    default:
      return `${block.title}（${block.type}）`;
  }
}

function buildBlockPeekItem(
  specKey: string,
  block: SpecBlock,
  resolveLink: ResolveInspectorHref,
): InspectorItem {
  const fields: InspectorField[] = [
    { label: "種別", value: block.type, code: true },
    { label: "参照", value: `spec://${specKey}#${block.id}`, code: true },
  ];
  const links: InspectorLink[] = [];
  const tables: InspectorTable[] = [];

  if (block.type === "api_operation") {
    fields.push(
      {
        label: "エンドポイント",
        value: `${block.method} ${block.path}`,
        code: true,
      },
      { label: "認証・権限", value: block.authentication ?? "未記載" },
    );
    tables.push({
      title: "応答ステータス",
      columns: ["コード", "説明"],
      rows: Object.entries(block.responses).map(([code, r]) => [
        code,
        r.description,
      ]),
    });
    for (const r of Object.values(block.responses)) {
      pushRef(links, r.error_ref, resolveLink);
    }
  } else if (block.type === "error_definition") {
    fields.push(
      { label: "発生条件", value: block.cause },
      { label: "表示文言", value: block.message },
      { label: "対処", value: block.recovery ?? "未記載" },
    );
  } else if (block.type === "decision_record") {
    fields.push(
      { label: "状態", value: block.status },
      { label: "決定", value: block.decision },
    );
    pushRef(links, block.superseded_by, resolveLink, "後継の判断");
  }

  return {
    key: `spec://${specKey}#${block.id}`,
    kind: block.type,
    title: block.title,
    subtitle: `${specKey}#${block.id}`,
    summary: isExtensionBlock(block) ? "" : blockSummaryText(block),
    fields,
    tables: tables.length ? tables : undefined,
    links: links.length ? links : undefined,
  };
}

export function buildDocumentPeekIndex(
  doc: SpecDocument,
  resolveLink: ResolveInspectorHref,
  options?: { deduplicateLocalKeys?: boolean },
): Record<string, InspectorItem> {
  const index: Record<string, InspectorItem> = {};
  const includeShortAnchors = !options?.deduplicateLocalKeys;
  const register = (anchor: string | null, item: InspectorItem) => {
    const full = anchor
      ? `spec://${doc.spec_key}#${anchor}`
      : `spec://${doc.spec_key}`;
    index[full] = item;
    if (anchor && includeShortAnchors) index[`#${anchor}`] = item;
  };

  const plainTitle = stripInlineMarkdown(doc.title).trim() || doc.spec_key;
  const plainDescription = doc.description
    ? stripInlineMarkdown(doc.description).trim()
    : "";
  register(null, {
    key: `spec://${doc.spec_key}`,
    kind: doc.type ?? "spec",
    title: plainTitle,
    subtitle: doc.spec_key,
    summary:
      plainDescription || `${doc.blocks.length} ブロックで構成される仕様書`,
    fields: [
      { label: "Spec Key", value: doc.spec_key, code: true },
      { label: "ブロック数", value: `${doc.blocks.length} 件` },
    ],
  });

  for (const block of doc.blocks) {
    register(block.id, buildBlockPeekItem(doc.spec_key, block, resolveLink));

    if (block.type === "data_model") {
      if (block.mode === "physical") {
        const payload = buildPhysicalDataModelPayload(block, resolveLink);
        for (const table of block.tables) {
          const tableItem = payload.nodes[table.name];
          if (tableItem) register(`${block.id}.${table.name}`, tableItem);
          for (const col of table.columns) {
            register(`${block.id}.${table.name}.${col.name}`, {
              key: `spec://${doc.spec_key}#${block.id}.${table.name}.${col.name}`,
              kind: "カラム",
              title: `${table.name}.${col.name}`,
              badge: `${col.type}${col.nullable ? "" : " NOT NULL"}`,
              summary: col.description ?? "説明未記載",
              fields: [
                { label: "テーブル", value: table.name, code: true },
                { label: "型", value: col.type, code: true },
                { label: "NULL", value: col.nullable ? "可" : "不可" },
                ...(col.default !== undefined
                  ? [{ label: "既定値", value: col.default, code: true }]
                  : []),
                ...(col.check
                  ? [{ label: "CHECK", value: col.check, code: true }]
                  : []),
                ...(col.enum?.length
                  ? [
                      {
                        label: "列挙値",
                        value: col.enum.join(" / "),
                        code: true,
                      },
                    ]
                  : []),
              ],
              links: [
                {
                  label: `テーブル ${table.name}`,
                  href: resolveLink(
                    `spec://${doc.spec_key}#${block.id}.${table.name}`,
                  ),
                  specRef: `spec://${doc.spec_key}#${block.id}.${table.name}`,
                  actionType: "spec",
                },
              ],
            });
          }
        }
      } else {
        const payload = buildLogicalDataModelPayload(block, resolveLink);
        for (const e of block.entities) {
          const item = payload.nodes[e.id];
          if (item) register(`${block.id}.${e.id}`, item);
        }
      }
    } else if (block.type === "field_definitions") {
      for (const field of block.fields) {
        if (!field.id) continue;
        const links: InspectorLink[] = [];
        pushRef(links, field.ref, resolveLink);
        register(`${block.id}.${field.id}`, {
          key: `spec://${doc.spec_key}#${block.id}.${field.id}`,
          kind: "画面項目",
          title: field.name,
          badge: `${field.type} · ${field.required ? "必須" : "任意"}`,
          summary:
            field.constraint ?? field.error ?? `${field.type} 型の画面項目`,
          fields: [
            { label: "型", value: field.type, code: true },
            { label: "必須", value: field.required ? "必須" : "任意" },
            ...(field.visible_when
              ? [{ label: "表示条件", value: field.visible_when }]
              : []),
            ...(field.editable_when
              ? [{ label: "編集条件", value: field.editable_when }]
              : []),
            ...(field.constraint
              ? [{ label: "制約", value: field.constraint }]
              : []),
            ...(field.error
              ? [{ label: "エラー文言", value: field.error }]
              : []),
          ],
          links: links.length ? links : undefined,
        });
      }
    } else if (block.type === "requirements") {
      for (const item of block.items) {
        const links: InspectorLink[] = [];
        for (const r of item.design_refs ?? []) pushRef(links, r, resolveLink);
        for (const r of item.test_refs ?? []) pushRef(links, r, resolveLink);
        register(`${block.id}.${item.id}`, {
          key: `spec://${doc.spec_key}#${block.id}.${item.id}`,
          kind: "要件",
          title: `${item.id}: ${item.goal}`,
          badge: item.priority,
          summary: item.rationale ?? item.goal,
          fields: [
            { label: "要求元", value: item.source ?? "未記載" },
            { label: "対象範囲", value: item.scope ?? "未記載" },
            { label: "優先度", value: item.priority ?? "未記載" },
          ],
          links: links.length ? links : undefined,
        });
      }
    } else if (block.type === "architecture") {
      if (block.mode === "logical") {
        const payload = buildArchitectureLogicalPayload(block, resolveLink);
        for (const c of block.nodes) {
          const item = payload.nodes[c.id];
          if (item) register(`${block.id}.${c.id}`, item);
        }
      }
    } else if (block.type === "screen_flow") {
      for (const s of block.screens) {
        const links: InspectorLink[] = [];
        pushRef(links, s.ref, resolveLink, "画面詳細仕様");
        register(`${block.id}.${s.id}`, {
          key: `spec://${doc.spec_key}#${block.id}.${s.id}`,
          kind: "画面",
          title: s.title,
          subtitle: s.path,
          badge: s.kind ? screenKindLabels[s.kind] : undefined,
          summary: s.summary ?? s.preview?.body ?? `${s.title} 画面`,
          fields: [
            ...(s.path ? [{ label: "パス", value: s.path, code: true }] : []),
            ...(s.roles?.length
              ? [{ label: "対象ロール", value: s.roles.join(" / ") }]
              : []),
          ],
          links: links.length ? links : undefined,
        });
      }
    } else if (block.type === "data_flow" && block.mode === "pipeline") {
      const payload = buildDataFlowPipelinePayload(block, resolveLink);
      for (const stage of block.stages) {
        const item = payload.nodes[stage.id];
        if (item) register(`${block.id}.${stage.id}`, item);
      }
    } else if (block.type === "screen_layout") {
      for (const region of block.regions) {
        const regionFieldIds =
          region.kind === "custom"
            ? extractHtmlFieldIds(region.source)
            : region.items.map((item) => item.field);
        register(`${block.id}.${region.id}`, {
          key: `spec://${doc.spec_key}#${block.id}.${region.id}`,
          kind: "画面領域",
          title: region.title,
          badge: region.kind,
          summary:
            region.kind === "custom"
              ? `カスタム HTML スロット（項目 ${regionFieldIds.length} 件）`
              : `配置項目 ${regionFieldIds.length} 件`,
          fields: [
            { label: "領域 ID", value: region.id, code: true },
            { label: "役割", value: region.kind, code: true },
            ...(regionFieldIds.length > 0
              ? [{ label: "項目", value: regionFieldIds.join(", "), code: true }]
              : []),
          ],
        });
      }
    } else if (block.type === "report_layout") {
      for (const section of block.sections) {
        for (const f of section.fields) {
          const links: InspectorLink[] = [];
          pushRef(links, f.ref, resolveLink);
          register(`${block.id}.${f.id}`, {
            key: `spec://${doc.spec_key}#${block.id}.${f.id}`,
            kind: "帳票項目",
            title: f.title,
            badge: section.title,
            summary: `データ元: ${f.source}${f.format ? `（書式: ${f.format}）` : ""}`,
            fields: [
              { label: "データ元", value: f.source, code: true },
              ...(f.format ? [{ label: "書式", value: f.format }] : []),
              ...(f.aggregate ? [{ label: "集計", value: f.aggregate }] : []),
              { label: "出力例", value: f.example ?? "未記載" },
            ],
            links: links.length ? links : undefined,
          });
        }
      }
    }
  }

  return index;
}
