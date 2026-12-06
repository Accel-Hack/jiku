/* Jiku syntax tree and diagnostic types. */
export type JikuPosition = {
  /** 1-indexed line number */
  line: number;
  /** 1-indexed column number (UTF-16 code units) */
  col: number;
  /** 0-indexed character offset in source */
  offset: number;
};

export type JikuSpan = {
  start: JikuPosition;
  end: JikuPosition;
};

export type JikuDiagnosticSeverity = "error" | "warning" | "info";

export type JikuDiagnostic = {
  code: string;
  severity: JikuDiagnosticSeverity;
  message: string;
  span?: JikuSpan;
  path?: string;
};

export type JikuStringValue = {
  kind: "string";
  value: string;
  raw?: boolean;
  lang?: string;
  span?: JikuSpan;
};

export type JikuNumberValue = {
  kind: "number";
  value: number;
  span?: JikuSpan;
};

export type JikuBooleanValue = {
  kind: "boolean";
  value: boolean;
  span?: JikuSpan;
};

export type JikuNullValue = {
  kind: "null";
  span?: JikuSpan;
};

export type JikuTbdValue = {
  kind: "tbd";
  note?: string;
  span?: JikuSpan;
};

export type JikuRefValue = {
  kind: "ref";
  /** Text following `&`, e.g. `REV-001#permissions`, `code:src/a.ts`, `asset:a.png` */
  value: string;
  span?: JikuSpan;
};

export type JikuSymbolValue = {
  kind: "symbol";
  /** Bare identifier or dot-qualified symbol, e.g. `active`, `aws.s3` */
  value: string;
  span?: JikuSpan;
};

export type JikuListValue = {
  kind: "list";
  items: JikuValue[];
  span?: JikuSpan;
};

export type JikuTupleValue = {
  kind: "tuple";
  items: JikuValue[];
  span?: JikuSpan;
};

export type JikuPropertyEntry = {
  key: string[];
  value: JikuValue;
  span?: JikuSpan;
};

export type JikuObjectValue = {
  kind: "object";
  entries: JikuPropertyEntry[];
  span?: JikuSpan;
};

export type JikuValue =
  | JikuStringValue
  | JikuNumberValue
  | JikuBooleanValue
  | JikuNullValue
  | JikuTbdValue
  | JikuRefValue
  | JikuSymbolValue
  | JikuListValue
  | JikuTupleValue
  | JikuObjectValue;

export type JikuPropertyStatement = {
  kind: "property";
  key: string[];
  value: JikuValue;
  span?: JikuSpan;
};

export type JikuEdgeEndpoint =
  | { kind: "node"; value: string }
  | { kind: "wildcard" }
  | { kind: "ref"; value: string }
  | {
      kind: "join";
      op: "all" | "any";
      items: Array<{ id: string; exit?: string }>;
    };

export type JikuEdgeStatement = {
  kind: "edge";
  from: JikuEdgeEndpoint;
  to: JikuEdgeEndpoint;
  label?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuRelationStatement = {
  kind: "relation";
  from: string;
  fromCount: string;
  to: string;
  toCount: string;
  label: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuRuleStatement = {
  kind: "rule";
  conditions: JikuValue[];
  outcomes: JikuValue[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuColumnStatement = {
  kind: "column";
  name: string;
  dataType: string;
  nullable: boolean;
  description?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuIndexStatement = {
  kind: "index";
  name: string;
  columns?: string[];
  expression?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuForeignKeyStatement = {
  kind: "fk";
  columns: string[];
  targetTable: string;
  targetColumns: string[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuStateStatement = {
  kind: "state";
  name: string;
  description: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuCrudStatement = {
  kind: "crud";
  entries: Array<{ resource: string; operations: string }>;
  span?: JikuSpan;
};

export type JikuPermStatement = {
  kind: "perm";
  role: string;
  level: string;
  span?: JikuSpan;
};

export type JikuJourneyStatement = {
  kind: "journey";
  id: string;
  title: string;
  steps: string[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuRowStatement = {
  kind: "row";
  cells: JikuValue[];
  span?: JikuSpan;
};

export type JikuPipeRowStatement = {
  kind: "pipe_row";
  cells: JikuValue[];
  /** Present when the pipe line uses `=>` to separate conditions from outcomes. */
  outcomes?: JikuValue[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuPipeSeparatorStatement = {
  kind: "pipe_sep";
  leftCount: number;
  /** Present when the separator line uses `=>`. */
  rightCount?: number;
  span?: JikuSpan;
};

export type JikuStatement =
  | JikuPropertyStatement
  | JikuEdgeStatement
  | JikuRelationStatement
  | JikuRuleStatement
  | JikuColumnStatement
  | JikuIndexStatement
  | JikuForeignKeyStatement
  | JikuStateStatement
  | JikuCrudStatement
  | JikuPermStatement
  | JikuJourneyStatement
  | JikuRowStatement
  | JikuPipeRowStatement
  | JikuPipeSeparatorStatement;

export type JikuSectionNode = {
  kind?: string;
  id?: string;
  key?: string;
  title?: string;
  attrs?: JikuObjectValue;
  statements: JikuStatement[];
  span?: JikuSpan;
};

export type JikuBlockNode = {
  type: string;
  id: string;
  title: string;
  attrs?: JikuObjectValue;
  statements: JikuStatement[];
  sections: JikuSectionNode[];
  span?: JikuSpan;
};

export type JikuDocumentHeader = {
  specKey: string;
  title: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
};

export type JikuDocumentAst = {
  header?: JikuDocumentHeader;
  properties: JikuPropertyStatement[];
  blocks: JikuBlockNode[];
  span?: JikuSpan;
};

export type JikuParseResult = {
  ast: JikuDocumentAst;
  diagnostics: JikuDiagnostic[];
};
