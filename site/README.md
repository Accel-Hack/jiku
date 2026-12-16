# Jiku Homepage (`site/`)

Bilingual (Japanese / English) static homepage, interactive browser Playground, rendered Examples Gallery, and Specification portal for **Jiku** (`@jiku-lang/jiku`), deployed to **Cloudflare Workers Static Assets**.

| Surface | What to verify |
| --- | --- |
| `/` and `/en/` | The shipping slider compares the two Markdown files in `examples/review/`. Check $49, $50, $59 and $60 for both tiers. |
| `/playground/?preset=shipping-review` | Change both rule thresholds and the domain to 50. The live comparison should show no fee changes. |
| `/docs/ai-agents/` | Review the handoff between authors, verification tools and human reviewers. |

## Local Development

Run from the repository root (`bun install --frozen-lockfile` first):

```sh
bun run site:dev
```

Or inside `site/`:

```sh
cd site
bun run build
bun run dev
```

## Deploy to Cloudflare (Single Command)

`site/wrangler.jsonc` configures `build.command = "bun run build"`, `assets.directory = "./dist"`, and the custom domain route `jiku-lang.com`, so a single Wrangler command builds and deploys the entire site to `https://jiku-lang.com`:

```sh
cd site
bun x wrangler@4 deploy
```

Or from the repository root:

```sh
bun run site:deploy
```

### GitHub Actions (`environment: site`)

`.github/workflows/deploy-site.yml` automatically deploys on pushes to `main` (or manual `workflow_dispatch`) using the `site` environment secrets:

- `CF_ACCOUNT_ID`
- `CF_API_TOKEN`
