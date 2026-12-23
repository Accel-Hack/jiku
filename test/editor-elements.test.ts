import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createBlockEditorSession,
  createSpecEditorSession,
} from "@jiku-lang/jiku/editor";
import {
  JIKU_EDITOR_CSS,
  JIKU_EDITOR_THEME_TOKENS,
  JikuBlockEditorElement,
  JikuSpecEditorElement,
  registerJikuEditorElements,
  renderBlockEditorMarkup,
  renderSpecEditorMarkup,
} from "@jiku-lang/jiku/editor-elements";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";

const SHIPPING_APPROVED = `[spec SHOP] "Shipping"
version = 1

[[decision_table #shipping]] "Shipping fee"
hit_policy = first
condition_domains.tier = ["pro", "free"]
condition_domains.total = [< 50, >= 50]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 50 => "free" |
| "free" | < 50 => "$5" |
`;

const SHIPPING_PROPOSED = `[spec SHOP] "Shipping"
version = 1

[[decision_table #shipping]] "Shipping fee"
hit_policy = first
condition_domains.tier = ["pro", "free"]
condition_domains.total = [< 60, >= 60]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 60 => "free" |
| "free" | < 60 => "$5" |
`;

const SUBSUMED_AND_CONFLICT_DT = `[spec FORMAL] "Rules"
version = 1

[[decision_table #discount]] "Discount"
hit_policy = unique
condition_domains.tier = ["vip", "regular"]
condition_domains.amount = [< 100, >= 100]
| "tier" | "amount" => "rate" |
| --- | --- => --- |
| "vip" | "*" => "20%" |
| "vip" | >= 100 => "10%" |
| "regular" | < 100 => "0%" |
`;

const SUBSUMED_FIRST_DT = `[spec SUB] "Subsumed"
version = 1

[[decision_table #sub]] "Subsumed Table"
hit_policy = first
condition_domains.tier = ["pro", "free"]
condition_domains.amount = [< 50, >= 50]
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "pro" | >= 50 => "$10" |
| "free" | "*" => "$5" |
`;

const MULTI_AXIS_SM = `[spec ORD] "Order Lifecycle"
version = 1

[[state_transitions #lifecycle]] "Order State"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [delivered]
draft -> shipped : "ship" { allowed_roles = [ops] }
shipped -> delivered : "deliver"

[axis #payment] "Payment"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"

[invariant #no_unpaid_ship] "Cannot ship unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`;

const PERM_AND_AC = `[spec AUTH] "Auth & Acceptance"
version = 1

[[permission_matrix #acl]] "Permissions"
[role #admin] "Admin"
[role #viewer] "Viewer"
[action] "publish"
resource = "spec"
permissions.admin = allow
permissions.viewer = deny
[action] "edit"
resource = "draft"
condition = "owner == actor"
permissions.admin = allow
permissions.viewer = conditional

[[acceptance_criteria #ac]] "Acceptance"
[scenario] "Free shipping for pro"
given = "Pro member"
when = "Checks out"
then = "Fee is free"
[case #AC-1]
input.tier = "pro"
input.total = 20
expected = "free"

[[data_model #orders]] "Orders Table"
mode = physical

[table #order]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| total | integer | false | "Order total" |
`;

describe("@jiku-lang/jiku/editor-elements", () => {
  test("is SSR-safe in Node/Bun and keeps zero React/Vue dependencies", () => {
    const reg = registerJikuEditorElements();
    expect(reg).toEqual({
      blockTag: "jiku-block-editor",
      specTag: "jiku-spec-editor",
      registered: false,
    });
    expect(JikuBlockEditorElement.observedAttributes).toContain("locale");
    expect(JikuBlockEditorElement.observedAttributes).toContain("theme");
    expect(JikuSpecEditorElement.observedAttributes).toContain("file-path");

    const editorDir = resolve(import.meta.dir, "../src/editor");
    for (const file of ["index.ts", "ops.ts", "source.ts", "styles.ts", "renderers.ts", "elements.ts"]) {
      const text = readFileSync(resolve(editorDir, file), "utf8");
      expect(text).not.toMatch(/from\s+["'](?:react|vue|svelte|solid-js)/);
    }
  });

  test("defines all documented --jiku-ed-* CSS custom properties for light and dark themes", () => {
    expect(JIKU_EDITOR_THEME_TOKENS.length).toBeGreaterThanOrEqual(15);
    for (const token of JIKU_EDITOR_THEME_TOKENS) {
      expect(JIKU_EDITOR_CSS).toContain(token);
    }
    expect(JIKU_EDITOR_CSS).toContain(':host([theme="dark"])');
  });

  test("renders decision_table spreadsheet with conflict/gap/subsumed badges, CEGIS bar, and SHA-256 certificate", () => {
    const doc = validateJikuInput(SUBSUMED_AND_CONFLICT_DT).document!;
    const block = doc.blocks[0]!;
    const session = createBlockEditorSession(block, { specKey: "FORMAL", locale: "en" });
    const html = renderBlockEditorMarkup(session.getState(), { locale: "en", mode: "visual" });

    expect(html).toContain('data-editor-kind="decision_table"');
    expect(html).toContain('data-op="dt-hit-policy"');
    expect(html).toContain('data-op="dt-domain"');
    expect(html).toContain('data-row-conflict="true"');
    expect(html).toContain("data-cert-verdict=");
    expect(html).toContain("sha256:");
    expect(html).toContain("data-cegis-bar");
    expect(html).toContain('data-action="apply-repair"');

    // First-hit subsumed row renders data-row-subsumed="true"
    const subDoc = validateJikuInput(SUBSUMED_FIRST_DT).document!;
    const subHtml = renderBlockEditorMarkup(createBlockEditorSession(subDoc.blocks[0]!).getState(), {
      locale: "en",
    });
    expect(subHtml).toContain('data-row-subsumed="true"');
    expect(subHtml).toContain("subsumed");

    // Read-only + hideActions strips action controls
    const roHtml = renderBlockEditorMarkup(session.getState(), {
      locale: "ja",
      readOnly: true,
      hideActions: true,
    });
    expect(roHtml).not.toContain('data-action="save"');
    expect(roHtml).not.toContain('data-action="dt-add-rule"');
    expect(roHtml).toContain("disabled");

    // Code mode renders canonical block textarea
    const codeHtml = renderBlockEditorMarkup(session.getState(), { mode: "code" });
    expect(codeHtml).toContain('data-role="block-code"');
    expect(codeHtml).toContain('data-action="apply-block-code"');
  });

  test("renders state_transitions editor with live SVG violation highlight, multi-axis tabs, and invariants", () => {
    const doc = validateJikuInput(MULTI_AXIS_SM).document!;
    const block = doc.blocks[0]!;
    const session = createBlockEditorSession(block, { specKey: "ORD", locale: "ja" });
    const html = renderBlockEditorMarkup(session.getState(), {
      locale: "ja",
      theme: "dark",
      activeAxisId: "payment",
    });

    expect(html).toContain('data-editor-kind="state_transitions"');
    expect(html).toContain("<svg ");
    expect(html).toContain('data-action="st-select-axis"');
    expect(html).toContain('data-axis-id="payment"');
    expect(html).toContain('data-op="st-tr-dref"');
    expect(html).toContain('data-op="st-tr-roles"');
    expect(html).toContain("#no_unpaid_ship");
    expect(html).toContain('data-action="st-add-inv"');
  });

  test("renders permission_matrix, acceptance_criteria, and code-fallback data_model editors", () => {
    const doc = validateJikuInput(PERM_AND_AC).document!;
    const [acl, ac, dm] = doc.blocks;

    const aclHtml = renderBlockEditorMarkup(createBlockEditorSession(acl!).getState(), { locale: "en" });
    expect(aclHtml).toContain('data-editor-kind="permission_matrix"');
    expect(aclHtml).toContain('data-action="pm-cycle"');
    expect(aclHtml).toContain("je-perm-btn is-allow");
    expect(aclHtml).toContain("je-perm-btn is-conditional");
    expect(aclHtml).toContain("je-perm-btn is-deny");

    const acHtml = renderBlockEditorMarkup(createBlockEditorSession(ac!).getState(), { locale: "en" });
    expect(acHtml).toContain('data-editor-kind="acceptance_criteria"');
    expect(acHtml).toContain("AC-1");
    expect(acHtml).toContain("tier=pro, total=20");
    expect(acHtml).toContain('data-action="ac-add-case"');

    const dmHtml = renderBlockEditorMarkup(createBlockEditorSession(dm!).getState(), { locale: "en" });
    expect(dmHtml).toContain('data-editor-kind="code-fallback"');
    expect(dmHtml).toContain('data-role="block-code"');
  });

  test("renders full-document spec editor markup with block tabs, split/code modes, and behavioral diff badge", () => {
    const session = createSpecEditorSession(SHIPPING_PROPOSED, {
      filePath: "shipping.jiku",
      baselineSource: SHIPPING_APPROVED,
      locale: "ja",
    });

    const visualHtml = renderSpecEditorMarkup(session.getState(), {
      locale: "ja",
      filePath: "shipping.jiku",
      mode: "visual",
    });
    expect(visualHtml).toContain("data-spec-editor");
    expect(visualHtml).toContain("shipping.jiku");
    expect(visualHtml).toContain('data-diff-impact="impact"');
    expect(visualHtml).toContain('data-action="select-block"');

    const splitHtml = renderSpecEditorMarkup(session.getState(), {
      locale: "en",
      mode: "split",
    });
    expect(splitHtml).toContain('class="je-split"');
    expect(splitHtml).toContain('data-role="spec-code"');
    expect(splitHtml).toContain('data-editor-kind="decision_table"');

    // Dirty state after edit
    session.dispatchBlockOp("shipping", { type: "dt_set_outcome", rowIndex: 2, colIndex: 0, value: "$8" });
    const dirtyHtml = renderSpecEditorMarkup(session.getState(), { locale: "ja" });
    expect(dirtyHtml).toContain("未保存");
    expect(dirtyHtml).toContain("$8");

    // Broken syntax gracefully renders diagnostics and code mode
    session.setSource("[spec");
    const errHtml = renderSpecEditorMarkup(session.getState(), { locale: "en", mode: "visual" });
    expect(errHtml).toContain('data-verify-bar="failed"');
    expect(errHtml).toContain("No valid block found");
  });
});
