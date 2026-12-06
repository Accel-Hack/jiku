import { expect, test } from "bun:test";
import { setBlock } from "@jiku-lang/jiku/tools/block";

const names = {
  sources: "text / data",
  body: "text",
  json: "data",
  title: "heading",
  after: "insertAfter",
  before: "insertBefore",
};

test("block editing names the caller's arguments and reports the source count", async () => {
  const file = import.meta.resolveSync(
    "@jiku-lang/jiku/examples/jiku-showcase.jiku",
  );
  await expect(setBlock(file, "example", {})).rejects.toThrow("--body・--json");
  await expect(setBlock(file, "example", { names })).rejects.toThrow(
    "指定がありません",
  );
  await expect(
    setBlock(file, "example", { names, block: {}, body: "" }),
  ).rejects.toThrow(
    "text / data のうち 1 つだけで指定してください（2 つ指定されています）",
  );
  await expect(
    setBlock(file, "example", { names, body: "", after: "a", before: "b" }),
  ).rejects.toThrow("insertAfter と insertBefore");
  await expect(
    setBlock(file, "example", { names, block: {}, title: "Example" }),
  ).rejects.toThrow(
    "heading は text と併せて指定してください（data ではブロックの JSON に書きます）",
  );
});
