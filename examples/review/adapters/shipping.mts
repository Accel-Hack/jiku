// Replace this sample function with the production calculation.
function quote(tier: string, total: number): string {
  return tier === "pro" || total >= 50 ? "free" : "$5";
}

type Input = { kind: string; blockId: string; inputs: Record<string, string> };

export function evaluate({ kind, blockId, inputs }: Input): string[][] {
  if (kind !== "decision" || blockId !== "shipping") throw new Error("Unsupported Jiku case");
  const { tier, total } = inputs;
  if (!tier || !total || !Number.isFinite(Number(total))) throw new Error("Invalid shipping input");
  return [[quote(tier, Number(total))]];
}
