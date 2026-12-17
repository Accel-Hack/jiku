// This module is bundled into the CLI and loaded from the pinned Action checkout.
// It never imports anything from the project being reviewed.
const rules = {
  failOnBreaking: r => r.impact === "breaking",
  failOnEscalation: r => r.approvals.some(a => a === "permission_escalated" || a === "permission_grant_added"),
  failOnProtectionChange: r => r.approvals.some(a => a === "invariant_changed" || a === "invariant_removed"),
  failOnConditionChange: r => r.approvals.includes("permission_condition_changed"),
  requireComparable: r => !r.complete,
};

export function validatePolicy(policy) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    throw new Error("Expected a reviewPolicy object in jiku.json");
  }
  for (const [key, value] of Object.entries(policy)) {
    if (!Object.hasOwn(rules, key) || typeof value !== "boolean") {
      throw new Error("Invalid reviewPolicy setting in jiku.json · " + key);
    }
  }
  return policy;
}

export function blockedRules(review, policy) {
  const enabled = Object.keys(validatePolicy(policy)).filter(key => policy[key]);
  if (enabled.length && !review) throw new Error("Upgrade Jiku to enable review policies");
  if (enabled.includes("failOnConditionChange") && review.policyVersion !== 1) {
    throw new Error("Upgrade Jiku to review permission conditions");
  }
  return enabled.filter(key => rules[key](review));
}
