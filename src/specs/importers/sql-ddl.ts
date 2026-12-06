import {
  fkActions,
  type FkAction,
  foreignKeySignature,
  sqlIdentPattern,
  unconditionalUniqueKeys,
} from "../contracts";
import type { BlockOf } from "../document";
import {
  assertImportSourceLength,
  buildPageMetadata,
  finalizeSpecDocument,
  nonEmptyString,
  type SpecImportResult,
  type SqlDdlImportOptions,
} from "./shared";
import {
  extractBalancedParen,
  extractTrailingWhere,
  splitTopLevelComma,
  stripSqlCommentsAndSplitStatements,
  tokenizeSqlClause,
  type SqlToken,
  unquoteSqlIdent,
} from "./sql-scanner";

type DataModelBlock = Extract<BlockOf<"data_model">, { mode: "physical" }>;
type DataModelTable = DataModelBlock["tables"][number];
type DataModelColumn = DataModelTable["columns"][number];
type DataModelIndex = NonNullable<DataModelTable["indexes"]>[number];
type DataModelFk = NonNullable<DataModelTable["foreign_keys"]>[number];

const columnConstraintKeywords = new Set([
  "NOT",
  "NULL",
  "PRIMARY",
  "UNIQUE",
  "DEFAULT",
  "CHECK",
  "REFERENCES",
  "CONSTRAINT",
  "COLLATE",
  "GENERATED",
  "AS",
  "AUTO_INCREMENT",
  "AUTOINCREMENT",
  "COMMENT",
  "ON",
]);

type PendingFk = {
  columns: string[];
  table: string;
  references: string[];
  on_update?: FkAction;
  on_delete?: FkAction;
};

type ParsedTable = {
  name: string;
  columns: DataModelColumn[];
  primaryKey: string[];
  indexes: DataModelIndex[];
  pendingFks: PendingFk[];
};

function normalizeSqlIdent(
  raw: string,
  warnings: string[],
  kind: string,
): string | null {
  const unquoted = unquoteSqlIdent(raw);
  if (!unquoted) return null;
  if (sqlIdentPattern.test(unquoted)) return unquoted;
  let sanitized = unquoted
    .replaceAll(/[^A-Za-z0-9_]+/g, "_")
    .replaceAll(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!sanitized || !/^[A-Za-z]/.test(sanitized)) {
    sanitized = `${kind}_${sanitized || "item"}`;
  }
  warnings.push(
    `${kind}名「${unquoted}」をスキーマ準拠の「${sanitized}」へ正規化しました。`,
  );
  return sanitized;
}

function matchFkAction(raw: string): FkAction | undefined {
  return fkActions.find((action) => action === raw);
}

function extractEnumFromCheck(
  checkExpr: string,
  colName: string,
): string[] | undefined {
  const m = checkExpr
    .trim()
    .match(
      /^(?:`|"|\[)?([A-Za-z_][A-Za-z0-9_]*)(?:`|"|\])?\s+IN\s*\(([\s\S]+)\)$/i,
    );
  const matchedCol = m?.[1];
  const matchedList = m?.[2];
  if (!matchedCol || !matchedList) return undefined;
  if (matchedCol.toLowerCase() !== colName.toLowerCase()) return undefined;
  const items = splitTopLevelComma(matchedList);
  if (items.length === 0) return undefined;
  const values: string[] = [];
  for (const item of items) {
    const lit = item.trim().match(/^'((?:''|[^'])*)'$/);
    if (!lit || lit[1] === undefined) return undefined;
    const unescaped = lit[1].replaceAll("''", "'").trim();
    if (!unescaped) return undefined;
    if (!values.includes(unescaped)) values.push(unescaped);
  }
  return values.length > 0 ? values : undefined;
}

function parseFkActions(
  tokens: readonly SqlToken[],
  startIndex: number,
): { on_delete?: FkAction; on_update?: FkAction; nextIndex: number } {
  let i = startIndex;
  let on_delete: FkAction | undefined;
  let on_update: FkAction | undefined;
  if (
    tokens[i]?.upper === "MATCH" &&
    (tokens[i + 1]?.upper === "SIMPLE" ||
      tokens[i + 1]?.upper === "FULL" ||
      tokens[i + 1]?.upper === "PARTIAL")
  ) {
    i += 2;
  }
  while (i + 2 < tokens.length && tokens[i]?.upper === "ON") {
    const event = tokens[i + 1]?.upper;
    if (event !== "DELETE" && event !== "UPDATE") break;
    const first = tokens[i + 2]?.upper ?? "";
    const second = tokens[i + 3]?.upper ?? "";
    let action: FkAction | undefined;
    let consumed = 3;
    if (first === "NO" && second === "ACTION") {
      action = "NO ACTION";
      consumed = 4;
    } else if (first === "SET" && (second === "NULL" || second === "DEFAULT")) {
      action = matchFkAction(`SET ${second}`);
      consumed = 4;
    } else {
      action = matchFkAction(first);
    }
    if (!action) break;
    if (event === "DELETE") on_delete = action;
    else on_update = action;
    i += consumed;
  }
  return { on_delete, on_update, nextIndex: i };
}

function parseColumnListFromParen(
  parenRaw: string,
  warnings: string[],
): string[] {
  const inner = parenRaw.slice(1, -1);
  const cols: string[] = [];
  for (const part of splitTopLevelComma(inner)) {
    const clean = part
      .trim()
      .replace(/\s+(?:ASC|DESC)$/i, "")
      .trim();
    const ident = normalizeSqlIdent(clean, warnings, "col");
    if (ident && !cols.includes(ident)) cols.push(ident);
  }
  return cols;
}

function collectColumnType(tokens: readonly SqlToken[]): {
  type: string;
  nextIndex: number;
} {
  const typeParts: string[] = [];
  let i = 1;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) break;
    if (
      tok.kind === "word" &&
      columnConstraintKeywords.has(tok.upper) &&
      typeParts.length > 0
    ) {
      break;
    }
    typeParts.push(tok.raw);
    i += 1;
  }
  return {
    type: typeParts.join(" ").replaceAll(/\s+\(/g, "(").trim(),
    nextIndex: i,
  };
}

function parseDefaultExpression(
  tokens: readonly SqlToken[],
  startIndex: number,
): { value: string | undefined; nextIndex: number } {
  const exprParts: string[] = [];
  let i = startIndex + 1;
  // Consume function calls like now() or literals or signed numbers
  while (i < tokens.length) {
    const cur = tokens[i];
    if (!cur) break;
    if (
      exprParts.length > 0 &&
      cur.kind === "word" &&
      columnConstraintKeywords.has(cur.upper)
    ) {
      break;
    }
    exprParts.push(cur.raw);
    i += 1;
    if (
      exprParts.length === 1 &&
      (cur.kind === "string" || cur.kind === "paren")
    ) {
      break;
    }
    if (
      exprParts.length === 1 &&
      cur.kind === "word" &&
      tokens[i]?.kind !== "paren"
    ) {
      break;
    }
  }
  const joined = exprParts.join(" ").replaceAll(/\s+\(/g, "(").trim();
  return { value: joined || undefined, nextIndex: i };
}

function parseInlineReference(
  tokens: readonly SqlToken[],
  startIndex: number,
  colName: string,
  table: ParsedTable,
  warnings: string[],
): number {
  const targetToken = tokens[startIndex + 1];
  if (!targetToken) return startIndex + 1;
  const refTable = normalizeSqlIdent(targetToken.raw, warnings, "table");
  let i = startIndex + 2;
  let refCols: string[] = [];
  const parenToken = tokens[i];
  if (parenToken?.kind === "paren") {
    refCols = parseColumnListFromParen(parenToken.raw, warnings);
    i += 1;
  }
  const actions = parseFkActions(tokens, i);
  if (refTable) {
    table.pendingFks.push({
      columns: [colName],
      table: refTable,
      references: refCols,
      ...(actions.on_update ? { on_update: actions.on_update } : {}),
      ...(actions.on_delete ? { on_delete: actions.on_delete } : {}),
    });
  }
  return actions.nextIndex;
}

function parseColumnDefinition(
  clause: string,
  table: ParsedTable,
  warnings: string[],
) {
  const tokens = tokenizeSqlClause(clause);
  const firstToken = tokens[0];
  if (tokens.length < 2 || !firstToken) return;
  const colName = normalizeSqlIdent(firstToken.raw, warnings, "col");
  if (!colName) return;

  const { type, nextIndex } = collectColumnType(tokens);
  let i = nextIndex;
  let nullable = true;
  let defaultVal: string | undefined;
  let checkVal: string | undefined;
  let enumVals: string[] | undefined;
  let description: string | undefined;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) break;
    if (tok.upper === "CONSTRAINT") {
      i += 2;
      continue;
    }
    if (tok.upper === "GENERATED") {
      // Skip `GENERATED BY DEFAULT` so `DEFAULT` is not parsed as a column default value.
      i +=
        tokens[i + 1]?.upper === "BY" && tokens[i + 2]?.upper === "DEFAULT"
          ? 3
          : 1;
      continue;
    }
    if (tok.upper === "NOT" && tokens[i + 1]?.upper === "NULL") {
      nullable = false;
      i += 2;
      continue;
    }
    if (tok.upper === "NULL") {
      nullable = true;
      i += 1;
      continue;
    }
    if (tok.upper === "PRIMARY" && tokens[i + 1]?.upper === "KEY") {
      nullable = false;
      if (!table.primaryKey.includes(colName)) table.primaryKey.push(colName);
      i += 2;
      continue;
    }
    if (tok.upper === "UNIQUE") {
      const idxName = `${table.name}_${colName}_uq`;
      if (!table.indexes.some((ix) => ix.name === idxName)) {
        table.indexes.push({ name: idxName, columns: [colName], unique: true });
      }
      i += 1;
      continue;
    }
    if (tok.upper === "DEFAULT" && i + 1 < tokens.length) {
      const parsed = parseDefaultExpression(tokens, i);
      if (parsed.value) defaultVal = parsed.value;
      i = parsed.nextIndex;
      continue;
    }
    const nextToken = tokens[i + 1];
    if (tok.upper === "CHECK" && nextToken?.kind === "paren") {
      const expr = nextToken.raw.slice(1, -1).trim();
      if (expr) {
        checkVal = expr;
        enumVals = extractEnumFromCheck(expr, colName);
      }
      i += 2;
      continue;
    }
    if (tok.upper === "COMMENT" && nextToken?.kind === "string") {
      const textVal = nextToken.raw.slice(1, -1).replaceAll("''", "'").trim();
      if (textVal) description = textVal;
      i += 2;
      continue;
    }
    if (tok.upper === "REFERENCES" && i + 1 < tokens.length) {
      i = parseInlineReference(tokens, i, colName, table, warnings);
      continue;
    }
    i += 1;
  }

  if (table.columns.some((c) => c.name === colName)) {
    warnings.push(
      `テーブル ${table.name} の重複カラム ${colName} をスキップしました。`,
    );
    return;
  }
  table.columns.push({
    name: colName,
    type,
    nullable,
    ...(defaultVal ? { default: defaultVal } : {}),
    ...(checkVal ? { check: checkVal } : {}),
    ...(enumVals ? { enum: enumVals } : {}),
    ...(description !== undefined ? { description } : {}),
  });
}

function isColumnListParen(parenRaw: string): boolean {
  const inner = parenRaw.slice(1, -1).trim();
  if (!inner) return false;
  // Type lengths like varchar(64), numeric(10, 2) or MySQL enum('a', 'b') start with a digit or single quote.
  return !/^[\d']/.test(inner);
}

function parseTableUniqueConstraint(
  tokens: readonly SqlToken[],
  idx: number,
  constraintName: string | undefined,
  table: ParsedTable,
  warnings: string[],
): boolean {
  let p = idx + 1;
  const explicitIndexKw =
    tokens[p]?.upper === "KEY" || tokens[p]?.upper === "INDEX";
  if (explicitIndexKw) p += 1;
  let namedIdx: string | undefined = constraintName;
  const candidateName = tokens[p];
  const candidateParen = tokens[p + 1];
  if (
    candidateName?.kind === "word" &&
    candidateParen?.kind === "paren" &&
    (constraintName !== undefined ||
      explicitIndexKw ||
      (p + 2 === tokens.length && isColumnListParen(candidateParen.raw)))
  ) {
    namedIdx ??=
      normalizeSqlIdent(candidateName.raw, warnings, "idx") ?? undefined;
    p += 1;
  }
  const colsParen = tokens[p];
  if (
    colsParen?.kind === "paren" &&
    (constraintName !== undefined ||
      explicitIndexKw ||
      isColumnListParen(colsParen.raw))
  ) {
    const cols = parseColumnListFromParen(colsParen.raw, warnings);
    if (cols.length > 0) {
      const idxName = namedIdx ?? `${table.name}_${cols.join("_")}_uq`;
      if (!table.indexes.some((ix) => ix.name === idxName)) {
        table.indexes.push({ name: idxName, columns: cols, unique: true });
      }
    }
    return true;
  }
  return constraintName !== undefined;
}

function parseTableForeignKey(
  tokens: readonly SqlToken[],
  idx: number,
  table: ParsedTable,
  warnings: string[],
): void {
  const localParen = tokens[idx + 2];
  if (!localParen) return;
  const localCols = parseColumnListFromParen(localParen.raw, warnings);
  let p = idx + 3;
  const refTableToken = tokens[p + 1];
  if (tokens[p]?.upper !== "REFERENCES" || !refTableToken) return;
  const refTable = normalizeSqlIdent(refTableToken.raw, warnings, "table");
  p += 2;
  let refCols: string[] = [];
  const refParen = tokens[p];
  if (refParen?.kind === "paren") {
    refCols = parseColumnListFromParen(refParen.raw, warnings);
    p += 1;
  }
  const actions = parseFkActions(tokens, p);
  if (refTable && localCols.length > 0) {
    table.pendingFks.push({
      columns: localCols,
      table: refTable,
      references: refCols,
      ...(actions.on_update ? { on_update: actions.on_update } : {}),
      ...(actions.on_delete ? { on_delete: actions.on_delete } : {}),
    });
  }
}

function parseTableInlineIndex(
  tokens: readonly SqlToken[],
  idx: number,
  table: ParsedTable,
  warnings: string[],
): boolean {
  let p = idx + 1;
  let name: string | undefined;
  const maybeName = tokens[p];
  const maybeParen = tokens[p + 1];
  if (
    maybeName?.kind === "word" &&
    maybeParen?.kind === "paren" &&
    p + 2 === tokens.length &&
    isColumnListParen(maybeParen.raw)
  ) {
    name = normalizeSqlIdent(maybeName.raw, warnings, "idx") ?? undefined;
    p += 1;
  }
  const colsParen = tokens[p];
  if (
    colsParen?.kind === "paren" &&
    p + 1 === tokens.length &&
    isColumnListParen(colsParen.raw)
  ) {
    const cols = parseColumnListFromParen(colsParen.raw, warnings);
    if (cols.length > 0) {
      const idxName = name ?? `${table.name}_${cols.join("_")}_idx`;
      if (!table.indexes.some((ix) => ix.name === idxName)) {
        table.indexes.push({ name: idxName, columns: cols });
      }
    }
    return true;
  }
  return false;
}

function parseTableClause(
  clause: string,
  table: ParsedTable,
  warnings: string[],
) {
  const tokens = tokenizeSqlClause(clause);
  if (tokens.length === 0) return;

  let idx = 0;
  let constraintName: string | undefined;
  const secondToken = tokens[1];
  if (tokens[0]?.upper === "CONSTRAINT" && tokens.length >= 3 && secondToken) {
    constraintName =
      normalizeSqlIdent(secondToken.raw, warnings, "idx") ?? undefined;
    idx = 2;
  }
  const head = tokens[idx]?.upper;

  const pkParen = tokens[idx + 2];
  if (
    head === "PRIMARY" &&
    tokens[idx + 1]?.upper === "KEY" &&
    pkParen?.kind === "paren"
  ) {
    for (const c of parseColumnListFromParen(pkParen.raw, warnings)) {
      if (!table.primaryKey.includes(c)) table.primaryKey.push(c);
    }
    return;
  }

  if (
    head === "UNIQUE" &&
    parseTableUniqueConstraint(tokens, idx, constraintName, table, warnings)
  ) {
    return;
  }

  if (
    head === "FOREIGN" &&
    tokens[idx + 1]?.upper === "KEY" &&
    tokens[idx + 2]?.kind === "paren"
  ) {
    parseTableForeignKey(tokens, idx, table, warnings);
    return;
  }

  const checkParen = tokens[idx + 1];
  if (head === "CHECK" && checkParen?.kind === "paren") {
    const expr = checkParen.raw.slice(1, -1).trim();
    if (expr) {
      for (const col of table.columns) {
        const enumVals = extractEnumFromCheck(expr, col.name);
        if (enumVals) {
          col.check ??= expr;
          col.enum ??= enumVals;
          break;
        }
      }
    }
    return;
  }

  // Only treat MySQL inline KEY / INDEX as an index when syntax matches `KEY [name] (col...)`
  // so unquoted columns named `key` or `index` (e.g. `key varchar(64) NOT NULL`) still parse as columns.
  if (
    (head === "KEY" || head === "INDEX") &&
    constraintName === undefined &&
    parseTableInlineIndex(tokens, idx, table, warnings)
  ) {
    return;
  }

  if (constraintName === undefined) {
    parseColumnDefinition(clause, table, warnings);
  }
}

function parseCreateIndex(
  stmt: string,
  tablesByName: Map<string, ParsedTable>,
  warnings: string[],
) {
  const m = stmt.match(
    /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?((?:`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s(])+)\s+ON\s+(?:ONLY\s+)?((?:`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s(])+)\s*(?:USING\s+[A-Za-z0-9_]+\s*)?\(/i,
  );
  if (!m?.[2] || !m[3]) return;
  const unique = Boolean(m[1]);
  const indexName = normalizeSqlIdent(m[2], warnings, "idx");
  const tableName = normalizeSqlIdent(m[3], warnings, "table");
  if (!indexName || !tableName) return;

  const table = tablesByName.get(tableName);
  if (!table) {
    warnings.push(
      `索引 ${indexName} の対象テーブル ${tableName} が DDL 内に見つからないためスキップしました。`,
    );
    return;
  }
  const openParenIndex = m[0].length - 1;
  const balanced = extractBalancedParen(stmt, openParenIndex);
  if (!balanced) return;

  const trailing = stmt.slice(balanced.endIndex + 1).trim();
  const where = extractTrailingWhere(trailing);

  const items = splitTopLevelComma(balanced.inner);
  if (items.length === 0) return;

  const colNames = new Set(table.columns.map((c) => c.name));
  const plainColumns: string[] = [];
  let allPlain = true;
  for (const item of items) {
    const cleaned = item
      .trim()
      .replace(/\s+COLLATE\s+(?:`[^`]+`|"[^"]+"|\S+)/i, "")
      .replace(/\s+(?:ASC|DESC)(?:\s+NULLS\s+(?:FIRST|LAST))?$/i, "")
      .replace(/\s+NULLS\s+(?:FIRST|LAST)$/i, "")
      .trim();
    if (cleaned.includes("(") || cleaned.includes(" ")) {
      allPlain = false;
      break;
    }
    const ident = unquoteSqlIdent(cleaned);
    if (!colNames.has(ident) || plainColumns.includes(ident)) {
      allPlain = false;
      break;
    }
    plainColumns.push(ident);
  }

  if (table.indexes.some((ix) => ix.name === indexName)) {
    warnings.push(
      `テーブル ${table.name} の重複索引 ${indexName} をスキップしました。`,
    );
    return;
  }

  if (allPlain && plainColumns.length > 0) {
    table.indexes.push({
      name: indexName,
      columns: plainColumns,
      ...(where ? { where } : {}),
      ...(unique ? { unique: true } : {}),
    });
  } else {
    table.indexes.push({
      name: indexName,
      expression: balanced.inner.trim(),
      ...(where ? { where } : {}),
      ...(unique ? { unique: true } : {}),
    });
  }
}

function parseCreateTableStatement(
  stmt: string,
  tablesByName: Map<string, ParsedTable>,
  warnings: string[],
): boolean {
  const createTableMatch = stmt.match(
    /^CREATE\s+(?:(?:TEMP|TEMPORARY)\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s(])+)\s*\(/i,
  );
  if (!createTableMatch?.[1]) return false;
  const tableName = normalizeSqlIdent(createTableMatch[1], warnings, "table");
  if (!tableName) return true;
  if (tablesByName.has(tableName)) {
    warnings.push(`重複する CREATE TABLE ${tableName} をスキップしました。`);
    return true;
  }
  const openIdx = createTableMatch[0].length - 1;
  const balanced = extractBalancedParen(stmt, openIdx);
  if (!balanced) return true;
  const table: ParsedTable = {
    name: tableName,
    columns: [],
    primaryKey: [],
    indexes: [],
    pendingFks: [],
  };
  for (const clause of splitTopLevelComma(balanced.inner)) {
    parseTableClause(clause, table, warnings);
  }
  if (table.columns.length === 0) {
    warnings.push(
      `テーブル ${tableName} に有効なカラム定義がないためスキップしました。`,
    );
    return true;
  }
  tablesByName.set(tableName, table);
  return true;
}

function normalizeTablesPrimaryKeysAndIndexes(
  tablesByName: ReadonlyMap<string, ParsedTable>,
  warnings: string[],
): void {
  for (const table of tablesByName.values()) {
    const colMap = new Map(table.columns.map((c) => [c.name, c]));
    table.indexes = table.indexes.filter((ix) => {
      if (!ix.columns || ix.columns.every((c) => colMap.has(c))) return true;
      warnings.push(
        `テーブル ${table.name} の索引 ${ix.name} は未定義カラムを含むためスキップしました。`,
      );
      return false;
    });
    table.primaryKey = table.primaryKey.filter((col) => colMap.has(col));
    if (table.primaryKey.length === 0) {
      const candidateUnique = table.indexes.find(
        (ix) => ix.unique && !ix.where && ix.columns && ix.columns.length > 0,
      );
      if (candidateUnique?.columns) {
        table.primaryKey = [...candidateUnique.columns];
        warnings.push(
          `テーブル ${table.name} に PRIMARY KEY がないため、一意索引 ${candidateUnique.name}（${table.primaryKey.join(", ")}）を主キーとして補完しました。`,
        );
      } else if (table.columns[0]) {
        const firstCol = table.columns[0].name;
        table.primaryKey = [firstCol];
        warnings.push(
          `テーブル ${table.name} に PRIMARY KEY がないため、先頭カラム ${firstCol} を主キーとして補完しました。`,
        );
      }
    }
    for (const pkCol of table.primaryKey) {
      const col = colMap.get(pkCol);
      if (col?.nullable) {
        col.nullable = false;
      }
    }
  }
}

function resolveTableForeignKeys(
  tablesByName: ReadonlyMap<string, ParsedTable>,
  warnings: string[],
): DataModelTable[] {
  const finalTables: DataModelTable[] = [];
  for (const table of tablesByName.values()) {
    const colNames = new Set(table.columns.map((c) => c.name));
    const validFks: DataModelFk[] = [];
    const seenFks = new Set<string>();
    for (const fk of table.pendingFks) {
      const target = tablesByName.get(fk.table);
      if (!target) {
        warnings.push(
          `外部キー ${table.name}(${fk.columns.join(",")}) -> ${fk.table} は参照先テーブルが DDL 内にないためスキップしました。`,
        );
        continue;
      }
      const references =
        fk.references.length > 0 ? fk.references : [...target.primaryKey];
      if (
        fk.columns.length !== references.length ||
        !fk.columns.every((c) => colNames.has(c))
      ) {
        warnings.push(
          `外部キー ${table.name}(${fk.columns.join(",")}) -> ${fk.table}(${references.join(",")}) のカラム対応が不正なためスキップしました。`,
        );
        continue;
      }
      const targetUniqueKeys = unconditionalUniqueKeys({
        primary_key: target.primaryKey,
        indexes: target.indexes,
      });
      const matchesUnique = targetUniqueKeys.some(
        (key) =>
          key.length === references.length &&
          key.every((col) => references.includes(col)),
      );
      if (!matchesUnique) {
        warnings.push(
          `外部キー ${table.name}(${fk.columns.join(",")}) -> ${fk.table}(${references.join(",")}) は参照先の一意キーと一致しないためスキップしました。`,
        );
        continue;
      }
      const key = foreignKeySignature({
        columns: fk.columns,
        table: fk.table,
        references,
      });
      if (seenFks.has(key)) continue;
      seenFks.add(key);
      validFks.push({
        columns: fk.columns,
        table: fk.table,
        references,
        ...(fk.on_update ? { on_update: fk.on_update } : {}),
        ...(fk.on_delete ? { on_delete: fk.on_delete } : {}),
      });
    }

    finalTables.push({
      name: table.name,
      columns: table.columns,
      primary_key: table.primaryKey,
      ...(table.indexes.length > 0 ? { indexes: table.indexes } : {}),
      ...(validFks.length > 0 ? { foreign_keys: validFks } : {}),
    });
  }
  return finalTables;
}

export function importSqlDdlToSpec(
  source: string,
  options: SqlDdlImportOptions,
): SpecImportResult {
  assertImportSourceLength(source);
  const warnings: string[] = [];
  const statements = stripSqlCommentsAndSplitStatements(source);
  const tablesByName = new Map<string, ParsedTable>();

  for (const stmt of statements) {
    if (parseCreateTableStatement(stmt, tablesByName, warnings)) continue;

    const alterAddMatch = stmt.match(
      /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?((?:`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s])+)\s+ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i,
    );
    if (alterAddMatch?.[1] && alterAddMatch[2]) {
      const tableName = normalizeSqlIdent(alterAddMatch[1], warnings, "table");
      const target = tableName ? tablesByName.get(tableName) : undefined;
      if (target) {
        parseTableClause(alterAddMatch[2].trim(), target, warnings);
      }
      continue;
    }

    if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(stmt)) {
      parseCreateIndex(stmt, tablesByName, warnings);
    }
  }

  if (tablesByName.size === 0) {
    throw new Error("SQL DDL から CREATE TABLE 定義が見つかりませんでした。");
  }

  // Pass 1: Filter invalid indexes, normalize primary keys & enforce nullable: false on PK columns
  normalizeTablesPrimaryKeysAndIndexes(tablesByName, warnings);

  // Pass 2: Resolve & validate FKs against data_model invariants
  const finalTables = resolveTableForeignKeys(tablesByName, warnings);

  const block: DataModelBlock = {
    id: nonEmptyString(options.blockId) ?? "data_model",
    type: "data_model",
    mode: "physical",
    title: nonEmptyString(options.blockTitle) ?? "データモデル",
    tables: finalTables,
  };
  const meta = buildPageMetadata(options, {
    title: `${options.specKey} データモデル`,
    type: "table",
  });

  return finalizeSpecDocument({ ...meta, blocks: [block] }, warnings);
}
