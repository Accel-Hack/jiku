# Jiku v1.0 syntax

[English](grammar.en.md) · [日本語](grammar.jp.md) · [Block guide](blocks.en.md) · [Layer 2](lowering.en.md) · [References](references.en.md) · [Tooling](tooling.en.md) · [I18n](i18n.en.md) · [Conformance](governance.en.md)

One UTF-8 `.jiku` file represents one page. Its media type is `text/vnd.jiku` and its document version is `version = 1`. Canonical files use LF. A specification page accepts up to 1,000,000 UTF-16 code units of input.

## 1. Design principles

Specifications combine prose, structured records such as API parameters and decision tables, and relationships such as state transitions or job dependencies. Six principles shape the format. [Design decisions and non-goals](rationale.en.md) lists the features Jiku does not adopt and why.

1. **Flat framing.** In canonical form, pages (`[spec KEY]`), blocks (`[[type #id]]`), and child sections (`[kind #id]`) start at column zero. Input tolerates leading whitespace on ordinary lines. A closing raw fence starts at column zero. Dotted paths (`display.menu_group`) and IDs (`[step #job_id.step_id]`) express nesting while keeping moved blocks readable in a diff.
2. **Stable identity.** Block and entity IDs survive renames and reordering. Links and review comments can continue to point at them, and AST diffs distinguish movement, renaming, and value changes.
3. **One fact per line.** A column, foreign key, edge, job join, CRUD entry, or table row has a line of its own. Canonical output skips column alignment and uses trailing commas for multiline lists and objects.
4. **Specification notation.** Raw fences embed prose or diagrams, `&REV-001#id` links specifications, `&code:` and `&asset:` reference code and images, and `? "note"` marks pending decisions. Operators such as `->`, `--`, and `=>` express relationships directly.
5. **Explicit types and canonical form.** Quote single-line free text. Symbols are distinct from booleans and table cells use ordinary value syntax. `formatSpecJiku` produces one representation for human and automated edits.
6. **Two layers.** A dependency-free core handles syntax. A separate adapter validates 39 block types and converts them to and from `SpecDocument` JSON.

### Format comparison

| Feature | Jiku v1.0 | TOML v1.0 | YAML 1.2 | JSON | GitHub Flavored Markdown |
| --- | --- | --- | --- | --- | --- |
| Moving a block | Flat declarations | Flat table headers | Changes in nesting affect indentation | Nested structure | Flat headings |
| Null and unresolved values | Both are literals | Neither | Null | Null | Prose |
| Nested lists and records | Blocks and sections | Repeated hierarchical headers | Nested indentation | Nested brackets | No structured schema |
| Multiline inline objects | Supported, including trailing comma | Single line only in v1.0 | Supported | Supported without trailing comma | No object syntax |
| Transitions, ER relationships, joins, CRUD | Dedicated statements | Application fields | Application fields | Application fields | No built-in diagram validation |
| Tables and decisions | Typed pipe rows, one line per change | Arrays of arrays | Arrays of arrays | Arrays of arrays | Pipe rows, with escaping and optional alignment |
| Stable IDs and typed links | Syntax and semantic diff | Strings | Anchors support reuse | Application fields | No typed IDs |
| Raw text with language hints | Variable-length fence and optional language | No language hint or variable fence | Indented scalars | Escaped strings | Fenced code |
| Scalar interpretation | Symbols distinguished from booleans, canonical output | Typed values | Scalar interpretation depends on syntax and schema | Explicit types | Prose |

TOML works well for configuration files such as `Cargo.toml` and `pyproject.toml`. For specifications, TOML v1.0 has six practical limitations. It cannot distinguish null, unresolved values, and empty strings directly. Three-level structures repeat headers such as `[[blocks.tables.columns]]`. Relationships need several key/value lines where Jiku uses a single `a & b -> c` or `col id : uuid!`. Inline tables must stay on one line. Stable IDs and typed references need application-level conventions. Embedded Markdown or Mermaid has neither a language hint nor a variable fence for content containing a standalone triple quote.

## 2. Lexical rules and types

| Construct | Syntax and interpretation |
| --- | --- |
| Comment | `//` to end of line. `#` introduces IDs. Comments carry no meaning. The AST keeps them in `comments`, and canonical output keeps them too ([section 3.5](#35-canonical-formatting-rules) rule 8). `SpecDocument` JSON does not contain them. |
| Single-line string | Double-quoted JSON string with RFC 8259 escapes. Reject raw ASCII C0 characters. Quote text containing spaces or delimiters. |
| Raw text | Open with three or more quotes and an optional language hint. Use the same number to close at column zero. Content needs no escaping. Use more quotes if the body contains a matching fence line. The last newline is a delimiter. |
| Number | Finite IEEE 754 number, including negatives, fractions, and exponents. Leading zeros such as `01` and `-01` are invalid. |
| Boolean and null | Lowercase `true`, `false`, `null`. Words such as `yes` and `off` are symbols. |
| Symbol | Starts with an ASCII letter or underscore. May include digits, hyphens, underscores, and dotted qualifiers. The hyphen starting an arrow ends the identifier. Layer 2 string fields accept symbols, so `body = on` gives the string `"on"`. |
| Reference | `&` immediately followed by a letter or underscore. Spec keys resolve to `spec://`, `code:` to `code://`, and `asset:` to filenames in asset fields. HTTP(S) URLs retain their value. The [references specification](references.en.md#2-writing-references-and-resolving-them-to-uris) is authoritative for resolution. |
| TBD | `?` or `? "Check with SRE"`. Draft validation collects unresolved values. Strict validation reports their locations. |
| List and tuple | `[a, b]` and `(50, 78, 30, 8)`. Multiline lists accept a trailing comma. Tuples can encode coordinates and hotspots. |
| Object | `{ k = v, a.b = v }`. Preserve entry order. Allow multiline form, trailing comma, dotted paths, and quoted keys such as `"application/json"`. |
| Pipe row | Use typed inline values, including TBDs and references. Strings may contain pipes, `//`, `---`, or `=>` without table-specific escaping. Raw fences cannot be direct cells. A separator cell is three or more hyphens. |

`col`, `index`, `fk`, `state`, `crud`, `perm`, and `journey` are soft keywords. Each can still name a property or start a dotted key. Section 3 specifies the lookahead.

## 3. Core Layer 1 grammar

Implementations in other languages can use the following EBNF, lookahead, boundary conditions, and canonical formatting rules.

### 3.1 Syntactic grammar

```ebnf
Document      := Newline* DocHeader? ( PropertyStmt ( Newline+ | EOF ) )* Block* EOF ;

DocHeader     := "[" "spec" Ident "]" String InlineObject? ( Newline+ | EOF ) ;
Block         := "[[" DottedIdent "#" DottedIdent "]]" String InlineObject? ( Newline+ | EOF )
                 Statement* Section* ;
                 (* The two brackets of each block delimiter must be adjacent. *)
Section       := "[" ( Ident ( "#" DottedIdent | String )? | "#" DottedIdent | String ) "]"
                 String? InlineObject? ( Newline+ | EOF )
                 Statement* ;

Statement     := ( PropertyStmt
                 | EdgeStmt
                 | RelationStmt
                 | ColumnStmt
                 | IndexStmt
                 | FkStmt
                 | StateStmt
                 | CrudStmt
                 | PermStmt
                 | JourneyStmt
                 | PipeRowStmt
                 | PipeSepStmt ) ( Newline+ | EOF ) ;

PropertyStmt  := KeyPath "=" Value ;
KeyPath       := KeySegment ( "." KeySegment )* ;
KeySegment    := Ident | String ;
DottedIdent   := Ident ( "." Ident )* ;
IdentGroup    := "(" ( Ident ( "," Ident )* ","? )? ")" ;
                 (* Single line only. Newlines inside parentheses are significant. Layer 2 requires at least one column for indexes and foreign keys. *)

EdgeStmt      := EdgeFrom "->" EdgeTo ( ":" ( String | Ident ) )? InlineObject? ;
EdgeFrom      := "*" | JoinExpr | NodeRef ;
JoinExpr      := JoinItem ( "&" JoinItem )+
               | JoinItem ( "|" JoinItem )+
               | JoinItem ;
JoinItem      := NodeRef ( ":" ( Ident | String ) )? ;
EdgeTo        := RefLiteral | NodeRef ;
NodeRef       := Ident | String ;

RelationStmt  := NodeRef "(" Cardinality ")" "--" "(" Cardinality ")" NodeRef
                 ":" String InlineObject? ;
Cardinality   := (* Layer 1 accepts a nonempty token sequence between parentheses on one line. Logical data models in Layer 2 require 0..1, 1, 0..*, or 1..*. *) ;

ColumnStmt    := "col" Ident ":" ColType ( "!" | "?" )
                 ( InlineObject String? | String InlineObject? )? ;
ColType       := String | BareColType ;
BareColType   := (* Take the trimmed source slice after the colon up to the top-level ! or ?, balancing parentheses and brackets. The ordinary lexer still applies. Quote types containing unsupported characters such as <, >, semicolon, @, slash, apostrophe, or a // comment opener. *) ;

IndexStmt     := "index" Ident ( IdentGroup | "expr" String ) InlineObject? ;
FkStmt        := "fk" IdentGroup "->" Ident IdentGroup InlineObject? ;
StateStmt     := "state" NodeRef String InlineObject? ;
CrudStmt      := "crud" Ident ":" ( Ident | String ) ( "," Ident ":" ( Ident | String ) )* ","? ;
PermStmt      := "perm" Ident "=" ( Ident | String ) ;
JourneyStmt   := "journey" "#" Ident String ":" Ident ( "->" Ident )* InlineObject? ;
                 (* Layer 2 screen journeys require at least two steps. *)

PipeRowStmt   := "|" InlineValue ( "|" InlineValue )*
                 ( "=>" ( InlineValue ( "|" InlineValue )* )? )?
                 "|" InlineObject? ;
PipeSepStmt   := "|" Dash3 ( "|" Dash3 )*
                 ( "=>" ( Dash3 ( "|" Dash3 )* )? )?
                 "|" ;

Value         := RawFence | InlineValue ;
InlineValue   := String | Number | Boolean | Null | Tbd | RefLiteral
               | DottedIdent | List | Tuple | InlineObject ;
                 (* Recognize true, false, and null as literals only without an immediately following dot. true.foo is a symbol and true = 1 has the key true. *)
InlineObject  := "{" Newline*
                 ( KeyPath "=" Value ( Newline* "," Newline* KeyPath "=" Value )* ( Newline* "," )? )?
                 Newline* "}" ;
List          := "[" Newline*
                 ( Value ( Newline* "," Newline* Value )* ( Newline* "," )? )?
                 Newline* "]" ;
Tuple         := "(" Newline*
                 ( Value ( Newline* "," Newline* Value )* ( Newline* "," )? )?
                 Newline* ")" ;
Tbd           := "?" String? ;
```

After a pipe followed by `{`, scan the complete object. If the next token is a pipe or `=>`, the object is a cell. If it is a newline, comment, or EOF, the object contains row attributes. Direct cell values must be `InlineValue`. A direct raw fence produces `JIKU_PARSE_VALUE`. Encode cell newlines with `\n`. Canonical cells occupy one line.

### 3.2 Lexical grammar

Strip one initial BOM and normalize CRLF and CR to LF before tokenizing. Skip leading horizontal spaces and tabs on ordinary lines. Containers allow newlines between tokens and require commas between entries.

```ebnf
Whitespace    := ( " " | "\t" )+ ;                 (* Skip as token separators. Non-ASCII spaces do not qualify. *)
Newline       := "\n" ;
Comment       := "//" [^\n]* ;                     (* Nonsemantic, through the end of the line. Kept in the AST's comments. *)

Ident         := IdentStart IdentPart* ;
IdentStart    := [A-Za-z_] ;
IdentPart     := [A-Za-z0-9_] | "-" (?= [^>] ) ;   (* Stop before the hyphen that opens an arrow. *)

Boolean       := "true" | "false" ;                (* Lex as an identifier. Recognize as a literal in value position without a following dot. *)
Null          := "null" ;                          (* Same rule as Boolean. *)

Number        := "-"? ( "0" | [1-9] [0-9]* ) ( "." [0-9]+ )? ( [eE] [+-]? [0-9]+ )? ;

String        := '"' ( [^"\\\u0000-\u001F] | EscapeSeq )* '"' ;
EscapeSeq     := "\\" ( '"' | "\\" | "/" | "b" | "f" | "n" | "r" | "t"
                      | "u" HexDigit HexDigit HexDigit HexDigit ) ;
HexDigit      := [0-9A-Fa-f] ;

RawFence      := FenceOpen FenceLang? [ \t]* "\n" FenceBody FenceClose ;
FenceOpen     := '"""' '"'* ;                      (* N consecutive double quotes, N >= 3. *)
FenceLang     := [^ \t\n]+ ;                       (* Optional language hint, e.g. markdown, mermaid, or sql. *)
FenceBody     := ( [^\n]* "\n" )* ;                (* Lines not matching the closing fence. *)
FenceClose    := (* Start at column zero with exactly N double quotes followed only by optional horizontal whitespace. *) ;

RefLiteral    := "&" IdentStart RefBodyChar* ;     (* An ampersand without a following IdentStart is the binary AND operator. *)
RefBodyChar   := [^\u0000-\u0020\u007F,\]}){|"'] ; (* Any character except C0 controls, space, DEL, or the listed delimiters. *)

DotDot        := ".." ;                            (* Two dots in a cardinality such as 0..1, 0..*, or 1..*. *)
Dash2         := "--" ;                            (* Logical ER relationship operator. *)
Dash3         := "---" "-"* ;                      (* Separator cell of three or more consecutive hyphens. *)
Arrow         := "->" ;
FatArrow      := "=>" ;
```

The raw fence value is `bodyLines.join("\n")`. Both `"""\n"""` and `"""\n\n"""` represent an empty string. A one-newline string round trips as `"""\n\n\n"""`.

### 3.3 Lookahead and precedence

After skipping blank lines, the top-level parser applies the following rules in order.

1. Two adjacent opening brackets (the first end offset equals the second start offset) introduce a block.
2. Parse a document header when a single opening bracket starts the line, the next identifier is `spec`, and no block, header, or top-level property has appeared.
3. Otherwise an opening bracket starts a child section. A lone opening bracket at the start of a line is always a header, never a statement. Before any block, report `JIKU_PARSE_STRAY_SECTION` and skip the line. This includes a repeated or misplaced document header.
4. Parse other input as a statement. Before a block only properties are allowed. Otherwise report `JIKU_PARSE_TOPLEVEL_STMT`.

| Priority | Condition | Result |
| --- | --- | --- |
| 1 | Initial pipe | Pipe row, or separator if followed by `Dash3`. An empty pipe row gives `JIKU_PARSE_PIPE_EMPTY`. |
| 2 | Initial `*` | Creation edge, as in `* -> draft : "create"`. |
| 3 | Initial identifier, no property assignment, and a keyword match below | Directive statement. |
| 4 | `isPropertyLineStart()` | Identifier or string key, optionally dotted, followed by `=`. |
| 5 | `isRelationLineStart()` | Identifier or string, a parenthesized count, and `--` on the same line. |
| 6 | Initial identifier or string and `hasArrowOnLine()` | Edge. Search for `->` on the same line, stopping at `{`. |
| 7 | Otherwise | Report `JIKU_PARSE_STATEMENT` and skip to newline or EOF. |

| Keyword | Lookahead from position 0 | Example |
| --- | --- | --- |
| `col` | Identifier at 1 and colon at 2 | `col -> next` is an edge. `col (1) -- (1) b : "x"` is a relation. |
| `index` | Identifier at 1 | `index foo -> bar` enters index parsing and gives `JIKU_PARSE_INDEX_BODY`. |
| `fk` | Opening parenthesis at 1 and no relation match | `fk (1) -- (1) b : "x"` is a relation. |
| `state` | Identifier or string at 1 and string at 2 | `state draft -> active` is an edge. |
| `crud` | Identifier at 1 and colon at 2 | `crud a:failure -> b` enters CRUD parsing. |
| `perm` | Identifier at 1 and equals at 2 | `perm -> next` is an edge. |
| `journey` | Hash at 1 | `journey -> next` is an edge. |

### 3.4 Encoding, numbers, positions, and limits

- Readers MUST decode valid UTF-8 and reject malformed byte sequences. Remove exactly one leading U+FEFF. A second leading BOM gives `JIKU_LEX_UNEXPECTED_CHAR` at normalized line 1, column 1.
- A `\uXXXX` escape consumes four hex digits. The reference implementation uses `String.fromCharCode` per UTF-16 unit. It accepts paired and isolated surrogates. Implementations using UTF-8 strings should combine valid pairs into scalar values and document whether isolated surrogates are preserved or rejected.
- Numbers use finite binary64. Accept `-0` and format it as `0`. Overflow such as `1e309` gives `JIKU_PARSE_NUMBER`. Underflow such as `1e-400` is accepted as zero. Layer 2 integer fields require safe integers in the range ±(2^53 − 1).
- Quoted single-line strings reject unescaped U+0000–U+001F with `JIKU_LEX_CONTROL_CHAR`. DEL in strings and C0 in raw fences are lexically valid. Layer 2 can warn about embedded invisible characters.
- Only ASCII space and tab are horizontal whitespace. Non-ASCII spaces such as U+00A0 and U+3000 produce `JIKU_LEX_UNEXPECTED_CHAR` outside literals, and can be part of a reference body. In a join write `a & b -> c`. Without a space after the ampersand, `&b` starts a reference.
- `JikuSpan` uses one-based lines and columns and zero-based offsets in the normalized source. The TypeScript implementation counts UTF-16 units. Invalid fixtures use ASCII before the reported position to aid cross-language testing.

| Limit | Measurement | Diagnostic |
| --- | --- | --- |
| 64 nested core containers | Reject an opening bracket when 64 containers are already open | `JIKU_PARSE_MAX_DEPTH` |
| Layer 2 value depth 64 | Reject at `depth > 64` | `JIKU_MAX_DEPTH` |
| 1,000,000 input units | Raw `source.length` before BOM or newline normalization | `JIKU_MAX_LENGTH` |

### 3.5 Canonical formatting rules

Both formatters are deterministic and idempotent. `format(parse(format(doc))) === format(doc)`. Layer 2 reports an error if canonical output exceeds 1,000,000 UTF-16 units. Both `fmt` and `fmt --check` report the error and preserve the original file. Canonical output keeps `//` comments according to rule 8.

1. **Lines.** Use UTF-8 without BOM and LF. An empty document yields the empty string, and all other documents end in exactly one LF. Use a blank line between the header/property group and blocks and between blocks.
2. **Framing.** Headers, blocks, sections, and statements start at column zero. Insert one blank line before a section unless it and the previous section have no body statements and share the same defined `kind`.
3. **Scalars.** Format numbers using ECMAScript `Number::toString`. Write lowercase booleans and null. Write keys, node tokens, and permission levels bare only if they match `^[A-Za-z_][A-Za-z0-9_-]*$` and differ from `true`, `false`, and `null`. Otherwise use JSON quoting. `true = 1` becomes `"true" = 1`.
4. **Strings.** Use JSON quoting and escaping for single-line strings. Write ordinary non-ASCII text as UTF-8. In ordinary properties use raw fences for multiline strings or `raw: true`, except when the body contains CR or an unpaired surrogate. In these cases use JSON quoting, escaping each unpaired surrogate in the body as `\uXXXX`. Valid pairs are ordinary non-ASCII characters. For an empty raw string use `"""\n"""` with an optional language hint. Use one more quote than the longest body line of three or more quotes (ignore trailing spaces and tabs), with a minimum fence of three. String elements of lists, objects, tuples, and cells always use inline JSON quoting.
5. **Containers.** Simple inline values are numbers, booleans, null, symbols, refs, TBDs, and strings of at most 48 UTF-16 units without LF. Write tuples inline. Write an empty list as `[]`. Use one-line lists in inline context, for up to eight simple non-string values, or for up to four simple values if the rendered list including brackets fits 72 units. Otherwise use two-space indentation, one item per line, and a trailing comma. Write empty objects as `{}`. Inline objects and attached attributes use `{ k = v, ... }`. Omit empty attributes. Multiline objects have two-space indentation, one entry per line, and trailing commas. Preserve entry order.
6. **Directives.** Output `?` or `? "note"`. Omit a missing or `success` exit on a join and JSON-quote edge and relation labels. JSON-quote CRUD operations that cannot be bare identifiers. Format columns as `col <name> : <type><!|?> [attrs] [description]`. Write the type bare only if nonempty, trimmed, matching `/^[A-Za-z0-9_.,()[\] -]+$/`, with balanced parentheses and brackets, and with no lexer errors.
7. **Tables.** Always emit tables and decision tables in pipe form, with one space around each separator and arrow, no column alignment, three hyphens per separator cell, and each row on one line. An implicit outcome column uses `| "Condition" => |` and `| --- => --- |`. An explicit heading uses `| "Condition" => "Outcome" |`.
8. **Comments.** Write a comment as `//<text>`, where `<text>` runs from just after `//` to the end of the line with trailing whitespace removed (leading whitespace is kept).
   - **Attachment.** A comment at the start of a line (no earlier token on the same line) is a leading comment of the next node to start (header, top-level property, block, section, or statement). Inside a node that spans several lines it is a leading comment of that node. With no following node it is a document trailing comment (`trailingComments`). A comment at the end of a line is the trailing comment of the node that starts on that line and ends on it. If that node spans several lines or already has a trailing comment, the comment becomes a leading comment instead.
   - **Output.** Write leading comments in source order on the lines just before the node, at column zero. Write a trailing comment at the end of the same line as ` //<text>` for a one-line node, or on the line after the leading comments for a multiline node. Write document trailing comments after the last block, separated by one blank line. For rule 2, a section with leading or trailing comments counts as having body statements.
   - **Formatting through Layer 2.** A tool that formats a `.jiku` file into Layer 2 canonical form (`fmt`) moves comments from the original AST to the canonical AST. It matches headers to each other, top-level properties by key path, blocks by `type` and `id`, sections by the section identity key of [conformance section 3](governance.en.md#3-ast-semantic-diff), and statements by their canonical text. A comment with no match moves to the leading comments of the nearest remaining container (the block for a section, the header for a block).

## 4. AST and conformance fixtures

The Layer 1 parser returns `{ ast: JikuDocumentAst, diagnostics: JikuDiagnostic[] }` (reference implementation: `parseJikuCore`).

```ts
type JikuPosition = { line: number; col: number; offset: number };
type JikuSpan = { start: JikuPosition; end: JikuPosition };

type JikuComments = { leading?: string[]; trailing?: string };

type JikuDocumentAst = {
  header?: {
    specKey: string;
    title: string;
    attrs?: JikuObjectValue;
    span?: JikuSpan;
    comments?: JikuComments;
  };
  properties: JikuPropertyStatement[];
  blocks: JikuBlockNode[];
  trailingComments?: string[];
  span?: JikuSpan;
};

type JikuBlockNode = {
  type: string;
  id: string;
  title: string;
  attrs?: JikuObjectValue;
  statements: JikuStatement[];
  sections: JikuSectionNode[];
  span?: JikuSpan;
  comments?: JikuComments;
};

type JikuSectionNode = {
  kind?: string;
  id?: string;
  key?: string;
  title?: string;
  attrs?: JikuObjectValue;
  statements: JikuStatement[];
  span?: JikuSpan;
  comments?: JikuComments;
};
```

The header, blocks, sections, and every statement have optional `comments`. `leading` holds leading comments and `trailing` the trailing comment, each as text without `//` and with trailing whitespace removed. Section 3.5 rule 8 defines attachment. Comments carry no meaning and do not affect semantic diff, merge, or Layer 2 conversion.

Value node kinds are `string` (value and optional raw flag and language), `number`, `boolean`, `null`, `tbd` (optional note), `ref` (body without ampersand), `symbol` (possibly dotted), `list` and `tuple` (items), and `object` (ordered entries with string-array key, value, and optional span).

| Statement | Fields |
| --- | --- |
| `property` | `key: string[]`, `value` |
| `edge` | `from`, `to`, optional `label` and `attrs`. Endpoints may be nodes, wildcards, refs, or joins with `op` equal to `all` or `any` and `items` holding IDs and optional exits. Even `a:failure -> b` uses a one-item `all` join for its source. |
| `relation` | `from`, `fromCount`, `to`, `toCount`, `label`, optional `attrs` |
| `column` | `name`, `dataType`, `nullable`, optional `description` and `attrs` |
| `index` | `name`, optional `columns` or `expression`, optional `attrs` |
| `fk` | `columns`, `targetTable`, `targetColumns`, optional `attrs` |
| `state` | `name`, `description`, optional `attrs` |
| `crud` | `entries` with `resource` and `operations` |
| `perm` | `role`, `level` |
| `journey` | `id`, `title`, `steps`, optional `attrs` |
| `pipe_row` | `cells`, optional `outcomes` and `attrs`. Only an arrow defines outcomes, including `[]` after an empty right side. |
| `pipe_sep` | `leftCount`, optional `rightCount`. Only an arrow defines the right count, including zero. |

### Conformance fixtures

Each [fixture](conformance/) has `specVersion: "1.0"` and a `cases` array. Cases carry an ID and description. See the [reference runner](../test/jiku-conformance.test.ts).

| Fixture | Required check |
| --- | --- |
| `valid.json` | Parse `input` with empty diagnostics. Match the expected header, property keys, block types, IDs, titles, statement kinds, and sections. Match `canonical` byte for byte and check idempotence. |
| `invalid.json` | Include every `expectedDiagnostics` code, starting line, and column. Recovery may add diagnostics. Fixtures cover all 70 reachable codes. The other 15 are defensive checks behind lookahead guards. |
| `diff.json` | Compare `before` and `after`; the structured diff MUST equal `expected`, the whole `JikuSemanticDiff` of [governance section 3](governance.en.md#3-ast-semantic-diff), including array order. |
| `merge.json` | `base`, `proposal`, and `current` are `.jiku` strings, `SpecDocument` JSON objects (to express schema-invalid input), or `null` (`proposal` cannot be `null`). The canonical `.jiku` of the result MUST equal `result`, and the conflicts MUST equal `conflicts` in order. |
| `decision.json` | Each `input` is a decision table page. Evaluate `selection` and compare zero-based matching and active row indices, ordered outcomes, and whether the simulator reports a warning (including a first-match overlap notice). |
| `lint.json` | The warnings of `input`, without `message` and `blockTitle`, MUST equal `expectedWarnings[]` as a set. Every one of the ten rules fires at least once. |
| `layer2-valid.json` | With the specified `allowTbd`, match `expectedDocument`, optional `expectedTbdPaths`, reference resolution, and the round trip through `formatSpecJiku`. |
| `layer2-invalid.json` | Require `valid === false` and a diagnostic for every entry in `expectedCodes`. |

## 5. Core diagnostics

A `JikuDiagnostic` has `code`, `severity` (`error`, `warning`, or `info`), `message`, and optional `path` and `span`.

| Lexer diagnostic | Condition |
| --- | --- |
| `JIKU_LEX_FENCE_HEADER` | Extra token after the language hint on the opening fence line |
| `JIKU_LEX_UNTERMINATED_FENCE` | EOF before a matching closing fence |
| `JIKU_LEX_UNTERMINATED_ESCAPE` | Escape cut off at end of line or file |
| `JIKU_LEX_INVALID_UNICODE` | Invalid four-digit hex escape |
| `JIKU_LEX_INVALID_ESCAPE` | Unknown JSON escape |
| `JIKU_LEX_UNTERMINATED_STRING` | End of line or file before closing quote |
| `JIKU_LEX_CONTROL_CHAR` | Unescaped ASCII C0 in a quoted string |
| `JIKU_LEX_LEADING_ZERO` | Leading zero in the integer part |
| `JIKU_LEX_UNEXPECTED_CHAR` | Unrecognized character outside a literal |

| Parser diagnostic group | Codes |
| --- | --- |
| Headers, blocks, sections, and trailing tokens | `JIKU_PARSE_SPEC_KEY`, `JIKU_PARSE_HEADER_CLOSE`, `JIKU_PARSE_SPEC_TITLE`, `JIKU_PARSE_BLOCK_TYPE`, `JIKU_PARSE_BLOCK_ID`, `JIKU_PARSE_BLOCK_CLOSE`, `JIKU_PARSE_BLOCK_TITLE`, `JIKU_PARSE_SECTION_EMPTY`, `JIKU_PARSE_SECTION_CLOSE`, `JIKU_PARSE_STRAY_SECTION`, `JIKU_PARSE_TOPLEVEL_STMT`, `JIKU_PARSE_STATEMENT`, `JIKU_PARSE_TRAILING_TOKENS` |
| Keys, values, containers, and nesting depth | `JIKU_PARSE_IDENT`, `JIKU_PARSE_KEY`, `JIKU_PARSE_KEY_SEGMENT`, `JIKU_PARSE_PROP_EQ`, `JIKU_PARSE_NUMBER`, `JIKU_PARSE_VALUE`, `JIKU_PARSE_LIST_OPEN`, `JIKU_PARSE_LIST_SEP`, `JIKU_PARSE_LIST_CLOSE`, `JIKU_PARSE_OBJECT_OPEN`, `JIKU_PARSE_OBJECT_EQ`, `JIKU_PARSE_OBJECT_SEP`, `JIKU_PARSE_OBJECT_CLOSE`, `JIKU_PARSE_TUPLE_OPEN`, `JIKU_PARSE_TUPLE_SEP`, `JIKU_PARSE_TUPLE_CLOSE`, `JIKU_PARSE_MAX_DEPTH` |
| Transitions, relations, rules, and journeys | `JIKU_PARSE_EDGE_NODE`, `JIKU_PARSE_EDGE_EXIT`, `JIKU_PARSE_JOIN_MIXED`, `JIKU_PARSE_EDGE_ARROW`, `JIKU_PARSE_EDGE_TO`, `JIKU_PARSE_EDGE_LABEL`, `JIKU_PARSE_CARDINALITY`, `JIKU_PARSE_REL_LPAREN`, `JIKU_PARSE_REL_RPAREN`, `JIKU_PARSE_REL_DASH`, `JIKU_PARSE_REL_TO`, `JIKU_PARSE_REL_COLON`, `JIKU_PARSE_REL_LABEL`, `JIKU_PARSE_JOURNEY_HASH`, `JIKU_PARSE_JOURNEY_ID`, `JIKU_PARSE_JOURNEY_TITLE`, `JIKU_PARSE_JOURNEY_COLON`, `JIKU_PARSE_JOURNEY_STEP` |
| ER, state, CRUD, and permission directives | `JIKU_PARSE_COL_NAME`, `JIKU_PARSE_COL_COLON`, `JIKU_PARSE_COL_TYPE`, `JIKU_PARSE_COL_NULLABLE`, `JIKU_PARSE_GROUP_OPEN`, `JIKU_PARSE_GROUP_IDENT`, `JIKU_PARSE_GROUP_SEP`, `JIKU_PARSE_GROUP_CLOSE`, `JIKU_PARSE_INDEX_NAME`, `JIKU_PARSE_INDEX_EXPR`, `JIKU_PARSE_INDEX_BODY`, `JIKU_PARSE_FK_ARROW`, `JIKU_PARSE_FK_TARGET`, `JIKU_PARSE_STATE_NAME`, `JIKU_PARSE_STATE_DESC`, `JIKU_PARSE_CRUD_RESOURCE`, `JIKU_PARSE_CRUD_COLON`, `JIKU_PARSE_CRUD_OPS`, `JIKU_PARSE_CRUD_EMPTY`, `JIKU_PARSE_PERM_ROLE`, `JIKU_PARSE_PERM_EQ`, `JIKU_PARSE_PERM_LEVEL` |
| Pipe rows and separators | `JIKU_PARSE_PIPE_EMPTY`, `JIKU_PARSE_PIPE_SEP_CELL`, `JIKU_PARSE_PIPE_ARROW_DUP`, `JIKU_PARSE_PIPE_TRAILING`, `JIKU_PARSE_PIPE_CLOSE` |

The [block diagnostics](blocks.en.md#diagnostic-codes) cover Layer 2 conversion, semantic validation, and schema violations.

## 6. Git integration

The repository's `.gitattributes` sets `*.jiku diff=jiku`. Configure the local diff driver once to include the enclosing block or section in `@@` hunk headers.

```sh
git config diff.jiku.xfuncname '^(\[\[?.+\]\]?)'
```
