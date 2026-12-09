import type { SpecDocument } from "@jiku-lang/jiku/document";
import { collectSpecMissingFields } from "@jiku-lang/jiku/missing-fields";

export type DocumentRoleOption = {
  id: string;
  label: string;
  aliases: string[];
};

export type BlockOverlayMetrics = {
  blockId: string;
  blockType: string;
  openComments: number;
  missingFieldsCount: number;
  missingFieldLabels: string[];
  openQuestionsCount: number;
  todoOpenCount: number;
  todoTotalCount: number;
  screenProgress?: {
    todo: number;
    inProgress: number;
    done: number;
  };
};

export type DocumentOverlayExternalMetrics = {
  openCommentsByBlock?: Readonly<Record<string, number>>;
  pageImplStatus?: string | null;
};

export type DataLineageBlockRef = {
  id: string;
  title: string;
  type: string;
};

export type DataLineageStage = {
  key: "input" | "api" | "transform" | "store" | "async" | "output";
  label: string;
  blocks: DataLineageBlockRef[];
};

export type DocumentLensMetadata = {
  roles: DocumentRoleOption[];
  pageImplStatus: string | null;
  byBlock: Record<string, BlockOverlayMetrics>;
  lineage: DataLineageStage[];
  totals: {
    missingFields: number;
    openComments: number;
    openQuestions: number;
    todoOpen: number;
    todoTotal: number;
    screensWithProgress: number;
  };
};

function normalizeRoleKey(value: string): string {
  return value.trim().toLowerCase();
}

export function collectDocumentRoles(doc: SpecDocument): DocumentRoleOption[] {
  const options: DocumentRoleOption[] = [];
  const byKey = new Map<string, DocumentRoleOption>();

  const register = (id: string, label: string) => {
    const cleanId = id.trim();
    const cleanLabel = label.trim();
    if (!cleanId && !cleanLabel) return;
    const idKey = normalizeRoleKey(cleanId || cleanLabel);
    const labelKey = normalizeRoleKey(cleanLabel || cleanId);
    const existing = byKey.get(idKey) ?? byKey.get(labelKey);
    if (existing) {
      for (const alias of [cleanId, cleanLabel]) {
        if (alias && !existing.aliases.includes(alias)) {
          existing.aliases.push(alias);
        }
      }
      if (idKey) byKey.set(idKey, existing);
      if (labelKey) byKey.set(labelKey, existing);
      return;
    }
    const aliases = [...new Set([cleanId, cleanLabel].filter(Boolean))];
    const entry: DocumentRoleOption = {
      id: cleanId || cleanLabel,
      label: cleanLabel || cleanId,
      aliases,
    };
    options.push(entry);
    if (idKey) byKey.set(idKey, entry);
    if (labelKey) byKey.set(labelKey, entry);
  };

  for (const block of doc.blocks) {
    if (block.type === "permission_matrix") {
      for (const role of block.roles) {
        register(role.id, role.title);
      }
    } else if (block.type === "screen_flow") {
      for (const screen of block.screens) {
        for (const role of screen.roles ?? []) {
          register(role, role);
        }
      }
    }
  }
  return options;
}

const LINEAGE_STAGE_DEFS: ReadonlyArray<{
  key: DataLineageStage["key"];
  label: string;
  types: ReadonlySet<string>;
}> = [
  {
    key: "input",
    label: "入力・画面",
    types: new Set(["field_definitions", "screen_flow", "screen_layout"]),
  },
  {
    key: "api",
    label: "API・判定",
    types: new Set(["api_operation", "decision_table"]),
  },
  {
    key: "transform",
    label: "データ遷移・状態",
    types: new Set(["data_flow", "state_transitions"]),
  },
  {
    key: "store",
    label: "永続化・ER",
    types: new Set(["data_model", "crud_matrix"]),
  },
  {
    key: "async",
    label: "イベント・バッチ",
    types: new Set(["event_contract", "job_flow"]),
  },
  {
    key: "output",
    label: "出力・帳票",
    types: new Set(["report_layout", "record_layout"]),
  },
];

/**
 * Automatically extract cross-block data lifecycle stages ("データの一生") from a SpecDocument.
 */
export function buildDocumentDataLineage(
  doc: Pick<SpecDocument, "blocks">,
): DataLineageStage[] {
  const stages: DataLineageStage[] = [];
  for (const def of LINEAGE_STAGE_DEFS) {
    const matching = doc.blocks
      .filter((b) => def.types.has(b.type))
      .map((b) => ({ id: b.id, title: b.title, type: b.type }));
    if (matching.length > 0) {
      stages.push({
        key: def.key,
        label: def.label,
        blocks: matching,
      });
    }
  }
  return stages;
}

type BaseBlockLensMetrics = Omit<BlockOverlayMetrics, "openComments">;

type BaseDocumentLensData = {
  roles: DocumentRoleOption[];
  lineage: DataLineageStage[];
  blocks: BaseBlockLensMetrics[];
  totals: {
    missingFields: number;
    openQuestions: number;
    todoOpen: number;
    todoTotal: number;
    screensWithProgress: number;
  };
};

const baseLensCache = new WeakMap<SpecDocument, BaseDocumentLensData>();

function getBaseDocumentLensData(doc: SpecDocument): BaseDocumentLensData {
  const cached = baseLensCache.get(doc);
  if (cached) return cached;

  const roles = collectDocumentRoles(doc);
  const lineage = buildDocumentDataLineage(doc);
  const missingList = collectSpecMissingFields(doc);
  const missingByBlock = new Map<string, string[]>();
  for (const item of missingList) {
    const list = missingByBlock.get(item.blockId) ?? [];
    const text = item.itemLabel
      ? `${item.itemLabel}: ${item.label}`
      : item.label;
    list.push(text);
    missingByBlock.set(item.blockId, list);
  }

  const blocks: BaseBlockLensMetrics[] = [];
  let totalOpenQuestions = 0;
  let totalTodoOpen = 0;
  let totalTodoTotal = 0;
  let totalScreensWithProgress = 0;

  for (const block of doc.blocks) {
    const missingFieldLabels = missingByBlock.get(block.id) ?? [];
    let openQuestionsCount = 0;
    let todoOpenCount = 0;
    let todoTotalCount = 0;
    let screenProgress: BlockOverlayMetrics["screenProgress"];

    if (block.type === "open_questions") {
      openQuestionsCount = block.items.filter(
        (q) => q.status !== "resolved",
      ).length;
      totalOpenQuestions += openQuestionsCount;
    } else if (block.type === "checklist" && block.kind === "todo") {
      todoTotalCount = block.items.length;
      todoOpenCount = block.items.filter((t) => !t.done).length;
      totalTodoTotal += todoTotalCount;
      totalTodoOpen += todoOpenCount;
    } else if (block.type === "screen_flow") {
      let todo = 0;
      let inProgress = 0;
      let done = 0;
      for (const screen of block.screens) {
        if (screen.progress === "todo") todo += 1;
        else if (screen.progress === "in_progress") inProgress += 1;
        else if (screen.progress === "done") done += 1;
      }
      const totalWithProgress = todo + inProgress + done;
      if (totalWithProgress > 0) {
        screenProgress = { todo, inProgress, done };
        totalScreensWithProgress += totalWithProgress;
      }
    }

    blocks.push({
      blockId: block.id,
      blockType: block.type,
      missingFieldsCount: missingFieldLabels.length,
      missingFieldLabels,
      openQuestionsCount,
      todoOpenCount,
      todoTotalCount,
      screenProgress,
    });
  }

  const base: BaseDocumentLensData = {
    roles,
    lineage,
    blocks,
    totals: {
      missingFields: missingList.length,
      openQuestions: totalOpenQuestions,
      todoOpen: totalTodoOpen,
      todoTotal: totalTodoTotal,
      screensWithProgress: totalScreensWithProgress,
    },
  };
  baseLensCache.set(doc, base);
  return base;
}

export function buildDocumentLensMetadata(
  doc: SpecDocument,
  external?: DocumentOverlayExternalMetrics,
): DocumentLensMetadata {
  const base = getBaseDocumentLensData(doc);
  const commentsByBlock = external?.openCommentsByBlock ?? {};
  const byBlock: Record<string, BlockOverlayMetrics> = {};
  let totalOpenComments = 0;

  for (const entry of base.blocks) {
    const openComments = Math.max(0, commentsByBlock[entry.blockId] ?? 0);
    totalOpenComments += openComments;
    byBlock[entry.blockId] = {
      ...entry,
      openComments,
    };
  }

  return {
    roles: base.roles,
    pageImplStatus: external?.pageImplStatus ?? null,
    byBlock,
    lineage: base.lineage,
    totals: {
      missingFields: base.totals.missingFields,
      openComments: totalOpenComments,
      openQuestions: base.totals.openQuestions,
      todoOpen: base.totals.todoOpen,
      todoTotal: base.totals.todoTotal,
      screensWithProgress: base.totals.screensWithProgress,
    },
  };
}
