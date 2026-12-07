import * as v from "valibot";
import { base, entries, text, unique } from "../block-fields";

const bit = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(511));
const resetLiteral = /^0x[0-9a-fA-F]{1,128}$/;
const field = v.strictObject({
  name: text,
  lsb: bit,
  msb: bit,
  access: v.optional(v.picklist(["RO", "RW", "WO", "W1C", "reserved"])),
  reset: v.optional(v.pipe(text, v.regex(resetLiteral))),
  covers: v.optional(v.strictObject({ first_byte: bit, last_byte: bit })),
  description: v.optional(text),
});
export const bitLayout = v.pipe(
  v.strictObject({
    ...base, type: v.literal("embedded_diagram"), mode: v.literal("bits"),
    kind: v.picklist(["register", "frame"]),
    width: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(512)),
    byte_order: v.optional(v.picklist(["big", "little"])),
    fields: entries(field),
  }),
  v.check(({ fields, width, kind, byte_order }) => {
    if (kind === "frame" && (width % 8 !== 0 || !byte_order)) return false;
    if (!unique(fields.map(f => f.name))) return false;
    let previous = -1;
    for (const f of [...fields].sort((a,b) => a.lsb - b.lsb)) {
      if (f.lsb <= previous || f.msb < f.lsb || f.msb >= width) return false;
      // Valibot can run object checks after a field constraint has reported an issue.
      if (f.reset && resetLiteral.test(f.reset) &&
          BigInt(f.reset).toString(2).length > f.msb - f.lsb + 1) return false;
      if (kind === "frame" && (f.access || f.reset)) return false;
      if (f.covers && (kind !== "frame" || f.covers.first_byte > f.covers.last_byte || f.covers.last_byte >= width / 8)) return false;
      previous = f.msb;
    }
    return true;
  }, "ビット範囲・初期値・CRC対象を確認してください。フレームはバイト境界とバイト順が必要です。"),
  v.description("レジスタまたは通信フレームのビット番号、フィールド境界、アクセス条件。"),
);
