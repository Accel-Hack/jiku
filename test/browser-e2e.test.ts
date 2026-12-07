import { expect, test } from "bun:test";
import { pageProblems, viewports } from "../scripts/browser-e2e";

const clean = { overflow: 0, missingBlocks: [], collapsedBlocks: [], imagesWithoutAlt: 0, brokenImages: [], missingDrawings: [] };

test("the browser check covers a desktop and a phone width", () => {
  expect(viewports.map((v) => [v.width, v.mobile])).toEqual([
    [1280, false],
    [390, true],
  ]);
});

test("a clean page has no problems; sub-pixel overflow is tolerated", () => {
  expect(pageProblems(clean, [])).toEqual([]);
  expect(pageProblems({ ...clean, overflow: 1 }, [])).toEqual([]);
});

test("every kind of finding is reported", () => {
  const problems = pageProblems(
    { overflow: 40, missingBlocks: ["a"], collapsedBlocks: ["b"], imagesWithoutAlt: 2, brokenImages: ["c"], missingDrawings: ["wave"] },
    ["script error: x"],
  );
  expect(problems).toHaveLength(7);
  expect(problems[0]).toBe("script error: x");
});
