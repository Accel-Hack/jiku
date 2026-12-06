import {
  escapeXml,
  formatDataAttrs,
  measureTextWidth,
  renderSharedDefs,
  round,
  wrapSvgDocument,
} from "./svg-primitives";
import {
  COLOR_TOKENS,
  type ModernDiagramStyle,
  SEMANTIC_COLORS,
  STYLE_SPECS,
} from "./tokens";

type GanttTask = {
  id?: string;
  label: string;
  section: string;
  startDay: number;
  durationDays: number;
  status?: "done" | "active" | "crit";
};

type ParsedGantt = {
  title?: string;
  baseDateMs: number;
  tasks: GanttTask[];
};

const DAY_MS = 86_400_000;

function parseIsoDateUtc(raw: string): number | null {
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(ms) ? null : ms;
}

function parseDurationDays(raw: string): number | null {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(d|w|h)$/i);
  if (!m?.[2]) return null;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === "w") return Math.max(1, Math.round(val * 7));
  if (unit === "h") return Math.max(1, Math.ceil(val / 24));
  return Math.max(1, Math.round(val));
}

export function parseGantt(source: string): ParsedGantt | null {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("%%"));
  if (!lines[0] || !/^gantt\b/.test(lines[0])) return null;

  let title: string | undefined;
  let currentSection = "";
  const rawTasks: {
    id?: string;
    label: string;
    section: string;
    startSpec?: string;
    durationSpec?: string;
    status?: "done" | "active" | "crit";
  }[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (
      /^(?:dateFormat|axisFormat|tickInterval|todayMarker|excludes|weekday)\b/.test(
        line,
      )
    ) {
      continue;
    }
    if (line.startsWith("title ")) {
      title = line.slice("title ".length).trim();
      continue;
    }
    if (line.startsWith("section ")) {
      currentSection = line.slice("section ".length).trim();
      continue;
    }
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) return null;
    const label = line.slice(0, colonIdx).trim();
    const metaParts = line
      .slice(colonIdx + 1)
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (metaParts.length === 0) return null;

    let status: "done" | "active" | "crit" | undefined;
    const rest: string[] = [];
    for (const part of metaParts) {
      if (part === "done" || part === "active" || part === "crit") {
        status = part;
      } else if (part === "milestone") {
        return null;
      } else {
        rest.push(part);
      }
    }
    let id: string | undefined;
    let startSpec: string | undefined;
    let durationSpec: string | undefined;
    if (rest.length === 3) {
      [id, startSpec, durationSpec] = rest;
    } else if (rest.length === 2) {
      const first = rest[0] ?? "";
      if (parseIsoDateUtc(first) !== null || first.startsWith("after ")) {
        [startSpec, durationSpec] = rest;
      } else {
        [id, durationSpec] = rest;
      }
    } else if (rest.length === 1) {
      durationSpec = rest[0];
    } else {
      return null;
    }
    rawTasks.push({
      id,
      label,
      section: currentSection,
      startSpec,
      durationSpec,
      status,
    });
  }

  if (rawTasks.length === 0) return null;

  // Resolve dates
  const taskEnds = new Map<string, number>();
  const resolved: {
    id?: string;
    label: string;
    section: string;
    startMs: number;
    durationDays: number;
    status?: "done" | "active" | "crit";
  }[] = [];

  let prevEndMs: number | null = null;
  for (const t of rawTasks) {
    let startMs: number | null = null;
    if (t.startSpec?.startsWith("after ")) {
      const refIds = t.startSpec.slice("after ".length).trim().split(/\s+/);
      let latest = -1;
      for (const refId of refIds) {
        const end = taskEnds.get(refId);
        if (end === undefined) return null;
        latest = Math.max(latest, end);
      }
      startMs = latest;
    } else if (t.startSpec) {
      startMs = parseIsoDateUtc(t.startSpec);
      if (startMs === null) return null;
    } else if (prevEndMs !== null) {
      startMs = prevEndMs;
    } else {
      return null;
    }

    let durationDays: number | null = null;
    if (t.durationSpec) {
      const endDate = parseIsoDateUtc(t.durationSpec);
      if (endDate !== null) {
        durationDays = Math.max(1, Math.round((endDate - startMs) / DAY_MS));
      } else {
        durationDays = parseDurationDays(t.durationSpec);
      }
    }
    if (durationDays === null) return null;

    const endMs: number = startMs + durationDays * DAY_MS;
    if (t.id) taskEnds.set(t.id, endMs);
    prevEndMs = endMs;
    resolved.push({
      id: t.id,
      label: t.label,
      section: t.section,
      startMs,
      durationDays,
      status: t.status,
    });
  }

  const baseDateMs = Math.min(...resolved.map((t) => t.startMs));
  return {
    title,
    baseDateMs,
    tasks: resolved.map((t) => ({
      id: t.id,
      label: t.label,
      section: t.section,
      startDay: Math.round((t.startMs - baseDateMs) / DAY_MS),
      durationDays: t.durationDays,
      status: t.status,
    })),
  };
}

function formatMonthDay(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${m}/${day}`;
}

export function renderGanttSvg(
  parsed: ParsedGantt,
  style: ModernDiagramStyle,
): string {
  const spec = STYLE_SPECS[style];
  const uid = `gt_${style}_${parsed.tasks.length}`;
  const defsOut: string[] = [];

  const totalDays = Math.max(
    1,
    ...parsed.tasks.map((t) => t.startDay + t.durationDays),
  );
  const titleText = parsed.title ?? "タスク";
  const labelColW = Math.max(
    164,
    Math.min(
      320,
      Math.max(
        measureTextWidth(titleText, 12),
        ...parsed.tasks.map((t) => measureTextWidth(t.label, 13)),
      ) + 36,
    ),
  );
  const timelineW = Math.max(500, Math.min(720, totalDays * 68));
  const marginX = 16;
  const marginY = 16;
  const frameW = labelColW + timelineW;
  const headerH = 38;
  const rowH = 42;
  const sectionH = 30;

  // Build rows with optional section headers
  type RowItem =
    | { kind: "section"; name: string; y: number }
    | { kind: "task"; task: GanttTask; y: number; index: number };
  const rows: RowItem[] = [];
  let cursorY = marginY + headerH;
  let lastSection: string | null = null;
  let taskIdx = 0;
  for (const task of parsed.tasks) {
    if (task.section && task.section !== lastSection) {
      rows.push({ kind: "section", name: task.section, y: cursorY });
      cursorY += sectionH;
      lastSection = task.section;
    }
    rows.push({ kind: "task", task, y: cursorY, index: taskIdx++ });
    cursorY += rowH;
  }

  const frameH = cursorY - marginY + 8;
  const totalWidth = frameW + marginX * 2;
  const totalHeight = frameH + marginY * 2;
  const dayW = timelineW / totalDays;

  const clipId = `gframe-${uid}`;
  defsOut.push(
    `<clipPath id="${clipId}"><rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" rx="${spec.frameRx}" /></clipPath>`,
  );

  // Day tick grid lines & date labels
  const tickStep =
    totalDays <= 10 ? 1 : totalDays <= 24 ? 2 : Math.ceil(totalDays / 10);
  const gridLines: string[] = [];
  const headerTicks: string[] = [];
  for (let d = 0; d <= totalDays; d += tickStep) {
    const gx = marginX + labelColW + d * dayW;
    gridLines.push(
      `<line x1="${round(gx)}" y1="${marginY + headerH}" x2="${round(gx)}" y2="${round(marginY + frameH)}" stroke="${COLOR_TOKENS.border}" stroke-width="1" stroke-dasharray="3 3" opacity="0.8" />`,
    );
    if (d < totalDays) {
      headerTicks.push(
        `<text x="${round(gx + (dayW * Math.min(tickStep, totalDays - d)) / 2)}" y="${marginY + 24}" text-anchor="middle" font-size="11" font-family="ui-monospace, monospace" font-weight="600" fill="${spec.mutedTextColor}">${formatMonthDay(parsed.baseDateMs + d * DAY_MS)}</text>`,
      );
    }
  }

  const innerParts: string[] = [
    `<rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" fill="${COLOR_TOKENS.cardBg}" />`,
    `<rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${headerH}" fill="${spec.groupHeaderFill}" />`,
    `<line x1="${marginX}" y1="${marginY + headerH}" x2="${round(marginX + frameW)}" y2="${marginY + headerH}" stroke="${spec.frameStroke}" stroke-width="1" />`,
    `<line x1="${marginX + labelColW}" y1="${marginY}" x2="${marginX + labelColW}" y2="${round(marginY + frameH)}" stroke="${spec.frameStroke}" stroke-width="1" />`,
    ...gridLines,
  ];

  const overlays: string[] = [
    `<text x="${marginX + 14}" y="${marginY + 24}" font-size="12" font-weight="700" fill="${spec.textColor}">${escapeXml(titleText)}</text>`,
    ...headerTicks,
  ];

  const trackLeft = marginX + labelColW + 3;
  const trackRight = marginX + frameW - 3;

  for (const row of rows) {
    if (row.kind === "section") {
      innerParts.push(
        `<rect x="${marginX}" y="${round(row.y)}" width="${round(frameW)}" height="${sectionH}" fill="${COLOR_TOKENS.surfaceSubtle}" />`,
        `<line x1="${marginX}" y1="${round(row.y + sectionH)}" x2="${round(marginX + frameW)}" y2="${round(row.y + sectionH)}" stroke="${COLOR_TOKENS.border}" stroke-width="1" />`,
      );
      overlays.push(
        `<text x="${marginX + 14}" y="${round(row.y + 19)}" font-size="12" font-weight="700" fill="${COLOR_TOKENS.accent}">${escapeXml(row.name)}</text>`,
      );
      continue;
    }

    const { task, y, index } = row;
    innerParts.push(
      `<line x1="${marginX}" y1="${round(y + rowH)}" x2="${round(marginX + frameW)}" y2="${round(y + rowH)}" stroke="${COLOR_TOKENS.border}" stroke-width="1" opacity="0.65" />`,
    );
    overlays.push(
      `<text x="${marginX + 14}" y="${round(y + rowH / 2 + 5)}" font-size="13" font-weight="600" fill="${spec.textColor}">${escapeXml(task.label)}</text>`,
    );

    const durationLabel = `${task.durationDays}日`;
    const minBarW = Math.max(28, measureTextWidth(durationLabel, 11) + 12);
    const barW = Math.min(
      Math.max(minBarW, task.durationDays * dayW - 6),
      trackRight - trackLeft,
    );
    const rawBarX = marginX + labelColW + task.startDay * dayW + 3;
    const barX = Math.max(trackLeft, Math.min(rawBarX, trackRight - barW));
    const barY = y + 8;
    const barH = rowH - 16;
    const barRx = style === "blueprint" ? 3 : style === "soft" ? 10 : 7;

    let barFill: string =
      style === "warm_note"
        ? SEMANTIC_COLORS.warmSand
        : COLOR_TOKENS.surfaceSelected;
    let barStroke: string = spec.cardStroke;
    if (task.status === "crit") {
      barFill = SEMANTIC_COLORS.warnBg;
      barStroke = SEMANTIC_COLORS.warnAccent;
    } else if (task.status === "done") {
      barFill = SEMANTIC_COLORS.okBg;
      barStroke = SEMANTIC_COLORS.okAccent;
    } else if (index % 2 === 1 && style === "soft") {
      barFill = COLOR_TOKENS.surfaceTinted;
      barStroke = COLOR_TOKENS.borderAccent;
    }

    const filterAttr = spec.useShadow ? ` filter="url(#sh-${uid})"` : "";
    const taskAttrs = formatDataAttrs({
      "data-diagram-node": task.id ?? `task_${index}`,
      "data-diagram-kind": "gantt_task",
      "data-diagram-label": task.label,
    });
    overlays.push(
      `<g${taskAttrs}${filterAttr}>` +
        `<rect x="${round(barX)}" y="${round(barY)}" width="${round(barW)}" height="${round(barH)}" rx="${barRx}" fill="${barFill}" stroke="${barStroke}" stroke-width="1.3" />` +
        `<text x="${round(barX + barW / 2)}" y="${round(barY + barH / 2 + 4.5)}" text-anchor="middle" font-size="11" font-family="ui-monospace, monospace" font-weight="600" fill="${spec.textColor}">${durationLabel}</text>` +
        `</g>`,
    );
  }

  return wrapSvgDocument(
    totalWidth,
    totalHeight,
    renderSharedDefs(uid, spec, defsOut) +
      `<g clip-path="url(#${clipId})">${innerParts.join("")}</g>` +
      `<rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" rx="${spec.frameRx}" fill="none" stroke="${spec.frameStroke}" stroke-width="1.2" />` +
      overlays.join(""),
  );
}
