import type { JikuBlockNode, JikuSectionNode, JikuValue } from "../../../core/types";
import type { ExtensionBlock } from "../../document";
import { rememberKeyOrder, sourceKeys } from "../../protocol";
import {
  addConvertError,
  applyEntriesAndProperties,
  encodeJsonValue,
  type JikuConvertContext,
  prop,
  recordSpan,
} from "./shared";

// Schema validation constructs fresh objects. Pair them with the original
// property paths before any JS enumeration can reorder integer keys.
export function preserveExtensionOrder(block: ExtensionBlock, node: JikuBlockNode) {
  function record(props: object | undefined, part: JikuBlockNode | JikuSectionNode) {
    if (!props) return;
    const orders = new Map<object, string[]>();
    function visit(obj: unknown, path: string[], value: JikuValue) {
      for (const key of path) {
        if (!obj || typeof obj !== "object" || !Object.hasOwn(obj, key)) return;
        let keys = orders.get(obj);
        if (!keys) {
          keys = [];
          orders.set(obj, keys);
        }
        keys.push(key);
        obj = (obj as Record<string, unknown>)[key];
      }
      if (value.kind === "object") {
        for (const e of value.entries) visit(obj, e.key, e.value);
      }
    }
    for (const e of part.attrs?.entries ?? []) visit(props, e.key, e.value);
    for (const s of part.statements) if (s.kind === "property") visit(props, s.key, s.value);
    for (const [obj, keys] of orders) rememberKeyOrder(obj, keys);
  }
  record(block.properties, node);
  block.sections?.forEach((s, i) => record(s.properties, node.sections[i]!));
}

/**
 * `x-` blocks keep their properties and sections without schema checks.
 * Only property statements are allowed, so the content stays a plain JSON tree.
 */
export function jikuToExtensionBlock(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  recordSpan(ctx, basePath, node.span);
  ctx.diagnostics.push({
    code: "JIKU_EXTENSION_BLOCK",
    severity: "warning",
    message: `拡張ブロック ${node.type}（#${node.id}）の内容は検証されません。`,
    path: basePath,
    ...(node.span ? { span: node.span } : {}),
  });
  const properties: Record<string, unknown> = {};
  applyEntriesAndProperties(
    properties,
    node.attrs,
    node.statements,
    ctx,
    `${basePath}.properties`,
  );
  const sections: Record<string, unknown>[] = [];
  for (const [index, sec] of node.sections.entries()) {
    const sectionPath = `${basePath}.sections.${index}`;
    if (sec.kind === undefined) {
      addConvertError(
        ctx,
        "JIKU_UNEXPECTED_SECTION",
        "拡張ブロックのセクションには種類を指定してください（例: [task #a] \"タイトル\"）。",
        sectionPath,
        sec.span,
      );
      continue;
    }
    const sectionProperties: Record<string, unknown> = {};
    applyEntriesAndProperties(
      sectionProperties,
      sec.attrs,
      sec.statements,
      ctx,
      `${sectionPath}.properties`,
    );
    recordSpan(ctx, sectionPath, sec.span);
    sections.push({
      kind: sec.kind,
      ...(sec.id !== undefined ? { id: sec.id } : {}),
      ...(sec.key !== undefined ? { key: sec.key } : {}),
      ...(sec.title !== undefined ? { title: sec.title } : {}),
      ...(Object.keys(sectionProperties).length > 0
        ? { properties: sectionProperties }
        : {}),
    });
  }
  return {
    type: node.type,
    id: node.id,
    title: node.title,
    ...(Object.keys(properties).length > 0 ? { properties } : {}),
    ...(sections.length > 0 ? { sections } : {}),
  };
}

export function extensionBlockToJiku(block: ExtensionBlock): JikuBlockNode {
  const sections: JikuSectionNode[] = (block.sections ?? []).map((sec) => ({
    kind: sec.kind,
    ...(sec.id !== undefined ? { id: sec.id } : {}),
    ...(sec.key !== undefined ? { key: sec.key } : {}),
    ...(sec.title !== undefined ? { title: sec.title } : {}),
    statements: sourceKeys(sec.properties ?? {}).map(key =>
      prop([key], encodeJsonValue(sec.properties![key])),
    ),
  }));
  return {
    type: block.type,
    id: block.id,
    title: block.title,
    statements: sourceKeys(block.properties ?? {}).map(key =>
      prop([key], encodeJsonValue(block.properties![key])),
    ),
    sections,
  };
}
