import * as v from "valibot";
import type {
  JikuBlockNode,
  JikuDiagnostic,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
} from "../../core/types";
import { blockManifestByType } from "../block-manifest";
import type { Block, SpecBlock, SpecDocument } from "../document";
import type { MergeSpecOptions } from "../merge";
import {
  addConvertError,
  applyEntriesAndProperties,
  encodeJsonValue,
  type JikuConvertContext,
  prop,
  recordSpan,
} from "./blocks/shared";

export type JikuBlockPackDiagnostic = {
  code?: string;
  severity?: "error" | "warning" | "info";
  message: string;
  path?: string;
  span?: JikuSpan;
};

export type JikuBlockPackReference = {
  key: string;
  anchor?: string;
  href: string;
  blockId?: string;
  span?: JikuSpan;
};

export type JikuBlockMergeResult<
  T extends Record<string, unknown> = Record<string, unknown>,
> = {
  merged: T;
  hasConflict: boolean;
  detail?: string[];
};

export type JikuBlockDefinition<
  T extends Record<string, unknown> = Record<string, unknown>,
> = {
  /** Block type name (e.g. "screen_flow", "sla_policy", "x-acme.slo"). */
  readonly type: string;
  /** Optional Valibot schema used to validate the lowered JS block object. */
  readonly schema?: v.GenericSchema<unknown, T>;
  /** Optional custom validation hook invoked after schema validation. */
  readonly validate?: (
    block: T,
    context: { specKey: string; blockIndex: number },
  ) => readonly JikuBlockPackDiagnostic[];
  /** Optional AST -> JS lowering hook. Defaults to generic flat property + section lowering. */
  readonly lower?: (
    node: JikuBlockNode,
    ctx: JikuConvertContext,
    basePath: string,
  ) => Record<string, unknown>;
  /** Optional JS -> AST emitter hook. Defaults to generic flat property + section emission. */
  readonly emit?: (block: T) => JikuBlockNode;
  /** Optional page-level lint hook returning warnings/errors. */
  readonly lint?: (
    block: T,
    document: SpecDocument,
  ) => readonly JikuBlockPackDiagnostic[];
  /** Optional anchor IDs exported by this block (in addition to `block.id`). */
  readonly anchors?: (block: T) => readonly string[];
  /** Optional cross-page `spec://` references exported by this block. */
  readonly references?: (block: T) => readonly JikuBlockPackReference[];
  /** Optional element-level 3-way merge hook for `mergeSpecDocuments`. */
  readonly merge?: (
    base: T,
    proposal: T,
    current: T,
  ) => JikuBlockMergeResult<T> | null;
  /** Optional ordered property prefixes used by semantic diff (`diffSpecJiku`). */
  readonly orderedProperties?: ReadonlyArray<{
    readonly sectionKind: string;
    readonly prefix: string;
  }>;
};

export type JikuBlockPack = {
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly blocks: readonly JikuBlockDefinition<any>[];
};

export interface JikuPackRegistry {
  readonly packs: readonly JikuBlockPack[];
  has(type: string): boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(type: string): JikuBlockDefinition<any> | undefined;
  listBlockTypes(): string[];
  listPackNames(): string[];
}

function buildRegistry(packs: readonly JikuBlockPack[]): JikuPackRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byType = new Map<string, JikuBlockDefinition<any>>();
  const ownerByType = new Map<string, string>();
  const frozenPacks = Object.freeze([...packs]);

  for (const pack of frozenPacks) {
    for (const def of pack.blocks) {
      const existingOwner = ownerByType.get(def.type);
      if (existingOwner !== undefined) {
        throw new Error(
          `Block type "${def.type}" is already registered by pack "${existingOwner}" (cannot re-register in "${pack.name}").`,
        );
      }
      byType.set(def.type, def);
      ownerByType.set(def.type, pack.name);
    }
  }

  return {
    packs: frozenPacks,
    has: (type) => byType.has(type),
    get: (type) => byType.get(type),
    listBlockTypes: () => [...byType.keys()],
    listPackNames: () => frozenPacks.map((p) => p.name),
  };
}

/** Creates an immutable `JikuPackRegistry` from an optional list of `JikuBlockPack` plugins. */
export function createPackRegistry(
  packs: readonly JikuBlockPack[] = [],
): JikuPackRegistry {
  return buildRegistry(packs);
}

/** Returns a new `JikuPackRegistry` with `pack` registered alongside existing packs. */
export function registerBlockPack(
  registry: JikuPackRegistry,
  pack: JikuBlockPack,
): JikuPackRegistry {
  return buildRegistry([...registry.packs, pack]);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Default AST -> JS lowering for custom pack blocks that do not specify a custom `lower` hook.
 * Produces a flat JS object `{ type, id, title, ...properties, sections? }` without emitting
 * `JIKU_EXTENSION_BLOCK` warnings.
 */
export function lowerGenericPackBlock(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  recordSpan(ctx, basePath, node.span);
  const obj: Record<string, unknown> = {
    type: node.type,
    id: node.id,
    title: node.title,
  };
  applyEntriesAndProperties(obj, node.attrs, node.statements, ctx, basePath);

  if (node.sections.length > 0) {
    const sections: Record<string, unknown>[] = [];
    for (const [index, sec] of node.sections.entries()) {
      const sectionPath = `${basePath}.sections.${index}`;
      if (sec.kind === undefined) {
        addConvertError(
          ctx,
          "JIKU_UNEXPECTED_SECTION",
          `${node.type} ブロックのセクションには種類を指定してください。`,
          sectionPath,
          sec.span,
        );
        continue;
      }
      const secObj: Record<string, unknown> = {
        kind: sec.kind,
        ...(sec.id !== undefined ? { id: sec.id } : {}),
        ...(sec.key !== undefined ? { key: sec.key } : {}),
        ...(sec.title !== undefined ? { title: sec.title } : {}),
      };
      applyEntriesAndProperties(
        secObj,
        sec.attrs,
        sec.statements,
        ctx,
        sectionPath,
      );
      recordSpan(ctx, sectionPath, sec.span);
      sections.push(secObj);
    }
    obj.sections = sections;
  }

  return obj;
}

function isGenericSectionArray(
  value: unknown,
): value is readonly Record<string, unknown>[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => isPlainRecord(item) && typeof item.kind === "string",
    )
  );
}

/**
 * Default JS -> AST emitter for custom pack blocks that do not specify a custom `emit` hook.
 * Round-trips cleanly with `lowerGenericPackBlock`.
 */
export function emitGenericPackBlock(
  block: Record<string, unknown>,
): JikuBlockNode {
  const type = String(block.type ?? "");
  const id = String(block.id ?? "");
  const title = String(block.title ?? "");
  const statements: JikuStatement[] = [];
  const sections: JikuSectionNode[] = [];

  for (const [key, value] of Object.entries(block)) {
    if (key === "type" || key === "id" || key === "title") continue;
    if (value === undefined) continue;
    if (key === "sections" && isGenericSectionArray(value)) {
      for (const sec of value) {
        const secStmts: JikuStatement[] = [];
        for (const [sKey, sVal] of Object.entries(sec)) {
          if (
            sKey === "kind" ||
            sKey === "id" ||
            sKey === "key" ||
            sKey === "title" ||
            sVal === undefined
          ) {
            continue;
          }
          secStmts.push(prop([sKey], encodeJsonValue(sVal)));
        }
        sections.push({
          kind: String(sec.kind),
          ...(typeof sec.id === "string" ? { id: sec.id } : {}),
          ...(typeof sec.key === "string" ? { key: sec.key } : {}),
          ...(typeof sec.title === "string" ? { title: sec.title } : {}),
          statements: secStmts,
        });
      }
      continue;
    }
    statements.push(prop([key], encodeJsonValue(value)));
  }

  return {
    type,
    id,
    title,
    statements,
    sections,
  };
}

function lookupSpan(
  spanMap: ReadonlyMap<string, JikuSpan>,
  dotPath: string,
): JikuSpan | undefined {
  let cursor = dotPath;
  while (cursor.length > 0) {
    const found = spanMap.get(cursor);
    if (found) return found;
    const lastDot = cursor.lastIndexOf(".");
    if (lastDot < 0) break;
    cursor = cursor.slice(0, lastDot);
  }
  return spanMap.get("document");
}

/**
 * Validates a lowered block object against its registered `JikuBlockDefinition`
 * (`def.schema` and/or `def.validate`).
 */
export function validatePackBlock(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  def: JikuBlockDefinition<any>,
  raw: Record<string, unknown>,
  context: {
    specKey: string;
    blockIndex: number;
    basePath: string;
    spanMap: ReadonlyMap<string, JikuSpan>;
  },
): {
  valid: boolean;
  value: Record<string, unknown>;
  diagnostics: JikuDiagnostic[];
} {
  const diagnostics: JikuDiagnostic[] = [];
  let output: Record<string, unknown> = raw;

  if (def.schema) {
    const parsed = v.safeParse(def.schema, raw);
    if (!parsed.success) {
      for (const issue of parsed.issues) {
        const relPath = v.getDotPath(issue);
        const fullPath = relPath
          ? `${context.basePath}.${relPath}`
          : context.basePath;
        const span = lookupSpan(context.spanMap, fullPath);
        diagnostics.push({
          code: "JIKU_SCHEMA_INVALID",
          severity: "error",
          message: issue.message,
          path: fullPath,
          ...(span ? { span } : {}),
        });
      }
      return { valid: false, value: raw, diagnostics };
    }
    output = parsed.output as Record<string, unknown>;
  }

  if (def.validate) {
    const customDiags = def.validate(output, {
      specKey: context.specKey,
      blockIndex: context.blockIndex,
    });
    for (const d of customDiags) {
      const fullPath = d.path
        ? d.path.startsWith(context.basePath)
          ? d.path
          : `${context.basePath}.${d.path}`
        : context.basePath;
      const span = d.span ?? lookupSpan(context.spanMap, fullPath);
      diagnostics.push({
        code: d.code ?? "JIKU_EXTENSION_INVALID",
        severity: d.severity ?? "error",
        message: d.message,
        path: fullPath,
        ...(span ? { span } : {}),
      });
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === "error");
  return { valid: !hasErrors, value: output, diagnostics };
}

/**
 * Builds `MergeSpecOptions` for `mergeSpecDocuments` from a `JikuPackRegistry`,
 * wiring custom `def.merge` hooks and custom block schema/validate checks.
 */
export function createPackMergeOptions(
  registry: JikuPackRegistry,
): MergeSpecOptions {
  return {
    mergeBlock(base, proposal, current) {
      if (base.type !== proposal.type || base.type !== current.type) {
        return null;
      }
      const def = registry.get(base.type);
      if (!def?.merge) return null;
      const res = def.merge(
        base as Record<string, unknown>,
        proposal as Record<string, unknown>,
        current as Record<string, unknown>,
      );
      if (!res) return null;
      return {
        merged: res.merged as unknown as SpecBlock,
        hasConflict: res.hasConflict,
        ...(res.detail ? { detail: res.detail } : {}),
      };
    },
    isCustomBlock(block) {
      return (
        registry.has(block.type) &&
        !blockManifestByType.has(block.type as Block["type"])
      );
    },
    validateBlock(block) {
      const def = registry.get(block.type);
      if (!def) return [];
      const res = validatePackBlock(def, block as Record<string, unknown>, {
        specKey: "",
        blockIndex: 0,
        basePath: `blocks.${block.id}`,
        spanMap: new Map(),
      });
      return res.diagnostics
        .filter((d) => d.severity === "error")
        .map((d) => ({ path: d.path ?? "block", message: d.message }));
    },
  };
}
