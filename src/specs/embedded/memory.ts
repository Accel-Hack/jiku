import * as v from "valibot";
import { base, entries, text, unique } from "../block-fields";

const address = v.pipe(text, v.regex(/^0x[0-9a-fA-F]{1,8}$/));
const bytes = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(0x100000000));
export const memoryMap = v.pipe(
  v.strictObject({
    ...base, type: v.literal("embedded_diagram"), mode: v.literal("memory"),
    base_address: address, size: bytes,
    regions: entries(v.strictObject({
      name: text, start: address, size: bytes, update: v.optional(v.picklist(["preserve","replace"])), description: v.optional(text),
    })),
  }),
  v.check(({base_address, size, regions}) => {
    const end = Number(base_address) + size;
    if (end > 0x100000000 || !unique(regions.map(r => r.name))) return false;
    let nextFree = Number(base_address);
    for (const r of [...regions].sort((a,b) => Number(a.start)-Number(b.start))) {
      const start = Number(r.start);
      if (start < nextFree || start + r.size > end) return false;
      nextFree = start + r.size;
    }
    return true;
  }, "領域は32ビットのアドレス空間とバンク容量に収め、名前とアドレス範囲を重複させないでください。"),
  v.description("32ビットのバンクに配置する領域とファームウェア更新時の扱い。"),
);
