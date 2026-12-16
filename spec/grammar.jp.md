# Jiku v1.0 の構文

[English](grammar.en.md) · [日本語](grammar.jp.md)

[設計原則](#1-設計原則なぜ-jiku-か) · [字句と型](#2-字句規則と型体系) · [EBNF と正規形](#3-ebnf-形式文法core-layer-1) · [AST と適合テスト](#4-ast-データモデルとコンフォーマンススイート) · [診断コード](#5-診断コードcore-layer-1) · [ツール連携](#6-ツール連携参考) · [レイヤー設計](./layers.jp.md) · [ブロック仕様](./blocks.jp.md) · [変換・カタログ仕様](./lowering.jp.md) · [参照と名前解決](./references.jp.md) · [ツール連携仕様](./tooling.jp.md) · [適合性・運用仕様](./governance.jp.md)

1 ファイル（拡張子 `.jiku`、メディアタイプ `text/vnd.jiku`）が 1 ページを表します。文書バージョンは `version = 1` です。UTF-8 を使い、正規形の改行は LF です。仕様ページの入力上限は 1,000,000 文字です。

## 1. 設計原則（なぜ Jiku か）

仕様書には「散文（背景・手順）」「構造データ（DB・API・表・判定表）」「関係（状態遷移・画面遷移・ジョブ依存・CRUD）」の 3 種が混在します。Jiku は、**AI が書きやすく・複数人/複数 AI で衝突せずマージでき・人間にはレンダリング結果とビジュアル差分で提示でき・0 トークンで機械検証できる**仕様書 IR を目指し、次の 6 原則で既存フォーマットの弱点を解消します。採用しない機能とその理由は [rationale.md](./rationale.jp.md) にまとめています。

1. **Zero-Indent Flat Framing（インデント 0 構造）**: ページ `[spec KEY]`・ブロック `[[type #id]]`・子要素 `[kind #id]` をすべて正規形では列 0 で宣言し（通常の行では入力時の行頭空白を許容、生テキストフェンス閉じ行のみ列 0 必須）、深いネストもドットパス（`display.menu_group`）とドット ID（`[step #job_id.step_id]`）でフラットに記述する。移動や再編で空白ノイズやマージ衝突が起きにくい。
2. **Identity-First（不変 ID ファースト）**: ブロックと主要エンティティに不変 ID（`#id`）を第一級構文として持たせ、改題や並べ替えでも参照リンクとレビューコメントが切れず、AST 差分とビジュアル差分で「改題」「順序移動」「値変更」を正確に識別・描画できる。
3. **1 Fact Per Line（1 事実 1 行）**: カラム・外部キー・状態遷移・ジョブ合流・CRUD 操作・パイプ表の行を 1 事実 1 行で記述し、スペース縦揃えを禁止する。複数行リスト・オブジェクトは末尾カンマを正規形として必須にし、複数人や複数 AI エージェントの並走編集でもマージ衝突を抑える。
4. **仕様書専用の 4 つの第一級リテラル**: 生テキストフェンス（`"""lang ... """`）、型付き参照（`&SPEC#id` / `&code:...` / `&asset:...`）、未決マーカー（`? "確認事項"`）、関係演算子（`->` / `--` / `=>` / `&` / `|`）。
5. **厳格な型と正規形（Canonical Form）**: 正規形では単一行の自由文字列を `"..."` とし、YAML の暗黙型変換（`NO`・`on`・コロン入り文章の誤解釈）やパイプ表の独自エスケープを構文レベルで排除する。フォーマッタ（`formatSpecJiku`）により人間・AI の混在編集でも表現ゆれゼロを保つ。
6. **4 層 + レジストリ分離と共通データモデル**: 外部依存ゼロの汎用コア（Layer 1）、文書プロトコル（Layer 2）、相互独立のブロックパック（Layer 3: `base` / `software` / `embedded`）、外部語彙レジストリ（Layer 3+）、ツール／表示（Layer 4）に分離し（[layers.md](./layers.jp.md)）、仕様ページのデータモデル（`SpecDocument` JSON）と 1:1 に対応する。

### 1.1 既存フォーマットとの比較（YAML / JSON / TOML / Markdown）

| 観点 | Jiku v1.0 | TOML v1.0 | YAML 1.2 | JSON | Markdown (GFM) |
| --- | --- | --- | --- | --- | --- |
| インデント非依存・ブロック移動 diff | ◎（列 0 フラット） | ○（テーブルは列 0） | ×（インデント変動で全面 diff） | △（ネスト依存） | ◎ |
| `null` と未決マーカー（`? "確認中"`） | ◎（両方第一級） | ×（**`null` 自体が不在**） | △（`null` のみ、未決構文なし） | △（`null` のみ） | × |
| 深いネスト・配列の記述性 | ◎（`[[block #id]]` + `[child #id]`） | ×（`[[a.b.c]]` ヘッダ地獄） | △（深層インデント） | △（括弧とカンマ過多） | ×（構造スキーマなし） |
| 複数行インラインオブジェクト | ◎（末尾カンマ付き複数行可） | ×（**仕様上禁止**） | ○ | ○（末尾カンマ不可） | × |
| 遷移図・ER 図・ジョブ合流・CRUD | ◎（1 行エッジ・ドットパス構文） | ×（属性の羅列で 4〜5 倍冗長） | ×（同左） | ×（同左） | ×（図表の静的検証不可） |
| 表・判定表の横読み性＋1 行 diff | ◎（厳格値パイプ表＋縦揃え禁止） | ×（配列の配列で読みにくい） | ×（同左） | ×（同左） | △（縦揃えで全行 diff・エスケープ脆弱） |
| 不変 `#id`・型付き参照 `&...` | ◎（第一級構文・Semantic Diff 対応） | ×（単なる文字列） | ×（アンカーは再利用専用） | × | × |
| 言語ヒント付き生テキストフェンス | ◎（`"""markdown`・動的 `""""`） | △（言語ヒントなし・`"""` 衝突） | △（ブロック直下インデント必須） | ×（`\n` エスケープ地獄） | ◎（コードブロック） |
| 暗黙型変換の罠のなさ・決定論的正規形 | ◎（シンボルと真偽値を区別） | ○ | ×（`NO`/`on`/時刻/コロン罠） | ◎ | × |

#### なぜ TOML だけでは仕様書フォーマットとして足りないのか

TOML は設定ファイル（`Cargo.toml` / `pyproject.toml`）として優れていますが、設計仕様書を記述・検証・差分レビューする用途では次の 6 つの構造的ギャップがあります。

1. **`null` 不在・未決表現 `?` 不可**: TOML v1.0 仕様に `null` が存在せず、nullable 既定値や「仕様上の未決（TBD）」を空文字と区別して機械検証できない。
2. **深い配列・階層のヘッダ地獄**: 物理 ER 図（ブロック → テーブル → カラム）やジョブフロー（ブロック → ジョブ → ステップ）のように 3 階層以上の配列が頻出する仕様書では、`[[blocks.tables.columns]]` のような反復ヘッダが肥大化する。
3. **グラフ・表・判定表の表現力不足**: 状態遷移（`draft -> confirmed : "確定"`）、無向関連（`tenant -- order : "所有する"`）、ジョブ合流（`a & b -> c`）、パイプ表（`| "Role" | "Action" |`）、判定表（`| "条件" => "結果" |`）がすべてキー＝値の羅列になり、行数が 4〜5 倍に膨らむ。
4. **インラインテーブルの複数行化禁止**: TOML v1.0 では `{ a = 1, b = 2 }` を改行できず、属性数が増えると横長行になるか別テーブルへ切り出す必要が生じる。
5. **不変 `#id` と型付き参照 `&...` の不在**: 見出し変更やブロック並べ替えを AST で追跡する仕組みがなく、仕様間リンク（`&SPEC#block`）や実装リンク（`&code:...`）を構文レベルで静的検査できない。
6. **言語付き生テキストフェンスの不在**: `"""markdown` や `"""mermaid` のように埋め込み言語を明示できず、本文内に `"""` 単独行を含む場合に引用符数を動的に増やす（`""""`）仕組みがない。

---

## 2. 字句規則と型体系

| 要素 | 記法 | 規則・補足 |
| --- | --- | --- |
| コメント | `// コメント` | 行末まで。`#` は ID 記号専用とする。コメントは意味を持たない。AST の `comments` に保持し、正規形にも残す（[第 3.5 節](#35-正規形規約canonical-formatting-rules) 規則 8）。`SpecDocument`（JSON）には含めない |
| 単一行文字列 | `"任意の文字列"` | JSON（RFC 8259）互換エスケープ（`\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX`）。生の ASCII 制御文字（`U+0000`–`U+001F`）は禁止。空白や区切り記号を含む単一行テキストはクォートする |
| 生テキストフェンス | `"""markdown` ... `"""` | 3 個以上の `"` で開閉。本文インデント 0・エスケープ不要。本文内に `"""` 単独行がある場合は 4 個以上（`""""`）を使用。閉じフェンス直前の改行 1 つは区切り扱い |
| 数値 | `42`, `-1`, `3.14`, `1.5e-2` | JSON / TOML 互換の IEEE 754 有限数（先頭ゼロ `01`・`-01` は禁止） |
| 真偽値 / null | `true`, `false`, `null` | 小文字リテラルのみ。`yes`・`no`・`on`・`off` はシンボルとして読む |
| シンボル（識別子） | `active`, `http.get`, `CASCADE` | 英字または `_` 始まり、`[A-Za-z0-9_-]` とドット修飾子。enum・状態名・ID などに使用。Layer 2 の文字列欄でもシンボルを受理する（例: `body = on` の値は文字列 `"on"`）（`->` の直前では `-` を識別子に含めない） |
| 型付き参照リテラル | `&REV-001#permissions`, `&code:src/a.ts#L10`, `&asset:ui.png` | `&` 直後に英字または `_` が続くトークン。`&SPEC` → `spec://SPEC`、`&code:` → `code://`、`&asset:` → アセットファイル名、`&http://`/`&https://`（大小文字無視）→ そのまま URL へ解決（正規出力では `http(s)://` は常に `"..."`、`spec://`・`code://`・`asset:` も `\|` 等を含む場合は `"..."` へ自動フォールバック）。解決規則の正本は [references.md 第 2 節](./references.jp.md#2-原稿での書き方と-uri-への解決) |
| 未決リテラル（TBD） | `?` または `? "SRE と確認中"` | 未確定の仕様値を明示。下書き診断（`allowTbd: true`）では未決一覧へ収集し、厳格パース／保存（`allowTbd: false`）では行・列付きエラーで未決の残存を防ぐ |
| リスト / タプル | `[a, b]`, `(50, 78, 30, 8)` | 複数行リストは末尾カンマ可（正規形では 1 要素 1 行＋末尾カンマ）。タプルは座標・hotspot 等に使用 |
| オブジェクト | `{ k = v, a.b = v }` | 出現順保持・ドットパス対応・複数行／末尾カンマ対応・クォートキー可（例: `"application/json"`） |
| パイプ表行・区切り行 | `\| "列1" \| "列2" \|`, `\| --- \| --- \|`, `\| "条件" => "結果" \|` | 各セルは厳格な Jiku 値（`InlineValue`、セル直下の生フェンス除く）。字句解析は 100% 文脈自由のまま、セル内の `\|`・`//`・`---`・`=>`・`? "TBD"`・`&REF` を独自エスケープなしで 100% ロスレス表現。区切り行の `---` は 3 個以上の連続ハイフン（`dash3` トークン） |

### 予約語と識別子の非衝突

Layer 1 は単一ブロック専用のディレクティブやソフトキーワードを持ちません。`col`・`index`・`fk`・`state`・`crud`・`perm`・`journey` を含むすべての識別子は、属性キー・シンボル・エッジ端点としてそのまま使えます。値位置で特別扱いされるのは小文字リテラル `true`・`false`・`null`（直後に `.` が続かない場合）のみです。

---

## 3. EBNF 形式文法（Core Layer 1）

Core Layer 1 は外部依存ゼロの汎用構文であり、他言語でのパーサー実装（Rust / Go / Python / Tree-sitter 等）は本節の文法・先読み規則・境界条件および [3.5 節](#35-正規形規約canonical-formatting-rules) の正規形規約に従います。

### 3.1 構文規則（Syntactic Grammar）

```ebnf
Document      := Newline* DocHeader? ( PropertyStmt ( Newline+ | EOF ) )* Block* EOF ;

DocHeader     := "[" "spec" Ident "]" String InlineObject? ( Newline+ | EOF ) ;
Block         := "[[" DottedIdent "#" DottedIdent "]]" String InlineObject? ( Newline+ | EOF )
                 Statement* Section* ;
                 (* "[[" と "]]" は空白を挟まない隣接 2 文字の "[" / "]" でなければならない *)
Section       := "[" ( Ident ( "#" DottedIdent | String )? | "#" DottedIdent | String ) "]"
                 String? InlineObject? ( Newline+ | EOF )
                 Statement* ;

Statement     := ( PropertyStmt
                 | EdgeStmt
                 | PipeRowStmt
                 | PipeSepStmt ) ( Newline+ | EOF ) ;

PropertyStmt  := KeyPath "=" Value ;
KeyPath       := KeySegment ( "." KeySegment )* ;
KeySegment    := Ident | String ;
DottedIdent   := Ident ( "." Ident )* ;

EdgeStmt      := EdgeFrom EdgeOp EdgeTo ( ":" ( String | Ident ) )? InlineObject? ;
EdgeOp        := "->" | "--" ;
                 (* 識別子内部の "--"（例: home--screen）を壊さないよう、無向 "--" は空白で区切る *)
EdgeFrom      := "*" | JoinExpr | NodeRef ;
JoinExpr      := JoinItem ( "&" JoinItem )+
               | JoinItem ( "|" JoinItem )+
               | JoinItem ;
JoinItem      := NodeRef ( ":" ( Ident | String ) )? ;
EdgeTo        := RefLiteral | NodeRef ;
NodeRef       := Ident | String ;

PipeRowStmt   := "|" InlineValue ( "|" InlineValue )*
                 ( "=>" ( InlineValue ( "|" InlineValue )* )? )?
                 "|" InlineObject? ;
PipeSepStmt   := "|" Dash3 ( "|" Dash3 )*
                 ( "=>" ( Dash3 ( "|" Dash3 )* )? )?
                 "|" ;

Value         := RawFence | InlineValue ;
InlineValue   := String | Range | Number | Predicate | Boolean | Null | Tbd | RefLiteral
               | DottedIdent | List | Tuple | InlineObject ;
                 (* true / false / null は直後に "." が続かない場合のみ Boolean / Null と解釈する。
                    例: true.foo は symbol("true.foo")、true = 1 は KeySegment("true") として受理する *)
Predicate     := ( "<" | "<=" | ">" | ">=" | "!=" ) ( Number | String | Boolean | DottedIdent ) ;
Range         := Number ( ".." | "..<" ) Number ;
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
Comment       := "//" [^\n]* ;                     (* 非セマンティック・行末まで。AST の comments に保持 *)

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

RefLiteral    := "&" ( IdentStart | "#" IdentStart ) RefBodyChar* ; (* それ以外の "&" は二項 AND 演算子 *)
RefBodyChar   := [^\u0000-\u0020\u007F,\]}){|"'] ; (* C0 制御文字・SP・DEL・区切り記号以外の任意文字 *)

Dash2         := "--" ;                            (* 無向エッジ演算子 *)
Dash3         := "---" "-"* ;                      (* パイプ区切りセル（3 個以上の連続ハイフン） *)
Arrow         := "->" ;
FatArrow      := "=>" ;
CompareOp     := "<=" | "<" | ">=" | ">" | "!=" ;  (* 比較述語演算子 *)
RangeOp       := "..<" | ".." ;                    (* 数値範囲演算子（半開／閉区間） *)
```

> **生テキストフェンスの改行・空行規則**:
> 閉じフェンス行直前の改行 1 つは区切り記号であり値には含めません（本文行の配列 `bodyLines` を `\n` で結合した文字列が値となります）。そのため空フェンス `"""\n"""`（`bodyLines = []`）と空行 1 行の `"""\n\n"""`（`bodyLines = [""]`）はいずれも空文字 `""` になり、改行 1 文字 `"\n"` は `"""\n\n\n"""`（`bodyLines = ["", ""]`）として正規化・ロスレス往復します。

### 3.3 文の曖昧さ解消と先読み優先順位

複数言語でパーサーの解釈を一致させるため、トップレベルおよびステートメントの先頭では以下の順序で決定論的に分岐します。

#### トップレベル（`parse`）の判定順

空行を読み飛ばした後、現在位置のトークン列を上から順に評価します。

1. **ブロック宣言 `[[...]]`**: 隣接 2 文字の `[`（`first.span.end.offset === second.span.start.offset`）なら `Block` ヘッダとして解析する。
2. **文書ヘッダ `[spec ...]`**: `[` で始まり、次トークンが識別子 `spec`、かつ「まだ `Block` に入っていない・`DocHeader` 未出現・トップレベル `PropertyStmt` が 0 件」のすべてを満たす場合のみ `DocHeader` として解析する。
3. **子セクション宣言 `[...]`**: `[` で始まれば `Section` ヘッダとして解析する。行頭の単独の `[` は常にヘッダであり、文として解釈されることはない。`Block` より前に現れた場合（2 つ目の `[spec ...]` やトップレベル属性の後ろの `[spec ...]` を含む）は `JIKU_PARSE_STRAY_SECTION` を報告して行末までスキップする。
4. **通常ステートメント**: 上記以外は `Statement` として解析する。`Block` より前では `property` のみ許可し、他の文は `JIKU_PARSE_TOPLEVEL_STMT` を報告する。

#### ステートメント（`parseStatement`）の判定順

| 優先順 | 判定条件 | 解析する規則 | 補足 |
| --- | --- | --- | --- |
| 1 | 先頭が `\|` | `PipeRowStmt` / `PipeSepStmt` | `\|` 直後が `Dash3` なら区切り行、空行や `\|\|` は `JIKU_PARSE_PIPE_EMPTY` |
| 2 | 先頭が `*` | `EdgeStmt` | ワイルドカード始点エッジ（`* -> node : "label"`） |
| 3 | `isPropertyLineStart()` | `PropertyStmt` | `(Ident \| String) ( "." (Ident \| String) )* "="` に一致 |
| 4 | 先頭が `Ident \| String` かつ `hasEdgeOpOnLine()` | `EdgeStmt` | 同一行内で `->` または `--` が出現すれば真（`{` に達した時点で探索を打ち切る） |
| 5 | 上記すべて不一致 | エラー | `JIKU_PARSE_STATEMENT` を報告し、改行／EOF までスキップ |

### 3.4 Unicode・数値・制御文字・位置単位・実装上限

- **ファイルエンコーディング**: `.jiku` ファイルは正当な UTF-8 でなければならない。ファイル読み込み境界（`readUtf8File` / `jiku-lint`）では不正 UTF-8 バイト列を拒否し、`U+FFFD` へ暗黙置換してはならない。先頭の任意 UTF-8 BOM（`U+FEFF`）は 1 個だけ除去する。先頭に 2 個続く場合、残った U+FEFF は正規化後の 1 行 1 列で `JIKU_LEX_UNEXPECTED_CHAR` となる。`\r\n` と `\r` はすべて `\n` に正規化する。
- **`\uXXXX` とサロゲートペア**: 単一行文字列の `\uXXXX` は 4 桁の 16 進数を受け取る。リファレンス TypeScript 実装は RFC 8259 互換で各 `\uXXXX` を UTF-16 コード単位（`String.fromCharCode`）へ変換するため、サロゲートペア（`\uD83D\uDE00`）に加えて孤立サロゲート（例: `\uD800`）も字句エラーにしない（`native/test/compatibility.ts` で互換性検証済み）。UTF-8 文字列のみを内部表現に持つ言語（Rust / Go 等）で相互運用する場合は、サロゲートペアを結合して単一の Unicode スカラー値へ復元し、孤立サロゲートの扱い（WTF-8 等での保持か拒否ポリシーか）を実装文書に明記する。
- **数値の意味論**: 数値リテラルは IEEE 754 倍精度浮動小数点（binary64）の有限数として解釈する。
  - `-0` は有効な数値として受理し、正規形では `0` として出力する。
  - binary64 を超過して `±Infinity` になるリテラル（例: `1e309`）は `JIKU_PARSE_NUMBER` で拒否する。
  - 最小正規化数未満へのアンダーフロー（例: `1e-400`）は `0` として受理する。
  - Layer 2 の整数フィールド（`sort_order`、`code://` の行番号等）では IEEE 754 安全整数（`-(2^53 - 1)` 〜 `2^53 - 1`）を要求する。
- **制御文字・空白・`&` 参照の境界**:
  - 単一行文字列内で拒否される生の制御文字は ASCII C0（`U+0000`–`U+001F`）のみ（`JIKU_LEX_CONTROL_CHAR`）。`U+007F`（DEL）および生テキストフェンス内の C0 は字句エラーにしない（文中の不可視文字は Layer 2 設計品質 lint の `invisible_character` で警告する）。
  - `Whitespace` は ASCII のスペース（`U+0020`）と水平タブ（`U+0009`）のみ。`U+00A0` や全角スペース `U+3000` 等の非 ASCII 空白は区切り文字ではない（リテラル外では `JIKU_LEX_UNEXPECTED_CHAR`、`RefLiteral` 内では本体の一部として取り込まれる）。
  - `&` の直後に `IdentStart`（`[A-Za-z_]`）または `#` + `IdentStart`（同一文書内の短縮参照 `&#id`）が続く場合は常に `RefLiteral` とみなすため、ジョブ合流等の二項 AND 演算子では `a & b -> c` のように `&` の後ろに空白が必須である（`a&b -> c` は `&b` が参照リテラルとして字句解析される）。
- **位置情報（`JikuSpan`）の単位**: `line` と `col` は 1-based、`offset` は 0-based とし、いずれも**先頭 BOM 除去・改行正規化後のソース**を基準にする。リファレンス TypeScript 実装の `col` / `offset` は UTF-16 コード単位である。他言語実装（UTF-8 バイト／Unicode スカラー値）との互換性のため、`spec/conformance/core/invalid.json` のエラー位置より手前は ASCII 文字で構成する。
- **実装上限値**:

| 項目 | 上限 | 超過時の診断コード | 計測基準 |
| --- | --- | --- | --- |
| Layer 1 コンテナネスト深度（`[]` / `{}` / `()`） | `64` | `JIKU_PARSE_MAX_DEPTH` | 64 階層に達した状態でさらに開き括弧を読むと拒否 |
| Layer 2 値変換ネスト深度 | `64` | `JIKU_MAX_DEPTH` | 変換再帰 `depth > 64` で拒否 |
| Layer 2 文書入力サイズ | `1,000,000` 文字 | `JIKU_MAX_LENGTH` | BOM 除去・改行正規化**前**の `source.length`（UTF-16 コード単位） |

<a name="33-正規形規約canonical-formatting-rules"></a>

### 3.5 正規形規約（Canonical Formatting Rules）

`formatJikuCore` / `formatSpecJiku` が生成する正規形（Canonical Form）は次の決定論的規則に従い、**任意の有効文書に対して `format(parse(format(doc))) === format(doc)`（厳格なべき等性）**を保証します。Layer 2 の `formatSpecJiku` は、生成した正規形が 1,000,000 UTF-16 コード単位を超える場合にエラーを返します。`fmt` と `fmt --check` はこのエラーを報告し、対象ファイルの元の内容を保持します。`//` コメントは規則 8 に従って正規形に残します。

1. **改行・終端・空文書**: UTF-8（BOM なし）、改行はすべて LF（`\n`）。ヘッダ・トップレベル属性・ブロックがすべて空の文書は空文字 `""`（末尾改行なし）を返し、非空文書は末尾に `\n` を 1 つ置く。ヘッダ／トップレベル属性の塊と各ブロックの間は空行 1 行（`\n\n`）で区切る。
2. **インデント 0 フレーミングとセクション間隔**: `[spec KEY]`・`[[type #id]]`・`[section]`・すべてのステートメントは列 0 始まり。ブロック内では各セクションの前に空行を 1 行入れるが、**直前のセクションと今回のセクションがいずれも本文ステートメントを持たず、かつ `kind` が定義済みで一致する場合**（例: `[role #a]` / `[role #b]`）は空行を入れずに連続配置する。
3. **数値と真偽値／null**:
   - 数値は ECMAScript `Number::toString`（JavaScript の `String(value)`）相当で出力する（例: `1.5e-2` → `0.015`、`1.0` → `1`、`-0` → `0`）。
   - 真偽値は `true` / `false`、null は `null`。
4. **識別子・キー・文字列・生テキストフェンス**:
   - **裸識別子（`isBareIdent`）**: `/^[A-Za-z_][A-Za-z0-9_-]*$/` に一致し、かつ予約リテラル `true`・`false`・`null` のいずれでもない文字列。キーセグメント・ノードトークンはこの条件を満たすときのみ裸出力し、それ以外は JSON クォートする（例: `true = 1` → `"true" = 1`）。
   - **単一行文字列**: RFC 8259 / JavaScript `JSON.stringify` 相当で出力する（`\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t` と残余 C0 を `\u00xx` へエスケープし、`\u3042` 等の通常の非 ASCII 文字は生の UTF-8 文字 `あ` として出力）。
   - **生テキストフェンス**: 非インライン文脈（通常プロパティ値）で改行を含む文字列または `raw: true` の文字列は生テキストフェンスで出力する（ただし本文に `\r` または孤立サロゲートを含む場合は JSON クォート文字列を使う。本文中の孤立サロゲートは `\uXXXX` で保持し、正当なサロゲートペアは通常の非 ASCII 文字として扱う）。空文字の生フェンスは `"""\n"""`（言語ヒント付きなら `"""lang\n"""`）。引用符数 $N$ は、本文中の「`"` のみ（行末の `[ \t]*` を除く）で 3 文字以上構成される行」の最大長を $M$（該当なしなら 2）としたとき $M + 1$（すなわち $\max(3, M + 1)$）を選ぶ。
   - **インライン文脈の文字列**: オブジェクト内・リスト内・パイプセル内・タプル内の文字列要素は常に単一行 JSON クォート文字列とする（複数行リスト／オブジェクト直下の文字列要素も `inline: true` として単一行クォートする）。
5. **単純値・リスト・タプル・オブジェクト**:
   - **単純インライン値（`isSimpleInlineValue`）**: `number`・`boolean`・`null`・`symbol`・`ref`・`tbd`、または `!value.includes("\n") && value.length <= 48`（UTF-16 長）の `string`。
   - **タプル**: 常に 1 行 `(v1, v2)` で出力する（各要素はインライン形式）。
   - **リスト**: 空リストは `[]`。次のいずれかを満たす場合は 1 行 `[v1, v2]` で出力する:
     - 親がインライン文脈である。
     - 全要素が単純インライン値かつ非文字列で、8 要素以下である。
     - 全要素が単純インライン値で、4 要素以下かつ 1 行出力（`[...]` を含む UTF-16 長）が 72 文字以下である。
     それ以外は 2 スペースインデント・1 要素 1 行・**末尾カンマ必須**で出力する。
   - **オブジェクト**: 空オブジェクトは `{}`。インライン文脈および付属属性（ヘッダ・ブロック・セクション・エッジ・パイプ行の `attrs`）は `{ k = v, ... }`（内側 1 スペース、要素数 0 の `attrs` は省略）。複数行オブジェクトは 2 スペースインデント・1 エントリ 1 行・**末尾カンマ必須**で出力する。エントリの出現順は保持する。
6. **エッジ・未決値の正規化**:
   - `tbd` はメモなしなら `?`、メモありなら `? "..."`。
   - `edge` は `<from> <op> <to>`（`op` は `"->"` または `"--"`、前後 1 スペース）で出力する。どちらの演算子でも `join` の各要素に明示した終了条件（`:success` を含む）を保持し、未指定なら終了条件を付けない。`edge` のラベルは常に JSON クォートする。
7. **パイプ表の正規形（`table` / `decision_table`）**:
   - `table` と `decision_table` は常にパイプ表構文でシリアライズする。
   - セル区切りは常に単一スペース挟みの ` | `（行頭 `| `・行末 ` |`）、条件と結果の区切りは ` => ` とし、**列幅合わせのスペース縦揃えを禁止**する。
   - 区切り行の各列は常に 3 本ハイフン `---` に正規化する。各行のセルはインライン出力するため、**1 行（1 ルール）= 厳密 1 行 diff** を維持する。
   - `decision_table` で `outcome_columns` が未指定（`undefined`）の場合は `| "条件1" | "条件2" => |` と `| --- | --- => --- |` を出力し、明示指定（例: `outcome_columns = ["結果"]`）の `| "条件1" | "条件2" => "結果" |` と 100% ロスレスに区別する。
8. **コメントの配置**: コメントは `//<本文>` として出力する。`<本文>` は `//` の直後から行末までで、末尾の空白を除く（先頭の空白は保持する）。
   - **帰属**: 行頭（直前に同じ行のトークンがない）のコメントは、次に始まるノード（ヘッダ・トップレベル属性・ブロック・セクション・ステートメント）の前置コメント（`leading`）とする。複数行にわたるノードの内側にある場合は、そのノードの前置コメントとする。後続ノードがなければ文書末尾コメント（`trailingComments`）とする。行末のコメントは、その行で始まり 1 行で終わるノードの行末コメント（`trailing`）とする。該当ノードが複数行にわたるか、既に行末コメントがある場合は前置コメントとする。
   - **出力**: 前置コメントは出現順にノードの直前の行へ、列 0 で出力する。行末コメントは 1 行のノードでは同じ行の末尾に ` //<本文>` として、複数行のノードでは前置コメントの後の行へ出力する。文書末尾コメントは最後のブロックの後に空行 1 行を挟んで出力する。セクションは前置コメントか行末コメントを持つ場合、規則 2 では本文ステートメントを持つものとみなす。
   - **Layer 2 経由の整形**: `.jiku` ファイルを Layer 2 の正規形へ整形するツール（`fmt`）は、元の AST のコメントを正規形の AST へ移す。対応付けは、ヘッダどうし、トップレベル属性はキーパス、ブロックは `type` と `id`、セクションは[適合性・運用仕様 第 3 節](./governance.jp.md#3-ast-semantic-diff-仕様)のセクション識別キー、ステートメントは正規形の文字列による。対応先がないコメントは、最も近い残ったコンテナ（セクションならブロック、ブロックならヘッダ）の前置コメントへ移す。

---

## 4. AST データモデルとコンフォーマンススイート

### 4.1 Layer 1 AST 構造

Core Layer 1 パーサー（`parseJikuCore`）は `{ ast: JikuDocumentAst, diagnostics: JikuDiagnostic[] }` を返します。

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

- **コメント `JikuComments`**: ヘッダ・ブロック・セクション・すべてのステートメントは任意の `comments` を持つ。`leading` は前置コメント、`trailing` は行末コメントの本文（`//` を除き末尾空白を除いた文字列）。帰属規則は[第 3.5 節](#35-正規形規約canonical-formatting-rules)規則 8。コメントは意味を持たず、意味論的差分・マージ・Layer 2 変換の結果に影響しない。

- **値ノード `JikuValue`（10 種）**: `string`（`value`, 任意の `raw?: boolean`, `lang?: string`）、`number`（`value`）、`boolean`（`value`）、`null`、`tbd`（任意の `note`）、`ref`（先頭 `&` を除いた `value`）、`symbol`（ドット区切りを含む `value`）、`list`（`items`）、`tuple`（`items`）、`object`（`entries: Array<{ key: string[], value, span? }>`）。
- **ステートメントノード `JikuStatement`（4 種・閉じた集合）**:
  - `property`（`key: string[]`, `value`）
  - `edge`（`op: "->" | "--"`, `from`, `to`, 任意の `label`, `attrs`）。端点 `JikuEdgeEndpoint` は `{ kind: "node", value }` / `{ kind: "wildcard" }` / `{ kind: "ref", value }` / `{ kind: "join", op: "all" | "any", items: Array<{ id, exit? }> }` の 4 種。**単一ノードでも `:exit` が付いた起点（例: `a:failure -> b`）は `{ kind: "join", op: "all", items: [{ id: "a", exit: "failure" }] }` として表現する**。
  - `pipe_row`（`cells: JikuValue[]`, 任意の `outcomes?: JikuValue[]`, `attrs`）。`=>` がある場合のみ `outcomes` が定義される（`| "a" => |` では `outcomes: []`）。
  - `pipe_sep`（`leftCount: number`, 任意の `rightCount?: number`）。`=>` がある場合のみ `rightCount` が定義される（`| --- => |` では `rightCount: 0`）。

### 4.2 コンフォーマンススイート形式（`spec/conformance/`）

他言語実装の検証用に、言語非依存の JSON フィクスチャを層別のサブディレクトリ（`spec/conformance/{core,protocol,catalog}/`）に配置しています。すべてのファイルはトップレベルに `specVersion`（`"1.0"`）、ディレクトリと対応する `layer`（`"L1-core"` / `"L2-protocol"` / `"L3-catalog"`）、および `cases` 配列を持ちます。

| ファイル | `layer` | 各ケースの主フィールド | 検証要件 |
| --- | --- | --- | --- |
| `core/valid.json` | `L1-core` | `id`, `description`, `input`, `canonical`, `expected`（`header`, `propertyKeys`, `blocks[].{type, id, title, statementKinds, sections}`） | `diagnostics` が空、AST 骨子が `expected` と一致、正規出力が `canonical` と完全一致、再パース＋再フォーマットがべき等 |
| `core/invalid.json` | `L1-core` | `id`, `description`, `input`, `expectedDiagnostics[]`（`{ code, line, col }`） | 各期待診断の `code`・開始 `line`・開始 `col` を含む診断が出力されること（エラー回復による追加診断の併出は許容）。到達可能な全コードを網羅（それ以外は `parseStatement` の先読みガード配下の防御的コード） |
| `core/diff.json` | `L1-core` | `id`, `description`, `before`, `after`, `expected`（[governance.md 第 3 節](./governance.jp.md#3-ast-semantic-diff-仕様) の `JikuSemanticDiff` 全体） | 構造化差分が `expected` と完全一致すること（配列の要素順を含む） |
| `protocol/merge.json` | `L2-protocol` | `id`, `description`, `base`, `proposal`, `current`, `expected`（`result`, `conflicts[]`） | 各版は `.jiku` 文字列、`SpecDocument` JSON オブジェクト（スキーマ違反の入力を表すため）、または `null`（`proposal` は `null` 不可）。マージ結果の正規形 `.jiku` が `result` と、競合一覧が `conflicts` と要素順を含めて一致すること |
| `catalog/valid.json` | `L3-catalog` | `id`, `description`, `input`, `allowTbd`, `expectedDocument`, `expectedTbdPaths?` | Layer 2/3 変換・参照解決・`allowTbd: true` 時の任意項目省略・`formatSpecJiku` 往復が `expectedDocument` と一致すること |
| `catalog/invalid.json` | `L3-catalog` | `id`, `description`, `input`, `allowTbd`, `expectedCodes[]` | `valid === false` かつ `expectedCodes` の診断コードがすべて含まれること |
| `catalog/lint.json` | `L3-catalog` | `id`, `description`, `input`, `expectedWarnings[]`（警告から `message` と `blockTitle` を除いたもの） | 警告の集合が順序を問わず一致すること。全 21 ルールを 1 回以上発火させる |
| `catalog/decision.json` | `L3-catalog` | `input`, `selection`, `matched`, `active`, `outcomes`, `warning` | 判定表の原稿 `input` に `selection` を適用し、一致行・採用行のインデックス（0 始まり）、採用行の結果配列の順序、警告の有無（先頭行の採用通知を含む）を比較します。 |
| `catalog/logic.json` | `L3-catalog` | `id`, `kind`（`state_analysis` / `acceptance_check` / `behavior_diff` / `test_oracle`）, `input` / `before`・`after`, `expected` | 状態遷移の軽量モデル検査（到達性・発火不能遷移・不変条件反例パス）、受け入れケースと判定表の仕様内クロス実行、行動差分、およびテストオラクル抽出が期待結果と一致すること |

---

<a name="4-診断コードcore-layer-1"></a>

## 5. 診断コード（Core Layer 1）

すべての診断オブジェクト（`JikuDiagnostic`）は `{ code, severity, message, path?, span? }` の構造を持ちます（`severity` は `"error" | "warning" | "info"`）。`span` の座標単位は [3.4 節](#34-unicode数値制御文字位置単位実装上限) を参照してください。

<a name="layer-1-字句解析エラーjiku_lex_"></a>

### 5.1 字句解析エラー（`JIKU_LEX_*`）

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

### 5.2 構文解析エラー（`JIKU_PARSE_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書・ブロック・セクション | `JIKU_PARSE_SPEC_KEY`, `JIKU_PARSE_HEADER_CLOSE`, `JIKU_PARSE_SPEC_TITLE`, `JIKU_PARSE_BLOCK_TYPE`, `JIKU_PARSE_BLOCK_ID`, `JIKU_PARSE_BLOCK_CLOSE`, `JIKU_PARSE_BLOCK_TITLE`, `JIKU_PARSE_SECTION_EMPTY`, `JIKU_PARSE_SECTION_CLOSE`, `JIKU_PARSE_STRAY_SECTION`, `JIKU_PARSE_TOPLEVEL_STMT`, `JIKU_PARSE_STATEMENT`, `JIKU_PARSE_TRAILING_TOKENS` | ヘッダ・ブロック・セクション枠組の構文不備、ブロック前の孤立セクション／非属性文、行末の余剰トークン |
| 属性・値・コンテナ・深度制限 | `JIKU_PARSE_IDENT`, `JIKU_PARSE_KEY`, `JIKU_PARSE_KEY_SEGMENT`, `JIKU_PARSE_PROP_EQ`, `JIKU_PARSE_NUMBER`, `JIKU_PARSE_VALUE`, `JIKU_PARSE_LIST_OPEN`, `JIKU_PARSE_LIST_SEP`, `JIKU_PARSE_LIST_CLOSE`, `JIKU_PARSE_OBJECT_OPEN`, `JIKU_PARSE_OBJECT_EQ`, `JIKU_PARSE_OBJECT_SEP`, `JIKU_PARSE_OBJECT_CLOSE`, `JIKU_PARSE_TUPLE_OPEN`, `JIKU_PARSE_TUPLE_SEP`, `JIKU_PARSE_TUPLE_CLOSE`, `JIKU_PARSE_MAX_DEPTH` | キーパス・値リテラル・`[...]`・`{...}`・`(...)` の構文不備およびネスト深度上限超過（64 階層） |
| エッジ（有向・無向） | `JIKU_PARSE_EDGE_NODE`, `JIKU_PARSE_EDGE_EXIT`, `JIKU_PARSE_JOIN_MIXED`, `JIKU_PARSE_EDGE_ARROW`, `JIKU_PARSE_EDGE_TO`, `JIKU_PARSE_EDGE_LABEL` | `->` / `--`（AND/OR 混在禁止・端点・ラベル）の構文不備 |
| パイプ表・パイプ区切り行 | `JIKU_PARSE_PIPE_EMPTY`, `JIKU_PARSE_PIPE_SEP_CELL`, `JIKU_PARSE_PIPE_ARROW_DUP`, `JIKU_PARSE_PIPE_TRAILING`, `JIKU_PARSE_PIPE_CLOSE` | 空パイプ行、区切り行の非 `---` セル、`=>` 重複、閉じ `\|` 後の不正トークン、行末 `\|` 欠落 |

> Layer 2/3（文書変換・標準 6 ブロック意味検証・スキーマ検証）の診断コード一覧は [spec/blocks.md](./blocks.jp.md#診断コード一覧) を参照してください。

---

## 6. ツール連携（参考）

<a name="71-git-diff-でのハンクヘッダ自動表示"></a>

### 6.1 `git diff` でのハンクヘッダ自動表示

リポジトリルートの `.gitattributes` に `*.jiku diff=jiku` を設定済みです。ローカル Git で以下を 1 回設定すると、`git diff` の `@@` ヘッダに変更対象の `[[block #id]]` や `[section #id]` が自動表示されます。

```sh
git config diff.jiku.xfuncname '^(\[\[?.+\]\]?)'
```
