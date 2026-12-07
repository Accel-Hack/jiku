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

/** Comments kept with a node: full-line comments above it and one comment at the end of its line. */
export type JikuComments = {
  leading?: string[];
  trailing?: string;
};

export type JikuPropertyStatement = {
  kind: "property";
  key: string[];
  value: JikuValue;
  span?: JikuSpan;
  comments?: JikuComments;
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

export type JikuEdgeOperator = "->" | "--";

export type JikuEdgeStatement = {
  kind: "edge";
  op: JikuEdgeOperator;
  from: JikuEdgeEndpoint;
  to: JikuEdgeEndpoint;
  label?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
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
  comments?: JikuComments;
};

export type JikuColumnStatement = {
  kind: "column";
  name: string;
  dataType: string;
  nullable: boolean;
  description?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuIndexStatement = {
  kind: "index";
  name: string;
  columns?: string[];
  expression?: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuForeignKeyStatement = {
  kind: "fk";
  columns: string[];
  targetTable: string;
  targetColumns: string[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuStateStatement = {
  kind: "state";
  name: string;
  description: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuCrudStatement = {
  kind: "crud";
  entries: Array<{ resource: string; operations: string }>;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuPermStatement = {
  kind: "perm";
  role: string;
  level: string;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuJourneyStatement = {
  kind: "journey";
  id: string;
  title: string;
  steps: string[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuPipeRowStatement = {
  kind: "pipe_row";
  cells: JikuValue[];
  /** Present when the pipe line uses `=>` to separate conditions from outcomes. */
  outcomes?: JikuValue[];
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuPipeSeparatorStatement = {
  kind: "pipe_sep";
  leftCount: number;
  /** Present when the separator line uses `=>`. */
  rightCount?: number;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuStatement =
  | JikuPropertyStatement
  | JikuEdgeStatement
  | JikuRelationStatement
  | JikuColumnStatement
  | JikuIndexStatement
  | JikuForeignKeyStatement
  | JikuStateStatement
  | JikuCrudStatement
  | JikuPermStatement
  | JikuJourneyStatement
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
  comments?: JikuComments;
};


export type JikuBlockNode = {
  type: string;
  id: string;
  title: string;
  attrs?: JikuObjectValue;
  statements: JikuStatement[];
  sections: JikuSectionNode[];
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuDocumentHeader = {
  specKey: string;
  title: string;
  attrs?: JikuObjectValue;
  span?: JikuSpan;
  comments?: JikuComments;
};

export type JikuDocumentAst = {
  header?: JikuDocumentHeader;
  properties: JikuPropertyStatement[];
  blocks: JikuBlockNode[];
  span?: JikuSpan;
  /** Comments after the last node of the document. */
  trailingComments?: string[];
};

export type JikuParseResult = {
  ast: JikuDocumentAst;
  diagnostics: JikuDiagnostic[];
};
