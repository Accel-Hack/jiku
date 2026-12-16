/**
 * Thin TypeScript wrapper for Jiku Layer 1 Comment Preservation — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmJson } from "./wasm-runtime";
import type { JikuComment } from "./lexer";
import type { JikuDocumentAst } from "./types";

function syncCommentsInPlace(target: JikuDocumentAst, updated: JikuDocumentAst): void {
  if (target.header && updated.header) {
    if (updated.header.comments) target.header.comments = updated.header.comments;
    else delete target.header.comments;
  }
  for (let i = 0; i < target.properties.length && i < updated.properties.length; i += 1) {
    const c = updated.properties[i]!.comments;
    if (c) target.properties[i]!.comments = c;
    else delete target.properties[i]!.comments;
  }
  for (let bi = 0; bi < target.blocks.length && bi < updated.blocks.length; bi += 1) {
    const tb = target.blocks[bi]!;
    const ub = updated.blocks[bi]!;
    if (ub.comments) tb.comments = ub.comments;
    else delete tb.comments;
    for (let si = 0; si < tb.statements.length && si < ub.statements.length; si += 1) {
      const c = ub.statements[si]!.comments;
      if (c) tb.statements[si]!.comments = c;
      else delete tb.statements[si]!.comments;
    }
    for (let seci = 0; seci < tb.sections.length && seci < ub.sections.length; seci += 1) {
      const ts = tb.sections[seci]!;
      const us = ub.sections[seci]!;
      if (us.comments) ts.comments = us.comments;
      else delete ts.comments;
      for (let si = 0; si < ts.statements.length && si < us.statements.length; si += 1) {
        const c = us.statements[si]!.comments;
        if (c) ts.statements[si]!.comments = c;
        else delete ts.statements[si]!.comments;
      }
    }
  }
  if (updated.trailingComments && updated.trailingComments.length > 0) {
    target.trailingComments = updated.trailingComments;
  } else {
    delete target.trailingComments;
  }
}

export function attachJikuComments(
  ast: JikuDocumentAst,
  comments: readonly JikuComment[],
): void {
  if (comments.length === 0) return;
  const updated = invokeWasmJson<JikuDocumentAst>("core.attach_comments", {
    ast,
    comments,
  });
  syncCommentsInPlace(ast, updated);
}

export function transferJikuComments(
  source: JikuDocumentAst,
  target: JikuDocumentAst,
): void {
  const updated = invokeWasmJson<JikuDocumentAst>("core.transfer_comments", {
    source,
    target,
  });
  syncCommentsInPlace(target, updated);
}
