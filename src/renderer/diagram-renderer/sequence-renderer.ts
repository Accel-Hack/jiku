import {
  escapeXml,
  measureTextWidth,
  renderClippedCard,
  renderSharedDefs,
  round,
  sanitizeId,
  wrapSvgDocument,
} from "./svg-primitives";
import {
  COLOR_TOKENS,
  type ModernDiagramStyle,
  SEMANTIC_COLORS,
  STYLE_SPECS,
} from "./tokens";

type Participant = {
  id: string;
  label: string;
  isActor: boolean;
};

type SeqMessage = {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  cross?: boolean;
};

type ParsedSequence = {
  participants: Participant[];
  messages: SeqMessage[];
  autonumber: boolean;
};

const UNSUPPORTED_SEQ_KEYWORD =
  /^(?:alt|else|opt|loop|par|and|critical|option|break|rect|box|end|Note|activate|deactivate|create|destroy)\b/i;

export function parseSequenceDiagram(source: string): ParsedSequence | null {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("%%"));
  if (!lines[0] || !/^sequenceDiagram\b/.test(lines[0])) return null;

  const participantMap = new Map<string, Participant>();
  const ensureParticipant = (
    id: string,
    label?: string,
    isActor = false,
  ): void => {
    const existing = participantMap.get(id);
    if (existing) {
      if (label) existing.label = label;
      if (isActor) existing.isActor = true;
      return;
    }
    participantMap.set(id, { id, label: label ?? id, isActor });
  };

  const messages: SeqMessage[] = [];
  let autonumber = false;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (UNSUPPORTED_SEQ_KEYWORD.test(line)) return null;
    if (/^autonumber\b/i.test(line)) {
      autonumber = true;
      continue;
    }
    const decl = line.match(
      /^(actor|participant)\s+([^\s:]+)(?:\s+as\s+(.+))?$/,
    );
    if (decl) {
      ensureParticipant(
        decl[2]!,
        decl[3]?.trim() ?? decl[2]!,
        decl[1] === "actor",
      );
      continue;
    }
    const msg = line.match(
      /^([^\s:-]+)\s*(-->>|->>|-->|->|--x|-x)\s*([+-]?)([^\s:]+)\s*:\s*(.*)$/,
    );
    if (!msg) return null;
    const from = msg[1]!;
    const arrow = msg[2]!;
    const to = msg[4]!;
    const label = msg[5]!.trim();
    ensureParticipant(from);
    ensureParticipant(to);
    messages.push({
      from,
      to,
      label,
      dashed: arrow.startsWith("--"),
      cross: arrow.endsWith("x"),
    });
  }

  if (participantMap.size === 0 || messages.length === 0) return null;
  return {
    participants: [...participantMap.values()],
    messages,
    autonumber,
  };
}

export function renderSequenceSvg(
  parsed: ParsedSequence,
  style: ModernDiagramStyle,
): string {
  const spec = STYLE_SPECS[style];
  const uid = `seq_${style}_${parsed.participants.length}_${parsed.messages.length}`;
  const defsOut: string[] = [];

  const headerWidths = parsed.participants.map((p) =>
    Math.max(128, measureTextWidth(p.label, 14) + (p.isActor ? 52 : 36)),
  );
  // Compute minimum spacing between adjacent lifelines from message label widths
  const idxMap = new Map(parsed.participants.map((p, idx) => [p.id, idx]));
  const gapBetween: number[] = Array(
    Math.max(0, parsed.participants.length - 1),
  ).fill(184);

  const formatMessageLabel = (m: SeqMessage, idx: number): string =>
    parsed.autonumber
      ? m.label
        ? `${idx + 1}. ${m.label}`
        : `${idx + 1}.`
      : m.label;

  const SELF_LOOP_W = 46;
  let rightExtra = 0;

  for (let i = 0; i < parsed.participants.length - 1; i++) {
    const minByHeaders = (headerWidths[i]! + headerWidths[i + 1]!) / 2 + 34;
    gapBetween[i] = Math.max(gapBetween[i]!, minByHeaders);
  }
  for (let i = 0; i < parsed.messages.length; i++) {
    const m = parsed.messages[i]!;
    const a = idxMap.get(m.from) ?? 0;
    const b = idxMap.get(m.to) ?? 0;
    const text = formatMessageLabel(m, i);
    if (a === b) {
      const pillW = text ? measureTextWidth(text, 12) + 22 : 0;
      const selfExtent =
        pillW > 0 ? SELF_LOOP_W + 16 + pillW + 20 : SELF_LOOP_W + 24;
      if (a < parsed.participants.length - 1) {
        gapBetween[a] = Math.max(gapBetween[a]!, selfExtent + 12);
      } else {
        const halfLast = headerWidths[a]! / 2;
        rightExtra = Math.max(rightExtra, Math.max(0, selfExtent - halfLast));
      }
      continue;
    }
    const needed = text ? measureTextWidth(text, 12) + 56 : 96;
    const left = Math.min(a, b);
    const right = Math.max(a, b);
    const span = right - left;
    const perGap = needed / span;
    for (let g = left; g < right; g++) {
      gapBetween[g] = Math.max(gapBetween[g]!, perGap);
    }
  }

  const marginX = 24;
  const centerX: number[] = [];
  let cursorX = marginX + headerWidths[0]! / 2;
  centerX.push(cursorX);
  for (let i = 1; i < parsed.participants.length; i++) {
    cursorX += gapBetween[i - 1]!;
    centerX.push(cursorX);
  }

  const lastW = headerWidths[headerWidths.length - 1]!;
  const totalWidth = Math.ceil(
    centerX[centerX.length - 1]! + lastW / 2 + rightExtra + marginX,
  );

  const headerY = 18;
  const headerH = 48;
  const firstMsgY = 122;
  const stepY = 56;
  const lifelineTop = headerY + headerH;
  const lifelineBottom = firstMsgY + (parsed.messages.length - 1) * stepY + 34;
  const totalHeight = lifelineBottom + 24;

  // Lifelines
  const lifelineSvgs = centerX.map(
    (cx) =>
      `<line x1="${round(cx)}" y1="${lifelineTop}" x2="${round(cx)}" y2="${lifelineBottom}" stroke="${COLOR_TOKENS.borderStrong}" stroke-width="1.4" stroke-dasharray="4 4" />`,
  );

  // Subtle activation spans for non-first participants while they receive/send
  const activationSvgs: string[] = [];
  for (let pIdx = 1; pIdx < parsed.participants.length; pIdx++) {
    const pid = parsed.participants[pIdx]!.id;
    const firstTouch = parsed.messages.findIndex(
      (m) => m.to === pid || m.from === pid,
    );
    let lastTouch = -1;
    for (let k = parsed.messages.length - 1; k >= 0; k--) {
      const m = parsed.messages[k]!;
      if (m.to === pid || m.from === pid) {
        lastTouch = k;
        break;
      }
    }
    if (firstTouch >= 0 && lastTouch > firstTouch) {
      const top = firstMsgY + firstTouch * stepY - 6;
      const bottom = firstMsgY + lastTouch * stepY + 6;
      const actFill =
        style === "soft"
          ? COLOR_TOKENS.surfaceSelected
          : style === "warm_note"
            ? SEMANTIC_COLORS.warmSand
            : COLOR_TOKENS.surfaceTinted;
      activationSvgs.push(
        `<rect x="${round(centerX[pIdx]! - 6)}" y="${round(top)}" width="12" height="${round(bottom - top)}" rx="4" fill="${actFill}" stroke="${COLOR_TOKENS.borderAccent}" stroke-width="1.1" />`,
      );
    }
  }

  // Participant header cards (with clipPath top accent bars so corners stay crisp)
  const filterId = spec.useShadow ? `sh-${uid}` : undefined;
  const headerSvgs = parsed.participants.map((p, idx) => {
    const w = headerWidths[idx]!;
    const cx = centerX[idx]!;
    const x = cx - w / 2;
    const y = headerY;
    const nodeAttrs = ` data-diagram-node="${escapeXml(p.id)}" data-diagram-kind="participant" data-diagram-label="${escapeXml(p.label)}"`;
    if (p.isActor) {
      const fill =
        style === "soft"
          ? COLOR_TOKENS.surfaceTinted
          : style === "warm_note"
            ? SEMANTIC_COLORS.warmSand
            : COLOR_TOKENS.cardBg;
      const iconX = x + 22;
      const cy = y + headerH / 2;
      const iconSvg =
        `<circle cx="${round(iconX)}" cy="${round(cy)}" r="10" fill="${COLOR_TOKENS.surfaceSelected}" />` +
        `<circle cx="${round(iconX)}" cy="${round(cy - 3)}" r="3" fill="${COLOR_TOKENS.accent}" />` +
        `<path d="M ${round(iconX - 6)} ${round(cy + 6)} C ${round(iconX - 6)} ${round(cy + 2)}, ${round(iconX + 6)} ${round(cy + 2)}, ${round(iconX + 6)} ${round(cy + 6)}" fill="none" stroke="${COLOR_TOKENS.accent}" stroke-width="1.5" stroke-linecap="round" />` +
        `<text x="${round(cx + 10)}" y="${round(cy + 5)}" text-anchor="middle" font-size="14" font-weight="600" fill="${spec.textColor}">${escapeXml(p.label)}</text>`;
      return `<g${nodeAttrs}>${renderClippedCard({
        x,
        y,
        width: w,
        height: headerH,
        rx: spec.cardRx,
        clipId: `sp-${uid}-${idx}-${sanitizeId(p.id)}`,
        fill,
        stroke: spec.cardStroke,
        filterId,
        innerSvg: iconSvg,
        defsOut,
      })}</g>`;
    }
    const topAccent =
      idx % 2 === 1 ? COLOR_TOKENS.accent : COLOR_TOKENS.accentMuted;
    return `<g${nodeAttrs}>${renderClippedCard({
      x,
      y,
      width: w,
      height: headerH,
      rx: spec.cardRx,
      clipId: `sp-${uid}-${idx}-${sanitizeId(p.id)}`,
      fill: COLOR_TOKENS.cardBg,
      stroke: spec.cardStroke,
      topAccentColor: spec.useBlueprintHeader ? undefined : topAccent,
      blueprintTag: spec.useBlueprintHeader
        ? `NODE · ${p.id.slice(0, 8)}`
        : undefined,
      filterId,
      innerSvg: `<text x="${round(cx)}" y="${round(y + (spec.useBlueprintHeader ? 38 : 29))}" text-anchor="middle" font-size="14" font-weight="600" fill="${spec.textColor}">${escapeXml(p.label)}</text>`,
      defsOut,
    })}</g>`;
  });

  // Messages
  const messageSvgs: string[] = [];
  const renderCrossMark = (x: number, y: number, color: string): string => {
    const r = 4.5;
    return `<path d="M ${round(x - r)} ${round(y - r)} L ${round(x + r)} ${round(y + r)} M ${round(x + r)} ${round(y - r)} L ${round(x - r)} ${round(y + r)}" fill="none" stroke="${color}" stroke-width="${round(spec.lineWidth + 0.3)}" stroke-linecap="round" />`;
  };
  parsed.messages.forEach((m, idx) => {
    const fromIdx = idxMap.get(m.from) ?? 0;
    const toIdx = idxMap.get(m.to) ?? 0;
    const y = firstMsgY + idx * stepY;
    const stroke = m.dashed ? spec.lineReturnStroke : spec.lineStroke;
    const markerId = m.dashed ? `arr-muted-${uid}` : `arr-main-${uid}`;
    const markerAttr = m.cross ? "" : ` marker-end="url(#${markerId})"`;
    const dashAttr = m.dashed ? ' stroke-dasharray="5 3"' : "";
    const pillText = formatMessageLabel(m, idx);
    const pillFill = m.dashed
      ? COLOR_TOKENS.cardBg
      : style === "warm_note"
        ? SEMANTIC_COLORS.warmCream
        : style === "soft"
          ? COLOR_TOKENS.surfaceTinted
          : COLOR_TOKENS.cardBg;
    const pillStroke = m.dashed ? COLOR_TOKENS.border : spec.pillStroke;
    const pillTextColor = m.dashed ? spec.mutedTextColor : spec.textColor;
    const isAbnormal =
      Boolean(m.cross) ||
      /(?:エラー|失敗|拒否|期限切れ|失効|タイムアウト|異常|拒絶|中断|4\d\d|5\d\d|\berror\b|\bfail|\btimeout\b|\breject|\babort)/i.test(
        m.label,
      );
    const edgeAttrs = ` data-diagram-edge="${idx}" data-seq-step="${idx}" data-seq-tone="${isAbnormal ? "error" : "normal"}" data-from="${escapeXml(m.from)}" data-to="${escapeXml(m.to)}"${pillText ? ` data-diagram-label="${escapeXml(pillText)}"` : ""}`;
    const parts: string[] = [];

    if (fromIdx === toIdx) {
      const cx = centerX[fromIdx]!;
      const endX = cx + 10;
      const endY = y + 16;
      const d = `M ${round(cx + 6)} ${round(y - 10)} L ${round(cx + SELF_LOOP_W)} ${round(y - 10)} Q ${round(cx + SELF_LOOP_W + 8)} ${round(y - 10)} ${round(cx + SELF_LOOP_W + 8)} ${round(y - 2)} L ${round(cx + SELF_LOOP_W + 8)} ${round(y + 8)} Q ${round(cx + SELF_LOOP_W + 8)} ${round(endY)} ${round(cx + SELF_LOOP_W)} ${round(endY)} L ${round(endX)} ${round(endY)}`;
      parts.push(
        `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${spec.lineWidth}"${dashAttr}${markerAttr} />`,
      );
      if (m.cross) {
        parts.push(renderCrossMark(endX, endY, stroke));
      }
      if (pillText) {
        const pw = measureTextWidth(pillText, 12) + 22;
        const px = cx + SELF_LOOP_W + 16;
        parts.push(
          `<g><rect x="${round(px)}" y="${round(y - 9)}" width="${round(pw)}" height="24" rx="${spec.pillRx}" fill="${pillFill}" stroke="${pillStroke}" stroke-width="1" />` +
            `<text x="${round(px + pw / 2)}" y="${round(y + 7)}" text-anchor="middle" font-size="12" font-weight="600" fill="${pillTextColor}">${escapeXml(pillText)}</text></g>`,
        );
      }
      messageSvgs.push(`<g${edgeAttrs}>${parts.join("")}</g>`);
      return;
    }

    const dir = toIdx > fromIdx ? 1 : -1;
    const x1 = centerX[fromIdx]! + (fromIdx > 0 ? dir * 6 : 0);
    const x2 =
      centerX[toIdx]! -
      dir * (m.cross ? (toIdx > 0 ? 11 : 7) : toIdx > 0 ? 10 : 6);
    parts.push(
      `<line x1="${round(x1)}" y1="${round(y)}" x2="${round(x2)}" y2="${round(y)}" stroke="${stroke}" stroke-width="${spec.lineWidth}"${dashAttr}${markerAttr} />`,
    );
    if (m.cross) {
      parts.push(renderCrossMark(x2, y, stroke));
    }
    if (pillText) {
      const midX = (x1 + x2) / 2;
      const pw = measureTextWidth(pillText, 12) + 24;
      const py = y - 28;
      parts.push(
        `<g><rect x="${round(midX - pw / 2)}" y="${round(py)}" width="${round(pw)}" height="22" rx="${spec.pillRx}" fill="${pillFill}" stroke="${pillStroke}" stroke-width="1" />` +
          `<text x="${round(midX)}" y="${round(py + 15)}" text-anchor="middle" font-size="12" font-weight="${m.dashed ? 500 : 600}" fill="${pillTextColor}">${escapeXml(pillText)}</text></g>`,
      );
    }
    messageSvgs.push(`<g${edgeAttrs}>${parts.join("")}</g>`);
  });

  return wrapSvgDocument(
    totalWidth,
    totalHeight,
    renderSharedDefs(uid, spec, defsOut) +
      lifelineSvgs.join("") +
      activationSvgs.join("") +
      headerSvgs.join("") +
      messageSvgs.join(""),
  );
}
