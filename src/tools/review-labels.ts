import reasons from "./reasons.ja.json";

export function reviewReason(reason: string, ja: boolean) {
  const label = ja && Object.hasOwn(reasons, reason) && reasons[reason as keyof typeof reasons];
  return label ? `${label}（${reason}）` : reason;
}

export function suggestedTestJa(reason: string) {
  switch (reason) {
    case "outcome_changed": return "この入力と境界の両側をテストしてください";
    case "permission_condition_changed": return "変更前後の条件で本人と第三者の操作を確認してください";
    case "permission_grant_added": case "permission_grant_removed":
    case "permission_revoked": case "permission_escalated": case "permission_changed": return "許可・拒否の両方のロールを確認してください";
    case "api_contract_removed": case "api_schema_incompatible": return "従来のリクエストと応答契約を再検査してください";
    case "invariant_violated": case "baseline_invariant_violated": return "反例を再現し禁止状態に到達しないことを確認してください";
    case "invariant_changed": case "invariant_removed": return "禁止条件を復元するか、変更の承認を得てください";
    case "invalid_source": case "unresolved_tbd": return "入力を修正して再検査してください";
    default: return "対象の定義と利用箇所、未検査の範囲を確認してください";
  }
}
