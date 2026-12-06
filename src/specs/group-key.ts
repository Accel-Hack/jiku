import * as v from "valibot";
import { specKeyPattern } from "./spec-uri";

export const specGroupKeyMaxLength = 64;

export const specGroupKeySchema = v.pipe(
  v.string(),
  v.trim(),
  v.nonEmpty("括りキーを入力してください。"),
  v.maxLength(
    specGroupKeyMaxLength,
    `括りキーは${specGroupKeyMaxLength}文字以内で指定してください。`,
  ),
  v.regex(
    specKeyPattern,
    "括りキーは英字で始まる英数字・ハイフン・下線で指定してください。",
  ),
);
