import { randomUUID } from "node:crypto";
import { lstat, open, rename, rm } from "node:fs/promises";
import { dirname, sep } from "node:path";

export async function writeAtomicRegularFile(file: string, content: string) {
  const entry = await lstat(file);
  if (!entry.isFile()) throw new Error("通常ファイル以外は更新できません。");

  // Keep symlink/.. components intact so the temp is on the target filesystem.
  const temp = `${dirname(file)}${sep}.jiku-${randomUUID()}.tmp`;
  const handle = await open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(content, "utf8");
      await handle.chmod(entry.mode & 0o777);
    } finally {
      await handle.close();
    }
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
