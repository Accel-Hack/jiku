import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  hasValidGroupRefs,
  id,
  nonemptyStrings,
  positiveInteger,
  specAssetFilename,
  specRef,
  text,
  titled,
  unique,
} from "./block-fields";
import {
  cloudServiceIds,
  connectionTransports,
  infraNodeKinds,
  jobKinds,
} from "./cloud-services";
import { jsonValue } from "./contracts";
import { addDirectedEdge, stronglyConnectedComponents } from "./directed-graph";

export const maxJobFlowGroups = 50;
export const maxJobFlowJobs = 200;
export const maxJobFlowTriggers = 400;

const optionalText = v.optional(text);
const timeOfDay = v.pipe(
  v.string(),
  v.trim(),
  v.regex(
    /^(?:[01]\d|2[0-3]):[0-5]\d$/,
    "開始時刻は HH:MM（00:00〜23:59）形式で指定してください。",
  ),
);
const durationMinutes = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(1),
  v.maxValue(1440),
);
const ref = v.optional(extendedRef);
const cloudService = v.picklist(cloudServiceIds);
const infraNodeKind = v.picklist(infraNodeKinds);
const connectionTransport = v.picklist(connectionTransports);
const jobKind = v.picklist(jobKinds);
function connected(
  nodes: readonly { id: string }[],
  edges: readonly { from: string; to: string }[],
) {
  const ids = new Set(nodes.map((node) => node.id));
  return (
    distinctIds(nodes) &&
    edges.every((edge) => ids.has(edge.from) && ids.has(edge.to))
  );
}
const refs = entries(extendedRef);
const specRefs = entries(specRef);

export const requirements = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["ribbon", "table"]),
          v.description("初期表示モード（ribbon / table）。"),
        ),
      ),
    }),
    type: v.literal("requirements"),
    items: v.pipe(
      entries(
        v.strictObject({
          id,
          goal: text,
          rationale: optionalText,
          source: optionalText,
          scope: optionalText,
          priority: optionalText,
          design_refs: v.optional(refs),
          test_refs: v.optional(refs),
        }),
      ),
      v.description("要件・トレーサビリティ項目一覧。"),
    ),
  }),
  v.description("要件一覧と設計・テスト参照のトレーサビリティ表。"),
  v.check((b) => distinctIds(b.items), "要件 ID が重複しています。"),
);

function hasNoParentCycle(
  nodes: readonly { id: string; parent?: string }[],
): boolean {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.every((node) => {
    const seen = new Set([node.id]);
    let parent = node.parent;
    while (parent) {
      if (seen.has(parent) || !byId.has(parent)) return false;
      seen.add(parent);
      parent = byId.get(parent)?.parent;
    }
    return true;
  });
}

function findJobTriggerCycle(
  triggers: readonly { target: string; after: readonly { job: string }[] }[],
): string[] | undefined {
  const successors = new Map<string, string[]>();
  for (const trigger of triggers) {
    for (const { job } of trigger.after) {
      addDirectedEdge(successors, job, trigger.target);
    }
  }

  for (const component of stronglyConnectedComponents(successors)) {
    const first = component[0];
    if (first === undefined) continue;
    if (component.length === 1 && !successors.get(first)?.includes(first))
      continue;
    // Following edges inside a cyclic component must revisit a job. Only the
    // repeated suffix is a cycle, and its order is the actual trigger order.
    const members = new Set(component);
    const positions = new Map<string, number>();
    const path: string[] = [];
    let job: string | undefined = first;
    while (job !== undefined) {
      const position = positions.get(job);
      if (position !== undefined) return [...path.slice(position), job];
      positions.set(job, path.length);
      path.push(job);
      job = successors.get(job)?.find((next) => members.has(next));
    }
  }
}

export const componentStatuses = ["current", "planned", "deprecated"] as const;
export type ComponentStatus = (typeof componentStatuses)[number];
const componentStatus = v.picklist(componentStatuses);

const architectureNode = v.strictObject({
  ...titled,
  parent: v.optional(id),
  zone: optionalText,
  kind: v.optional(infraNodeKind),
  service: v.optional(cloudService),
  asset: v.optional(specAssetFilename),
  responsibility: optionalText,
  spec: optionalText,
  instances: v.optional(positiveInteger),
  status: v.optional(componentStatus),
  ref,
});

const architectureLogical = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("architecture"),
    mode: v.literal("logical"),
    nodes: v.pipe(
      entries(architectureNode),
      v.description(
        "システム構成要素（サービス・DB・キュー・境界ノード等）の一覧。",
      ),
    ),
    connections: v.pipe(
      v.array(
        v.strictObject({
          from: id,
          to: id,
          title: text,
          transport: v.optional(connectionTransport),
          protocol: optionalText,
          port: optionalText,
          order: v.optional(positiveInteger),
          ref,
        }),
      ),
      v.description("構成要素間の呼び出し・データ連携一覧。"),
    ),
  }),
  v.description(
    "論理アーキテクチャ構成図（構成要素・クラウドアイコン・同期/非同期連携・処理順序）。",
  ),
  v.check(
    (b) => connected(b.nodes, b.connections) && hasNoParentCycle(b.nodes),
    "構成要素 ID・親子関係の循環・接続先を確認してください。",
  ),
);

const architectureEnvironment = v.pipe(
  v.strictObject({
    title: text,
    nodes: entries(architectureNode),
    connections: v.array(
      v.strictObject({
        from: id,
        to: id,
        protocol: text,
        port: optionalText,
        title: optionalText,
        transport: v.optional(connectionTransport),
        order: v.optional(positiveInteger),
        ref,
      }),
    ),
  }),
  v.check(
    (b) => connected(b.nodes, b.connections) && hasNoParentCycle(b.nodes),
    "配置先の重複・循環と接続先を確認してください。",
  ),
);

const architectureEnvironments = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("architecture"),
    mode: v.literal("environments"),
    environments: v.pipe(
      entries(architectureEnvironment),
      v.description("本番・ステージング等の環境別配備構成一覧。"),
    ),
  }),
  v.description(
    "環境別配備構成図（本番・STG 等のノード・スペック・通信ポートをタブ比較）。",
  ),
  v.check(
    (b) => unique(b.environments.map((e) => e.title)),
    "環境名が重複しています。",
  ),
);

export const architecture = v.variant("mode", [
  architectureLogical,
  architectureEnvironments,
]);

export const swimlane = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("swimlane"),
    steps: v.pipe(
      entries(v.strictObject({ ...titled, actor: text })),
      v.description("担当ロール別の業務手順一覧。"),
    ),
    handoffs: v.pipe(
      v.array(
        v.strictObject({
          from: id,
          to: id,
          deliverable: text,
          condition: optionalText,
        }),
      ),
      v.description("手順間の引き渡し（成果物・条件）一覧。"),
    ),
  }),
  v.description("スイムレーン業務フロー図（アクター別の手順と引き渡し）。"),
  v.check(
    (b) => connected(b.steps, b.handoffs),
    "手順 ID と引き渡し先を確認してください。",
  ),
);

const jobFlowGroup = v.strictObject({
  id,
  title: text,
  description: optionalText,
  schedule: optionalText,
});

const jobStep = v.strictObject({
  id,
  title: text,
  inputs: text,
  outputs: text,
  commit_unit: text,
  restart_key: text,
  exit_codes: nonemptyStrings,
});

export const jobFlow = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["overview", "timeline", "diagram", "focus", "table"]),
          v.description(
            "初期表示モード（overview / timeline / diagram / focus / table）。",
          ),
        ),
      ),
    }),
    type: v.literal("job_flow"),
    groups: v.optional(
      v.pipe(
        entries(jobFlowGroup, maxJobFlowGroups),
        v.description(
          "ジョブを業務領域・バッチ群ごとに束ねるグループ定義一覧。",
        ),
      ),
    ),
    jobs: v.pipe(
      entries(
        v.strictObject({
          id,
          title: text,
          group: v.optional(id),
          kind: v.optional(jobKind),
          service: v.optional(cloudService),
          schedule: optionalText,
          timezone: optionalText,
          start_time: v.optional(timeOfDay),
          duration_min: v.optional(durationMinutes),
          cron: optionalText,
          sla: optionalText,
          target: optionalText,
          inputs: optionalText,
          outputs: optionalText,
          dependencies: v.optional(nonemptyStrings),
          run_key: optionalText,
          idempotency: optionalText,
          monitoring: v.optional(nonemptyStrings),
          steps: v.optional(
            v.pipe(
              entries(jobStep),
              v.check(
                (rows) => distinctIds(rows),
                "ステップ ID が重複しています。",
              ),
            ),
          ),
          error_ref: ref,
          runbook_ref: ref,
          ref,
        }),
        maxJobFlowJobs,
      ),
      v.description("単体バッチ詳細または複数ジョブ DAG のジョブ定義一覧。"),
    ),
    triggers: v.optional(
      v.pipe(
        v.array(
          v.strictObject({
            target: id,
            match: v.picklist(["all", "any"]),
            after: entries(v.strictObject({ job: id, exit: text })),
          }),
        ),
        v.maxLength(maxJobFlowTriggers),
        v.description(
          "先行ジョブの終了コードに基づく起動・合流条件（DAG、循環不可）。",
        ),
      ),
    ),
  }),
  v.description(
    "バッチ・ジョブフロー仕様（単体ジョブ詳細カード・複数ジョブ DAG・24h タイムライン）。",
  ),
  v.check((b) => {
    const jobs = new Set(b.jobs.map((j) => j.id));
    const triggers = b.triggers ?? [];
    return (
      distinctIds(b.jobs) &&
      unique(triggers.map((t) => t.target)) &&
      triggers.every(
        (t) =>
          jobs.has(t.target) &&
          unique(
            t.after.map((c) =>
              t.match === "all" ? c.job : JSON.stringify([c.job, c.exit]),
            ),
          ) &&
          t.after.every((c) => jobs.has(c.job)),
      )
    );
  }, "ジョブ ID、先行条件、後続ジョブごとの合流条件を確認してください。"),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed || !dataset.value.triggers?.length) return;
    const cycle = findJobTriggerCycle(dataset.value.triggers);
    if (cycle) {
      addIssue({
        message: `ジョブの先行条件（triggers）に循環依存が含まれています。経路は ${cycle.join(" → ")} です。`,
      });
    }
  }),
  v.check(
    (b) => hasValidGroupRefs(b.groups, b.jobs),
    "ジョブグループ ID の重複または未定義グループの参照を確認してください。",
  ),
);

export const impactAnalysis = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("impact_analysis"),
    origin: v.pipe(specRef, v.description("変更の起点となる仕様参照。")),
    findings: v.pipe(
      entries(
        v.strictObject({
          target: specRef,
          via: v.optional(specRefs),
          relation: text,
          status: v.picklist(["affected", "unaffected", "unverified"]),
          reason: text,
          action: optionalText,
          test_ref: ref,
        }),
      ),
      v.description("影響候補ごとの判定結果・根拠・対応内容一覧。"),
    ),
  }),
  v.description(
    "変更影響分析表（起点仕様から影響先・判定・対応・テスト参照を整理）。",
  ),
);

const operations = v.pipe(
  entries(v.picklist(["C", "R", "U", "D"])),
  v.check((values) => unique(values)),
);
export const crudMatrix = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("crud_matrix"),
    resources: v.pipe(
      entries(v.strictObject({ ...titled, ref })),
      v.description("操作対象となるデータ・テーブル・リソース一覧。"),
    ),
    functions: v.pipe(
      entries(
        v.strictObject({
          ...titled,
          ref,
          access: v.array(v.strictObject({ resource: id, operations })),
        }),
      ),
      v.description("機能ごとの各リソースに対する C/R/U/D 操作一覧。"),
    ),
  }),
  v.description("機能×データ資源の CRUD マトリクス。"),
  v.check((b) => {
    const ids = new Set(b.resources.map((r) => r.id));
    return (
      distinctIds(b.resources) &&
      distinctIds(b.functions) &&
      b.functions.every(
        (f) =>
          unique(f.access.map((a) => a.resource)) &&
          f.access.every((a) => ids.has(a.resource)),
      )
    );
  }, "機能・データ ID と CRUD の対象を確認してください。"),
);

function hasNonOverlappingFixedFields(
  fields: readonly { name: string; start: number; length: number }[],
): boolean {
  if (!unique(fields.map((f) => f.name))) return false;
  let end = 0;
  for (const f of [...fields].sort((a, c) => a.start - c.start)) {
    if (f.start <= end) return false;
    end = f.start + f.length - 1;
  }
  return true;
}

const recordLayoutFixed = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("record_layout"),
    format: v.literal("fixed"),
    encoding: v.pipe(
      text,
      v.description("文字エンコーディング（例: UTF-8 / Shift_JIS）。"),
    ),
    unit: v.pipe(
      v.picklist(["bytes", "characters"]),
      v.description("開始位置・長さの単位（bytes / characters）。"),
    ),
    null_value: v.optional(v.string()),
    sample: v.optional(text),
    fields: v.pipe(
      entries(
        v.strictObject({
          name: text,
          type: text,
          start: positiveInteger,
          length: positiveInteger,
          description: optionalText,
        }),
      ),
      v.description("開始位置と長さを持つ固定長レコード項目一覧（重複不可）。"),
    ),
  }),
  v.description("固定長ファイル／電文レコードレイアウト仕様。"),
  v.check(
    (b) => hasNonOverlappingFixedFields(b.fields),
    "固定長レコードの項目名は重複せず、開始位置と長さが重ならないように指定してください。",
  ),
);

const recordLayoutDelimited = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("record_layout"),
    format: v.literal("delimited"),
    encoding: v.pipe(
      text,
      v.description("文字エンコーディング（例: UTF-8 / Shift_JIS）。"),
    ),
    delimiter: v.pipe(
      v.string(),
      v.nonEmpty(),
      v.description('区切り文字（例: "," / "\\t"）。'),
    ),
    quote: optionalText,
    null_value: v.optional(v.string()),
    sample: v.optional(text),
    fields: v.pipe(
      entries(
        v.strictObject({
          name: text,
          type: text,
          description: optionalText,
        }),
      ),
      v.description("列順の区切り文字ファイル項目一覧。"),
    ),
  }),
  v.description("CSV / TSV などの区切り文字レコードレイアウト仕様。"),
  v.check(
    (b) => unique(b.fields.map((f) => f.name)),
    "項目名が重複しています。",
  ),
);

export const recordLayout = v.variant("format", [
  recordLayoutFixed,
  recordLayoutDelimited,
]);

export const reportLayout = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("report_layout"),
    page_break: optionalText,
    sections: v.pipe(
      entries(
        v.strictObject({
          title: text,
          kind: v.picklist(["header", "detail", "summary", "footer"]),
          fields: entries(
            v.strictObject({
              ...titled,
              source: text,
              format: optionalText,
              aggregate: optionalText,
              example: optionalText,
              ref,
            }),
          ),
        }),
      ),
      v.description("ヘッダー・明細・集計・フッターごとの帳票セクション一覧。"),
    ),
  }),
  v.description("帳票レイアウト仕様（セクション構成・出力元・書式・集計）。"),
  v.check(
    (b) => distinctIds(b.sections.flatMap((s) => s.fields)),
    "帳票項目 ID が重複しています。",
  ),
);

export const dataFlowStageKinds = [
  "input",
  "api",
  "transform",
  "store",
  "queue",
  "external",
  "output",
] as const;
export type DataFlowStageKind = (typeof dataFlowStageKinds)[number];

const dataFlowPipeline = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["diagram", "table"]),
          v.description("初期表示モード（diagram / table）。"),
        ),
      ),
    }),
    type: v.literal("data_flow"),
    mode: v.literal("pipeline"),
    entity: optionalText,
    stages: v.pipe(
      entries(
        v.strictObject({
          ...titled,
          kind: v.picklist(dataFlowStageKinds),
          format: optionalText,
          summary: optionalText,
          fields: v.optional(nonemptyStrings),
          transforms: v.optional(nonemptyStrings),
          pii: v.optional(v.boolean()),
          encrypted: v.optional(v.boolean()),
          sample: v.optional(jsonValue),
          ref,
        }),
      ),
      v.description("データが通過する変換・永続化・連携ステージ一覧。"),
    ),
    flows: v.pipe(
      v.array(
        v.strictObject({
          from: id,
          to: id,
          title: optionalText,
          protocol: optionalText,
          condition: optionalText,
          tone: v.optional(v.picklist(["normal", "error", "async"])),
        }),
      ),
      v.description("ステージ間のデータ遷移一覧。"),
    ),
  }),
  v.description(
    "データ遷移パイプライン図（ステージ別の項目・変換・PII/暗号化と経路）。",
  ),
  v.check(
    (b) => connected(b.stages, b.flows),
    "データ遷移ステージ ID と遷移先を確認してください。",
  ),
);

const dataFlowMapping = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["flow", "table"]),
          v.description("初期表示モード（flow / table）。"),
        ),
      ),
    }),
    type: v.literal("data_flow"),
    mode: v.literal("mapping"),
    mappings: v.pipe(
      entries(
        v.strictObject({
          sources: nonemptyStrings,
          target: text,
          transform: text,
          on_missing: optionalText,
          verify: optionalText,
          before: optionalText,
          after: optionalText,
          source_refs: v.optional(refs),
          target_ref: ref,
        }),
      ),
      v.description("移行元項目から移行先項目への変換・検証マッピング一覧。"),
    ),
  }),
  v.description(
    "データ移行・項目マッピング仕様（変換ルール・欠損時処理・前後例）。",
  ),
);

export const dataFlow = v.variant("mode", [dataFlowPipeline, dataFlowMapping]);
