import { isBareIdent } from "../../../core/formatter";
import type {
  JikuBlockNode,
  JikuEdgeStatement,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
} from "../../../core/types";
import type { BlockOf } from "../../document";
import {
  type JikuConvertContext,
  addConvertError,
  applyEntriesAndProperties,
  buildBaseBlockObject,
  encodeRefValue,
  encodeString,
  encodeSymbolOrString,
  entry,
  formatInlineObjectFromEntries,
  jikuValueToJs,
  makeBlockNode,
  mergeSafeAttrs,
  parseInlineAttrsRecord,
  prop,
  recordSpan,
  TBD_SENTINEL,
} from "./shared";

type DataModelBlock = BlockOf<"data_model">;

const COLUMN_HEADERS = ["name", "type", "nullable", "description"] as const;
const COLUMN_PROTECTED = new Set<string>(COLUMN_HEADERS);
const RELATION_PROTECTED = new Set(["from", "to", "title"]);

function parseColumnPipeTable(
  statements: readonly JikuStatement[],
  ctx: JikuConvertContext,
  tablePath: string,
  tableSpan?: JikuSpan,
): Record<string, unknown>[] {
  const columns: Record<string, unknown>[] = [];
  const sepIndices: number[] = [];
  for (const [idx, stmt] of statements.entries()) {
    if (stmt.kind === "pipe_sep") sepIndices.push(idx);
  }

  if (sepIndices.length > 1) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      "[table] 内にパイプ区切り行（| --- | ... |）を複数記述できません。",
      `${tablePath}.columns`,
      statements[sepIndices[1]!]?.span ?? tableSpan,
    );
    return columns;
  }

  const sepIdx = sepIndices[0];
  if (sepIdx === undefined) {
    const firstPipe = statements.find((s) => s.kind === "pipe_row");
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      firstPipe
        ? '[table] のカラム見出し行の直後に区切り行（| --- | --- | --- | --- |）を記述してください。'
        : '[table] にはカラム表の見出し行（| "name" | "type" | "nullable" | "description" |）と区切り行を記述してください。',
      `${tablePath}.columns`,
      firstPipe?.span ?? tableSpan,
    );
    return columns;
  }

  const sep = statements[sepIdx] as JikuPipeSeparatorStatement;
  if (sep.rightCount !== undefined || sep.leftCount !== COLUMN_HEADERS.length) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      "[table] のカラム表の区切り行は | --- | --- | --- | --- |（4 列・=> なし）にしてください。",
      `${tablePath}.columns`,
      sep.span,
    );
  }

  const preRows = statements
    .slice(0, sepIdx)
    .filter((stmt): stmt is JikuPipeRowStatement => stmt.kind === "pipe_row");
  const header = preRows[0];
  if (!header) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      '[table] の区切り行の前に見出し行 | "name" | "type" | "nullable" | "description" | を記述してください。',
      `${tablePath}.columns`,
      sep.span,
    );
    return columns;
  }
  if (preRows.length > 1) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      "[table] の区切り行の前に記述できる見出し行は 1 行のみです。",
      `${tablePath}.columns`,
      preRows.at(-1)?.span,
    );
  }
  if (header.outcomes !== undefined || header.attrs !== undefined) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_COLUMNS_TABLE",
      "[table] のカラム表の見出し行では => や末尾属性 { ... } を使用できません。",
      `${tablePath}.columns`,
      header.attrs?.span ?? header.span,
    );
  } else {
    const headerValues = header.cells.map((cell, i) =>
      jikuValueToJs(cell, ctx, `${tablePath}.columns.header.${i}`),
    );
    const validHeader =
      headerValues.length === COLUMN_HEADERS.length &&
      COLUMN_HEADERS.every((expected, i) => headerValues[i] === expected);
    if (!validHeader) {
      addConvertError(
        ctx,
        "JIKU_DATA_MODEL_COLUMNS_TABLE",
        '[table] のカラム表の見出しは | "name" | "type" | "nullable" | "description" | にしてください。',
        `${tablePath}.columns`,
        header.span,
      );
    }
  }

  for (const stmt of statements.slice(sepIdx + 1)) {
    if (stmt.kind !== "pipe_row") continue;
    const colPath = `${tablePath}.columns.${columns.length}`;
    recordSpan(ctx, colPath, stmt.span);
    if (stmt.outcomes !== undefined) {
      addConvertError(
        ctx,
        "JIKU_DATA_MODEL_COLUMNS_TABLE",
        "[table] のカラム行では => を使用できません。",
        colPath,
        stmt.span,
      );
      continue;
    }
    if (stmt.cells.length !== COLUMN_HEADERS.length) {
      addConvertError(
        ctx,
        "JIKU_DATA_MODEL_COLUMNS_TABLE",
        `[table] のカラム行は 4 列（name / type / nullable / description）にしてください（現在 ${stmt.cells.length} 列）。`,
        colPath,
        stmt.span,
      );
      continue;
    }

    const col: Record<string, unknown> = {};
    const nameVal = jikuValueToJs(stmt.cells[0]!, ctx, `${colPath}.name`);
    if (nameVal !== TBD_SENTINEL) col.name = nameVal;
    const typeVal = jikuValueToJs(stmt.cells[1]!, ctx, `${colPath}.type`);
    if (typeVal !== TBD_SENTINEL) col.type = typeVal;
    const nullableVal = jikuValueToJs(stmt.cells[2]!, ctx, `${colPath}.nullable`);
    if (nullableVal !== TBD_SENTINEL) col.nullable = nullableVal;
    const descVal = jikuValueToJs(stmt.cells[3]!, ctx, `${colPath}.description`);
    if (descVal !== TBD_SENTINEL && descVal !== null) col.description = descVal;

    const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, colPath);
    mergeSafeAttrs(
      col,
      attrs,
      ctx,
      colPath,
      stmt.attrs?.span ?? stmt.span,
      COLUMN_PROTECTED,
    );
    columns.push(col);
  }

  return columns;
}

function parseRelationEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> | null {
  recordSpan(ctx, path, stmt.span);
  if (stmt.op !== "--") {
    addConvertError(
      ctx,
      "JIKU_UNEXPECTED_STATEMENT",
      '論理 ER の関連では無向エッジ演算子 -- を使用してください（例: tenant -- order : "所有する" { from_count = "1", to_count = "0..*" }）。',
      path,
      stmt.span,
    );
    return null;
  }
  if (stmt.from.kind !== "node" || stmt.to.kind !== "node" || stmt.label === undefined) {
    addConvertError(
      ctx,
      "JIKU_DATA_MODEL_RELATION_EDGE",
      '論理 ER の関連ではエンティティ ID 同士を -- で結び、: "関連名" を指定してください。',
      path,
      stmt.span,
    );
    return null;
  }
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  const rel: Record<string, unknown> = {
    from: stmt.from.value,
    to: stmt.to.value,
    title: stmt.label,
  };
  mergeSafeAttrs(
    rel,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    RELATION_PROTECTED,
  );
  return rel;
}

export function jikuToDataModel(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const allowedTop = new Set<JikuStatement["kind"]>(["edge"]);
  const obj = buildBaseBlockObject(node, ctx, basePath, allowedTop);

  const groups: Record<string, unknown>[] = Array.isArray(obj.groups)
    ? [...(obj.groups as Record<string, unknown>[])]
    : [];
  const tables: Record<string, unknown>[] = Array.isArray(obj.tables)
    ? [...(obj.tables as Record<string, unknown>[])]
    : [];
  const entities: Record<string, unknown>[] = Array.isArray(obj.entities)
    ? [...(obj.entities as Record<string, unknown>[])]
    : [];
  const relations: Record<string, unknown>[] = Array.isArray(obj.relations)
    ? [...(obj.relations as Record<string, unknown>[])]
    : [];

  const physicalItems: Array<{ label: string; span?: JikuSpan }> = [];
  const logicalItems: Array<{ label: string; span?: JikuSpan }> = [];
  const orphanIndexes: Array<JikuSpan | undefined> = [];
  const orphanFks: Array<JikuSpan | undefined> = [];
  let lastTable: { table: Record<string, unknown>; path: string } | undefined;

  for (const stmt of node.statements) {
    if (stmt.kind === "edge") {
      logicalItems.push({ label: "論理関連文（--）", span: stmt.span });
      const parsed = parseRelationEdge(
        stmt,
        ctx,
        `${basePath}.relations.${relations.length}`,
      );
      if (parsed) relations.push(parsed);
    }
  }

  const tableAllowed = new Set<JikuStatement["kind"]>(["pipe_row", "pipe_sep"]);
  const entityAllowed = new Set<JikuStatement["kind"]>(["edge"]);

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "group") {
      physicalItems.push({ label: "[group]", span: sec.span });
      const gPath = `${basePath}.groups.${groups.length}`;
      const grp: Record<string, unknown> = {};
      if (sec.id) grp.id = sec.id;
      if (sec.title !== undefined) grp.title = sec.title;
      recordSpan(ctx, gPath, sec.span);
      applyEntriesAndProperties(grp, sec.attrs, sec.statements, ctx, gPath);
      groups.push(grp);
    } else if (kind === "table") {
      physicalItems.push({ label: "[table]", span: sec.span });
      const tPath = `${basePath}.tables.${tables.length}`;
      const tbl: Record<string, unknown> = {};
      if (sec.id) tbl.name = sec.id;
      else if (sec.key !== undefined) tbl.name = sec.key;
      if (sec.title !== undefined) tbl.description = sec.title;
      recordSpan(ctx, tPath, sec.span);
      applyEntriesAndProperties(tbl, sec.attrs, sec.statements, ctx, tPath, {
        allowedKinds: tableAllowed,
      });
      if (tbl.columns !== undefined) {
        addConvertError(
          ctx,
          "JIKU_DATA_MODEL_COLUMNS_PROPERTY",
          '[table] の columns はプロパティではなくパイプ表（| "name" | "type" | "nullable" | "description" |）で記述してください。',
          `${tPath}.columns`,
          ctx.spanMap.get(`${tPath}.columns`) ?? sec.span,
        );
        delete tbl.columns;
      }
      tbl.columns = parseColumnPipeTable(sec.statements, ctx, tPath, sec.span);
      tables.push(tbl);
      lastTable = { table: tbl, path: tPath };
    } else if (kind === "index") {
      physicalItems.push({ label: "[index]", span: sec.span });
      if (!lastTable) {
        orphanIndexes.push(sec.span);
        continue;
      }
      if (
        lastTable.table.indexes !== undefined &&
        !Array.isArray(lastTable.table.indexes)
      ) {
        addConvertError(
          ctx,
          "JIKU_INVALID_TYPE",
          "indexes には配列を指定するか [index] セクションで記述してください。",
          `${lastTable.path}.indexes`,
          sec.span,
        );
        continue;
      }
      const list = Array.isArray(lastTable.table.indexes)
        ? (lastTable.table.indexes as Record<string, unknown>[])
        : [];
      const ixPath = `${lastTable.path}.indexes.${list.length}`;
      const ix: Record<string, unknown> = {};
      if (sec.id) ix.name = sec.id;
      else if (sec.key !== undefined) ix.name = sec.key;
      recordSpan(ctx, ixPath, sec.span);
      applyEntriesAndProperties(ix, sec.attrs, sec.statements, ctx, ixPath);
      list.push(ix);
      lastTable.table.indexes = list;
    } else if (kind === "fk") {
      physicalItems.push({ label: "[fk]", span: sec.span });
      if (!lastTable) {
        orphanFks.push(sec.span);
        continue;
      }
      if (
        lastTable.table.foreign_keys !== undefined &&
        !Array.isArray(lastTable.table.foreign_keys)
      ) {
        addConvertError(
          ctx,
          "JIKU_INVALID_TYPE",
          "foreign_keys には配列を指定するか [fk] セクションで記述してください。",
          `${lastTable.path}.foreign_keys`,
          sec.span,
        );
        continue;
      }
      const list = Array.isArray(lastTable.table.foreign_keys)
        ? (lastTable.table.foreign_keys as Record<string, unknown>[])
        : [];
      const fkPath = `${lastTable.path}.foreign_keys.${list.length}`;
      const fk: Record<string, unknown> = {};
      recordSpan(ctx, fkPath, sec.span);
      applyEntriesAndProperties(fk, sec.attrs, sec.statements, ctx, fkPath);
      list.push(fk);
      lastTable.table.foreign_keys = list;
    } else if (kind === "entity") {
      logicalItems.push({ label: "[entity]", span: sec.span });
      const ePath = `${basePath}.entities.${entities.length}`;
      const ent: Record<string, unknown> = {};
      if (sec.id) ent.id = sec.id;
      if (sec.title !== undefined) ent.title = sec.title;
      recordSpan(ctx, ePath, sec.span);
      applyEntriesAndProperties(ent, sec.attrs, sec.statements, ctx, ePath, {
        allowedKinds: entityAllowed,
      });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseRelationEdge(
            stmt,
            ctx,
            `${basePath}.relations.${relations.length}`,
          );
          if (parsed) relations.push(parsed);
        }
      }
      entities.push(ent);
    } else if (kind === "relations") {
      logicalItems.push({ label: "[relations]", span: sec.span });
      for (const stmt of sec.statements) {
        if (stmt.kind === "edge") {
          const parsed = parseRelationEdge(
            stmt,
            ctx,
            `${basePath}.relations.${relations.length}`,
          );
          if (parsed) relations.push(parsed);
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            '[relations] 内では無向エッジ文（a -- b : "関連名" { from_count = "1", to_count = "0..*" }）のみ記述できます。',
            basePath,
            stmt.span,
          );
        }
      }
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `data_model ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (obj.mode === undefined) {
    obj.mode =
      (entities.length > 0 || relations.length > 0) &&
      tables.length === 0 &&
      groups.length === 0
        ? "logical"
        : "physical";
  }

  if (obj.mode === "logical") {
    for (const item of physicalItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = logical では ${item.label} を使用できません（mode = physical を指定してください）。`,
        basePath,
        item.span,
      );
    }
    obj.entities = entities;
    obj.relations = relations;
  } else if (obj.mode === "physical") {
    for (const span of orphanIndexes) {
      addConvertError(
        ctx,
        "JIKU_ORPHAN_INDEX",
        "[index] は [table #name] の後ろに記述してください。",
        basePath,
        span,
      );
    }
    for (const span of orphanFks) {
      addConvertError(
        ctx,
        "JIKU_ORPHAN_FK",
        "[fk] は [table #name] の後ろに記述してください。",
        basePath,
        span,
      );
    }
    for (const item of logicalItems) {
      addConvertError(
        ctx,
        "JIKU_MODE_MISMATCH",
        `mode = physical では ${item.label} を使用できません（mode = logical を指定してください）。`,
        basePath,
        item.span,
      );
    }
    if (groups.length > 0) obj.groups = groups;
    obj.tables = tables;
  }

  return obj;
}

export function dataModelToJiku(block: DataModelBlock): JikuBlockNode {
  const topStatements: JikuStatement[] = [
    prop("mode", encodeSymbolOrString(block.mode)),
  ];
  const sections: JikuSectionNode[] = [];

  if (block.mode === "physical") {
    if (block.groups) {
      for (const grp of block.groups) {
        const attrs = formatInlineObjectFromEntries(
          grp.description !== undefined
            ? [entry("description", encodeString(grp.description))]
            : [],
        );
        sections.push({
          kind: "group",
          id: grp.id,
          title: grp.title,
          ...(attrs ? { attrs } : {}),
          statements: [],
        });
      }
    }

    for (const tbl of block.tables) {
      const headerEntries: JikuPropertyEntry[] = [];
      if (tbl.group !== undefined) {
        headerEntries.push(entry("group", encodeSymbolOrString(tbl.group)));
      }
      if (tbl.scope !== undefined) {
        headerEntries.push(entry("scope", encodeSymbolOrString(tbl.scope)));
      }
      const headerAttrs = formatInlineObjectFromEntries(headerEntries);

      const stmts: JikuStatement[] = [];
      if (tbl.description !== undefined) {
        stmts.push(prop("description", encodeString(tbl.description)));
      }
      stmts.push(
        prop("primary_key", {
          kind: "list",
          items: tbl.primary_key.map(encodeSymbolOrString),
        }),
      );
      for (const key of ["indexes", "foreign_keys"] as const) {
        if (tbl[key]?.length === 0) {
          stmts.push(prop(key, { kind: "list", items: [] }));
        }
      }
      stmts.push({
        kind: "pipe_row",
        cells: COLUMN_HEADERS.map((h) => encodeString(h)),
      });
      stmts.push({
        kind: "pipe_sep",
        leftCount: COLUMN_HEADERS.length,
      });
      for (const col of tbl.columns) {
        const colEntries: JikuPropertyEntry[] = [];
        if (col.default !== undefined) {
          colEntries.push(entry("default", encodeString(col.default)));
        }
        if (col.check !== undefined) {
          colEntries.push(entry("check", encodeString(col.check)));
        }
        if (col.enum) {
          colEntries.push(
            entry("enum", {
              kind: "list",
              items: col.enum.map((v) => encodeString(v)),
            }),
          );
        }
        const attrs = formatInlineObjectFromEntries(colEntries);
        stmts.push({
          kind: "pipe_row",
          cells: [
            encodeSymbolOrString(col.name),
            encodeSymbolOrString(col.type),
            { kind: "boolean", value: col.nullable },
            col.description !== undefined
              ? encodeString(col.description)
              : { kind: "null" },
          ],
          ...(attrs ? { attrs } : {}),
        });
      }

      sections.push({
        kind: "table",
        ...(isBareIdent(tbl.name) ? { id: tbl.name } : { key: tbl.name }),
        ...(headerAttrs ? { attrs: headerAttrs } : {}),
        statements: stmts,
      });

      if (tbl.indexes) {
        for (const ix of tbl.indexes) {
          const ixEntries: JikuPropertyEntry[] = [];
          if (ix.columns) {
            ixEntries.push(
              entry("columns", {
                kind: "list",
                items: ix.columns.map(encodeSymbolOrString),
              }),
            );
          }
          if (ix.expression !== undefined) {
            ixEntries.push(entry("expression", encodeString(ix.expression)));
          }
          if (ix.unique !== undefined) {
            ixEntries.push(
              entry("unique", { kind: "boolean", value: ix.unique }),
            );
          }
          if (ix.where !== undefined) {
            ixEntries.push(entry("where", encodeString(ix.where)));
          }
          if (ix.description !== undefined) {
            ixEntries.push(entry("description", encodeString(ix.description)));
          }
          const attrs = formatInlineObjectFromEntries(ixEntries);
          sections.push({
            kind: "index",
            ...(isBareIdent(ix.name) ? { id: ix.name } : { key: ix.name }),
            ...(attrs ? { attrs } : {}),
            statements: [],
          });
        }
      }

      if (tbl.foreign_keys) {
        for (const fk of tbl.foreign_keys) {
          const fkEntries: JikuPropertyEntry[] = [
            entry("columns", {
              kind: "list",
              items: fk.columns.map(encodeSymbolOrString),
            }),
            entry("table", encodeSymbolOrString(fk.table)),
            entry("references", {
              kind: "list",
              items: fk.references.map(encodeSymbolOrString),
            }),
          ];
          if (fk.on_delete !== undefined) {
            fkEntries.push(
              entry("on_delete", encodeSymbolOrString(fk.on_delete)),
            );
          }
          if (fk.on_update !== undefined) {
            fkEntries.push(
              entry("on_update", encodeSymbolOrString(fk.on_update)),
            );
          }
          sections.push({
            kind: "fk",
            attrs: { kind: "object", entries: fkEntries },
            statements: [],
          });
        }
      }
    }
  } else {
    for (const ent of block.entities) {
      const inlineEntries: JikuPropertyEntry[] = [];
      const stmts: JikuStatement[] = [];
      if (ent.description !== undefined) {
        stmts.push(prop("description", encodeString(ent.description)));
      }
      if (ent.attributes) {
        stmts.push(
          prop("attributes", {
            kind: "list",
            items: ent.attributes.map((a) => encodeString(a)),
          }),
        );
      }
      if (ent.ref !== undefined) {
        if (stmts.length === 0) {
          inlineEntries.push(entry("ref", encodeRefValue(ent.ref)));
        } else {
          stmts.push(prop("ref", encodeRefValue(ent.ref)));
        }
      }
      const attrs = formatInlineObjectFromEntries(inlineEntries);
      sections.push({
        kind: "entity",
        id: ent.id,
        title: ent.title,
        ...(attrs ? { attrs } : {}),
        statements: stmts,
      });
    }

    if (block.relations.length > 0) {
      sections.push({
        kind: "relations",
        statements: block.relations.map((r) => ({
          kind: "edge",
          op: "--",
          from: { kind: "node", value: r.from },
          to: { kind: "node", value: r.to },
          label: r.title,
          attrs: {
            kind: "object",
            entries: [
              entry("from_count", encodeString(r.from_count)),
              entry("to_count", encodeString(r.to_count)),
            ],
          },
        })),
      });
    }
  }

  return makeBlockNode(block, topStatements, sections);
}
