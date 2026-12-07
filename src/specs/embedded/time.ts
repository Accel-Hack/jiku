import * as v from "valibot";

export const timeUnit = v.picklist(["ns", "us", "ms"]);
export const tick = v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(1_000_000_000));
