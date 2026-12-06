import type { BlockOf } from "@jiku-lang/jiku/document";
import { componentStatusLabels } from "@jiku-lang/jiku/presentation";

export const jobMatchLabels = {
  all: "すべて成立",
  any: "いずれか成立",
} as const;

export function formatJobExit(code: string): string {
  return code === "success" ? "成功" : code === "failure" ? "失敗" : code;
}

type ArchitectureNode = Extract<
  BlockOf<"architecture">,
  { mode: "logical" }
>["nodes"][number];

export function formatSystemComponentLabel(
  component: ArchitectureNode,
): string {
  return component.status && component.status !== "current"
    ? `${component.title}（${componentStatusLabels[component.status]}）`
    : component.title;
}
