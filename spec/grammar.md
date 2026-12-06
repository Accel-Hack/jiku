# Jiku v1.0 の構文

[設計原則](#1-設計原則なぜ-jiku-か) · [字句と型](#2-字句規則と型体系) · [EBNF と正規形](#3-ebnf-形式文法core-layer-1) · [診断コード](#4-診断コードcore-layer-1) · [ツール連携](#5-ツール連携参考) · [ブロック仕様](./blocks.md)

1 ファイル（拡張子 `.jiku`、メディアタイプ `text/vnd.jiku`）が 1 ページを表します。文書バージョンは `version = 1` です。UTF-8 を使い、正規形の改行は LF です。仕様ページの入力上限は 1,000,000 文字です。

## 1. 設計原則（なぜ Jiku か）

仕様書には「散文（背景・手順）」「構造データ（DB・API・表・判定表）」「関係（状態遷移・画面遷移・ジョブ依存・CRUD）」の 3 種が混在します。Jiku は次の 6 原則で既存フォーマットの弱点を解消します。

1. **Zero-Indent Flat Framing（インデント 0 構造）**: ページ `[spec KEY]`・ブロック `[[type #id]]`・子要素 `[kind #id]` をすべて正規形では列 0 で宣言し（通常の行では入力時の行頭空白を許容、生テキストフェンス閉じ行のみ列 0 必須）、深いネストもドットパス（`display.menu_group`）とドット ID（`[step #job_id.step_id]`）でフラットに記述する。移動や再編で空白ノイズ diff が出ない。
2. **Identity-First（不変 ID ファースト）**: ブロックと主要エンティティに不変 ID（`#id`）を第一級構文として持たせ、改題や並べ替えでも参照リンクとレビューコメントが切れず、AST 差分で「改題」「順序移動」「値変更」を正確に識別できる。
3. **1 Fact Per Line（1 変更 = 1 行 diff）**: カラム・外部キー・状態遷移・ジョブ合流・CRUD 操作・パイプ表の行を 1 事実 1 行で記述し、スペース縦揃えを禁止する。複数行リスト・オブジェクトは末尾カンマを正規形として必須にする。
4. **仕様書専用の 4 つの第一級リテラル**: 生テキストフェンス（`"""lang ... """`）、型付き参照（`&SPEC#id` / `&code:...` / `&asset:...`）、未決マーカー（`? "確認事項"`）、関係演算子（`->` / `--` / `=>` / `&` / `|`）。
5. **厳格な型と正規形（Canonical Form）**: 自由文字列は必ず `"..."` とし、YAML の暗黙型変換（`NO`・`on`・コロン入り文章の誤解釈）やパイプ表の独自エスケープを構文レベルで排除する。フォーマッタ（`formatSpecJiku`）により人間・AI の混在編集でも表現ゆれゼロを保つ。
6. **2 層分離と共通データモデル**: 外部依存ゼロの汎用コア（Layer 1）と、38 種ブロックのアダプター＆厳格バリデーション（Layer 2）に分離し、仕様ページのデータモデル（`SpecDocument` JSON）と 1:1 に対応する。

### 1.1 既存フォーマットとの比較（YAML / JSON / TOML / Markdown）

| 観点 | Jiku v1.0 | TOML v1.0 | YAML 1.2 | JSON | Markdown (GFM) |
| --- | --- | --- | --- | --- | --- |
| インデント非依存・ブロック移動 diff | ◎（列 0 フラット） | ○（テーブルは列 0） | ×（インデント変動で全面 diff） | △（ネスト依存） | ◎ |
| `null` と未決マーカー（`? "確認中"`） | ◎（両方第一級） | ×（**`null` 自体が不在**） | △（`null` のみ、未決構文なし） | △（`null` のみ） | × |
| 深いネスト・配列の記述性 | ◎（`[[block #id]]` + `[child #id]`） | ×（`[[a.b.c]]` ヘッダ地獄） | △（深層インデント） | △（括弧とカンマ過多） | ×（構造スキーマなし） |
| 複数行インラインオブジェクト | ◎（末尾カンマ付き複数行可） | ×（**仕様上禁止**） | ○ | ○（末尾カンマ不可） | × |
| 遷移図・ER 図・ジョブ合流・CRUD | ◎（1 行専用構文） | ×（属性の羅列で 4〜5 倍冗長） | ×（同左） | ×（同左） | ×（図表の静的検証不可） |
| 表・判定表の横読み性＋1 行 diff | ◎（厳格値パイプ表＋縦揃え禁止） | ×（配列の配列で読みにくい） | ×（同左） | ×（同左） | △（縦揃えで全行 diff・エスケープ脆弱） |
| 不変 `#id`・型付き参照 `&...` | ◎（第一級構文・Semantic Diff 対応） | ×（単なる文字列） | ×（アンカーは再利用専用） | × | × |
| 言語ヒント付き生テキストフェンス | ◎（`"""markdown`・動的 `""""`） | △（言語ヒントなし・`"""` 衝突） | △（ブロック直下インデント必須） | ×（`\n` エスケープ地獄） | ◎（コードブロック） |
| 暗黙型変換の罠のなさ・決定論的正規形 | ◎（自由文字列は必ずクォート） | ○ | ×（`NO`/`on`/時刻/コロン罠） | ◎ | × |

#### なぜ TOML だけでは仕様書フォーマットとして足りないのか

TOML は設定ファイル（`Cargo.toml` / `pyproject.toml`）として優れていますが、設計仕様書を記述・検証・差分レビューする用途では次の 6 つの構造的ギャップがあります。

1. **`null` 不在・未決表現 `?` 不可**: TOML v1.0 仕様に `null` が存在せず、nullable 既定値や「仕様上の未決（TBD）」を空文字と区別して機械検証できない。
2. **深い配列・階層のヘッダ地獄**: 物理 ER 図（ブロック → テーブル → カラム）やジョブフロー（ブロック → ジョブ → ステップ）のように 3 階層以上の配列が頻出する仕様書では、`[[blocks.tables.columns]]` のような反復ヘッダが肥大化する。
3. **グラフ・表・判定表の表現力不足**: 状態遷移（`draft -> confirmed : "確定"`）、ジョブ合流（`a & b -> c`）、物理カラム（`col id : uuid!`）、パイプ表（`| "Role" | "Action" |`）、判定表（`| "条件" => "結果" |`）がすべてキー＝値の羅列になり、行数が 4〜5 倍に膨らむ。
4. **インラインテーブルの複数行化禁止**: TOML v1.0 では `{ a = 1, b = 2 }` を改行できず、属性数が増えると横長行になるか別テーブルへ切り出す必要が生じる。
5. **不変 `#id` と型付き参照 `&...` の不在**: 見出し変更やブロック並べ替えを AST で追跡する仕組みがなく、仕様間リンク（`&SPEC#block`）や実装リンク（`&code:...`）を構文レベルで静的検査できない。
6. **言語付き生テキストフェンスの不在**: `"""markdown` や `"""mermaid` のように埋め込み言語を明示できず、本文内に `"""` 単独行を含む場合に引用符数を動的に増やす（`""""`）仕組みがない。

---

## 2. 字句規則と型体系

| 要素 | 記法 | 規則・補足 |
| --- | --- | --- |
| コメント | `// コメント` | 行末まで。`#` は ID 記号専用とする。コメントは非セマンティック扱いであり、正規フォーマット（`formatSpecJiku`）や `SpecDocument` 往復では保持されない |
| 単一行文字列 | `"任意の文字列"` | JSON（RFC 8259）互換エスケープ（`\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX`）。生の ASCII 制御文字（`U+0000`–`U+001F`）は禁止。自由テキストは必ずクォート |
| 生テキストフェンス | `"""markdown` ... `"""` | 3 個以上の `"` で開閉。本文インデント 0・エスケープ不要。本文内に `"""` 単独行がある場合は 4 個以上（`""""`）を使用。閉じフェンス直前の改行 1 つは区切り扱い |
| 数値 | `42`, `-1`, `3.14`, `1.5e-2` | JSON / TOML 互換の IEEE 754 有限数（先頭ゼロ `01`・`-01` は禁止） |
| 真偽値 / null | `true`, `false`, `null` | 小文字リテラルのみ（`yes`/`no`/`on`/`off` は禁止） |
| シンボル（識別子） | `active`, `aws.s3`, `CASCADE` | 英字または `_` 始まり、`[A-Za-z0-9_-]` とドット修飾子。enum・状態名・ID のみに使用（`->` の直前では `-` を識別子に含めない） |
| 型付き参照リテラル | `&REV-001#permissions`, `&code:src/a.ts#L10`, `&asset:ui.png` | `&` 直後に英字または `_` が続くトークン。`&SPEC` → `spec://SPEC`、`&code:` → `code://`、`&asset:` → アセットファイル名、`&http://`/`&https://`（大小文字無視）→ そのまま URL へ解決（正規出力では `http(s)://` は常に `"..."`、`spec://`・`code://`・`asset:` も `\|` 等を含む場合は `"..."` へ自動フォールバック） |
| 未決リテラル（TBD） | `?` または `? "SRE と確認中"` | 未確定の仕様値を明示。下書き診断（`allowTbd: true`）では未決一覧へ収集し、厳格パース／保存（`allowTbd: false`）では行・列付きエラーで未決の残存を防ぐ |
| リスト / タプル | `[a, b]`, `(50, 78, 30, 8)` | 複数行リストは末尾カンマ可（正規形では 1 要素 1 行＋末尾カンマ）。タプルは座標・hotspot 等に使用 |
| オブジェクト | `{ k = v, a.b = v }` | 出現順保持・ドットパス対応・複数行／末尾カンマ対応・クォートキー可（例: `"application/json"`） |
| パイプ表行・区切り行 | `\| "列1" \| "列2" \|`, `\| --- \| --- \|`, `\| "条件" => "結果" \|` | 各セルは厳格な Jiku 値（`InlineValue`、セル直下の生フェンス除く）。字句解析は 100% 文脈自由のまま、セル内の `\|`・`//`・`---`・`=>`・`? "TBD"`・`&REF` を独自エスケープなしで 100% ロスレス表現。区切り行の `---` は 3 個以上の連続ハイフン（`dash3` トークン） |

### ソフトキーワード（予約語非衝突）

ディレクティブキーワード（`col`・`index`・`fk`・`state`・`crud`・`perm`・`journey`・`row`）は**文脈依存キーワード**です。後ろに `=` または `.` が続く場合は通常の属性代入（例: `state = "open"`, `index.name = "idx"`）として解釈されるため、属性名と衝突しません。

---

## 3. EBNF 形式文法（Core Layer 1）

Core Layer 1 は外部依存ゼロの汎用構文であり、他言語でのパーサー実装（Rust / Go / Python / Tree-sitter 等）は本節の文法と 3.3 節の正規形規約に従います。

### 3.1 構文規則（Syntactic Grammar）

```ebnf
Document      := Newline* DocHeader? PropertyStmt* Block* EOF ;

DocHeader     := "[" "spec" "#"? Ident "]" String InlineObject? ( Newline+ | EOF ) ;
Block         := "[[" Ident "#" DottedIdent "]]" String InlineObject? ( Newline+ | EOF )
                 Statement* Section* ;
                 (* "[[" と "]]" は空白を挟まない隣接 2 文字の "[" / "]" でなければならない *)
Section       := "[" ( Ident ( "#" DottedIdent | String )? | "#" DottedIdent | String ) "]"
                 String? InlineObject? ( Newline+ | EOF )
                 Statement* ;

Statement     := ( PropertyStmt
                 | EdgeStmt
                 | RelationStmt
                 | RuleStmt
                 | ColumnStmt
                 | IndexStmt
                 | FkStmt
                 | StateStmt
                 | CrudStmt
                 | PermStmt
                 | JourneyStmt
                 | RowStmt
                 | PipeRowStmt
                 | PipeSepStmt ) ( Newline+ | EOF ) ;

PropertyStmt  := KeyPath "=" Value ;
KeyPath       := KeySegment ( "." KeySegment )* ;
KeySegment    := Ident | String ;
DottedIdent   := Ident ( "." Ident )* ;
IdentGroup    := "(" ( Ident ( "," Ident )* ","? )? ")" ;
                 (* 単一行のみ。括弧内で改行を読み飛ばさない。Layer 2 では index / fk に 1 列以上を必須とする *)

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
Cardinality   := (* Layer 1: "(" と ")" の間の空でないトークン列（同一行内）。
                    Layer 2 の論理 data_model では "0..1" | "1" | "0..*" | "1..*" に制約 *) ;

RuleStmt      := SingleLineList "=>" ( List | Value ) InlineObject? ;
                 (* 左辺のリストは改行を跨げず、隣接 "[[" で始めることもできない（Block ヘッダが優先） *)

ColumnStmt    := "col" Ident ":" ColType ( "!" | "?" )
                 ( InlineObject String? | String InlineObject? )? ;
ColType       := String | BareColType ;
BareColType   := (* ":" 直後からトップレベル（"()" / "[]" のネスト深度 0）の "!" または "?" 直前までの
                    ソーススライス（前後空白除去）。通常の字句解析器を通過するため、字句規則外の文字
                    （<, >, ;, @, /, ' 等）や "//" を含む型は String（"..."）でクォートする必要がある *) ;

IndexStmt     := "index" Ident ( IdentGroup | "expr" String ) InlineObject? ;
FkStmt        := "fk" IdentGroup "->" Ident IdentGroup InlineObject? ;
StateStmt     := "state" NodeRef String InlineObject? ;
CrudStmt      := "crud" Ident ":" ( Ident | String ) ( "," Ident ":" ( Ident | String ) )* ","? ;
PermStmt      := "perm" Ident "=" ( Ident | String ) ;
JourneyStmt   := "journey" "#" Ident String ":" Ident ( "->" Ident )* InlineObject? ;
                 (* Layer 2 の screen_flow では 2 ステップ以上を必須とする *)
RowStmt       := "row" List ;

PipeRowStmt   := "|" InlineValue ( "|" InlineValue )*
                 ( "=>" ( InlineValue ( "|" InlineValue )* )? )?
                 "|" InlineObject? ;
PipeSepStmt   := "|" Dash3 ( "|" Dash3 )*
                 ( "=>" ( Dash3 ( "|" Dash3 )* )? )?
                 "|" ;

Value         := RawFence | InlineValue ;
InlineValue   := String | Number | Boolean | Null | Tbd | RefLiteral
               | DottedIdent | List | Tuple | InlineObject ;
                 (* true / false / null は直後に "." が続かない場合のみ Boolean / Null と解釈する。
                    例: true.foo は symbol("true.foo")、true = 1 は KeySegment("true") として受理する *)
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

> **パイプ行末尾属性 `{ ... }` とインラインオブジェクトセル `| { ... } |` の判別規則**:
> パイプ行で `|` の直後に `{` が現れた場合、直後のインラインオブジェクトを先読みし、さらにその直後に `|` または `=>` が続くなら「オブジェクト型のセル値」、それ以外（改行・コメント・EOF）なら「行末の付属属性（`attrs`）」として決定論的に判別します。また、パイプ行のセル直下には `RawFence` を置けず `InlineValue` のみを許可します（直下に `"""` がある場合は `JIKU_PARSE_VALUE` を報告。改行を含むセル文字列は `\n` エスケープで記述し、正規出力では全セルをインライン 1 行へ正規化します）。

### 3.2 字句規則（Lexical Grammar）

字句解析の前処理として、先頭の任意 UTF-8 BOM（`\uFEFF`）を除去し、`\r\n` および `\r` をすべて `\n` に正規化します。通常の行では行頭の水平空白（`" "` / `"\t"`）もトークン区切りとして読み飛ばします（インデント 0 は**正規形**および生テキストフェンスの**閉じ行**に対する要件です）。コンテナ（`[...]`・`{...}`・`(...)`）の内部では `Newline` トークンを読み飛ばします（区切りには必ず `,` を要します）。

```ebnf
Whitespace    := ( " " | "\t" )+ ;                 (* トークン区切りとしてスキップ。非 ASCII 空白は対象外 *)
Newline       := "\n" ;
Comment       := "//" [^\n]* ;                     (* 非セマンティック・行末までスキップ *)

Ident         := IdentStart IdentPart* ;
IdentStart    := [A-Za-z_] ;
IdentPart     := [A-Za-z0-9_] | "-" (?= [^>] ) ;   (* "->" の直前でハイフンを止める *)

Boolean       := "true" | "false" ;                (* 字句上は Ident。構文解析時に値位置かつ後続 "." なしで判別 *)
Null          := "null" ;                          (* 同上 *)

Number        := "-"? ( "0" | [1-9] [0-9]* ) ( "." [0-9]+ )? ( [eE] [+-]? [0-9]+ )? ;

String        := '"' ( [^"\\\u0000-\u001F] | EscapeSeq )* '"' ;
EscapeSeq     := "\\" ( '"' | "\\" | "/" | "b" | "f" | "n" | "r" | "t"
                      | "u" HexDigit HexDigit HexDigit HexDigit ) ;
HexDigit      := [0-9A-Fa-f] ;

RawFence      := FenceOpen FenceLang? [ \t]* "\n" FenceBody FenceClose ;
FenceOpen     := '"""' '"'* ;                      (* N >= 3 個の連続した '"' *)
FenceLang     := [^ \t\n]+ ;                       (* 任意の言語ヒント（markdown / mermaid / sql 等） *)
FenceBody     := ( [^\n]* "\n" )* ;                (* 閉じフェンス行と完全一致しない行の列 *)
FenceClose    := (* 列 0 始まりで FenceOpen と同数 N 個の '"' ＋ 任意の行末空白 [ \t]* のみで構成される行 *) ;

RefLiteral    := "&" IdentStart RefBodyChar* ;     (* 後ろが IdentStart でない "&" は二項 AND 演算子 *)
RefBodyChar   := [^\u0000-\u0020\u007F,\]}){|"'] ; (* C0 制御文字・SP・DEL・区切り記号以外の任意文字 *)

DotDot        := ".." ;                            (* 多重度 0..1 / 0..* / 1..* 等の 2 連続ドット *)
Dash2         := "--" ;                            (* 論理 ER 演算子 *)
Dash3         := "---" "-"* ;                      (* パイプ区切りセル（3 個以上の連続ハイフン） *)
Arrow         := "->" ;
FatArrow      := "=>" ;
```

> **生テキストフェンスの改行・空行規則**:
> 閉じフェンス行直前の改行 1 つは区切り記号であり値には含めません（本文行の配列 `bodyLines` を `\n` で結合した文字列が値となります）。そのため空フェンス `"""\n"""`（`bodyLines = []`）と空行 1 行の `"""\n\n"""`（`bodyLines = [""]`）はいずれも空文字 `""` になり、改行 1 文字 `"\n"` は `"""\n\n\n"""`（`bodyLines = ["", ""]`）として正規化・ロスレス往復します。

### 3.3 正規形規約（Canonical Formatting Rules）

`formatJikuCore` / `formatSpecJiku` が生成する正規形（Canonical Form）は次の決定論的規則に従い、**任意の有効文書に対して `format(parse(format(doc))) === format(doc)`（厳格なべき等性）**を保証します（なお `//` コメントは AST／`SpecDocument` に保持されない非セマンティック要素のため、正規化出力には含まれません）。

1. **改行・終端**: UTF-8（BOM なし）、改行はすべて LF（`\n`）、ファイル末尾に改行を 1 つ置く。
2. **インデント 0 フレーミング**: `[spec KEY]`・`[[type #id]]`・`[section]`・すべてのステートメントは列 0 始まり。ブロック間は空行 1 行で区切る。本文を持たない同種セクションが連続する場合（例: `[role #a]` / `[role #b]`）は空行を入れずに連続配置する。
3. **文字列と生テキストフェンス**:
   - 通常プロパティ値で改行を含む文字列（または `raw: true`）は生テキストフェンスで出力する（ただし `\r` を含む場合は JSON クォート文字列へフォールバック）。
   - インライン文脈（オブジェクト内・リスト内・パイプセル内・タプル内）の文字列は常に単一行 JSON クォート文字列とする。
   - 生テキストフェンスの引用符数 $N$ は、本文中の「`"` のみ（行末空白除く）で構成される行」の最大長を $M$ としたとき $\max(3, M + 1)$ を選ぶ。
4. **リストとオブジェクト**:
   - 空リストは `[]`、空オブジェクトは `{}`。
   - インラインリストは「全要素が単純値かつ非文字列で 8 要素以下」または「全要素が単純値で 4 要素以下かつ 1 行長 72 文字以下」のときに 1 行出力する。それ以外は 2 スペースインデント・1 要素 1 行・**末尾カンマ必須**で出力する。
   - 複数行オブジェクトは 2 スペースインデント・1 エントリ 1 行・**末尾カンマ必須**で出力する。付属属性（エッジ・カラム・パイプ行末尾等）は `{ k = v, ... }` のインライン形式とする。
5. **パイプ表の正規形（`table` / `decision_table`）**:
   - `table` と `decision_table` は常にパイプ表構文でシリアライズする。
   - セル区切りは常に単一スペース挟みの ` | `（行頭 `| `・行末 ` |`）、条件と結果の区切りは ` => ` とし、**列幅合わせのスペース縦揃えを禁止**する。
   - 区切り行の各列は常に 3 本ハイフン `---` に正規化する。各行のセルはインライン出力するため、**1 行（1 ルール）= 厳密 1 行 diff** を維持する。
   - `decision_table` で `outcome_columns` が未指定（`undefined`）の場合は `| "条件1" | "条件2" => |` と `| --- | --- => --- |` を出力し、明示指定（例: `outcome_columns = ["結果"]`）の `| "条件1" | "条件2" => "結果" |` と 100% ロスレスに区別する。
   - 入力互換として、旧来の `columns = [...]` ＋ `row [...]`、`conditions = [...]` ＋ `[...] => [...]`、`[rows]` / `[rules]` セクションも引き続き受理し、フォーマット時に正規のパイプ表へ統一する。

---

## 4. 診断コード（Core Layer 1）

すべての診断オブジェクト（`JikuDiagnostic`）は `{ code, severity, message, path?, span? }` の構造を持ちます。`span` は 1-based の `line` / `col` と 0-based の `offset` を返します（リファレンス TypeScript 実装の `col` / `offset` は UTF-16 コード単位。`spec/conformance/invalid.json` フィクスチャは他言語実装との互換性のためエラー位置手前を ASCII 文字で構成しています）。

<a name="layer-1-字句解析エラーjiku_lex_"></a>

### 4.1 字句解析エラー（`JIKU_LEX_*`）

| コード | 発生条件 |
| --- | --- |
| `JIKU_LEX_FENCE_HEADER` | 生テキストフェンス開始行（`"""lang`）に言語ヒント以外の余分なトークンがある |
| `JIKU_LEX_UNTERMINATED_FENCE` | 生テキストフェンスが EOF まで閉じられていない |
| `JIKU_LEX_UNTERMINATED_ESCAPE` | 単一行文字列内の `\` が行末または EOF で途切れている |
| `JIKU_LEX_INVALID_UNICODE` | `\uXXXX` エスケープの 16 進 4 桁が不正 |
| `JIKU_LEX_INVALID_ESCAPE` | 未定義のエスケープシーケンス（`\"` / `\\` / `\/` / `\b` / `\f` / `\n` / `\r` / `\t` / `\uXXXX` 以外） |
| `JIKU_LEX_UNTERMINATED_STRING` | 単一行文字列が改行または EOF までに `"` で閉じられていない |
| `JIKU_LEX_CONTROL_CHAR` | 単一行文字列内に未エスケープの ASCII 制御文字（`U+0000`–`U+001F`）が含まれている |
| `JIKU_LEX_LEADING_ZERO` | 数値リテラルの整数部に先頭ゼロ（`01`, `-01` 等）が含まれている |
| `JIKU_LEX_UNEXPECTED_CHAR` | 字句規則に存在しない文字がリテラル外に出現した |

<a name="layer-1-構文解析エラーjiku_parse_"></a>

### 4.2 構文解析エラー（`JIKU_PARSE_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書・ブロック・セクション | `JIKU_PARSE_SPEC_KEY`, `JIKU_PARSE_HEADER_CLOSE`, `JIKU_PARSE_SPEC_TITLE`, `JIKU_PARSE_BLOCK_TYPE`, `JIKU_PARSE_BLOCK_ID`, `JIKU_PARSE_BLOCK_CLOSE`, `JIKU_PARSE_BLOCK_TITLE`, `JIKU_PARSE_SECTION_EMPTY`, `JIKU_PARSE_SECTION_CLOSE`, `JIKU_PARSE_STRAY_SECTION`, `JIKU_PARSE_TOPLEVEL_STMT`, `JIKU_PARSE_STATEMENT`, `JIKU_PARSE_TRAILING_TOKENS` | ヘッダ・ブロック・セクション枠組の構文不備、ブロック前の孤立セクション／非属性文、行末の余剰トークン |
| 属性・値・コンテナ・深度制限 | `JIKU_PARSE_IDENT`, `JIKU_PARSE_KEY`, `JIKU_PARSE_KEY_SEGMENT`, `JIKU_PARSE_PROP_EQ`, `JIKU_PARSE_NUMBER`, `JIKU_PARSE_VALUE`, `JIKU_PARSE_LIST_OPEN`, `JIKU_PARSE_LIST_SEP`, `JIKU_PARSE_LIST_CLOSE`, `JIKU_PARSE_OBJECT_OPEN`, `JIKU_PARSE_OBJECT_EQ`, `JIKU_PARSE_OBJECT_SEP`, `JIKU_PARSE_OBJECT_CLOSE`, `JIKU_PARSE_TUPLE_OPEN`, `JIKU_PARSE_TUPLE_SEP`, `JIKU_PARSE_TUPLE_CLOSE`, `JIKU_PARSE_MAX_DEPTH` | キーパス・値リテラル・`[...]`・`{...}`・`(...)` の構文不備およびネスト深度上限超過 |
| 遷移・関連・ルール・経路 | `JIKU_PARSE_EDGE_NODE`, `JIKU_PARSE_EDGE_EXIT`, `JIKU_PARSE_JOIN_MIXED`, `JIKU_PARSE_EDGE_ARROW`, `JIKU_PARSE_EDGE_TO`, `JIKU_PARSE_EDGE_LABEL`, `JIKU_PARSE_CARDINALITY`, `JIKU_PARSE_REL_LPAREN`, `JIKU_PARSE_REL_RPAREN`, `JIKU_PARSE_REL_DASH`, `JIKU_PARSE_REL_TO`, `JIKU_PARSE_REL_COLON`, `JIKU_PARSE_REL_LABEL`, `JIKU_PARSE_RULE_ARROW`, `JIKU_PARSE_JOURNEY_HASH`, `JIKU_PARSE_JOURNEY_ID`, `JIKU_PARSE_JOURNEY_TITLE`, `JIKU_PARSE_JOURNEY_COLON`, `JIKU_PARSE_JOURNEY_STEP` | `->`（AND/OR 混在禁止）・`--`・`=>`・`journey` の構文不備 |
| ER・状態・マトリクス文 | `JIKU_PARSE_COL_NAME`, `JIKU_PARSE_COL_COLON`, `JIKU_PARSE_COL_TYPE`, `JIKU_PARSE_COL_NULLABLE`, `JIKU_PARSE_GROUP_OPEN`, `JIKU_PARSE_GROUP_IDENT`, `JIKU_PARSE_GROUP_SEP`, `JIKU_PARSE_GROUP_CLOSE`, `JIKU_PARSE_INDEX_NAME`, `JIKU_PARSE_INDEX_EXPR`, `JIKU_PARSE_INDEX_BODY`, `JIKU_PARSE_FK_ARROW`, `JIKU_PARSE_FK_TARGET`, `JIKU_PARSE_STATE_NAME`, `JIKU_PARSE_STATE_DESC`, `JIKU_PARSE_CRUD_RESOURCE`, `JIKU_PARSE_CRUD_COLON`, `JIKU_PARSE_CRUD_OPS`, `JIKU_PARSE_CRUD_EMPTY`, `JIKU_PARSE_PERM_ROLE`, `JIKU_PARSE_PERM_EQ`, `JIKU_PARSE_PERM_LEVEL` | `col` / `index` / `fk` / `state` / `crud` / `perm` ディレクティブの構文不備 |
| パイプ表・パイプ区切り行 | `JIKU_PARSE_PIPE_EMPTY`, `JIKU_PARSE_PIPE_SEP_CELL`, `JIKU_PARSE_PIPE_ARROW_DUP`, `JIKU_PARSE_PIPE_TRAILING`, `JIKU_PARSE_PIPE_CLOSE` | 空パイプ行、区切り行の非 `---` セル、`=>` 重複、閉じ `\|` 後の不正トークン、行末 `\|` 欠落 |

> Layer 2（文書変換・全 38 種ブロック意味検証・スキーマ検証）の診断コード一覧は [spec/blocks.md](./blocks.md#診断コード一覧) を参照してください。

---

## 5. ツール連携（参考）

<a name="71-git-diff-でのハンクヘッダ自動表示"></a>

### 5.1 `git diff` でのハンクヘッダ自動表示

リポジトリルートの `.gitattributes` に `*.jiku diff=jiku` を設定済みです。ローカル Git で以下を 1 回設定すると、`git diff` の `@@` ヘッダに変更対象の `[[block #id]]` や `[section #id]` が自動表示されます。

```sh
git config diff.jiku.xfuncname '^(\[\[?.+\]\]?)'
```
