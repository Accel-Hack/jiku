/* Jiku Layer 1 (Core) syntax tree and diagnostic types. */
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
  /** Text following `&`, e.g. `KEY#section`, `code:src/a.ts`, `asset:a.png` */
  value: string;
  span?: JikuSpan;
};

export type JikuSymbolValue = {
  kind: "symbol";
  /** Bare identifier or dot-qualified symbol, e.g. `active`, `ns.item` */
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

export type JikuPredicateOp = "<" | "<=" | ">" | ">=" | "!=";

export type JikuPredicateValue = {
  kind: "predicate";
  op: JikuPredicateOp;
  value:
    | JikuNumberValue
    | JikuStringValue
    | JikuBooleanValue
    | JikuSymbolValue;
  span?: JikuSpan;
};

export type JikuRangeValue = {
  kind: "range";
  min: number;
  max: number;
  exclusive: boolean;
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
  | JikuPredicateValue
  | JikuRangeValue
  | JikuListValue
  | JikuTupleValue
  | JikuObjectValue;

/** Closed set of Layer 1 AST value node kinds. */
export const JIKU_VALUE_KINDS = [
  "string",
  "number",
  "boolean",
  "null",
  "tbd",
  "ref",
  "symbol",
  "predicate",
  "range",
  "list",
  "tuple",
  "object",
] as const satisfies readonly JikuValue["kind"][];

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
  | { kind: "node", value: string }
  | { kind: "wildcard" }
  | { kind: "ref", value: string }
  | {
      kind: "join";
      op: "all" | "any";
      items: Array<{ id: string; exit?: string }>;
    };

/** Closed set of Layer 1 edge operators (`->` directed, `--` undirected). */
export const JIKU_EDGE_OPERATORS = ["->", "--"] as const;
export type JikuEdgeOperator = (typeof JIKU_EDGE_OPERATORS)[number];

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

export type JikuPipeRowStatement = {
  kind: "pipe_row";
  cells: JikuValue[];
  /** Present when the pipe line uses `=>` to separate left cells from right cells. */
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
  | JikuPipeRowStatement
  | JikuPipeSeparatorStatement;

/** Closed set of Layer 1 AST statement node kinds (data, relationship, table). */
export const JIKU_STATEMENT_KINDS = [
  "property",
  "edge",
  "pipe_row",
  "pipe_sep",
] as const satisfies readonly JikuStatement["kind"][];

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
