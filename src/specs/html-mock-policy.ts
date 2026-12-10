/**
 * Layer 2 protocol policy for sandboxed HTML mock snippets (shared across packs
 * via `htmlMockSource` and enforced by the Layer 4 HTML mock sanitizer).
 * Kept Valibot-free so lightweight consumers do not pull in schema graphs.
 */
export const disallowedHtmlMockTagSource = "(?:meta|base)";
