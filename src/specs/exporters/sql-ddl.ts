import type { SpecDocument } from "../document";

export type SqlDdlDialect = "postgres" | "mysql" | "sqlite";

export type SqlDdlExportOptions = {
  dialect?: SqlDdlDialect;
};

export type SqlDdlExportResult = {
  sql: string;
  tableCount: number;
};

function quoteIdent(name: string, dialect: SqlDdlDialect): string {
  if (dialect === "mysql") return `\`${name.replaceAll("`", "``")}\``;
  return `"${name.replaceAll('"', '""')}"`;
}

function sqlLiteral(val: string): string {
  return `'${val.replaceAll("'", "''")}'`;
}

function formatFkAction(action: string): string {
  return action.replaceAll("_", " ").toUpperCase();
}

/**
 * Exports all physical `data_model` blocks across one or more `SpecDocument`s
 * into deterministic SQL DDL (`CREATE TABLE` + `CREATE [UNIQUE] INDEX`).
 */
export function exportSpecToSqlDdl(
  input: SpecDocument | readonly SpecDocument[],
  options: SqlDdlExportOptions = {},
): SqlDdlExportResult {
  const dialect: SqlDdlDialect = options.dialect ?? "postgres";
  const docs = Array.isArray(input) ? input : [input];
  const statements: string[] = [];
  let tableCount = 0;

  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type !== "data_model" || block.mode !== "physical") continue;
      for (const table of block.tables) {
        tableCount += 1;
        const lines: string[] = [];
        for (const col of table.columns) {
          const parts: string[] = [
            `  ${quoteIdent(col.name, dialect)} ${col.type}`,
          ];
          if (!col.nullable) parts.push("NOT NULL");
          if (col.default !== undefined) parts.push(`DEFAULT ${col.default}`);
          if (col.check) parts.push(`CHECK (${col.check})`);
          else if (col.enum && col.enum.length > 0) {
            const values = col.enum.map(sqlLiteral).join(", ");
            parts.push(`CHECK (${quoteIdent(col.name, dialect)} IN (${values}))`);
          }
          lines.push(parts.join(" "));
        }
        const pkCols = table.primary_key
          .map((c: string) => quoteIdent(c, dialect))
          .join(", ");
        lines.push(`  PRIMARY KEY (${pkCols})`);

        for (const fk of table.foreign_keys ?? []) {
          const cols = fk.columns.map((c: string) => quoteIdent(c, dialect)).join(", ");
          const refs = fk.references.map((c: string) => quoteIdent(c, dialect)).join(", ");
          const fkParts = [
            `  FOREIGN KEY (${cols}) REFERENCES ${quoteIdent(fk.table, dialect)} (${refs})`,
          ];
          if (fk.on_update) fkParts.push(`ON UPDATE ${formatFkAction(fk.on_update)}`);
          if (fk.on_delete) fkParts.push(`ON DELETE ${formatFkAction(fk.on_delete)}`);
          lines.push(fkParts.join(" "));
        }

        const header = table.description
          ? `-- ${table.description.replaceAll(/\r?\n/g, " ")}\n`
          : "";
        statements.push(
          `${header}CREATE TABLE ${quoteIdent(table.name, dialect)} (\n${lines.join(",\n")}\n);`,
        );

        for (const ix of table.indexes ?? []) {
          const unique = ix.unique ? "UNIQUE " : "";
          const target = ix.columns
            ? `(${ix.columns.map((c: string) => quoteIdent(c, dialect)).join(", ")})`
            : `(${ix.expression})`;
          const whereClause = ix.where ? ` WHERE ${ix.where}` : "";
          statements.push(
            `CREATE ${unique}INDEX ${quoteIdent(ix.name, dialect)} ON ${quoteIdent(table.name, dialect)} ${target}${whereClause};`,
          );
        }
      }
    }
  }

  return {
    sql: statements.length > 0 ? `${statements.join("\n\n")}\n` : "",
    tableCount,
  };
}
