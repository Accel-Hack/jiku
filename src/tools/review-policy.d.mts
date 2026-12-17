import type { Review } from "./review";
import type { ReviewPolicy } from "./config";

export function validatePolicy(value: unknown): ReviewPolicy;
export function blockedRules(review: Review, policy: ReviewPolicy): string[];
