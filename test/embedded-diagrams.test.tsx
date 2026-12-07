import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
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
