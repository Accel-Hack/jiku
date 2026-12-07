import type { JikuBlockNode, JikuSectionNode } from "../../../core/types";
import type { ExtensionBlock } from "../../document";
import {
  addConvertError,
  applyEntriesAndProperties,
  encodeJsonValue,
  type JikuConvertContext,
  prop,
  recordSpan,
} from "./shared";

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
    statements: Object.entries(sec.properties ?? {}).map(([key, value]) =>
      prop([key], encodeJsonValue(value)),
    ),
  }));
  return {
    type: block.type,
    id: block.id,
    title: block.title,
    statements: Object.entries(block.properties ?? {}).map(([key, value]) =>
      prop([key], encodeJsonValue(value)),
    ),
    sections,
  };
}
