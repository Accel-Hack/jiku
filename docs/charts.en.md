# Draw charts from an existing table

[日本語](charts.jp.md) · [Try all three charts](../examples/charts.jiku)

| `type` | Use | `series` |
| --- | --- | --- |
| `bar` | Compare grouped values | 1–8 columns. Negative bars extend below zero |
| `line` | Follow changes in row order | 1–8 columns. No sorting by date or magnitude |
| `pie` | Show shares of one total | One nonnegative column with a positive sum |

## Example

Edit the source table to update all its charts. Try **Charts from a table** in the Playground.

```jiku
[spec DELIVERY] "Delivery"
version = 1

[[decision_table #rates]] "Rates"
hit_policy = unique
| "Zone" => "Standard" | "Express" |
| --- => --- | --- |
| "Local" => "480" | "720" |
| "Remote" => "890" | "1250" |

[[x-chart #prices]] "Rates in yen"
type = bar
source = &DELIVERY#rates
series = ["Standard", "Express"]
```

| Setting | Meaning |
| --- | --- |
| `source` | Same-page `&KEY#block` or `&#block`. Forward references work. No external requests |
| `series` | Distinct numeric column names in display order. Empty cells, currency strings and predicates are invalid |
| `label` | Defaults to the first column. Select another by name, e.g. `label = "Zone"`. Use one value per row |
| Position | Charts appear where their `[[x-chart]]` block occurs. The source table stays in place |

## Sources

| Table | Data |
| --- | --- |
| `decision_table` | Condition and named outcome columns. Reads cells without evaluating rules |
| Extension with `columns` and `rows` | `columns = ["Month", "Count"]` and `rows = [["Apr", 12], ["May", 15]]`. Optional `unit` appears in the chart |
| `x-ah.divisions` | `"列"` headings and numeric arrays per division. The first column is `事業部` |
| `x-ah.engineers` | `"列"` headings and numeric arrays in `"担当別"`. The first column is `担当` |

The last two report adapters run in Chrome, Playground and TypeScript previews. They omit `合計` to avoid double counting and display `単位` when supplied. Native and direct WASM SVG exports support the first two formats.

## Preview and verification

```sh
bun src/cli.ts fmt --check examples/charts.jiku
bun src/cli.ts lint examples/charts.jiku
bun src/visual/preview.ts examples/charts.jiku charts.html
cargo run --manifest-path native/Cargo.toml -- svg examples/charts.jiku -o .work/charts
```

- Select **Jiku** on GitHub file and Blame pages. In pull requests, the diff view marks unchanged charts linked to an edited table as **Source changed**.
- `fmt` writes `type = bar` as `type = "bar"` and `source = &#rates` as `source = "spec://DELIVERY#rates"`. Both inputs produce the same chart.
- Previews retain the settings and explain invalid references, values, unsupported properties and sections. Resolve `?` placeholders before rendering.
- `lint` reports extension warnings and exits with status 0 for warnings alone. Use the native `svg` command above to check rendering. It exits with status 1 before writing files if a chart fails.
- Limits are 1–100 rows, 64 charts and 8 MiB of chart SVG per page. Each label, series name and unit allows 512 bytes. Values may be zero or have magnitudes from `1e-12` through `9007199254740991`.
- `x-chart` uses the [extension contract](../spec/governance.en.md). Each block still raises one `JIKU_EXTENSION_BLOCK` warning. Standard reference checks, lint and impact analysis ignore these properties. Merges treat each extension as one block.
