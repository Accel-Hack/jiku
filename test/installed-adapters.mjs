// Run the downloaded examples as a consumer would, with no external service.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile);
const cli = resolve(process.argv[2]);
const review = resolve(dirname(cli), "../examples/review");
const cwd = mkdtempSync(join(tmpdir(), "jiku-adapters-"));
let threshold = 50;
const totals = [];
const server = createServer(async (req, res) => {
  let data = "";
  for await (const chunk of req) data += chunk;
  const { tier, total } = JSON.parse(data);
  totals.push(total);
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ fee: tier === "pro" || total >= threshold ? "free" : "$5" }));
});
try {
  cpSync(join(review, "adapters"), cwd, { recursive: true });
  await run(process.execPath, [cli, "diff", join(review, "approved/shipping.md"),
    join(review, "proposed/shipping.md"), "--format", "test", "--require-all", "-o", "review.test.mjs"], { cwd });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const execute = adapter => run(process.execPath, ["--experimental-strip-types", "review.test.mjs"], {
    cwd, timeout: 20000, env: { ...process.env, JIKU_ADAPTER: "./" + adapter,
      JIKU_QUOTE_URL: "http://127.0.0.1:" + server.address().port + "/quote" },
  });
  for (const adapter of ["shipping.mts", "python.mjs", "http.mjs"]) await execute(adapter);
  assert.deepEqual(totals, [50, 55, 59]);
  threshold = 60;
  await assert.rejects(execute("http.mjs"), error => error.code === 1 && error.stdout.includes("$5"));
  console.log("Verified packaged TypeScript, Python and HTTP adapters and rejected the changed shipping fee.");
} finally {
  server.close();
  rmSync(cwd, { recursive: true, force: true });
}
