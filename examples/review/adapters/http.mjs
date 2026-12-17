// Choose the test endpoint explicitly. Specification text never selects a URL.
export async function evaluate({ kind, blockId, inputs }) {
  if (kind !== "decision" || blockId !== "shipping") throw new Error("Unsupported Jiku case");
  if (!process.env.JIKU_QUOTE_URL) throw new Error("Set JIKU_QUOTE_URL to a test endpoint");
  const response = await fetch(process.env.JIKU_QUOTE_URL, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tier: inputs.tier, total: Number(inputs.total) }),
    redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Shipping service returned HTTP " + response.status);
  const { fee } = await response.json();
  if (typeof fee !== "string") throw new Error("Expected a string fee");
  return [[fee]];
}
