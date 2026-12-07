import * as v from "valibot";
import { base, entries, text, unique } from "../block-fields";

const endpoints = v.pipe(entries(text, 32), v.check(unique));
const channel = {
  name: text, writers: endpoints, readers: endpoints, payload: text,
};
export const communication = v.pipe(
  v.strictObject({
    ...base, type: v.literal("embedded_diagram"), mode: v.literal("communication"),
    actors: entries(v.strictObject({name: text, kind: v.picklist(["task", "isr"])}), 64),
    channels: entries(v.variant("kind", [
      v.strictObject({...channel, kind: v.literal("queue"),
        capacity: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
        on_full: v.picklist(["drop_newest","drop_oldest","block"])}),
      v.strictObject({...channel, kind: v.literal("shared_buffer"), synchronization: text}),
      v.strictObject({...channel, kind: v.literal("notification")}),
    ]), 64),
  }),
  v.check(({actors, channels}) => {
    const kinds = new Map(actors.map(a => [a.name, a.kind]));
    return unique(actors.map(a => a.name)) && unique(channels.map(c => c.name)) && channels.every(c =>
      [...c.writers, ...c.readers].every(name => kinds.has(name)) &&
      !(c.kind === "queue" && c.on_full === "block" && c.writers.some(name => kinds.get(name) === "isr")));
  }, "送受信者は定義済みの名前で指定してください。割り込みから送るキューは満杯時にブロックできません。"),
  v.description("タスク・割り込み間の通知、キューと共有バッファの接続。"),
);
