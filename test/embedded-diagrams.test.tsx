import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { parseSpecJiku, validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { DocumentView } from "@jiku-lang/jiku/renderer";

const source = readFileSync(new URL("../examples/embedded-sensor.jiku", import.meta.url), "utf8");

function render(sourceText = source) {
  return renderToStaticMarkup(<DocumentView spec={parseSpecJiku(sourceText)}
    resources={{imageSource: s => s, linkTarget: s => s}}/>);
}

test("reset to first transfer meets the minimum exactly and flags an early transfer", () => {
  expect(render()).toContain("範囲内");
  expect(render(source.replace("min = 30", "min = 31"))).toContain("範囲外");
  expect(() => render(source.replace('signal = "RESET_N"', 'signal = "missing"'))).toThrow();
});

test("a register has disjoint inclusive fields and stores the reset value in those bits", () => {
  expect(render()).toContain("[2:1]");
  expect(render()).toContain("byte 0–2");
  expect(() => render(source.replace("lsb = 3", "lsb = 2"))).toThrow();
  expect(() => render(source.replace('reset = "0x00"', 'reset = "0x20"'))).toThrow();
  expect(() => render(source.replace("last_byte = 2", "last_byte = 4"))).toThrow();
});

test("on one core the IRQ preempts acquisition and transmission completes on its deadline", () => {
  expect(render()).toContain("締切内");
  expect(render()).not.toContain("締切超過");
  expect(render(source.replace("end = 1000", "end = 1001"))).toContain("締切超過");
  expect(() => render(source.replace("end = 200, state = running", "end = 201, state = running"))).toThrow();
  expect(() => render(source.replace("spans = [{ start = 200", "spans = [{ start = 199"))).toThrow();
});

test("an update ends immediately before calibration, including the last flash byte", () => {
  expect(render()).toContain("0x0803DFFF");
  expect(render()).toContain("0x0803FFFF");
  expect(() => render(source.replace("size = 221184", "size = 221185"))).toThrow();
  expect(() => render(source.replace("size = 8192", "size = 8193"))).toThrow();
  expect(render(source.replace("size = 8192", "size = 8191"))).toContain("未割り当て 1 B");
});

test("sample delivery names its producers, queue capacity, full policy and synchronization", () => {
  expect(render()).toContain("8 件 · 満杯時は最古を破棄");
  expect(render()).toContain("読み書きとも同じミューテックス");
  expect(() => render(source.replace('readers = ["送信タスク"]', 'readers = ["存在しない"]'))).toThrow();
  const blocked = source.replace("on_full = drop_oldest", "on_full = block");
  expect(() => render(blocked.replace('writers = ["計測タスク"]', 'writers = ["受信割り込み"]'))).toThrow();
});


test("draft validation returns diagnostics for malformed reset values and fractional bit indices", () => {
  for (const draft of [
    source.replace('reset = "0x00"', 'reset = "invalid"'),
    source.replace("msb = 7", "msb = 6.5"),
  ]) {
    const result = validateSpecJiku(draft);
    expect(result.valid).toBe(false);
    expect(result.diagnostics.map(d => d.code)).toContain("JIKU_SCHEMA_INVALID");
  }
});
