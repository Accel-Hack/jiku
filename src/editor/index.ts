/**
 * `@jiku-lang/jiku/editor` — Framework-free headless editing engine for Jiku.
 *
 * Designed for drop-in embedding in any host application (ADeT X, `jiku studio`,
 * browsers, React/Vue/Svelte apps, VS Code Webviews, or CLI tools):
 * - Works in **standalone block mode** (`SpecBlock` JSON + optional `relatedDocs`)
 *   OR **source mode** (`.jiku` / Markdown `.md` preserving comments and prose).
 * - Runs deterministic 0-Token verification (17 lint rules, symbolic decision proofs,
 *   ROBDD temporal invariants, cross-block proofs, SHA-256 certificates, CEGIS
 *   minimal repairs, and behavioral diff vs baseline) on every edit.
 * - Zero React, zero DOM dependency, built-in undo/redo and `subscribe()`.
 */
import type { SpecBlock, SpecDocument } from "@jiku-lang/jiku/document";
import {
  suggestSpecRepairs,
  verifySpecCertificate,
  type RepairHint,
  type VerificationCertificate,
} from "@jiku-lang/jiku/formal";
import { collectSpecLintWarnings, type SpecLintLocale, type SpecLintWarning } from "@jiku-lang/jiku/lint";
import {
  formatBlockJiku,
  formatJikuInput,
  hasEmbeddedJiku,
  isMarkdownFilePath,
  validateJikuInput,
  type JikuDiagnostic,
} from "@jiku-lang/jiku/spec-blocks";
import type { JikuPackRegistry } from "../specs/jiku/pack-registry";
import {
  diffSpecSources,
  type SpecProjectDiffResult,
} from "../tools/diff";
import { applyRepairHintToSource } from "../tools/lsp-intelligence";
import {
  applyBlockEditOp,
  type JikuBlockEditOp,
  type StateConditionEditInput,
  type StateInvariantEditInput,
  type TransitionPatchInput,
} from "./ops";
import {
  parseEditableBlockFromText,
  replaceBlockInSource,
  synthesizeStandaloneSpecSource,
  type ReplaceBlockSourceOptions,
} from "./source";

export type {
  JikuBlockEditOp,
  ReplaceBlockSourceOptions,
  StateConditionEditInput,
  StateInvariantEditInput,
  TransitionPatchInput,
};
export { applyBlockEditOp, parseEditableBlockFromText, replaceBlockInSource };

export type EditorEvaluateOptions = {
  locale?: SpecLintLocale;
  filePath?: string;
  specKey?: string;
  title?: string;
  allowTbd?: boolean;
  baselineSource?: string;
  /** Other blocks in the same SpecDocument when editing a single block inline (e.g. ADeT X). */
  siblingBlocks?: readonly SpecBlock[];
  relatedDocs?: readonly Pick<SpecDocument, "spec_key" | "title" | "blocks">[];
  registry?: JikuPackRegistry;
};

export type EditorEvaluation = {
  valid: boolean;
  source: string;
  document?: SpecDocument;
  diagnostics: JikuDiagnostic[];
  warnings: SpecLintWarning[];
  certificate: VerificationCertificate;
  repairs: RepairHint[];
  behaviorDiff?: SpecProjectDiffResult;
};

export type BlockEditorState = EditorEvaluation & {
  block: SpecBlock;
  blockSource: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
};

export type SpecEditorState = EditorEvaluation & {
  /** Preserved visual block tree when a live visual edit temporarily triggers a schema diagnostic. */
  draftDocument?: SpecDocument;
  selectedBlockId: string | null;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
};

export type BlockEditorSession = {
  getState(): BlockEditorState;
  dispatch(op: JikuBlockEditOp): BlockEditorState;
  replaceFromText(blockJikuText: string): BlockEditorState;
  applyRepair(repairId: string): BlockEditorState;
  undo(): BlockEditorState;
  redo(): BlockEditorState;
  reset(): BlockEditorState;
  markSaved(): BlockEditorState;
  subscribe(listener: (state: BlockEditorState) => void): () => void;
};

export type SpecEditorSession = {
  getState(): SpecEditorState;
  selectBlock(blockId: string | null): SpecEditorState;
  dispatchBlockOp(blockId: string, op: JikuBlockEditOp): SpecEditorState;
  setSource(nextSource: string): SpecEditorState;
  format(): SpecEditorState;
  applyRepair(repairId: string): SpecEditorState;
  undo(): SpecEditorState;
  redo(): SpecEditorState;
  reset(): SpecEditorState;
  markSaved(): SpecEditorState;
  subscribe(listener: (state: SpecEditorState) => void): () => void;
};

/**
 * Evaluates full `.jiku` or Markdown-embedded `.md` source, returning validation
 * diagnostics, 0-Token lint warnings, SHA-256 verification certificate, CEGIS
 * repairs, and optional behavioral diff against `baselineSource`.
 */
export function evaluateSourceState(
  source: string,
  options?: EditorEvaluateOptions,
): EditorEvaluation {
  const allowTbd = options?.allowTbd ?? true;
  const locale = options?.locale ?? "en";
  const validated = validateJikuInput(source, {
    allowTbd,
    ...(options?.filePath ? { filePath: options.filePath } : {}),
    ...(options?.specKey ? { specKey: options.specKey } : {}),
    ...(options?.registry ? { registry: options.registry } : {}),
  });

  const warnings = validated.document
    ? collectSpecLintWarnings(validated.document, { locale })
    : [];

  const certificate = verifySpecCertificate(source, {
    allowTbd,
    ...(options?.filePath ? { filename: options.filePath } : {}),
  });

  let repairs: RepairHint[] = [];
  if (validated.document) {
    try {
      repairs = suggestSpecRepairs(validated.document, options?.relatedDocs ?? []).repairs;
    } catch {
      repairs = [];
    }
  }

  let behaviorDiff: SpecProjectDiffResult | undefined;
  if (options?.baselineSource !== undefined) {
    try {
      const file = options.filePath ?? "spec.jiku";
      behaviorDiff = diffSpecSources(
        [{ file, source: options.baselineSource, ...(options.specKey ? { implicitSpecKey: options.specKey } : {}) }],
        [{ file, source, ...(options.specKey ? { implicitSpecKey: options.specKey } : {}) }],
      );
    } catch {
      behaviorDiff = undefined;
    }
  }

  return {
    valid: validated.valid,
    source,
    document: validated.document,
    diagnostics: validated.diagnostics,
    warnings,
    certificate,
    repairs,
    ...(behaviorDiff ? { behaviorDiff } : {}),
  };
}

/**
 * Evaluates a standalone `SpecBlock` (e.g. from ADeT X or any JSON-backed host)
 * without requiring the caller to manage raw `.jiku` text.
 */
export function evaluateBlockState(
  block: SpecBlock,
  options?: EditorEvaluateOptions,
): EditorEvaluation & { block: SpecBlock; blockSource: string } {
  const specKey = options?.specKey ?? "BLOCK-EDIT";
  const source = synthesizeStandaloneSpecSource(
    block,
    specKey,
    options?.title ?? block.title,
    options?.registry,
    options?.siblingBlocks,
  );
  const evalResult = evaluateSourceState(source, {
    ...options,
    specKey,
  });
  const blockSource = formatBlockJiku(block, { registry: options?.registry });
  return {
    ...evalResult,
    block: evalResult.document?.blocks.find((b) => b.id === block.id) ?? block,
    blockSource,
  };
}

/**
 * Applies a CEGIS `RepairHint` directly to `.jiku` or Markdown source.
 * Returns `null` if the hint cannot be mechanically applied.
 */
export function applyCegisRepairToSource(
  source: string,
  repair: RepairHint,
  options?: { filePath?: string },
): string | null {
  const isMd =
    (options?.filePath !== undefined && isMarkdownFilePath(options.filePath)) ||
    hasEmbeddedJiku(source);
  return applyRepairHintToSource(source, isMd, repair);
}

/**
 * Applies a CEGIS `RepairHint` directly to a standalone `SpecBlock`, returning
 * the repaired validated `SpecBlock` (or `null` if not mechanically applicable).
 */
export function applyCegisRepairToBlock(
  block: SpecBlock,
  repair: RepairHint,
  options?: { specKey?: string; registry?: JikuPackRegistry; siblingBlocks?: readonly SpecBlock[] },
): SpecBlock | null {
  const synthetic = synthesizeStandaloneSpecSource(
    block,
    options?.specKey ?? "BLOCK-EDIT",
    block.title,
    options?.registry,
    options?.siblingBlocks,
  );
  const patched = applyRepairHintToSource(synthetic, false, repair);
  if (!patched) return null;
  const validated = validateJikuInput(patched, {
    allowTbd: true,
    ...(options?.registry ? { registry: options.registry } : {}),
  });
  return validated.document?.blocks.find((b) => b.id === block.id) ?? validated.document?.blocks[0] ?? null;
}

/**
 * Creates a stateful headless editor session for a single `SpecBlock`.
 * Ideal for inline block editing inside external products (ADeT X, CMS, portals)
 * or wrapping with React `useSyncExternalStore`, Vue `ref`, or Custom Elements.
 */
export function createBlockEditorSession(
  initialBlock: SpecBlock,
  options?: EditorEvaluateOptions,
): BlockEditorSession {
  let savedBlock = structuredClone(initialBlock);
  let savedSource = synthesizeStandaloneSpecSource(
    savedBlock,
    options?.specKey ?? "BLOCK-EDIT",
    options?.title ?? savedBlock.title,
    options?.registry,
    options?.siblingBlocks,
  );
  let currentBlock = structuredClone(initialBlock);
  let undoStack: SpecBlock[] = [];
  let redoStack: SpecBlock[] = [];
  const listeners = new Set<(state: BlockEditorState) => void>();

  const computeState = (extraDiagnostics?: JikuDiagnostic[]): BlockEditorState => {
    const evaluated = evaluateBlockState(currentBlock, {
      ...options,
      baselineSource: options?.baselineSource ?? savedSource,
    });
    const dirty = evaluated.source !== savedSource;
    return {
      ...evaluated,
      valid: extraDiagnostics?.some((d) => d.severity === "error") ? false : evaluated.valid,
      diagnostics: extraDiagnostics ? [...extraDiagnostics, ...evaluated.diagnostics] : evaluated.diagnostics,
      dirty,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    };
  };

  let state = computeState();

  const emit = (nextState: BlockEditorState) => {
    state = nextState;
    for (const listener of listeners) listener(state);
    return state;
  };

  const commitBlock = (nextBlock: SpecBlock): BlockEditorState => {
    undoStack.push(structuredClone(currentBlock));
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    currentBlock = nextBlock;
    return emit(computeState());
  };

  return {
    getState: () => state,
    dispatch(op) {
      const next = applyBlockEditOp(currentBlock, op);
      return commitBlock(next);
    },
    replaceFromText(blockJikuText) {
      const parsed = parseEditableBlockFromText(blockJikuText, {
        specKey: options?.specKey,
        title: currentBlock.title,
        registry: options?.registry,
      });
      if (!parsed.block) {
        return emit(computeState(parsed.diagnostics));
      }
      return commitBlock(parsed.block);
    },
    applyRepair(repairId) {
      const repair = state.repairs.find((r) => r.id === repairId);
      if (!repair) return state;
      const repaired = applyCegisRepairToBlock(currentBlock, repair, {
        specKey: options?.specKey,
        registry: options?.registry,
        siblingBlocks: options?.siblingBlocks,
      });
      if (!repaired) return state;
      return commitBlock(repaired);
    },
    undo() {
      const prev = undoStack.pop();
      if (!prev) return state;
      redoStack.push(structuredClone(currentBlock));
      currentBlock = prev;
      return emit(computeState());
    },
    redo() {
      const next = redoStack.pop();
      if (!next) return state;
      undoStack.push(structuredClone(currentBlock));
      currentBlock = next;
      return emit(computeState());
    },
    reset() {
      undoStack = [];
      redoStack = [];
      currentBlock = structuredClone(savedBlock);
      return emit(computeState());
    },
    markSaved() {
      savedBlock = structuredClone(currentBlock);
      savedSource = state.source;
      return emit(computeState());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Creates a stateful headless editor session for a full `.jiku` or Markdown `.md`
 * document. Used by `<jiku-spec-editor>`, Playground, and `jiku studio`.
 */
export function createSpecEditorSession(
  initialSource: string,
  options?: EditorEvaluateOptions,
): SpecEditorSession {
  type HistoryEntry = { source: string; draftDocument?: SpecDocument };
  let savedSource = initialSource;
  let currentSource = initialSource;
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  const listeners = new Set<(state: SpecEditorState) => void>();

  const evalInitial = evaluateSourceState(currentSource, {
    ...options,
    baselineSource: options?.baselineSource ?? savedSource,
  });
  let draftDocument: SpecDocument | undefined = evalInitial.document;
  let selectedBlockId: string | null = evalInitial.document?.blocks[0]?.id ?? null;

  const computeState = (nextDraft?: SpecDocument): SpecEditorState => {
    const evaluated = evaluateSourceState(currentSource, {
      ...options,
      baselineSource: options?.baselineSource ?? savedSource,
    });
    if (evaluated.document) {
      draftDocument = evaluated.document;
    } else if (nextDraft) {
      draftDocument = nextDraft;
    } else {
      draftDocument = undefined;
    }
    const activeDoc = evaluated.document ?? draftDocument;
    const blocks = activeDoc?.blocks ?? [];
    if (selectedBlockId && !blocks.some((b) => b.id === selectedBlockId)) {
      selectedBlockId = blocks[0]?.id ?? null;
    } else if (!selectedBlockId && blocks[0]) {
      selectedBlockId = blocks[0].id;
    }
    return {
      ...evaluated,
      ...(!evaluated.document && draftDocument ? { draftDocument } : {}),
      selectedBlockId,
      dirty: currentSource !== savedSource,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    };
  };

  let state = computeState(draftDocument);

  const emit = (nextState: SpecEditorState) => {
    state = nextState;
    for (const listener of listeners) listener(state);
    return state;
  };

  const commitSource = (nextSource: string, nextDraft?: SpecDocument): SpecEditorState => {
    if (nextSource === currentSource) return state;
    undoStack.push({ source: currentSource, draftDocument });
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    currentSource = nextSource;
    return emit(computeState(nextDraft));
  };

  return {
    getState: () => state,
    selectBlock(blockId) {
      selectedBlockId = blockId;
      return emit({ ...state, selectedBlockId });
    },
    dispatchBlockOp(blockId, op) {
      const baseDoc = state.document ?? state.draftDocument;
      const targetIdx = baseDoc?.blocks.findIndex((b) => b.id === blockId) ?? -1;
      if (!baseDoc || targetIdx < 0) return state;
      const target = baseDoc.blocks[targetIdx]!;
      const nextBlock = applyBlockEditOp(target, op);
      const nextDoc: SpecDocument = {
        ...baseDoc,
        blocks: baseDoc.blocks.map((b, i) => (i === targetIdx ? nextBlock : b)),
      };
      const nextSource = replaceBlockInSource(currentSource, blockId, nextBlock, {
        filePath: options?.filePath,
        specKey: options?.specKey,
        registry: options?.registry,
        baseDocument: baseDoc,
      });
      return commitSource(nextSource, nextDoc);
    },
    setSource(nextSource) {
      return commitSource(nextSource);
    },
    format() {
      try {
        const formatted = formatJikuInput(currentSource, {
          ...(options?.filePath ? { filePath: options.filePath } : {}),
          ...(options?.specKey ? { specKey: options.specKey } : {}),
          ...(options?.registry ? { registry: options.registry } : {}),
        });
        return commitSource(formatted);
      } catch {
        return state;
      }
    },
    applyRepair(repairId) {
      const repair = state.repairs.find((r) => r.id === repairId);
      if (!repair) return state;
      const patched = applyCegisRepairToSource(currentSource, repair, {
        filePath: options?.filePath,
      });
      if (!patched) return state;
      return commitSource(patched);
    },
    undo() {
      const prev = undoStack.pop();
      if (!prev) return state;
      redoStack.push({ source: currentSource, draftDocument });
      currentSource = prev.source;
      return emit(computeState(prev.draftDocument));
    },
    redo() {
      const next = redoStack.pop();
      if (!next) return state;
      undoStack.push({ source: currentSource, draftDocument });
      currentSource = next.source;
      return emit(computeState(next.draftDocument));
    },
    reset() {
      undoStack = [];
      redoStack = [];
      currentSource = savedSource;
      return emit(computeState());
    },
    markSaved() {
      savedSource = currentSource;
      return emit(computeState(draftDocument));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
