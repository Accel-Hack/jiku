import * as v from "valibot";
import { base, entries, text, unique } from "../block-fields";
import { tick, timeUnit } from "./time";

const span = v.strictObject({
  start: tick, end: tick, state: v.picklist(["running", "ready", "blocked"]),
});
const lane = v.strictObject({
  name: text, kind: v.picklist(["task", "isr"]), deadline: v.optional(tick),
  spans: entries(span, 128),
});
export const execution = v.pipe(
  v.strictObject({
    ...base, type: v.literal("embedded_diagram"), mode: v.literal("execution"),
    unit: timeUnit, lanes: entries(lane, 64),
  }),
  v.check(({lanes}) => unique(lanes.map(l => l.name)) && lanes.every(l =>
    l.spans.at(-1)?.state === "running" &&
    (l.deadline === undefined || l.deadline >= l.spans[0]!.start) &&
    l.spans.every((s, i) => s.end > s.start && (i === 0 || l.spans[i-1]!.end === s.start))),
    "各起動の区間を時刻順に連続して指定し、最後は実行で完了してください。"),
  v.check(({lanes}) => {
    const running = lanes.flatMap(l => l.spans.filter(s => s.state === "running"))
      .sort((a,b) => a.start - b.start);
    return running.every((s,i) => i === 0 || running[i-1]!.end <= s.start);
  }, "単一コアで同時に実行できるタスク・割り込みは1つです。"),
  v.description("単一コアでのタスク・割り込みごとの実行区間と締切。"),
);
