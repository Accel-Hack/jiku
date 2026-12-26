import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import type { Block, SpecBlock } from "@jiku-lang/jiku/document";
import type { Preview, PreviewRequest } from "./worker";
import { styles } from "./styles";
import { element } from "./dom";
import { renderExtension } from "./extension-block";

function table(headings: string[], rows: string[][], outcomeStart = Infinity) {
  const wrapper = element("div");
  wrapper.className = "scroll";
  const grid = element("table");
  const head = grid.createTHead().insertRow();
  headings.forEach((title, i) => {
    const cell = element("th", title);
    cell.scope = "col";
    if (i >= outcomeStart) cell.className = "outcome";
    head.append(cell);
  });
  const body = grid.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((value, i) => {
      const cell = tr.insertCell();
      cell.textContent = value;
      if (i >= outcomeStart) cell.className = "outcome";
    });
  }
  wrapper.append(grid);
  return wrapper;
}

function blockContent(block: SpecBlock, diagrams: Preview["diagrams"], ja: boolean, order?: string[]) {
  const body = element("div");
  if ("description" in block && block.description) body.append(element("p", block.description));
  switch (block.type) {
    case "decision_table":
      body.append(table(
        [...block.conditions, ...(block.outcome_columns ?? [ja ? "結果" : "Outcome"])],
        block.rules.map(rule => [
          ...rule.values.map(cell => Array.isArray(cell) ? cell.join(", ") : cell),
          ...rule.outcomes,
        ]),
        block.conditions.length,
      ));
      break;
    case "state_transitions":
    case "x-chart": {
      if (block.type === "x-chart" && !Object.hasOwn(diagrams, block.id)) {
        renderExtension(body, block);
        break;
      }
      // Render as an image, never insert SVG or file contents as page markup.
      const image = element("img");
      if (block.type === "x-chart") image.className = "chart";
      image.alt = block.type === "x-chart"
        ? `${block.title} · ${block.properties?.source}` : block.title;
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagrams[block.id]!);
      const diagram = element("div");
      diagram.className = "scroll";
      diagram.append(image);
      body.append(diagram);
      if (block.type !== "state_transitions") break;
      for (const invariant of block.invariants ?? []) {
        body.append(element("p", `#${invariant.id} · ${invariant.description ?? JSON.stringify(invariant)}`));
      }
      break;
    }
    case "permission_matrix":
      body.append(table(
        [ja ? "操作" : "Action", ...block.roles.map(role => role.title)],
        block.actions.map(action => [
          [action.resource, action.action].filter(Boolean).join(" / "),
          ...block.roles.map(({ id }) => {
            const level = action.permissions[id];
            return level === "conditional"
              ? `${level} · ${action.role_conditions?.[id] ?? action.condition ?? ""}`
              : level ?? "—";
          }),
        ]),
      ));
      break;
    case "acceptance_criteria":
      for (const scenario of block.scenarios) {
        body.append(element("h4", scenario.title));
        const steps = element("dl");
        for (const key of ["given", "when", "then"] as const) {
          steps.append(element("dt", key), element("dd", scenario[key]));
        }
        body.append(steps);
        if (scenario.cases) {
          body.append(table(
            ja ? ["ケース", "入力", "期待値"] : ["Case", "Input", "Expected"],
            scenario.cases.map(c => [
              c.id,
              c.inputs.map(({ name, value }) => `${name} = ${typeof value === "string" ? value : JSON.stringify(value)}`).join(", "),
              c.expected,
            ]),
            2,
          ));
        }
      }
      break;
    case "api_operation": {
      body.append(element("code", block.method + " " + block.path));
      if (block.authentication) body.append(element("p", block.authentication));
      body.append(table(
        ja ? ["ステータス", "レスポンス"] : ["Status", "Response"],
        Object.entries(block.responses).map(([status, response]) => [status, response.description]),
      ));
      const schemas = element("details");
      schemas.append(element("summary", ja ? "リクエストとレスポンス" : "Request and response"),
        element("pre", JSON.stringify(block, null, 2)));
      body.append(schemas);
      break;
    }
    case "data_model":
      if (block.mode === "physical") {
        for (const t of block.tables) {
          body.append(element("h4", [t.name, t.description].filter(Boolean).join(" · ")));
          body.append(table(
            ja ? ["カラム", "型", "NULL 許可", "説明"] : ["Column", "Type", "Nullable", "Description"],
            t.columns.map(c => [
              c.name + (t.primary_key.includes(c.name) ? " (PK)" : ""),
              c.type, String(c.nullable), c.description ?? "",
            ]),
          ));
          for (const fk of t.foreign_keys ?? []) {
            body.append(element("code", `${fk.columns.join(", ")} → ${fk.table} (${fk.references.join(", ")})`));
          }
        }
      } else {
        body.append(table(
          ["ID", ja ? "エンティティ" : "Entity"],
          block.entities.map(entity => [entity.id, entity.title]),
        ));
        if (block.relations.length) body.append(table(
          ja ? ["始点", "関連", "終点"] : ["From", "Relation", "To"],
          block.relations.map(r => [`${r.from} (${r.from_count})`, r.title, `${r.to} (${r.to_count})`]),
        ));
      }
      break;
    default:
      renderExtension(body, block, order);
  }
  return body;
}

export function showStatus(root: ShadowRoot, message: string) {
  const status = element("p", message);
  status.setAttribute("role", "status");
  root.replaceChildren(element("style", styles), status);
}

export function renderPreview(root: ShadowRoot, preview: Preview, request: PreviewRequest) {
  const { document: doc, messages, diagrams, report } = preview;
  const ja = request.locale === "ja";
  root.host.setAttribute("data-theme", request.theme);
  const content = element("article");
  content.lang = request.locale;
  if (doc) {
    const header = element("header");
    header.lang = doc.lang ?? request.locale;
    header.append(element("h2", doc.title), element("code", doc.spec_key));
    content.append(header);
    if (doc.description) {
      const description = element("p", doc.description);
      description.lang = header.lang;
      content.append(description);
    }
  }
  const labels = ja
    ? { added: "追加", modified: "変更", removed: "削除" }
    : { added: "Added", modified: "Modified", removed: "Removed" };
  if (report && "comparison" in request) {
    const { base, head } = request.comparison;
    const overview = element("header");
    overview.className = "overview";
    overview.append(element("code", base && head
      ? base.slice(0, 7) + " → " + head.slice(0, 7)
      : ja ? "PR の差分から表示" : "From PR diff"));
    const changes = Object.values(report.changes);
    for (const action of ["added", "modified", "removed"] as const) {
      const count = changes.filter(c => c.action === action).length;
      if (count) {
        const tag = element("b", labels[action] + " " + count);
        tag.className = action;
        overview.append(tag);
      }
    }
    if (report.impact === "breaking") overview.append(element("strong", ja ? "破壊的変更" : "Breaking change"));
    if (!report.complete) overview.append(element("strong", ja ? "比較未完了" : "Incomplete comparison"));
    if (!changes.length && !report.notes.length && !doc?.blocks.length && report.complete) {
      overview.append(element("span", ja ? "仕様上の変更なし" : "No semantic changes"));
    }
    content.append(overview);
    for (const note of report.notes) content.append(element("p", note));
  }
  if (messages.length || !doc) {
    const note = element("aside");
    if (!doc) note.append(element("strong", ja ? "Jiku の構文または定義を確認してください。" : "Check the Jiku syntax or definitions."));
    for (const message of messages) note.append(element("p", message));
    content.append(note);
  }
  for (const block of doc?.blocks ?? []) {
    const section = element("details");
    section.open = true;
    section.id = block.id;
    const summary = element("summary");
    const kind = ja ? blockSearchTypeLabels[block.type as Block["type"]] ?? block.type : block.type.replaceAll("_", " ");
    const policy = block.type === "decision_table" && block.hit_policy ? " · " + block.hit_policy : "";
    const change = report?.changes[block.id];
    if (report && !change && block.type === "x-chart") {
      summary.append(element("b", ja ? "参照先の変更" : "Source changed"));
    }
    if (change) {
      const tag = element("b", labels[change.action]);
      tag.className = change.action;
      summary.append(tag);
    }
    const heading = element("strong", block.title);
    heading.lang = doc?.lang ?? request.locale;
    summary.append(heading, element("code", "#" + block.id), element("small", kind + policy));
    const body = blockContent(block, diagrams, ja, preview.rowOrder?.[block.id]);
    body.lang = heading.lang;
    if (change) {
      const delta = element("div");
      for (const finding of change.findings) delta.append(element("p", finding));
      for (const line of change.lines) {
        const row = element("pre", line);
        row.className = line.startsWith("+ ") ? "added" : line.startsWith("- ") ? "removed" : "";
        delta.append(row);
      }
      if (delta.childElementCount) body.prepend(delta);
    }
    section.append(summary, body);
    content.append(section);
  }
  root.replaceChildren(element("style", styles), content);
}
