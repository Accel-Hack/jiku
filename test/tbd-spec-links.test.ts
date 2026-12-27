import { describe, expect, test } from "bun:test";
import { localizeDiagnosticMessage } from "@jiku-lang/jiku/i18n";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { hasReferenceTarget } from "@jiku-lang/jiku/spec-link";
import {
  formatSpecReference,
  isExtendedReference,
  isTbdSpecReference,
  parseSpecReference,
  specReference,
  stripSpecReferenceTbd,
} from "@jiku-lang/jiku/spec-uri";
import { lintSources } from "@jiku-lang/jiku/tools/lint";
import {
  buildWorkspaceIndex,
  lspCodeActions,
  lspHover,
} from "../src/tools/lsp-intelligence";
import {
  collectProjectTbdsFromSources,
  formatTbdReportText,
} from "@jiku-lang/jiku/tools/tbd";

describe("spec:// TBD links (URI parsing & formatting)", () => {
  test("parses normal, keyed TBD, keyless TBD, noted TBD, and anchored TBD URIs", () => {
    expect(parseSpecReference("spec://ORDER#items")).toEqual({
      href: "spec://ORDER#items",
      key: "ORDER",
      anchor: "items",
    });
    expect(parseSpecReference("spec://payment-error?tbd")).toEqual({
      href: "spec://payment-error?tbd",
      key: "payment-error",
      tbd: true,
    });
    expect(parseSpecReference("spec://payment-error?tbd=決済確定後")).toEqual({
      href: "spec://payment-error?tbd=決済確定後",
      key: "payment-error",
      tbd: true,
      tbdNote: "決済確定後",
    });
    expect(
      parseSpecReference("spec://payment-error?tbd=リトライ未定#retry.step1"),
    ).toEqual({
      href: "spec://payment-error?tbd=リトライ未定#retry.step1",
      key: "payment-error",
      anchor: "retry.step1",
      tbd: true,
      tbdNote: "リトライ未定",
    });
    expect(parseSpecReference("spec://?tbd")).toEqual({
      href: "spec://?tbd",
      key: "",
      tbd: true,
    });
    expect(parseSpecReference("spec://?tbd=決済エラー画面")).toEqual({
      href: "spec://?tbd=決済エラー画面",
      key: "",
      tbd: true,
      tbdNote: "決済エラー画面",
    });
    expect(parseSpecReference("spec://?tbd=payment%20error")).toEqual({
      href: "spec://?tbd=payment%20error",
      key: "",
      tbd: true,
      tbdNote: "payment error",
    });
    expect(parseSpecReference("spec://PAYMENT?tbd=ISS:123#rules")).toEqual({
      href: "spec://PAYMENT?tbd=ISS:123#rules",
      key: "PAYMENT",
      anchor: "rules",
      tbd: true,
      tbdNote: "ISS:123",
    });
  });

  test("rejects malformed TBD URIs, percent-encoded control bypasses, post-fragment ?tbd, empty notes, and >500 chars", () => {
    const invalid = [
      "spec://",
      "spec://?foo=bar",
      "spec://ORDER?foo",
      "spec://ORDER?tbd=",
      "spec://?tbd=",
      "spec://?tbd#retry",
      "spec://ORDER#retry?tbd",
      "spec://ORDER?tbd=has space",
      "spec://ORDER?tbd=bad)paren",
      "spec://ORDER?tbd=bad]bracket",
      "spec://ORDER?tbd=bad<angle",
      "spec://ORDER?tbd=null%00byte",
      "spec://ORDER?tbd=%00%ZZ",
      "spec://ORDER?tbd=100%%0A",
      "spec://ORDER?tbd=del%7Fchar",
      `spec://ORDER?tbd=${"a".repeat(500)}`,
    ];
    for (const uri of invalid) {
      expect(parseSpecReference(uri)).toBeUndefined();
      expect(isExtendedReference(uri)).toBe(false);
    }
    expect(specReference.test("spec://payment-error?tbd=決済確定後#retry")).toBe(
      true,
    );
    expect(isExtendedReference("spec://?tbd=決済エラー画面")).toBe(true);
  });

  test("formats, normalizes control chars, strips, and checks TBD references losslessly", () => {
    expect(formatSpecReference("payment-error", undefined, { tbd: true })).toBe(
      "spec://payment-error?tbd",
    );
    expect(
      formatSpecReference("payment-error", "retry", {
        tbd: true,
        tbdNote: "決済確定後",
      }),
    ).toBe("spec://payment-error?tbd=決済確定後#retry");
    expect(
      formatSpecReference("payment-error", undefined, {
        tbd: true,
        tbdNote: "line1\nline2\t!",
      }),
    ).toBe("spec://payment-error?tbd=line1%20line2%20!");
    expect(
      parseSpecReference(
        formatSpecReference("payment-error", undefined, {
          tbd: true,
          tbdNote: "line1\nline2",
        }),
      )?.tbdNote,
    ).toBe("line1 line2");
    expect(
      formatSpecReference("", "ignored", {
        tbd: true,
        tbdNote: "payment error 100%",
      }),
    ).toBe("spec://?tbd=payment%20error%20100%25");
    const roundTripped = parseSpecReference(
      formatSpecReference("", undefined, {
        tbd: true,
        tbdNote: "payment error 100%",
      }),
    );
    expect(roundTripped?.tbdNote).toBe("payment error 100%");
    expect(
      stripSpecReferenceTbd(
        parseSpecReference("spec://payment-error?tbd=メモ#retry")!,
      ),
    ).toBe("spec://payment-error#retry");
    expect(stripSpecReferenceTbd(parseSpecReference("spec://?tbd=未定")!)).toBe(
      undefined,
    );
    expect(isTbdSpecReference("spec://payment-error?tbd")).toBe(true);
    expect(isTbdSpecReference("spec://payment-error")).toBe(false);
  });

  test("round-trips keyed (&...) and keyless (string) TBD refs through Jiku parser and canonical formatter", () => {
    const src = `[spec ORDER] "注文"
version = 1

[[acceptance_criteria #ac]] "受け入れ基準"

[scenario] "決済失敗時"
given = "決済エラー"
when = "再試行"
then = "エラー画面へ遷移"
ref = &payment-error?tbd=ISS:42#retry

[case #c1]
input.code = "E01"
expected = "retry"
requirement_ref = "spec://?tbd=エラー仕様未定"
`;
    const doc = parseSpecJiku(src);
    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain("ref = &payment-error?tbd=ISS:42#retry");
    expect(formatted).toContain('requirement_ref = "spec://?tbd=エラー仕様未定"');
    expect(parseSpecJiku(formatted)).toEqual(doc);

    // Keyless TBD never matches a document in hasReferenceTarget.
    expect(hasReferenceTarget(parseSpecReference("spec://?tbd")!, doc)).toBe(
      false,
    );
  });
});

describe("lintSources, tbd report, i18n, and LSP for ?tbd links", () => {
  const pageWithTbds = `[spec ORDER] "注文"
version = 1

[[acceptance_criteria #ac]] "受け入れ基準"

[scenario] "未定参照テスト"
given = "前提"
when = "実行"
then = "結果"
ref = &PAYMENT?tbd=担当:田中#rules

[case #c1]
input.k = "v"
expected = "ok"
requirement_ref = &ORDER?tbd#future

[case #c2]
input.k = "v2"
expected = "ok"
requirement_ref = "spec://?tbd=別チーム確認中"

[case #c3]
input.k = "v3"
expected = "ok"
requirement_ref = "spec://?tbd"
`;

  const resolvedPayment = `[spec PAYMENT] "決済"
version = 1

[[decision_table #rules]] "ルール"
| "条件" => "結果" |
| --- => --- |
| "a" => "b" |
`;

  test("lintSources handles unresolved, resolved, partial: true, exact prefix spans, and en localization", () => {
    const unresolved = lintSources([
      { file: "ORDER.jiku", source: pageWithTbds },
    ]);
    expect(unresolved.errors).toEqual([]);
    expect(unresolved.diagnostics.map((d) => [d.severity, d.code])).toEqual([
      ["warning", "JIKU_REF_TBD"],
      ["warning", "JIKU_REF_TBD"],
      ["warning", "JIKU_REF_TBD"],
      ["warning", "JIKU_REF_TBD"],
    ]);
    // Shorter `spec://?tbd` on line 25 must NOT match prefix of `spec://?tbd=別チーム確認中` on line 20.
    const bareTbdDiag = unresolved.diagnostics.find((d) =>
      d.message.includes("（spec://?tbd）。"),
    );
    expect(bareTbdDiag?.span?.start.line).toBe(25);

    const partial = lintSources(
      [{ file: "ORDER.jiku", source: pageWithTbds }],
      { partial: true },
    );
    expect(partial.errors).toEqual([]);
    expect(partial.diagnostics.filter((d) => d.code === "JIKU_REF_TBD")).toHaveLength(4);

    const mixed = lintSources(
      [
        { file: "ORDER.jiku", source: pageWithTbds },
        { file: "PAYMENT.jiku", source: resolvedPayment },
      ],
      { locale: "en" },
    );
    expect(mixed.errors).toEqual([]);
    const resolvedDiag = mixed.diagnostics.find(
      (d) => d.code === "JIKU_REF_TBD_RESOLVED",
    );
    expect(resolvedDiag?.message).toContain("spec://PAYMENT#rules");
    // localizeDiagnosticMessage must preserve English messages with Japanese notes in URIs/parens.
    expect(
      localizeDiagnosticMessage(
        resolvedDiag!.code,
        resolvedDiag!.message,
        "en",
      ),
    ).toBe(resolvedDiag!.message);
    const noteDiag = mixed.diagnostics.find(
      (d) => d.code === "JIKU_REF_TBD" && d.message.includes("別チーム確認中"),
    );
    expect(
      localizeDiagnosticMessage(noteDiag!.code, noteDiag!.message, "en"),
    ).toContain("別チーム確認中");
  });

  test("collectProjectTbdsFromSources preserves duplicates, line/col for string links, and draft-page string links", () => {
    const draftPage = `[spec DRAFT] "下書き"
version = 1

[[decision_table #r]] "表"
| "k" => "v" |
| --- => --- |
| "a" => ? "後で決める" |

[[acceptance_criteria #ac]] "確認"
[scenario] "確認"
given = "g"
when = "w"
then = "t"
ref = "spec://?tbd=ドラフト文字列1"

[case #c1]
input.k = "1"
expected = "ok"
requirement_ref = "spec://?tbd"

[case #c2]
input.k = "2"
expected = "ok"
requirement_ref = "spec://?tbd"
`;
    const draftReport = collectProjectTbdsFromSources([
      { file: "DRAFT.jiku", source: draftPage },
    ]);
    expect(draftReport.tbdLiterals).toHaveLength(1);
    expect(draftReport.tbdLinks).toHaveLength(3);
    expect(draftReport.tbdLinks[0]?.line).toBe(14);
    expect(draftReport.tbdLinks[1]?.line).toBe(19);
    expect(draftReport.tbdLinks[2]?.line).toBe(24);
    expect(draftReport.totalCount).toBe(4);

    const report = collectProjectTbdsFromSources([
      { file: "ORDER.jiku", source: pageWithTbds },
      { file: "PAYMENT.jiku", source: resolvedPayment },
    ]);
    expect(report.tbdLinks).toHaveLength(4);
    const paymentLink = report.tbdLinks.find(
      (l) => l.targetKey === "PAYMENT",
    );
    expect(paymentLink?.resolved).toBe(true);
    expect(paymentLink?.note).toBe("担当:田中");
    const text = formatTbdReportText(report, "ja");
    expect(text).toContain("未定リンク 4 件");
    expect(text).toContain("参照先あり: ?tbd を外せます");
  });

  test("LSP handles colon notes, rejects malformed ?tbd URIs without false refs or destructive Quick Fixes", () => {
    const orderUri = "file:///spec/ORDER.jiku";
    const paymentUri = "file:///spec/PAYMENT.jiku";
    const malformedSrc = `[spec BAD] "不正検証"
version = 1

[[acceptance_criteria #ac]] "テスト"
[scenario] "境界"
given = "spec://PAYMENT?tbd= spec://PAYMENT?tbdx spec://?tbd#retry spec://PAYMENT?foo spec://PAYMENT#rules?tbd spec://?tbd=null%00byte"
when = "実行"
then = "結果"
ref = &PAYMENT?tbd=担当:田中#rules
`;
    const badUri = "file:///spec/BAD.jiku";
    const index = buildWorkspaceIndex([
      { uri: orderUri, path: "/spec/ORDER.jiku", text: pageWithTbds },
      { uri: paymentUri, path: "/spec/PAYMENT.jiku", text: resolvedPayment },
      { uri: badUri, path: "/spec/BAD.jiku", text: malformedSrc },
    ]);

    // Colon note (`&PAYMENT?tbd=担当:田中#rules`) is indexed, hoverable, and Quick-Fixable.
    const resolvedHover = lspHover(index, orderUri, { line: 9, character: 10 });
    expect(resolvedHover?.contents.value).toContain(
      "未定リンク（`?tbd`）の参照先は既に存在します",
    );
    expect(resolvedHover?.contents.value).toContain("spec://PAYMENT#rules");

    const actions = lspCodeActions(index, orderUri, {
      start: { line: 9, character: 0 },
      end: { line: 9, character: 40 },
    });
    expect(actions).toHaveLength(1);
    const edit = actions[0]?.edit.changes[orderUri]?.[0];
    const line9 = pageWithTbds.split("\n")[9]!;
    expect(
      line9.slice(0, edit!.range.start.character) +
        line9.slice(edit!.range.end.character),
    ).toBe("ref = &PAYMENT#rules");

    // Malformed URIs on line 5 of BAD.jiku produce ZERO indexed refs and ZERO Quick Fixes.
    const badDoc = index.byUri.get(badUri)!;
    expect(badDoc.references.filter((r) => r.range.start.line === 5)).toEqual(
      [],
    );
    expect(
      lspCodeActions(index, badUri, {
        start: { line: 5, character: 0 },
        end: { line: 5, character: 200 },
      }),
    ).toEqual([]);

    // Commas inside TbdNote (`spec://PAYMENT?tbd=a,b#rules`) must not truncate the token or corrupt Quick Fix;
    // trailing commas on non-TBD URIs (`spec://PAYMENT#rules,`) still resolve cleanly.
    const commaSrc = `[spec COMMA] "カンマ検証"
version = 1

[[acceptance_criteria #ac]] "テスト"
[scenario] "カンマ"
given = "see spec://PAYMENT#rules, and"
when = "実行"
then = "結果"
ref = "spec://PAYMENT?tbd=a,b#rules"
`;
    const commaUri = "file:///spec/COMMA.jiku";
    const commaIndex = buildWorkspaceIndex([
      { uri: paymentUri, path: "/spec/PAYMENT.jiku", text: resolvedPayment },
      { uri: commaUri, path: "/spec/COMMA.jiku", text: commaSrc },
    ]);
    const commaDoc = commaIndex.byUri.get(commaUri)!;
    const line5Ref = commaDoc.references.find((r) => r.range.start.line === 5);
    expect(line5Ref?.targetSpecKey).toBe("PAYMENT");
    expect(line5Ref?.targetAnchor).toBe("rules");
    const line8Ref = commaDoc.references.find((r) => r.range.start.line === 8);
    expect(line8Ref?.targetSpecKey).toBe("PAYMENT");
    expect(line8Ref?.targetAnchor).toBe("rules");
    expect(line8Ref?.tbdNote).toBe("a,b");

    const commaActions = lspCodeActions(commaIndex, commaUri, {
      start: { line: 8, character: 0 },
      end: { line: 8, character: 50 },
    });
    expect(commaActions).toHaveLength(1);
    const commaEdit = commaActions[0]?.edit.changes[commaUri]?.[0]!;
    const commaLine8 = commaSrc.split("\n")[8]!;
    expect(
      commaLine8.slice(0, commaEdit.range.start.character) +
        commaLine8.slice(commaEdit.range.end.character),
    ).toBe('ref = "spec://PAYMENT#rules"');
  });
});
