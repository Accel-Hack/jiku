import { formatBlockJiku } from "./jiku/document";
import {
  type Block,
  type BlockOf,
  isExtensionBlock,
  orderScreenLayoutRegions,
  type SpecBlock,
  type SpecDocument,
} from "./document";
import {
  parseInlineMarkdownLineTree,
  splitInlineLines,
} from "./inline-markdown";
import { parseSpecMarkdown } from "./markdown-parser";
import {
  extractHtmlFieldIds,
  type FieldNumberingPlan,
  resolveDocumentFieldNumbering,
} from "./field-numbering";
import {
  calloutToneLabels,
  decisionHitPolicyLabels,
  errorDefinitionFieldLabels,
  errorRetryLabels,
  formatGlossaryExtras,
  formatSpecLabel,
  JSON_MEDIA_TYPE,
  openQuestionStatusLabels,
  screenKindLabels,
  screenLayoutRegionKindLabels,
  screenTransitionTriggerLabels,
} from "./presentation";
import { docStatusLabels } from "./spec-metadata";
import {
  codeUriScheme,
  externalReferenceSource,
  formatCodeReference,
  parseCodeReference,
  parseExternalReference,
  parseSpecReference,
  refUriScheme,
  specReferenceSource,
  specUriScheme,
} from "./spec-uri";

export type MarkdownOptions = {
  chapter?: string;
  linkLabels?: Readonly<Record<string, string>>;
};

const inlineSpecLinkExact = new RegExp(
  `^\\[([\\s\\S]*)\\]\\(((?:${specReferenceSource})|(?:${externalReferenceSource}))(\\s+"[^"]*")?\\)$`,
);
const inlineMarkdownLinkExact = /^\[([\s\S]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/;

function inlineCodeSpan(value: string) {
  let maxRun = 0;
  for (const [run] of value.matchAll(/`+/g)) {
    if (run.length > maxRun) maxRun = run.length;
  }
  const ticks = "`".repeat(maxRun + 1);
  const needsPad =
    value.startsWith("`") ||
    value.endsWith("`") ||
    (value.startsWith(" ") && value.endsWith(" ") && value.trim().length > 0);
  return needsPad ? `${ticks} ${value} ${ticks}` : `${ticks}${value}${ticks}`;
}

function escapeCell(value: string) {
  return value
    .replaceAll(/(?<!\\)((?:\\\\)*)\|/g, "$1\\|")
    .replaceAll(/\r\n|\r|\n/g, "<br>");
}

function markdownTable(headers: readonly string[], rows: readonly string[][]) {
  const head = `| ${headers.map(escapeCell).join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`);
  return [head, sep, ...body].join("\n");
}

function formatSpecLinkLabel(
  rawLabel: string,
  href: string,
  resolved: string,
  preserveWhitespace = false,
): string {
  const trimmed = rawLabel.trim();
  if (!trimmed || trimmed === href) return resolved;
  return `${preserveWhitespace ? rawLabel : trimmed}（${resolved}）`;
}

function resolveInlineLinks(
  body: string,
  linkLabels?: Readonly<Record<string, string>>,
  parseTree = parseSpecMarkdown,
) {
  const hasSpec = Boolean(
    linkLabels &&
      (body.includes(specUriScheme) || body.includes(refUriScheme)),
  );
  const hasCode = body.includes(codeUriScheme);
  if (!hasSpec && !hasCode) return body;
  // Rewrite only actual Markdown link nodes so code spans and fenced code blocks stay literal.
  const tree = parseTree(body);
  const edits: { start: number; end: number; replacement: string }[] = [];
  const stack: {
    node: (typeof tree.children)[number] | typeof tree;
    insideCell: boolean;
  }[] = tree.children.map((node) => ({ node, insideCell: false }));
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) break;
    const { node, insideCell } = entry;
    if (node.type === "link") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) {
        const raw = body.slice(start, end);
        const codeRef = parseCodeReference(node.url);
        if (codeRef) {
          const formattedPath = formatCodeReference(codeRef);
          const formatted = inlineCodeSpan(
            insideCell ? formattedPath.replaceAll("|", "\\|") : formattedPath,
          );
          if (raw.startsWith("<") && raw.endsWith(">")) {
            edits.push({ start, end, replacement: formatted });
          } else {
            const match = inlineMarkdownLinkExact.exec(raw);
            if (match) {
              const trimmed = (match[1] ?? "").trim();
              const replacement =
                trimmed && trimmed !== node.url
                  ? `${trimmed}（${formatted}）`
                  : formatted;
              edits.push({ start, end, replacement });
            }
          }
          continue;
        }
        if (linkLabels?.[node.url]) {
          const match = inlineSpecLinkExact.exec(raw);
          if (match) {
            const [, label = "", href = "", titlePart] = match;
            const resolved = linkLabels[href];
            if (resolved) {
              const safeResolved = escapeLinkLabel(
                insideCell ? resolved.replaceAll("|", "&#124;") : resolved,
              );
              const nextLabel = formatSpecLinkLabel(label, href, safeResolved);
              edits.push({
                start,
                end,
                replacement: `[${nextLabel}](${href}${titlePart ?? ""})`,
              });
            }
          }
        }
      }
      continue;
    }
    if ("children" in node) {
      const nextInsideCell = insideCell || node.type === "tableCell";
      for (const child of node.children) {
        stack.push({
          node: child as (typeof tree.children)[number],
          insideCell: nextInsideCell,
        });
      }
    }
  }
  if (!edits.length) return body;
  edits.sort((a, b) => b.start - a.start);
  let output = body;
  for (const edit of edits) {
    output =
      output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }
  return output;
}

function formatLinkDestination(href: string) {
  const encoded = href
    .replaceAll("\\", "%5C")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A")
    .replaceAll("<", "%3C")
    .replaceAll(">", "%3E");
  return /[\s()]/.test(encoded) ? `<${encoded}>` : encoded;
}

function escapeLinkLabel(label: string) {
  return label.replaceAll(/([\\[\]])/g, "\\$1");
}

function renderLinkText(
  label: string,
  href: string,
  linkLabels?: Readonly<Record<string, string>>,
) {
  const codeRef = parseCodeReference(href);
  if (codeRef) {
    const formatted = inlineCodeSpan(formatCodeReference(codeRef));
    const trimmed = label.trim();
    return trimmed && trimmed !== href ? `${label}（${formatted}）` : formatted;
  }
  const ref = parseSpecReference(href);
  const extRef = ref ? undefined : parseExternalReference(href);
  const resolved = ref
    ? linkLabels?.[ref.href]
    : extRef
      ? linkLabels?.[extRef.href]
      : undefined;
  const dest = formatLinkDestination(href);
  if (!resolved) return `[${escapeLinkLabel(label)}](${dest})`;
  return `[${escapeLinkLabel(formatSpecLinkLabel(label, href, resolved, true))}](${dest})`;
}

function codeFence(lang: string, source: string) {
  let length = 3;
  for (const [run] of source.matchAll(/`+/g)) {
    if (run.length + 1 > length) length = run.length + 1;
  }
  const fence = "`".repeat(length);
  return `${fence}${lang}\n${source}\n${fence}`;
}

function renderFencedBlock(lang: string, source: string, description?: string) {
  const fence = codeFence(lang, source);
  return description ? `${description}\n\n${fence}` : fence;
}

function renderDisclosureItems(
  items: readonly { title: string; body: string }[],
  linkLabels?: Readonly<Record<string, string>>,
) {
  return items
    .map(
      (item) =>
        `### ${item.title}\n\n${resolveInlineLinks(item.body, linkLabels)}`,
    )
    .join("\n\n");
}

function jikuFence(block: Block) {
  return codeFence("jiku", formatBlockJiku(block).trimEnd());
}

function resolveInlineCellLinks(
  cell: string,
  linkLabels?: Readonly<Record<string, string>>,
) {
  const hasSpec = Boolean(
    linkLabels &&
      (cell.includes(specUriScheme) || cell.includes(refUriScheme)),
  );
  const hasCode = cell.includes(codeUriScheme);
  if (!hasSpec && !hasCode) return cell;
  return splitInlineLines(cell)
    .map((line) =>
      resolveInlineLinks(line, linkLabels, parseInlineMarkdownLineTree),
    )
    .join("\n");
}

function renderApiOperation(
  block: BlockOf<"api_operation">,
  linkLabels?: Readonly<Record<string, string>>,
): string {
  const hasRichDetails =
    Boolean(block.parameters) ||
    Object.values(block.responses).some((r) => r.headers || r.content) ||
    Boolean(
      block.request_body &&
        (Object.keys(block.request_body.content).some(
          (k) => k !== JSON_MEDIA_TYPE,
        ) ||
          block.request_body.content[JSON_MEDIA_TYPE]?.example !== undefined),
    );
  if (hasRichDetails) return jikuFence(block);
  const parts = [
    `\`${block.method} ${block.path}\``,
    ...(block.description ? [block.description] : []),
    `- 認証: ${block.authentication ?? "未記載"}`,
  ];
  if (block.common_response_refs?.length) {
    parts.push(
      `- 共通応答: ${[...new Set(block.common_response_refs)]
        .map((href) => renderLinkText(href, href, linkLabels))
        .join("、")}`,
    );
  }
  if (block.request_body) {
    const req = block.request_body;
    parts.push(
      `### Request Body${req.required ? "（必須）" : ""}${
        req.description ? `\n\n${req.description}` : ""
      }\n\n${codeFence("json", JSON.stringify(req.content[JSON_MEDIA_TYPE]?.schema, null, 2) ?? "null")}`,
    );
  }
  const responseRows = Object.entries(block.responses).map(([code, res]) => [
    code,
    res.description,
    res.error_ref
      ? renderLinkText(res.error_ref, res.error_ref, linkLabels)
      : "",
  ]);
  parts.push(markdownTable(["ステータス", "説明", "エラー参照"], responseRows));
  return parts.join("\n\n");
}

function renderScreenFlow(
  block: BlockOf<"screen_flow">,
  linkLabels?: Readonly<Record<string, string>>,
): string {
  const groupTitleById = new Map(
    (block.groups ?? []).map((group) => [group.id, group.title]),
  );
  const parts: string[] = [];
  if (block.groups?.length) {
    parts.push(
      block.groups
        .map(
          (group) =>
            `- **グループ: ${group.title}** (${inlineCodeSpan(group.id)})${group.description ? ` — ${group.description}` : ""}`,
        )
        .join("\n"),
    );
  }
  const screens = block.screens
    .map((s) => {
      const groupLabel = s.group
        ? (groupTitleById.get(s.group) ?? s.group)
        : null;
      const meta = [
        inlineCodeSpan(s.id),
        ...(groupLabel ? [`グループ: ${groupLabel}`] : []),
        ...(s.scope === "shared" ? ["共通ハブ"] : []),
        ...(s.kind ? [screenKindLabels[s.kind]] : []),
        ...(s.path ? [inlineCodeSpan(s.path)] : []),
        ...(s.roles?.length ? [`ロール: ${s.roles.join(" / ")}`] : []),
      ].join(" / ");
      const summary = s.summary
        ? `: ${s.summary}`
        : s.preview
          ? `: ${s.preview.heading} — ${s.preview.body}`
          : "";
      const refText = s.ref
        ? `（${renderLinkText(s.ref, s.ref, linkLabels)}）`
        : "";
      const base = `- **${s.title}** (${meta})${summary}${refText}`;
      return s.asset ? `${base}\n  ![${s.title}](asset:${s.asset})` : base;
    })
    .join("\n");
  parts.push(screens);
  if (block.transitions.length) {
    const hasNonUiTrigger = block.transitions.some(
      (t) => t.trigger && t.trigger !== "ui",
    );
    parts.push(
      markdownTable(
        hasNonUiTrigger
          ? ["遷移元", "遷移先", "トリガー", "条件", "操作"]
          : ["遷移元", "遷移先", "条件", "操作"],
        block.transitions.map((t) => {
          const target =
            t.to ??
            (t.to_ref
              ? renderLinkText(t.to_title ?? t.to_ref, t.to_ref, linkLabels)
              : "");
          return hasNonUiTrigger
            ? [
                t.from,
                target,
                screenTransitionTriggerLabels[t.trigger ?? "ui"],
                t.condition,
                t.action ?? "",
              ]
            : [t.from, target, t.condition, t.action ?? ""];
        }),
      ),
    );
  }
  if (block.journeys?.length) {
    parts.push(
      block.journeys
        .map(
          (j) =>
            `- **ジャーニー: ${j.title}** (\`${j.id}\`): ${j.steps.join(" → ")}${
              j.description ? ` — ${j.description}` : ""
            }`,
        )
        .join("\n"),
    );
  }
  return parts.join("\n\n");
}

function renderDiagram(
  block: BlockOf<"diagram">,
  linkLabels?: Readonly<Record<string, string>>,
): string {
  const parts = [renderFencedBlock("mermaid", block.source, block.description)];
  const formatEntries = (heading: string, map: BlockOf<"diagram">["nodes"]) => {
    if (!map) return;
    const rows = Object.entries(map).map(([key, item]) => {
      const extras = [
        ...(item.badge ? [`[${item.badge}]`] : []),
        ...(item.ref ? [renderLinkText(item.ref, item.ref, linkLabels)] : []),
      ].join(" ");
      const details = item.details
        ? `\n  ${resolveInlineLinks(item.details, linkLabels).replaceAll("\n", "\n  ")}`
        : "";
      return `- ${inlineCodeSpan(key)}${extras ? ` ${extras}` : ""}: ${item.summary}${details}`;
    });
    if (rows.length) parts.push(`### ${heading}\n\n${rows.join("\n")}`);
  };
  formatEntries("ノード補足", block.nodes);
  formatEntries("エッジ補足", block.edges);
  return parts.join("\n\n");
}

function renderDecisionTable(block: BlockOf<"decision_table">): string {
  const hasReason = block.rules.some((r) => r.reason !== undefined);
  const outcomeHeaders = block.outcome_columns ?? ["結果"];
  const headers = [
    ...block.conditions,
    ...outcomeHeaders,
    ...(hasReason ? ["理由"] : []),
  ];
  const rows = block.rules.map((r) => [
    ...r.values.map((cell) => (Array.isArray(cell) ? cell.join(" / ") : cell)),
    ...r.outcomes,
    ...(hasReason ? [r.reason ?? ""] : []),
  ]);
  const parts: string[] = [];
  if (block.description) parts.push(block.description);
  if (block.hit_policy) {
    parts.push(`- 適用ルール: ${decisionHitPolicyLabels[block.hit_policy]}`);
  }
  if (block.condition_domains) {
    const entries = block.conditions
      .filter((col) => block.condition_domains?.[col])
      .map(
        (col) =>
          `${col}: ${block.condition_domains![col]!.map((v) => inlineCodeSpan(v)).join(" / ")}`,
      );
    if (entries.length > 0) {
      parts.push(`- 条件ドメイン: ${entries.join("；")}`);
    }
  }
  parts.push(markdownTable(headers, rows));
  return parts.join("\n\n");
}

function renderScreenLayout(
  block: BlockOf<"screen_layout">,
  plan?: FieldNumberingPlan,
): string {
  const parts: string[] = [];
  if (block.description) parts.push(block.description);
  const meta: string[] = [];
  const fieldsId = block.fields ?? plan?.fieldsBlockId;
  if (fieldsId) meta.push(`参照項目定義: ${inlineCodeSpan(fieldsId)}`);
  if (block.display?.numbering) {
    meta.push(`採番方式: ${inlineCodeSpan(block.display.numbering)}`);
  }
  if (meta.length > 0) parts.push(`- ${meta.join(" / ")}`);
  parts.push(`\`\`\`text\n${block.areas.join("\n")}\n\`\`\``);
  const customSnippets: string[] = [];
  const orderedRegions = orderScreenLayoutRegions(block.areas, block.regions);
  const rows = orderedRegions.map((region, index) => {
    const regionNum = plan?.regionNumbers?.get(region.id) ?? index + 1;
    const regionLabel =
      block.display?.numbering === "by_region"
        ? `${regionNum}. ${region.title}`
        : region.title;
    if (region.kind === "custom") {
      const slotIds = extractHtmlFieldIds(region.source);
      const itemsText =
        slotIds.length > 0
          ? slotIds
              .map((fieldId) => {
                const num = plan?.labels.get(fieldId);
                const name = plan?.names.get(fieldId);
                return name
                  ? `${num ? `[${num}] ` : ""}${name} (${inlineCodeSpan(fieldId)})`
                  : `${num ? `[${num}] ` : ""}${inlineCodeSpan(fieldId)}`;
              })
              .join(", ")
          : "（HTML 断片）";
      const customHeight = region.display?.height;
      const roleMeta = customHeight !== undefined ? ` / ${customHeight}px` : "";
      customSnippets.push(
        `### ${region.title} (${inlineCodeSpan(region.id)})\n\n${renderFencedBlock("html", region.source)}`,
      );
      return [
        `${regionLabel} (${inlineCodeSpan(region.id)})`,
        `${screenLayoutRegionKindLabels[region.kind]}${roleMeta}`,
        itemsText,
      ];
    }
    const itemsText = region.items
      .map((item) => {
        const num = plan?.labels.get(item.field);
        const name = plan?.names.get(item.field);
        const core = name
          ? `${num ? `[${num}] ` : ""}${name} (${inlineCodeSpan(item.field)})`
          : `${num ? `[${num}] ` : ""}${inlineCodeSpan(item.field)}`;
        const details: string[] = [];
        if (item.span !== undefined) details.push(`span=${item.span}`);
        if (item.note) details.push(item.note);
        return details.length > 0 ? `${core} [${details.join(", ")}]` : core;
      })
      .join(", ");
    const layoutMeta: string[] = [];
    if (region.cols !== undefined) layoutMeta.push(`${region.cols}列`);
    if (region.align !== undefined) layoutMeta.push(region.align);
    return [
      `${regionLabel} (${inlineCodeSpan(region.id)})`,
      `${screenLayoutRegionKindLabels[region.kind]}${layoutMeta.length ? ` / ${layoutMeta.join(" / ")}` : ""}`,
      itemsText,
    ];
  });
  parts.push(markdownTable(["領域", "役割", "配置項目"], rows));
  for (const snippet of customSnippets) parts.push(snippet);
  return parts.join("\n\n");
}

function renderBlock(
  block: SpecBlock,
  linkLabels?: Readonly<Record<string, string>>,
  fieldNumbering?: ReadonlyMap<string, FieldNumberingPlan>,
): string {
  if (isExtensionBlock(block)) {
    return `拡張ブロック \`${block.type}\`\n\n\`\`\`json\n${JSON.stringify({ properties: block.properties ?? {}, sections: block.sections ?? [] }, null, 2)}\n\`\`\``;
  }
  switch (block.type) {
    case "markdown":
      return resolveInlineLinks(block.body, linkLabels);
    case "table": {
      const rows = block.rows.map((row) =>
        row.map((cell) => resolveInlineCellLinks(cell, linkLabels)),
      );
      const table = markdownTable(block.columns, rows);
      return block.caption ? `*${block.caption}*\n\n${table}` : table;
    }
    case "callout": {
      const body = resolveInlineLinks(block.body, linkLabels)
        .split(/\r\n|\r|\n/)
        .map((line) => `> ${line}`)
        .join("\n");
      return `> **${calloutToneLabels[block.tone]}**\n>\n${body}`;
    }
    case "links":
      return block.items
        .map(
          (item) =>
            `- ${renderLinkText(item.title, item.href, linkLabels)}${
              item.description ? ` — ${item.description}` : ""
            }`,
        )
        .join("\n");
    case "image": {
      const lines = [`![${block.alt}](${block.asset})`];
      if (block.caption) lines.push(`*${block.caption}*`);
      if (block.annotations)
        lines.push(
          block.annotations
            .map(
              (a) =>
                `- ${a.number}. ${renderLinkText(a.title, a.ref, linkLabels)}（${a.x}%, ${a.y}%）`,
            )
            .join("\n"),
        );
      return lines.join("\n\n");
    }
    case "html": {
      const fenced = renderFencedBlock("html", block.source, block.description);
      return block.fields
        ? `${fenced}\n\n- 参照項目定義: ${inlineCodeSpan(block.fields)}`
        : fenced;
    }
    case "diagram":
      return renderDiagram(block, linkLabels);
    case "checklist":
      if (block.kind === "todo") {
        return block.items
          .map((item) => `- [${item.done ? "x" : " "}] ${item.title}`)
          .join("\n");
      }
      return jikuFence(block);
    case "open_questions":
      return block.items
        .map((item) => {
          const extras: string[] = [];
          if (item.context) extras.push(`背景: ${item.context}`);
          if (item.interim) extras.push(`暫定扱い: ${item.interim}`);
          const detail = extras.length ? `\n  - ${extras.join(" / ")}` : "";
          return `- **[${openQuestionStatusLabels[item.status]}]** ${item.question}${
            item.owner ? `（担当: ${item.owner}）` : ""
          }${detail}`;
        })
        .join("\n");
    case "glossary_items":
      return block.items
        .map((item) => {
          const extras = formatGlossaryExtras(
            {
              codeNames: item.code_names,
              aliases: item.aliases,
              avoid: item.avoid,
              avoidNotes: item.avoid_notes,
            },
            inlineCodeSpan,
          );
          const detail = extras.length ? `\n  - ${extras.join(" / ")}` : "";
          return `- **${item.term}**: ${item.definition}${detail}`;
        })
        .join("\n");
    case "decision_table":
      return renderDecisionTable(block);
    case "screen_flow":
      return renderScreenFlow(block, linkLabels);
    case "screen_layout":
      return renderScreenLayout(block, fieldNumbering?.get(block.id));
    case "split_view": {
      const lines = [
        ...(block.description ? [block.description] : []),
        `- 左ペイン: ${inlineCodeSpan(block.left)} / 右ペイン: ${inlineCodeSpan(block.right)}`,
      ];
      return lines.join("\n\n");
    }
    case "disclosure":
      return renderDisclosureItems(block.items, linkLabels);
    case "api_operation":
      return renderApiOperation(block, linkLabels);
    case "error_definition":
      return markdownTable(
        ["項目", "内容"],
        [
          [errorDefinitionFieldLabels.code, block.id],
          [errorDefinitionFieldLabels.cause, block.cause],
          [errorDefinitionFieldLabels.audience, block.audience ?? "未記載"],
          [errorDefinitionFieldLabels.message, block.message],
          [errorDefinitionFieldLabels.retry, errorRetryLabels[block.retry]],
          [errorDefinitionFieldLabels.recovery, block.recovery ?? "未記載"],
        ],
      );
    case "acceptance_criteria":
    case "field_definitions":
    case "state_transitions":
    case "data_model":
    case "event_contract":
    case "runbook":
    case "use_case":
    case "slo_targets":
    case "permission_matrix":
    case "decision_record":
    case "config_definitions":
    case "compare":
    case "requirements":
    case "architecture":
    case "swimlane":
    case "job_flow":
    case "impact_analysis":
    case "crud_matrix":
    case "embedded_diagram":
    case "record_layout":
    case "data_flow":
    case "report_layout":
    case "code_tabs": {
      return jikuFence(block);
    }
    default:
      return block satisfies never;
  }
}

export function renderSpecMarkdown(
  spec: SpecDocument,
  options: MarkdownOptions = {},
): string {
  const heading = `# ${formatSpecLabel(spec.title, options.chapter)}`;
  const metaParts = [`Spec Key: \`${spec.spec_key}\``];
  if (spec.doc_status) {
    metaParts.push(`文書ステータス: ${docStatusLabels[spec.doc_status]}`);
  }
  if (spec.source_commit) {
    metaParts.push(`基準コミット: ${inlineCodeSpan(spec.source_commit)}`);
  }
  const headerLines = [heading, "", `> ${metaParts.join(" | ")}`];
  if (spec.description) {
    headerLines.push("", spec.description);
  }
  const fieldNumbering = resolveDocumentFieldNumbering(spec.blocks).byBinderId;
  const sections = spec.blocks.map(
    (block, index) =>
      `## ${index + 1}. ${block.title}\n\n${renderBlock(block, options.linkLabels, fieldNumbering)}`,
  );
  return `${[headerLines.join("\n"), ...sections].join("\n\n")}\n`;
}
