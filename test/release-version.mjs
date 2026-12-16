import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => readFileSync(file, "utf8");
const { version } = JSON.parse(read("package.json"));
assert.match(version, /^\d+\.\d+\.\d+(-[\w.-]+)?$/);
if (process.argv[2] !== undefined) assert.equal(process.argv[2], "v" + version);
assert.equal(JSON.parse(read("editors/vscode/package.json")).version, version);
for (const dir of ["native", "native/jiku-core", "native/jiku-engine", "native/jiku-wasm"]) {
  assert.equal(read(dir + "/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1], version, dir);
}
console.log("All package versions agree on v" + version);
