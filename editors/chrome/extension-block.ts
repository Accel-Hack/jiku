import type { ExtensionBlock } from "@jiku-lang/jiku/document";
import { element } from "./dom";

type Properties = Record<string, unknown>;
type Row = [string, number[]];
const amount = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 20 });

function headings(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(v => typeof v === "string");
}

function format(value: unknown): string {
  if (typeof value === "number") return amount.format(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(format).join(" ／ ");
  return JSON.stringify(value);
}

// Generic extension properties, including the notes beneath a report.
function properties(values: Properties) {
  const list = element("dl");
  list.className = "properties";
  for (const [key, value] of Object.entries(values)) {
    const description = element("dd");
    if (Array.isArray(value) && value.length > 1) {
      const items = element("ul");
      for (const item of value) items.append(element("li", format(item)));
      description.append(items);
    } else {
      description.textContent = format(value) || "—";
    }
    list.append(element("dt", key), description);
  }
  return list;
}

function grid(title: string, columns: string[], rows: unknown[][], rowLabels = false) {
  const scroll = element("div");
  scroll.className = "scroll";
  const table = element("table");
  table.className = "ledger";
  table.setAttribute("aria-label", title);
  const header = table.createTHead().insertRow();
  columns.forEach((label, index) => {
    const th = element("th", label);
    th.scope = "col";
    if (rows.some(row => typeof row[index] === "number")) th.className = "number";
    header.append(th);
  });
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((value, index) => {
      const cell = element(rowLabels && index === 0 ? "th" : "td", format(value));
      if (cell.tagName === "TH") cell.scope = "row";
      if (typeof value === "number") {
        cell.className = "number";
        if (value < 0) cell.classList.add("negative");
        if (columns[index] === "差引" && value > 0) cell.classList.add("positive");
      }
      tr.append(cell);
    });
    if (rowLabels && row[0] === "合計") tr.className = "total";
  }
  scroll.append(table);
  return { scroll, body };
}

function period(range: unknown) {
  if (!headings(range) || range.length !== 2) return format(range);
  return [...new Set(range)].map(date => date.replace(/^(\d{4})-0?(\d{1,2})$/, "$1年$2月")).join(" 〜 ");
}

function amounts(values: Properties, count: number): Row[] {
  return Object.entries(values).filter((entry): entry is Row => {
    const [key, row] = entry;
    return key !== "対象期間" && Array.isArray(row) && row.length === count &&
      row.every(n => typeof n === "number");
  });
}

function report(body: HTMLElement, block: ExtensionBlock, columns: string[], order?: string[]) {
  const props = { ...block.properties };
  const engineers = block.type === "x-ah.engineers";
  const byPerson = props["担当別"];
  const data = engineers ? byPerson : props;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const rows = amounts(data as Properties, columns.length);
  if (order) {
    const index = new Map(order.map((name, i) => [name, i]));
    rows.sort(([a], [b]) => (index.get(a) ?? Infinity) - (index.get(b) ?? Infinity));
  }
  if (!rows.length || (engineers && rows.length !== Object.keys(data).length)) return false;
  if (engineers) {
    delete props["担当別"];
    const totals = amounts({ 合計: props["合計"] }, columns.length);
    if (totals.length) {
      rows.push(...totals);
      delete props["合計"];
    }
  } else {
    for (const [name] of rows) delete props[name];
  }
  delete props["列"];

  const meta = element("div");
  meta.className = "metadata";
  for (const key of ["集計区分", "対象期間", "状態", "単位", "対象"]) {
    if (!Object.hasOwn(props, key)) continue;
    const value = key === "対象期間" ? period(props[key]) : format(props[key]);
    const field = element("span", value);
    if (key === "単位") field.className = "unit";
    if (key === "状態") field.className = "status";
    meta.append(field);
    delete props[key];
  }
  if (meta.childElementCount) body.append(meta);

  const matrix = grid(block.title, [engineers ? "担当" : "事業部", ...columns],
    rows.map(([name, values]) => [name, ...values]), true);
  const lines = Array.from(matrix.body.rows);
  const notes = props["担当の補足"];
  if (engineers && Array.isArray(notes) && notes.every(note =>
    headings(note) && note.length === 2 && rows.some(([name]) => name === note[0]))) {
    for (const [name, note] of notes) {
      const index = rows.findIndex(([label]) => label === name);
      lines[index]!.cells[0]!.append(element("span", note));
    }
    delete props["担当の補足"];
  }

  // Match "売上内訳の列" to "売上内訳" in each section, and "明細の列"
  // to "明細" in the same block. Keep irregular data visible as properties.
  const details = (title: string, value: unknown) => {
    const names = block.properties?.[title + "の列"];
    if (!headings(names) || !Array.isArray(value) ||
        !value.every(row => Array.isArray(row) && row.length === names.length)) return;
    delete props[title + "の列"];
    return grid(title, names, value).scroll;
  };
  const remaining = element("div");
  for (const section of block.sections ?? []) {
    const label = section.title ?? section.id ?? section.key ?? section.kind;
    const content = element("div");
    content.className = "breakdown";
    const other = { ...section.properties };
    for (const [title, value] of Object.entries(other)) {
      const detail = details(title, value);
      if (!detail) continue;
      const group = element("div");
      group.append(element("h4", title), detail);
      content.append(group);
      delete other[title];
    }
    if (Object.keys(other).length) content.append(properties(other));

    const index = rows.findIndex(([name]) => name === label);
    const row = lines[index];
    if (!row || row.querySelector("button") || !content.childElementCount) {
      remaining.append(element("h4", label), content);
      continue;
    }
    const button = element("button", label);
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    row.cells[0]!.replaceChildren(button);
    const detailRow = element("tr");
    detailRow.hidden = true;
    const cell = detailRow.insertCell();
    cell.colSpan = columns.length + 1;
    cell.append(content);
    row.after(detailRow);
    button.onclick = () => {
      detailRow.hidden = !detailRow.hidden;
      button.setAttribute("aria-expanded", String(!detailRow.hidden));
    };
  }
  // The column declaration anchors the summary table in the source. Keep
  // nearby text (including bar charts) on the same side of the table.
  const rendered = new Map<string, HTMLElement>([["列", matrix.scroll]]);
  const breakdown = details("明細", props["明細"]);
  if (breakdown) {
    const disclosure = element("details");
    disclosure.append(element("summary", "売上明細"), breakdown);
    rendered.set("明細", disclosure);
    delete props["明細"];
  }
  const pending = new Map<string, unknown>();
  function flush() {
    if (pending.size) body.append(properties(Object.fromEntries(pending)));
    pending.clear();
  }
  for (const key of Object.keys(block.properties ?? {})) {
    const item = rendered.get(key);
    if (item) {
      flush();
      body.append(item);
    } else if (Object.hasOwn(props, key)) pending.set(key, props[key]);
  }
  flush();
  if (remaining.childElementCount) body.append(remaining);
  return true;
}

export function renderExtension(body: HTMLElement, block: ExtensionBlock, order?: string[]) {
  const columns = block.properties?.["列"];
  if ((block.type === "x-ah.divisions" || block.type === "x-ah.engineers") && headings(columns) &&
    report(body, block, columns, order)) return;

  for (const part of [block, ...(block.sections ?? [])]) {
    if ("kind" in part) body.append(element("h4", part.title ?? part.id ?? part.key ?? part.kind));
    if (part.properties) body.append(properties(part.properties));
  }
}
