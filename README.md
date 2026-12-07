[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="140">
  </picture>
</p>

<p align="center">
  Jiku is a text format for writing specifications.<br>
  Review rules in Git, then render the same <code>.jiku</code> file as HTML with decision tables and state diagrams.
</p>

<p align="center">
  <a href="spec/grammar.en.md">Grammar</a> ·
  <a href="spec/blocks.en.md">Block reference</a> ·
  <a href="examples/spec-catalog/README.en.md">Examples</a>
</p>

<p align="center">
  <a href="examples/invite.en.jiku"><img src="assets/invitation-table.en.png" width="490" alt="Invitation rules. For a valid link, join if the signed-in email matches or switch accounts if it differs. For an expired link, request a new one."></a>
</p>

<details>
<summary>View the Jiku source for this table</summary>

```jiku
[spec INVITE-EN] "Invitations"
lang = "en"

[[decision_table #join]] "Opening an invitation link"
| "Link" | "Email matches?" => "Next step" |
| --- | --- => --- |
| "Valid" | "Yes" => "Join workspace" |
| "Valid" | "No" => "Switch accounts" |
| "Expired" | "*" => "Request a new link" |
```

Each row puts conditions to the left of `=>` and the result to its right. In the last row, `"*"` matches any email address.

</details>

## Try the decision table

Render the example with Bun. Open `invite.html` in a browser and select a link status and email match to see which rule applies.

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run render:spec examples/invite.en.jiku invite.html
```

To use Jiku in an existing project, run `bun add github:Accel-Hack/jiku`. Read a specification with `parseSpecJiku` from `@jiku-lang/jiku/spec-blocks`.

[VS Code & Neovim](editors/README.en.md) · [Native linter](native/README.en.md) · [Format comparison](spec/grammar.en.md#format-comparison) · [Architecture](ARCHITECTURE.en.md)
