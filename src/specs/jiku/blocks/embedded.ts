import type { BlockOf } from "../../document";
import type { JikuBlockNode, JikuSectionNode } from "../../../core/types";
import {
  addConvertError, applyEntriesAndProperties, buildBaseBlockObject, encodeJsonValue,
  makeBlockNode, prop, recordSpan, type JikuConvertContext,
} from "./shared";

const collections = new Map([
  ["channel", "channels"],
  ["actor", "actors"],
  ["region", "regions"],
  ["lane", "lanes"],
  ["field", "fields"],
  ["signal", "signals"],
  ["interval", "intervals"],
]);

export function lowerEmbedded(node: JikuBlockNode, ctx: JikuConvertContext, path: string) {
  const block = buildBaseBlockObject(node, ctx, path);
  for (const field of collections.values()) {
    if (Object.hasOwn(block, field)) {
      addConvertError(ctx, "JIKU_UNEXPECTED_STATEMENT", field + " は子セクションで指定してください。", path, node.span);
    }
  }
  for (const section of node.sections) {
    const field = collections.get(section.kind ?? "");
    if (!field || !section.title || section.key !== undefined || section.id !== undefined) {
      addConvertError(ctx, "JIKU_UNKNOWN_SECTION", "図の要素には種類と表示名を指定してください。", path, section.span);
      continue;
    }
    const rows = Array.isArray(block[field]) ? block[field] as unknown[] : [];
    const itemPath = path + "." + field + "." + rows.length;
    const item = {};
    recordSpan(ctx, itemPath, section.span);
    applyEntriesAndProperties(item, section.attrs, section.statements, ctx, itemPath);
    if (Object.hasOwn(item, "name")) {
      addConvertError(ctx, "JIKU_UNEXPECTED_STATEMENT", "要素名はセクション見出しに指定してください。", itemPath, section.span);
    }
    rows.push({ ...item, name: section.title });
    block[field] = rows;
  }
  return block;
}

export function emitEmbedded(block: BlockOf<"embedded_diagram">) {
  const { id: _id, title: _title, type: _type, display: _display, ...fields } = block;
  const statements = [];
  const sections: JikuSectionNode[] = [];
  for (const [field, value] of Object.entries(fields)) {
    const section = [...collections].find(([, key]) => key === field);
    if (!section || !Array.isArray(value)) {
      statements.push(prop(field, encodeJsonValue(value)));
      continue;
    }
    for (const { name, ...properties } of value) {
      sections.push({ kind: section[0], title: name,
        statements: Object.entries(properties).map(([key, val]) => prop(key, encodeJsonValue(val))) });
    }
  }
  return makeBlockNode(block, statements, sections);
}
