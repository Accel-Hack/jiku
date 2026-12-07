import * as v from "valibot";
import { base, entries, text, unique } from "../block-fields";

const timeUnit = v.picklist(["ns", "us", "ms"]);
const tick = v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(1_000_000_000));
const point = v.strictObject({ signal: text, at: tick });
const interval = v.strictObject({
  name: text, from: point, to: point, min: v.optional(tick), max: v.optional(tick),
});

export const timing = v.pipe(
  v.strictObject({
    ...base, type: v.literal("embedded_diagram"), mode: v.literal("timing"),
    unit: timeUnit, step: v.pipe(tick, v.minValue(1)),
    signals: entries(v.strictObject({
      name: text, wave: v.pipe(v.string(), v.regex(/^[01][01.]{0,127}$/)),
    }), 32),
    intervals: v.optional(entries(interval, 32)),
  }),
  v.check(({ signals }) => unique(signals.map(s => s.name)) &&
    signals.every(s => s.wave.length === signals[0]!.wave.length),
    "信号名は一意にし、すべての波形を同じ長さにしてください。"),
  v.check(({ signals, intervals }) => (intervals ?? []).every(i => {
    const hasPoint = (p: typeof i.from) => signals.some(s => s.name === p.signal && p.at < s.wave.length);
    return hasPoint(i.from) && hasPoint(i.to) && i.from.at <= i.to.at &&
      (i.min !== undefined || i.max !== undefined) && (i.min ?? 0) <= (i.max ?? Infinity);
  }), "区間の両端には存在する信号と目盛を指定し、下限または上限を指定してください。"),
);
