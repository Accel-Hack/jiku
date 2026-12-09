import type { BlockOf } from "@jiku-lang/jiku/document";
import { parseSpecReference } from "@jiku-lang/jiku/spec-link";
import type {
  InspectorField,
  InspectorItem,
  InspectorLink,
  ResolveInspectorHref,
} from "./inspector-model";

type DataModel = Extract<BlockOf<"data_model">, { mode: "physical" }>;
type CrudMatrix = BlockOf<"crud_matrix">;

export type DeleteCascadeAction =
  | "origin"
  | "cascade"
  | "restrict"
  | "set_null";

export type DeleteImpactItem = {
  table: string;
  action: DeleteCascadeAction;
  viaTable?: string;
  columns?: string[];
  references?: string[];
  onDelete?: string;
  depth: number;
};

export type DeleteCascadeResult = {
  origin: string;
  impacts: DeleteImpactItem[];
  blockedBy: string[];
  cascadeCount: number;
  setNullCount: number;
};

type ErExplorerIndex = {
  tableSet: ReadonlySet<string>;
  incoming: ReadonlyMap<
    string,
    readonly {
      childTable: string;
      columns: string[];
      references: string[];
      onDelete: string;
    }[]
  >;
  adj: ReadonlyMap<string, ReadonlySet<string>>;
};

export function buildErExplorerIndex(block: DataModel): ErExplorerIndex {
  const tableSet = new Set<string>();
  const incoming = new Map<
    string,
    {
      childTable: string;
      columns: string[];
      references: string[];
      onDelete: string;
    }[]
  >();
  const adj = new Map<string, Set<string>>();
  for (const t of block.tables) {
    tableSet.add(t.name);
    adj.set(t.name, new Set());
  }
  for (const table of block.tables) {
    for (const fk of table.foreign_keys ?? []) {
      let list = incoming.get(fk.table);
      if (!list) {
        list = [];
        incoming.set(fk.table, list);
      }
      list.push({
        childTable: table.name,
        columns: [...fk.columns],
        references: [...fk.references],
        onDelete: fk.on_delete ?? "NO ACTION",
      });
      adj.get(table.name)?.add(fk.table);
      adj.get(fk.table)?.add(table.name);
    }
  }
  return { tableSet, incoming, adj };
}

export function computeDeleteCascade(
  block: DataModel,
  originTable: string,
  index?: ErExplorerIndex,
): DeleteCascadeResult {
  const resolved = index ?? buildErExplorerIndex(block);
  if (!resolved.tableSet.has(originTable)) {
    return {
      origin: originTable,
      impacts: [],
      blockedBy: [],
      cascadeCount: 0,
      setNullCount: 0,
    };
  }

  const { incoming } = resolved;

  const impacts: DeleteImpactItem[] = [
    { table: originTable, action: "origin", depth: 0 },
  ];
  const deleted = new Set<string>([originTable]);
  const blockedSet = new Set<string>();
  const setNullSet = new Set<string>();
  const queue: { table: string; depth: number }[] = [
    { table: originTable, depth: 0 },
  ];

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]!;
    const refs = incoming.get(current.table) ?? [];
    for (const ref of refs) {
      if (ref.onDelete === "CASCADE") {
        if (!deleted.has(ref.childTable)) {
          deleted.add(ref.childTable);
          impacts.push({
            table: ref.childTable,
            action: "cascade",
            viaTable: current.table,
            columns: ref.columns,
            references: ref.references,
            onDelete: ref.onDelete,
            depth: current.depth + 1,
          });
          queue.push({ table: ref.childTable, depth: current.depth + 1 });
        }
      } else if (
        ref.onDelete === "SET NULL" ||
        ref.onDelete === "SET DEFAULT"
      ) {
        if (!deleted.has(ref.childTable)) {
          setNullSet.add(ref.childTable);
          impacts.push({
            table: ref.childTable,
            action: "set_null",
            viaTable: current.table,
            columns: ref.columns,
            references: ref.references,
            onDelete: ref.onDelete,
            depth: current.depth + 1,
          });
        }
      } else {
        if (!deleted.has(ref.childTable)) {
          blockedSet.add(ref.childTable);
          impacts.push({
            table: ref.childTable,
            action: "restrict",
            viaTable: current.table,
            columns: ref.columns,
            references: ref.references,
            onDelete: ref.onDelete,
            depth: current.depth + 1,
          });
        }
      }
    }
  }

  return {
    origin: originTable,
    impacts,
    blockedBy: [...blockedSet],
    cascadeCount: deleted.size - 1,
    setNullCount: setNullSet.size,
  };
}

export function computeHopNeighborhood(
  block: DataModel,
  originTable: string,
  hops = 1,
  index?: ErExplorerIndex,
): string[] {
  const { adj } = index ?? buildErExplorerIndex(block);
  if (!adj.has(originTable)) return [];

  const visited = new Set<string>([originTable]);
  let frontier = [originTable];
  for (let d = 0; d < hops && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const curr of frontier) {
      for (const nb of adj.get(curr) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          next.push(nb);
        }
      }
    }
    frontier = next;
  }
  return [...visited];
}

export function generateSqlDdl(block: DataModel): string {
  const statements: string[] = [];
  for (const table of block.tables) {
    const lines: string[] = [];
    if (table.description) {
      statements.push(`-- ${table.description.replace(/\r?\n/g, " ")}`);
    }
    for (const col of table.columns) {
      const parts = [`  ${col.name} ${col.type}`];
      if (!col.nullable) parts.push("NOT NULL");
      if (col.default !== undefined) parts.push(`DEFAULT ${col.default}`);
      if (col.check) parts.push(`CHECK (${col.check})`);
      else if (col.enum?.length) {
        const quoted = col.enum
          .map((val) => `'${val.replaceAll("'", "''")}'`)
          .join(", ");
        parts.push(`CHECK (${col.name} IN (${quoted}))`);
      }
      const comment = col.description
        ? ` -- ${col.description.replace(/\r?\n/g, " ")}`
        : "";
      lines.push(`${parts.join(" ")},${comment}`);
    }
    lines.push(`  PRIMARY KEY (${table.primary_key.join(", ")}),`);
    for (const fk of table.foreign_keys ?? []) {
      const clauses = [
        `  FOREIGN KEY (${fk.columns.join(", ")}) REFERENCES ${fk.table} (${fk.references.join(", ")})`,
      ];
      if (fk.on_update) clauses.push(`ON UPDATE ${fk.on_update}`);
      if (fk.on_delete) clauses.push(`ON DELETE ${fk.on_delete}`);
      lines.push(`${clauses.join(" ")},`);
    }
    // Strip trailing comma from final table constraint line
    const lastIdx = lines.length - 1;
    if (lastIdx >= 0) {
      lines[lastIdx] = lines[lastIdx]!.replace(/,(\s*--.*)?$/, "$1");
    }
    statements.push(`CREATE TABLE ${table.name} (\n${lines.join("\n")}\n);`);

    for (const ix of table.indexes ?? []) {
      const target = ix.columns ? ix.columns.join(", ") : (ix.expression ?? "");
      const uniqueSql = ix.unique ? "UNIQUE " : "";
      const whereSql = ix.where ? ` WHERE ${ix.where}` : "";
      statements.push(
        `CREATE ${uniqueSql}INDEX ${ix.name} ON ${table.name} (${target})${whereSql};`,
      );
    }
  }
  return statements.join("\n\n");
}

function toPascalCase(identifier: string): string {
  return identifier
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

function sqlTypeToTs(sqlType: string): string {
  const lower = sqlType.toLowerCase().trim();
  if (/^(bool|boolean)\b/.test(lower)) return "boolean";
  if (
    /^(smallint|int|int2|int4|int8|integer|bigint|serial|bigserial|numeric|decimal|real|float|double)\b/.test(
      lower,
    )
  ) {
    return "number";
  }
  if (/^jsonb?\b/.test(lower)) return "Record<string, unknown>";
  if (/^(bytea|blob|binary|varbinary)\b/.test(lower)) return "Uint8Array";
  return "string";
}

export function generateTypeScriptTypes(block: DataModel): string {
  const chunks: string[] = [];
  for (const table of block.tables) {
    const typeName = toPascalCase(table.name);
    const lines: string[] = [];
    if (table.description) {
      lines.push(`/** ${table.description.replace(/\*\//g, "* /")} */`);
    }
    lines.push(`export interface ${typeName} {`);
    for (const col of table.columns) {
      if (col.description) {
        lines.push(`  /** ${col.description.replace(/\*\//g, "* /")} */`);
      }
      const baseType = col.enum?.length
        ? col.enum.map((v) => JSON.stringify(v)).join(" | ")
        : sqlTypeToTs(col.type);
      const tsType = col.nullable ? `${baseType} | null` : baseType;
      lines.push(`  ${col.name}: ${tsType};`);
    }
    lines.push("}");
    chunks.push(lines.join("\n"));
  }
  return chunks.join("\n\n");
}

const crudOpLabels: Record<string, string> = {
  C: "作成 (Create)",
  R: "参照 (Read)",
  U: "更新 (Update)",
  D: "削除 (Delete)",
};

export function buildCrudPairInspectorItem(
  block: CrudMatrix,
  fnId: string,
  resId: string,
  resolveLink: ResolveInspectorHref,
): InspectorItem | null {
  const fn = block.functions.find((f) => f.id === fnId);
  const res = block.resources.find((r) => r.id === resId);
  if (!fn || !res) return null;
  const access = fn.access.find((a) => a.resource === resId);
  const ops = access?.operations ?? [];
  const fields: InspectorField[] = [
    { label: "機能", value: fn.title },
    { label: "対象資源", value: res.title },
    {
      label: "許可操作",
      value: ops.length
        ? ops.map((op) => crudOpLabels[op] ?? op).join(" / ")
        : "操作なし",
    },
  ];
  const links: InspectorLink[] = [];
  const push = (href: string | undefined, label: string) => {
    if (!href) return;
    const spec = parseSpecReference(href);
    if (spec) {
      links.push({
        label,
        href: resolveLink(href),
        specRef: href,
        actionType: "spec",
      });
    } else if (/^https?:\/\//i.test(href)) {
      links.push({ label, href, actionType: "external" });
    }
  };
  push(fn.ref, `機能仕様: ${fn.title}`);
  push(res.ref, `資源仕様: ${res.title}`);
  return {
    key: `${block.id}:crud:${fn.id}:${res.id}`,
    kind: "CRUD ペア詳細",
    title: `${fn.title} × ${res.title}`,
    badge: ops.length ? ops.join(" · ") : "—",
    summary: ops.length
      ? `機能「${fn.title}」は資源「${res.title}」に対して ${ops.join("・")} を実行します。`
      : `機能「${fn.title}」から資源「${res.title}」への操作はありません。`,
    fields,
    links: links.length ? links : undefined,
  };
}
