import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("./shipping.py", import.meta.url));

export function evaluate(input) {
  return JSON.parse(execFileSync("python3", [script], {
    input: JSON.stringify(input), encoding: "utf8", timeout: 5000,
  }));
}
