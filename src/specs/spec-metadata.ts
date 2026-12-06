import * as v from "valibot";
import { noControlChars } from "../text";

export const docStatuses = [
  "draft",
  "proposed",
  "active",
  "on_hold",
  "deprecated",
  "rejected",
] as const;
export type DocStatus = (typeof docStatuses)[number];
export const docStatusLabels = {
  draft: "下書き",
  proposed: "提案中",
  active: "現行",
  on_hold: "保留",
  deprecated: "非推奨",
  rejected: "却下",
} as const satisfies Record<DocStatus, string>;
const docStatusSet: ReadonlySet<string> = new Set(docStatuses);
export function isDocStatus(value: unknown): value is DocStatus {
  return typeof value === "string" && docStatusSet.has(value);
}
export const sourceCommitMaxLength = 100;
export const sourceCommitSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(
    1,
    "source_commit には空でない文字列または null を指定してください。",
  ),
  v.maxLength(
    sourceCommitMaxLength,
    `source_commit は${sourceCommitMaxLength}文字以内で指定してください。`,
  ),
  v.check(noControlChars, "source_commit に制御文字は使用できません。"),
);
