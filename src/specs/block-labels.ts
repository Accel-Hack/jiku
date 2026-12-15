import type { Block } from "./document";

export const blockSearchTypeLabels: Record<Block["type"], string> = {
  state_transitions: "状態遷移",
  decision_table: "判定表",
  permission_matrix: "権限表",
  acceptance_criteria: "受け入れ条件",
  api_operation: "HTTP API",
  data_model: "データモデル",
};
