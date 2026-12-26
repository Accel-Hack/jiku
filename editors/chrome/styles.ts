export const styles = `
:host {
  --border: var(--borderColor-default, #d1d9e0);
  --subtle: var(--bgColor-muted, #f6f8fa);
  --muted: var(--fgColor-muted, #59636e);
  --accent: var(--fgColor-accent, #0969da);
  --profit: var(--fgColor-success, #116329);
  --loss: var(--fgColor-danger, #b42324);
  --tint: var(--bgColor-accent-muted, #ddf4ff);
  display: block;
  min-width: 0;
  padding: clamp(12px, 2vw, 28px);
  color: var(--fgColor-default, #1f2328);
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  overflow-wrap: anywhere;
}
:host([hidden]) { display: none; }
:host([data-theme="dark"]) {
  --border: var(--borderColor-default, #3d444d);
  --subtle: var(--bgColor-muted, #151b23);
  --muted: var(--fgColor-muted, #9198a1);
  --accent: var(--fgColor-accent, #58a6ff);
  --profit: var(--fgColor-success, #56d364);
  --loss: var(--fgColor-danger, #ff8182);
  --tint: var(--bgColor-accent-muted, #11233c);
  color: var(--fgColor-default, #f0f6fc);
}
article { max-width: 1080px; margin: 0 auto; }
article > header + p { color: var(--muted); line-height: 1.7; font-size: 13px; }
header, summary { display: flex; gap: 6px 12px; flex-wrap: wrap; align-items: center; }
header { justify-content: space-between; }
h2 { margin: 0; font-size: 21px; line-height: 1.35; }
h4, p, dl, pre { margin: 0; }
header + p, aside p { margin-top: 6px; }
article > details, aside { margin-top: 20px; border: 1px solid var(--border); border-radius: 8px; }
aside { padding: 14px; border-color: var(--borderColor-attention-emphasis, #bf8700); }
summary { padding: 12px 16px; cursor: pointer; border-radius: inherit; }
summary:hover { background: var(--subtle); }
summary::before { content: ""; width: 6px; height: 6px; border: solid var(--muted); border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
details[open] > summary::before { transform: translateY(-2px) rotate(45deg); }
strong { font-size: 15px; }
small { margin-left: auto; color: var(--muted); font-size: 12px; }
code, pre { font: 12px/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; }
code { color: var(--muted); }
header code { background: var(--subtle); padding: 2px 8px; border-radius: 5px; }
details > div { padding: 4px 16px 16px; }
details > div > * + * { margin-top: 12px; }
details > div > h4:not(:first-child) { margin-top: 24px; }
details details, pre { background: var(--subtle); border-radius: 6px; }
pre, .scroll { max-width: 100%; overflow: auto; }
pre { padding: 12px; }
img { display: block; max-width: 100%; height: auto; margin: auto; }
img.chart { max-width: none; }
@media (max-width: 800px) { img { max-width: none; } }
table { border-spacing: 0; width: 100%; text-align: left; font-size: 13px; }
th, td { padding: 9px 12px; min-width: 5em; border-bottom: 1px solid var(--border); }
th { background: var(--subtle); font-weight: 600; }
th.outcome { color: var(--accent); background: var(--tint); }
td.outcome { font-weight: 600; }
td:not(.outcome) + td.outcome { border-left: 1px solid var(--border); }
dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 18px; }
dt { text-transform: capitalize; color: var(--muted); font-weight: 600; }
dd { margin: 0; }
.properties { display: grid; grid-template-columns: minmax(7em, 22%) 1fr; gap: 0; font-size: 13px; }
.properties > * { padding: 9px 8px; border-top: 1px solid var(--border); min-width: 0; }
.properties dt { text-transform: none; }
.properties dd { white-space: pre-wrap; }
.properties ul { margin: 0; padding-inline-start: 1.25em; }
.properties li + li { margin-top: 4px; }
.metadata { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; font-size: 13px; color: var(--muted); }
.metadata .unit { margin-left: auto; }
.status { color: var(--accent); font-size: 12px; font-weight: 600; }
.ledger { font-size: 14px; line-height: 1.5; }
.ledger thead th { color: var(--muted); font-size: 12px; white-space: nowrap; }
.ledger tbody th { min-width: 8em; background: transparent; font-weight: 500; }
.ledger tbody th span { display: inline-block; margin-inline-start: 10px; font-size: 12px; color: var(--muted); }
.ledger > tbody > tr > td { vertical-align: middle; }
.ledger .number { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ledger .negative { color: var(--loss); font-weight: 600; }
.ledger .positive { color: var(--profit); font-weight: 600; }
.ledger .total > * { background: color-mix(in srgb, var(--tint) 58%, transparent); font-weight: 700; border-bottom: 0; }
.ledger tbody tr:not(.total):hover { background: var(--subtle); }
.ledger button { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; font: inherit; color: var(--accent); background: none; border: 0; padding: 0; text-align: left; }
.ledger button::before { content: ""; width: 6px; height: 6px; flex-shrink: 0; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
.ledger button[aria-expanded="true"]::before { transform: rotate(45deg); }
.breakdown { display: grid; gap: 18px; padding: 6px 0 12px; }
.breakdown > div { min-width: 0; }
.breakdown h4 { font-size: 13px; margin: 0 0 6px; }
.breakdown .ledger { font-size: 13px; }
.breakdown .ledger th:first-child { width: 24%; }
.breakdown .ledger th.number { width: 20%; }
.breakdown .ledger td:last-child { color: var(--muted); }
details details > .scroll { padding: 0; }
@media (max-width: 640px) {
  .ledger { font-size: 13px; }
  .ledger th, .ledger td { min-width: 4em; padding: 8px; }
  details > div { padding-inline: 10px; }
  .properties { grid-template-columns: 1fr; }
  .properties dt { padding-bottom: 0; }
  .properties dd { border-top: 0; padding-top: 4px; }
}
td { white-space: pre-wrap; vertical-align: top; }
.overview { justify-content: flex-start; margin: 12px 0; }
.overview strong { color: var(--fgColor-danger, #cf222e); }
b { border-radius: 5px; font-size: 12px; padding: 2px 7px; }
.added { background: var(--bgColor-success-muted, #dafbe1); color: var(--fgColor-success, #116329); }
.removed { background: var(--bgColor-danger-muted, #ffebe9); color: var(--fgColor-danger, #a40e26); }
.modified { color: var(--accent); background: var(--tint); }
details > div > div > pre { border-radius: 0; padding: 5px 10px; white-space: pre-wrap; }
details > div > div > p { margin-bottom: 8px; }
`;
