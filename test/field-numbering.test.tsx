import { describe, expect, test } from "bun:test";
import {
  computeHtmlFieldNumbering,
  extractHtmlFieldIdOccurrences,
  extractHtmlFieldIds,
  injectHtmlFieldBadges,
  resolveDocumentFieldNumbering,
  resolveSplitPairFieldNumbering,
  resolveStandaloneFieldNumbering,
} from "@jiku-lang/jiku/field-numbering";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { renderSpecMarkdown } from "@jiku-lang/jiku/markdown";
import { buildHtmlMockSrcDoc, DocumentView } from "@jiku-lang/jiku/renderer";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const resources = {
  imageSource: (asset: string) => `assets/${asset}`,
  linkTarget: (href: string) => href,
};

function decodeSrcDoc(markup: string): string {
  const match = markup.match(/srcDoc="([^"]*)"|srcdoc="([^"]*)"/i);
  const raw = match?.[1] ?? match?.[2] ?? "";
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

describe("standalone field_definitions numbering", () => {
  test("numbers only id-bearing rows without gaps when un-ID'd rows appear in between", () => {
    const doc = parseSpecJiku(`[spec FD-1] "項目採番"
version = 1

[[field_definitions #f]] "入力項目"

[field] "セクション見出し"
type = "heading"
required = false

[field #email] "メールアドレス"
type = "email"
required = true

[field] "補足テキスト"
type = "note"
required = false

[field #role] "権限"
type = "select"
required = true

[field #memo] "備考"
type = "string"
required = false
`);
    const fd = doc.blocks[0] as BlockOf<"field_definitions">;
    expect([...resolveStandaloneFieldNumbering(fd).entries()]).toEqual([
      ["email", "1"],
      ["role", "2"],
      ["memo", "3"],
    ]);

    const html = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(html).toContain('data-annot-num="1" data-field-id="email"');
    expect(html).toContain('data-annot-num="2" data-field-id="role"');
    expect(html).toContain('data-annot-num="3" data-field-id="memo"');
    expect(html).not.toContain('data-annot-num="4"');
    expect(html).not.toContain('data-annot-num="5"');
  });
});

describe("HTML data-field-id scanning and badge injection", () => {
  test("extracts unique ids in first-occurrence order while skipping comments, style, script, and textarea inner text", () => {
    const source = `
      <style>[data-field-id="css_only"] { color: red; }</style>
      <script>const x = '<div data-field-id="script_only"></div>';</script>
      <!-- <input data-field-id="comment_only"> -->
      <div title="a > b" data-field-id="second">
        <input data-field-id='first' type="text" />
        <textarea data-field-id=third><span data-field-id="inside_textarea"></span></textarea>
        <span data-field-id="second">duplicate</span>
        <span data-field-id="   ">blank</span>
      </div>
    `;
    expect(extractHtmlFieldIds(source)).toEqual(["second", "first", "third"]);
    expect(extractHtmlFieldIdOccurrences(source).map((o) => [o.fieldId, o.tagName])).toEqual([
      ["second", "div"],
      ["first", "input"],
      ["third", "textarea"],
      ["second", "span"],
    ]);
  });

  test("injects badges before void/replaced elements, inside container elements, and inside first cell of tr", () => {
    const source = [
      `<label data-field-id="lbl">名前</label>`,
      `<input data-field-id="inp" type="text">`,
      `<textarea data-field-id="ta">本文</textarea>`,
      `<select data-field-id="sel"><option>A</option></select>`,
      `<table><tr data-field-id="row"><td>セル</td></tr></table>`,
      `<span data-field-id="lbl">再掲</span>`,
      `<span data-field-id="unknown">未定義</span>`,
    ].join("");
    const labels = new Map([
      ["lbl", "1"],
      ["inp", "2"],
      ["ta", "3"],
      ["sel", "4"],
      ["row", "5"],
    ]);
    const names = new Map([
      ["lbl", `名前 <"テスト">`],
      ["inp", "入力"],
    ]);
    const injected = injectHtmlFieldBadges(source, labels, names);
    expect(injected).toContain('<style data-jiku-field-badges="">');
    expect(injected).toContain(
      `<label data-field-id="lbl"><span class="jiku-field-badge" data-jiku-field-badge="lbl" title="1 名前 &lt;&quot;テスト&quot;&gt;" aria-hidden="true">1</span>名前</label>`,
    );
    expect(injected).toContain(
      `<span class="jiku-field-badge" data-jiku-field-badge="inp" title="2 入力" aria-hidden="true">2</span><input data-field-id="inp" type="text">`,
    );
    expect(injected).toContain(
      `<span class="jiku-field-badge" data-jiku-field-badge="ta" title="3" aria-hidden="true">3</span><textarea data-field-id="ta">本文</textarea>`,
    );
    expect(injected).toContain(
      `<span class="jiku-field-badge" data-jiku-field-badge="sel" title="4" aria-hidden="true">4</span><select data-field-id="sel">`,
    );
    expect(injected).toContain(
      `<td><span class="jiku-field-badge" data-jiku-field-badge="row" title="5" aria-hidden="true">5</span>セル</td>`,
    );
    // Duplicate placement reuses label "1".
    expect(injected).toContain(
      `<span data-field-id="lbl"><span class="jiku-field-badge" data-jiku-field-badge="lbl" title="1 名前 &lt;&quot;テスト&quot;&gt;" aria-hidden="true">1</span>再掲</span>`,
    );
    expect(injected).not.toContain('data-jiku-field-badge="unknown"');
  });

  test("buildHtmlMockSrcDoc sanitizes meta/base tags, keeps CSP, and injects badges", () => {
    const srcDoc = buildHtmlMockSrcDoc(
      `<meta http-equiv="refresh" content="0"><button data-field-id="submit">送信</button>`,
      {
        labels: new Map([["submit", "1"]]),
        names: new Map([["submit", "送信ボタン"]]),
      },
    );
    expect(srcDoc).toContain("Content-Security-Policy");
    expect(srcDoc).not.toContain("refresh");
    expect(srcDoc).toContain('data-jiku-field-badge="submit"');
  });
});

describe("html block fields binding, rendering, and lint", () => {
  test("numbers in screen appearance order, shares numbers for duplicates, keeps sandbox='', and renders external chip bar", () => {
    const source = `[spec UI-HTML-1] "招待画面"
version = 1

[[field_definitions #form_fields]] "入力項目"

[field #email] "メールアドレス"
type = "email"
required = true

[field #role] "ロール"
type = "select"
required = true

[field #unplaced_note] "内部メモ"
type = "string"
required = false

[[html #mock]] "招待フォーム"
fields = form_fields
description = "HTML モック"
source = """html
<form>
  <label data-field-id="role">ロール</label>
  <input data-field-id="email" type="email">
  <span data-field-id="role">ロール確認</span>
  <span data-field-id="ghost">未定義</span>
</form>
"""

[[split_view #pair]] "モックと項目定義"
left = mock
right = form_fields
display.link_by = field_id
`;
    const doc = parseSpecJiku(source);
    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain("fields = form_fields");
    expect(validateSpecJiku(formatted, { allowTbd: false }).document).toEqual(doc);

    const md = renderSpecMarkdown(doc);
    expect(md).toContain("参照項目定義: `form_fields`");

    const numbering = resolveDocumentFieldNumbering(doc.blocks);
    const plan = numbering.byBinderId.get("mock")!;
    expect([...plan.labels.entries()]).toEqual([
      ["role", "1"],
      ["email", "2"],
    ]);
    expect(plan.undefinedFieldIds).toEqual(["ghost"]);
    expect(plan.unplacedFieldIds).toEqual(["unplaced_note"]);

    const direct = computeHtmlFieldNumbering(
      doc.blocks[1] as BlockOf<"html">,
      doc.blocks[0] as BlockOf<"field_definitions">,
      true,
    );
    expect(direct.entries).toEqual([
      { id: "role", label: "1", name: "ロール" },
      { id: "email", label: "2", name: "メールアドレス" },
    ]);

    const pair = resolveSplitPairFieldNumbering(
      doc.blocks[1],
      doc.blocks[0],
      "field_id",
    );
    expect(pair?.labels.get("role")).toBe("1");
    expect(
      resolveSplitPairFieldNumbering(doc.blocks[1], doc.blocks[0], "none"),
    ).toBeNull();

    const warnings = collectSpecLintWarnings(doc);
    expect(warnings.map((w) => [w.rule, w.blockId, w.targetId])).toEqual([
      ["undefined_field_id", "mock", "ghost"],
      ["unplaced_field_id", "mock", "unplaced_note"],
    ]);

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).toContain('sandbox=""');
    expect(markup).toContain('class="html-mock-fields"');
    expect(markup).toContain(
      'class="html-mock-field-chip" data-annot-num="1" data-field-id="role" href="#form_fields.role"',
    );
    // Scoped link inside split_view points to companion pane row.
    expect(markup).toContain('href="#item:pair:R:form_fields.role"');
    // Unplaced field keeps data-field-id without a fake screen number badge.
    expect(markup).toContain('data-field-id="unplaced_note"');
    expect(markup).not.toContain('data-annot-num="3"');

    const srcDoc = decodeSrcDoc(markup);
    expect(srcDoc).toContain('data-jiku-field-badge="role"');
    expect(srcDoc).toContain(">1</span>ロール");
    expect(srcDoc).toContain(">1</span>ロール確認");
    expect(srcDoc).toContain(">2</span><input");
  });

  test("leaves plain html mocks without fields or data-field-id unbound even inside split_view", () => {
    const doc = parseSpecJiku(`[spec UI-HTML-2] "通常モック"
version = 1

[[field_definitions #f]] "項目"
[field #a] "A"
type = "string"
required = true

[[html #plain]] "素のモック"
source = "<div>plain preview</div>"

[[split_view #sv]] "比較"
left = plain
right = f
`);
    expect(collectSpecLintWarnings(doc)).toEqual([]);
    const numbering = resolveDocumentFieldNumbering(doc.blocks);
    expect(numbering.byBinderId.size).toBe(0);
    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).not.toContain("html-mock-fields");
    expect(markup).toContain('data-annot-num="1" data-field-id="a"');
  });

  test("rejects html.fields pointing to nonexistent or non-field_definitions block", () => {
    const missing = validateSpecJiku(`[spec E-1] "E"
version = 1
[[html #m]] "M"
fields = nope
source = "<div>x</div>"
`);
    expect(missing.valid).toBe(false);

    const wrongType = validateSpecJiku(`[spec E-2] "E"
version = 1
[[markdown #md]] "MD"
body = "hi"
[[html #m]] "M"
fields = md
source = "<div>x</div>"
`);
    expect(wrongType.valid).toBe(false);
  });
});
