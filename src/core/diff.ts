/**
 * Thin TypeScript wrapper for Jiku Layer 1 Semantic AST Diff — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmJson } from "./wasm-runtime";
import type {
  JikuDocumentAst,
  JikuPropertyStatement,
} from "./types";

/** Change to a section matched by its identity key. */
export type JikuDiffAction = "added" | "removed" | "modified" | "renamed";

export type JikuSectionDiff = {
  key: string;
  action: JikuDiffAction;
  fromTitle?: string;
  toTitle?: string;
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
};

export type JikuBlockDiff = {
  id: string;
  type: string;
  action: "added" | "removed" | "modified";
  renamed?: { from: string; to: string };
  typeChanged?: { from: string; to: string };
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
  sectionChanges: JikuSectionDiff[];
};

export type JikuTbdChange = {
  path: string;
  action: "added" | "resolved" | "updated";
  fromNote?: string;
  toNote?: string;
  resolvedValue?: string;
};

export type JikuSemanticDiff = {
  headerChanged: boolean;
  headerChanges: string[];
  blockOrderChanged: boolean;
  blockChanges: JikuBlockDiff[];
  tbdChanges: JikuTbdChange[];
  impactedRefs: string[];
};

/** Classifies a property statement into a named ordered diff group, if any. */
export type JikuOrderedPropertyClassifier = (
  context: { readonly blockType: string; readonly sectionKind?: string },
  stmt: JikuPropertyStatement,
) => string | undefined;

export type JikuDiffOptions = {
  readonly orderedPropertyGroup?: JikuOrderedPropertyClassifier;
};

function collectOrderedGroups(
  asts: readonly JikuDocumentAst[],
  classifier: JikuOrderedPropertyClassifier,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ast of asts) {
    for (const block of ast.blocks) {
      for (const stmt of block.statements) {
        if (stmt.kind !== "property") continue;
        const group = classifier({ blockType: block.type }, stmt);
        if (group !== undefined) {
          map[`${block.type}\0\0${stmt.key.join(".")}`] = group;
        }
      }
      for (const section of block.sections) {
        for (const stmt of section.statements) {
          if (stmt.kind !== "property") continue;
          const group = classifier(
            { blockType: block.type, sectionKind: section.kind },
            stmt,
          );
          if (group !== undefined) {
            map[`${block.type}\0${section.kind ?? ""}\0${stmt.key.join(".")}`] = group;
          }
        }
      }
    }
  }
  return map;
}

export function diffJikuAst(
  before: JikuDocumentAst,
  after: JikuDocumentAst,
  options: JikuDiffOptions = {},
): JikuSemanticDiff {
  const orderedGroups = options.orderedPropertyGroup
    ? collectOrderedGroups([before, after], options.orderedPropertyGroup)
    : undefined;
  return invokeWasmJson<JikuSemanticDiff>("core.diff", {
    before,
    after,
    ...(orderedGroups && Object.keys(orderedGroups).length > 0
      ? { orderedGroups }
      : {}),
  });
}

export function formatJikuDiffSummary(diff: JikuSemanticDiff): string {
  return invokeWasmJson<string>("core.format_diff_summary", diff);
}
