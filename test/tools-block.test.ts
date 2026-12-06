import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getBlock, removeBlock, setBlock } from "@jiku-lang/jiku/tools/block";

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

describe("saving block edits", () => {
  const original =
    '[spec SAMPLE] "Sample"\n[[markdown #intro]] "Intro"\nbody = "Original"\n';
  let dir: string;
  let page: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "jiku-block-"));
    page = join(dir, "page.jiku");
    await writeFile(page, original);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("set and remove replace the file only after the new page is ready", async () => {
    const beforeSet = join(dir, "before-set");
    const beforeRemove = join(dir, "before-remove");
    await link(page, beforeSet);
    await setBlock(page, "note", { title: "Note", body: "New" });
    expect(await readFile(beforeSet, "utf8")).toBe(original);
    expect(await getBlock(page, "note")).toBe("New");

    await link(page, beforeRemove);
    await removeBlock(page, "note");
    expect(await getBlock(beforeRemove, "note")).toBe("New");
    await expect(getBlock(page, "note")).rejects.toThrow("note");
    expect(await getBlock(page, "intro")).toBe("Original");
  });

  test.skipIf(process.platform === "win32")(
    "editing a symlink keeps the link and the target's permissions",
    async () => {
      const alias = join(dir, "alias.jiku");
      const intermediate = join(dir, "intermediate.jiku");
      const originalLink = join(dir, "original");
      await link(page, originalLink);
      await symlink("page.jiku", intermediate);
      await symlink(intermediate, alias);
      await chmod(page, 0o664);
      await setBlock(alias, "intro", { body: "Updated" });
      expect((await lstat(alias)).isSymbolicLink()).toBe(true);
      expect((await lstat(intermediate)).isSymbolicLink()).toBe(true);
      expect(await readFile(originalLink, "utf8")).toBe(original);
      expect((await stat(page)).mode & 0o777).toBe(0o664);
      expect(await getBlock(page, "intro")).toBe("Updated");
    },
  );

  test.skipIf(process.platform === "win32")(
    "a relative symlink with .. writes beside the resolved target",
    async () => {
      const inner = join(dir, "target", "inner");
      const pages = join(dir, "target", "pages");
      await mkdir(inner, { recursive: true });
      await mkdir(pages);
      const target = join(pages, "page.jiku");
      await writeFile(target, original);
      await symlink(inner, join(dir, "jump"));
      const alias = join(dir, "alias.jiku");
      await symlink("jump/../pages/page.jiku", alias);

      await setBlock(alias, "intro", { body: "Updated" });
      expect(await getBlock(target, "intro")).toBe("Updated");
      expect(await readdir(pages)).toEqual(["page.jiku"]);
    },
  );

  test.skipIf(process.platform === "win32")(
    "a partial write leaves the original intact and removes the temporary file",
    async () => {
      // Limit only the child writer's file size. Ignore SIGXFSZ so the OS
      // reports EFBIG and the normal cleanup path can run.
      const child = Bun.spawnSync([
        "sh",
        "-c",
        'ulimit -f 16 && trap "" XFSZ && exec "$@"',
        "writer",
        process.execPath,
        "-e",
        'const {setBlock} = await import(process.argv[1]); await setBlock(process.argv[2], "intro", {body: "x".repeat(65536)})',
        import.meta.resolveSync("@jiku-lang/jiku/tools/block"),
        page,
      ]);
      expect(child.exitCode).not.toBe(0);
      expect(child.stderr.toString()).toMatch(/EFBIG|file too large/i);
      expect(await readFile(page, "utf8")).toBe(original);
      expect(await readdir(dir)).toEqual(["page.jiku"]);
    },
  );
});
