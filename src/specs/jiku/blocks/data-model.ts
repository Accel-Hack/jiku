import type {
  JikuBlockNode,
  JikuColumnStatement,
  JikuForeignKeyStatement,
  JikuIndexStatement,
  JikuPropertyEntry,
  JikuRelationStatement,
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
  makeBlockNode,
  mergeSafeAttrs,
  parseInlineAttrsRecord,
  prop,
  recordSpan,
} from "./shared";

type DataModelBlock = BlockOf<"data_model">;

const COLUMN_PROTECTED = new Set(["name", "type", "nullable"]);
const INDEX_PROTECTED = new Set(["name", "columns", "expression"]);
const FK_PROTECTED = new Set(["columns", "table", "references"]);
const RELATION_PROTECTED = new Set([
  "from",
  "to",
  "title",
  "from_count",
  "to_count",
]);

function parseColumnStmt(
  stmt: JikuColumnStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  recordSpan(ctx, path, stmt.span);
  const col: Record<string, unknown> = {
    name: stmt.name,
    type: stmt.dataType,
    nullable: stmt.nullable,
  };
  mergeSafeAttrs(
    col,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    COLUMN_PROTECTED,
  );
  if (stmt.description !== undefined && col.description === undefined) {
    col.description = stmt.description;
  }
  return col;
}

function parseIndexStmt(
  stmt: JikuIndexStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  recordSpan(ctx, path, stmt.span);
  const ix: Record<string, unknown> = {
    name: stmt.name,
  };
  if (stmt.columns) ix.columns = stmt.columns;
  if (stmt.expression !== undefined) ix.expression = stmt.expression;
  mergeSafeAttrs(
    ix,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    INDEX_PROTECTED,
  );
  return ix;
}

function parseFkStmt(
  stmt: JikuForeignKeyStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  recordSpan(ctx, path, stmt.span);
  const fk: Record<string, unknown> = {
    columns: stmt.columns,
    table: stmt.targetTable,
    references: stmt.targetColumns,
  };
  mergeSafeAttrs(
    fk,
    attrs,
    ctx,
    path,
    stmt.attrs?.span ?? stmt.span,
    FK_PROTECTED,
  );
  return fk;
}

function parseRelationStmt(
  stmt: JikuRelationStatement,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const attrs = parseInlineAttrsRecord(stmt.attrs, ctx, path);
  recordSpan(ctx, path, stmt.span);
  const rel: Record<string, unknown> = {
    from: stmt.from,
    to: stmt.to,
    title: stmt.label,
    from_count: stmt.fromCount,
    to_count: stmt.toCount,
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
  const allowedTop = new Set<JikuStatement["kind"]>(["relation"]);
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

  for (const stmt of node.statements) {
    if (stmt.kind === "relation") {
      logicalItems.push({ label: "論理関連文（--）", span: stmt.span });
      relations.push(
        parseRelationStmt(
          stmt,
          ctx,
          `${basePath}.relations.${relations.length}`,
        ),
      );
    }
  }

  const tableAllowed = new Set<JikuStatement["kind"]>([
    "column",
    "index",
    "fk",
  ]);
  const entityAllowed = new Set<JikuStatement["kind"]>(["relation"]);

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
      // Support shorthand `pk = [id]` as alias for `primary_key = [id]`
      if (tbl.pk !== undefined && tbl.primary_key === undefined) {
        tbl.primary_key = tbl.pk;
        delete tbl.pk;
      }
      const columns: Record<string, unknown>[] = Array.isArray(tbl.columns)
        ? [...(tbl.columns as Record<string, unknown>[])]
        : [];
      const indexes: Record<string, unknown>[] = Array.isArray(tbl.indexes)
        ? [...(tbl.indexes as Record<string, unknown>[])]
        : [];
      const fks: Record<string, unknown>[] = Array.isArray(tbl.foreign_keys)
        ? [...(tbl.foreign_keys as Record<string, unknown>[])]
        : [];
      for (const stmt of sec.statements) {
        if (stmt.kind === "column") {
          columns.push(
            parseColumnStmt(stmt, ctx, `${tPath}.columns.${columns.length}`),
          );
        } else if (stmt.kind === "index") {
          indexes.push(
            parseIndexStmt(stmt, ctx, `${tPath}.indexes.${indexes.length}`),
          );
        } else if (stmt.kind === "fk") {
          fks.push(
            parseFkStmt(stmt, ctx, `${tPath}.foreign_keys.${fks.length}`),
          );
        }
      }
      tbl.columns = columns;
      if (indexes.length > 0) tbl.indexes = indexes;
      if (fks.length > 0) tbl.foreign_keys = fks;
      tables.push(tbl);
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
        if (stmt.kind === "relation") {
          relations.push(
            parseRelationStmt(
              stmt,
              ctx,
              `${basePath}.relations.${relations.length}`,
            ),
          );
        }
      }
      entities.push(ent);
    } else if (kind === "relations") {
      logicalItems.push({ label: "[relations]", span: sec.span });
      for (const stmt of sec.statements) {
        if (stmt.kind === "relation") {
          relations.push(
            parseRelationStmt(
              stmt,
              ctx,
              `${basePath}.relations.${relations.length}`,
            ),
          );
        } else {
          addConvertError(
            ctx,
            "JIKU_UNEXPECTED_STATEMENT",
            '[relations] 内では多重度関連文（a (1) -- (0..*) b : "..."）のみ記述できます。',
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
        prop("pk", {
          kind: "list",
          items: tbl.primary_key.map(encodeSymbolOrString),
        }),
      );
      for (const key of ["indexes", "foreign_keys"] as const) {
        if (tbl[key]?.length === 0) {
          stmts.push(prop(key, { kind: "list", items: [] }));
        }
      }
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
          kind: "column",
          name: col.name,
          dataType: col.type,
          nullable: col.nullable,
          ...(col.description !== undefined
            ? { description: col.description }
            : {}),
          ...(attrs ? { attrs } : {}),
        });
      }
      if (tbl.indexes) {
        for (const ix of tbl.indexes) {
          const ixEntries: JikuPropertyEntry[] = [];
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
          stmts.push({
            kind: "index",
            name: ix.name,
            ...(ix.columns ? { columns: [...ix.columns] } : {}),
            ...(ix.expression !== undefined
              ? { expression: ix.expression }
              : {}),
            ...(attrs ? { attrs } : {}),
          });
        }
      }
      if (tbl.foreign_keys) {
        for (const fk of tbl.foreign_keys) {
          const fkEntries: JikuPropertyEntry[] = [];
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
          const attrs = formatInlineObjectFromEntries(fkEntries);
          stmts.push({
            kind: "fk",
            columns: [...fk.columns],
            targetTable: fk.table,
            targetColumns: [...fk.references],
            ...(attrs ? { attrs } : {}),
          });
        }
      }

      sections.push({
        kind: "table",
        id: tbl.name,
        ...(headerAttrs ? { attrs: headerAttrs } : {}),
        statements: stmts,
      });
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
          kind: "relation",
          from: r.from,
          fromCount: r.from_count,
          to: r.to,
          toCount: r.to_count,
          label: r.title,
        })),
      });
    }
  }

  return makeBlockNode(block, topStatements, sections);
}
