import type { BlockOf } from "@jiku-lang/jiku/document";

type RunbookStep = BlockOf<"runbook">["steps"][number];
type FieldItem = BlockOf<"field_definitions">["fields"][number];
type PermissionMatrix = BlockOf<"permission_matrix">;

const RUNBOOK_VAR_RE =
  /\$\{([A-Z][A-Z0-9_]{0,39})\}|<([A-Z][A-Z0-9_-]{1,39})>/g;

export type RunbookVariable = {
  name: string;
  token: string;
};

/**
 * Extract unique placeholder variables (`${VAR}` or `<VAR>`) referenced in runbook commands.
 */
export function extractRunbookVariables(
  steps: readonly Pick<RunbookStep, "command">[],
): RunbookVariable[] {
  const seen = new Map<string, string>();
  for (const step of steps) {
    if (!step.command) continue;
    for (const match of step.command.matchAll(RUNBOOK_VAR_RE)) {
      const name = match[1] ?? match[2];
      const token = match[0];
      if (name && !seen.has(name)) {
        seen.set(name, token);
      }
    }
  }
  return [...seen.entries()].map(([name, token]) => ({ name, token }));
}

/**
 * Substitute `${VAR}` and `<VAR>` placeholders in a runbook command with user-provided values.
 */
export function substituteRunbookCommand(
  command: string,
  values: Readonly<Record<string, string>>,
): string {
  return command.replace(RUNBOOK_VAR_RE, (full, curly, angle) => {
    const name = (curly ?? angle) as string;
    const replacement = values[name]?.trim();
    return replacement ? replacement : full;
  });
}

export type FieldValidationRule = {
  index: number;
  id?: string;
  name: string;
  type: string;
  inputKind:
    | "text"
    | "email"
    | "url"
    | "number"
    | "date"
    | "select"
    | "checkbox";
  required: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  integer?: boolean;
  pattern?: string;
  options?: string[];
  example?: string;
  constraint?: string;
  errorMessage?: string;
  region?: string;
};

export type FieldValidationResult = {
  valid: boolean;
  reason?: string;
  message: string;
};

const MAX_REGEX_LENGTH = 120;
const MAX_GROUP_DEPTH = 4;
const MAX_QUANTIFIER_BOUND = 100;

const MAX_UNBOUNDED_QUANTIFIERS = 3;
const MAX_REGEX_INPUT_LENGTH = 500;

/**
 * Conservative static ReDoS guard for user-supplied field validation regexes.
 * Rejects backreferences, lookarounds, repeating groups containing variable-length
 * quantifiers or alternations (even across nested groups, e.g. `((a+)?)+`,
 * `((a|a))+`, `(aa?)+`, `(a?){25}`), excessive `{m,n}` bounds, adjacent unbounded
 * quantifiers (e.g. `.*.*`, `\s+\s+`, `(.*)(.*)`), and >3 unbounded quantifiers.
 */
export function isSafeRegex(pattern: string): boolean {
  if (!pattern || pattern.length > MAX_REGEX_LENGTH) return false;

  const stack: {
    hasVariableQuantifier: boolean;
    hasAlternation: boolean;
    endedWithUnbounded: boolean;
  }[] = [];
  let inCharClass = false;
  let unboundedQuantifiers = 0;
  let consecutiveUnbounded = 0;

  const readQuantifier = (
    start: number,
  ): {
    end: number;
    repeating: boolean;
    variable: boolean;
    unbounded: boolean;
    invalid: boolean;
  } | null => {
    const ch = pattern[start];
    if (ch === "*" || ch === "+") {
      const end = pattern[start + 1] === "?" ? start + 2 : start + 1;
      return {
        end,
        repeating: true,
        variable: true,
        unbounded: true,
        invalid: false,
      };
    }
    if (ch === "?") {
      const end = pattern[start + 1] === "?" ? start + 2 : start + 1;
      return {
        end,
        repeating: false,
        variable: true,
        unbounded: false,
        invalid: false,
      };
    }
    if (ch === "{") {
      const match = /^\{(\d+)(?:,(\d*))?\}\??/.exec(pattern.slice(start));
      if (!match) return null;
      const min = Number(match[1]);
      const hasComma = match[2] !== undefined;
      const max =
        match[2] === undefined
          ? min
          : match[2] === ""
            ? Number.POSITIVE_INFINITY
            : Number(match[2]);
      if (
        min > MAX_QUANTIFIER_BOUND ||
        (Number.isFinite(max) && max > MAX_QUANTIFIER_BOUND) ||
        max < min
      ) {
        return {
          end: start + match[0].length,
          repeating: true,
          variable: true,
          unbounded: true,
          invalid: true,
        };
      }
      return {
        end: start + match[0].length,
        repeating: hasComma ? max > 1 : min > 1,
        variable: min !== max,
        unbounded: !Number.isFinite(max),
        invalid: false,
      };
    }
    return null;
  };

  const applyAtomQuantifier = (
    q: {
      end: number;
      repeating: boolean;
      variable: boolean;
      unbounded: boolean;
      invalid: boolean;
    } | null,
  ): boolean => {
    if (!q) {
      consecutiveUnbounded = 0;
      if (stack.length > 0) {
        stack[stack.length - 1]!.endedWithUnbounded = false;
      }
      return true;
    }
    if (q.invalid) return false;
    if (q.variable && stack.length > 0) {
      stack[stack.length - 1]!.hasVariableQuantifier = true;
    }
    if (q.unbounded) {
      unboundedQuantifiers += 1;
      consecutiveUnbounded += 1;
      if (
        unboundedQuantifiers > MAX_UNBOUNDED_QUANTIFIERS ||
        consecutiveUnbounded >= 2
      ) {
        return false;
      }
      if (stack.length > 0) {
        stack[stack.length - 1]!.endedWithUnbounded = true;
      }
    } else {
      consecutiveUnbounded = 0;
      if (stack.length > 0) {
        stack[stack.length - 1]!.endedWithUnbounded = false;
      }
    }
    return true;
  };

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      const next = pattern[i + 1];
      if (!next) return false;
      if (!inCharClass && ((next >= "1" && next <= "9") || next === "k")) {
        return false;
      }
      i += 1;
      if (!inCharClass) {
        const q = readQuantifier(i + 1);
        if (!applyAtomQuantifier(q)) return false;
        if (q) i = q.end - 1;
      }
      continue;
    }

    if (inCharClass) {
      if (ch === "]") {
        inCharClass = false;
        const q = readQuantifier(i + 1);
        if (!applyAtomQuantifier(q)) return false;
        if (q) i = q.end - 1;
      }
      continue;
    }

    if (ch === "[") {
      inCharClass = true;
      continue;
    }

    if (ch === "(") {
      if (pattern[i + 1] === "?") {
        const marker = pattern[i + 2];
        if (marker === "=" || marker === "!") return false;
        if (marker === "<") {
          const next = pattern[i + 3];
          if (next === "=" || next === "!") return false;
          const closeIdx = pattern.indexOf(">", i + 3);
          if (closeIdx < 0) return false;
          i = closeIdx;
        } else if (marker === ":") {
          i += 2;
        } else {
          return false;
        }
      }
      if (stack.length >= MAX_GROUP_DEPTH) return false;
      stack.push({
        hasVariableQuantifier: false,
        hasAlternation: false,
        endedWithUnbounded: false,
      });
      continue;
    }

    if (ch === "|") {
      if (stack.length > 0) {
        const frame = stack[stack.length - 1]!;
        frame.hasAlternation = true;
        frame.endedWithUnbounded = false;
      }
      consecutiveUnbounded = 0;
      continue;
    }

    if (ch === ")") {
      const frame = stack.pop();
      if (!frame) return false;
      const q = readQuantifier(i + 1);
      if (q) {
        if (q.invalid) return false;
        if (
          q.repeating &&
          (frame.hasVariableQuantifier || frame.hasAlternation)
        ) {
          return false;
        }
        if (q.unbounded) {
          unboundedQuantifiers += 1;
          consecutiveUnbounded += 1;
          if (
            unboundedQuantifiers > MAX_UNBOUNDED_QUANTIFIERS ||
            consecutiveUnbounded >= 2
          ) {
            return false;
          }
        } else {
          consecutiveUnbounded = 0;
        }
        if (stack.length > 0) {
          const parent = stack[stack.length - 1]!;
          if (frame.hasVariableQuantifier || q.variable) {
            parent.hasVariableQuantifier = true;
          }
          if (frame.hasAlternation) {
            parent.hasAlternation = true;
          }
          parent.endedWithUnbounded = q.unbounded;
        }
        i = q.end - 1;
      } else {
        if (stack.length > 0) {
          const parent = stack[stack.length - 1]!;
          if (frame.hasVariableQuantifier) {
            parent.hasVariableQuantifier = true;
          }
          if (frame.hasAlternation) {
            parent.hasAlternation = true;
          }
          parent.endedWithUnbounded = frame.endedWithUnbounded;
        }
        if (!frame.endedWithUnbounded) {
          consecutiveUnbounded = 0;
        }
      }
      continue;
    }

    if (ch === "^" || ch === "$") {
      continue;
    }

    const q = readQuantifier(i + 1);
    if (!applyAtomQuantifier(q)) return false;
    if (q) i = q.end - 1;
  }

  if (inCharClass || stack.length > 0) return false;

  try {
    // biome-ignore lint/security/noGlobalEval: RegExp syntax validation only.
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/**
 * Derive structured client-side validation rules from a `field_definitions` entry.
 */
export function parseFieldValidationRule(
  field: FieldItem,
  index: number,
): FieldValidationRule {
  const typeLower = field.type.toLowerCase();
  const constraint = field.constraint ?? "";
  let inputKind: FieldValidationRule["inputKind"] = "text";
  let integer = false;

  if (
    typeLower.includes("mail") ||
    typeLower.includes("email") ||
    field.name.includes("メール")
  ) {
    inputKind = "email";
  } else if (typeLower.includes("url") || typeLower.includes("uri")) {
    inputKind = "url";
  } else if (
    typeLower.includes("bool") ||
    typeLower.includes("真偽") ||
    typeLower.includes("チェック")
  ) {
    inputKind = "checkbox";
  } else if (
    typeLower.includes("date") ||
    typeLower.includes("日付") ||
    typeLower.includes("年月日")
  ) {
    inputKind = "date";
  } else if (
    typeLower.includes("int") ||
    typeLower.includes("整数") ||
    typeLower.includes("number") ||
    typeLower.includes("数値") ||
    typeLower.includes("金額") ||
    typeLower.includes("件数")
  ) {
    inputKind = "number";
    integer =
      typeLower.includes("int") ||
      typeLower.includes("整数") ||
      typeLower.includes("件数");
  }

  let minLength: number | undefined;
  let maxLength: number | undefined;
  let min: number | undefined;
  let max: number | undefined;
  let pattern: string | undefined;
  let options: string[] | undefined;

  // Pattern detection: `/^...$/` or bare `^...$`
  const slashRegex = constraint.match(/\/(\^[^/\n]+\$)\//);
  const bareRegex = constraint.match(
    /(?:^|\s)(\^[^\s、。/]+\$)(?:\s|$|[、。])/,
  );
  const candidatePattern = slashRegex?.[1] ?? bareRegex?.[1];
  if (candidatePattern && isSafeRegex(candidatePattern)) {
    pattern = candidatePattern;
  }

  // Length ranges: "3〜24文字", "3-24文字", "3..24文字"
  const lenRange = constraint.match(/(\d+)\s*[〜～\-~]\s*(\d+)\s*文字/);
  if (lenRange) {
    minLength = Number(lenRange[1]);
    maxLength = Number(lenRange[2]);
  } else {
    const maxLenMatch = constraint.match(
      /(?:最大\s*(\d+)\s*文字|(\d+)\s*文字(?:以内|以下)|max(?:_?length)?\s*[:=]?\s*(\d+))/i,
    );
    if (maxLenMatch) {
      maxLength = Number(maxLenMatch[1] ?? maxLenMatch[2] ?? maxLenMatch[3]);
    }
    const minLenMatch = constraint.match(
      /(?:最小\s*(\d+)\s*文字|(\d+)\s*文字以上|min(?:_?length)?\s*[:=]?\s*(\d+))/i,
    );
    if (minLenMatch) {
      minLength = Number(minLenMatch[1] ?? minLenMatch[2] ?? minLenMatch[3]);
    }
  }

  // Numeric range: "1..50", "1〜50", "0以上", "100以下"
  if (inputKind === "number") {
    const numRange = constraint.match(
      /(-?\d+(?:\.\d+)?)\s*(?:\.\.|〜|～|~|-)\s*(-?\d+(?:\.\d+)?)(?!\s*文字)/,
    );
    if (numRange) {
      min = Number(numRange[1]);
      max = Number(numRange[2]);
    } else {
      const minNum = constraint.match(/(-?\d+(?:\.\d+)?)\s*以上/);
      const maxNum = constraint.match(/(-?\d+(?:\.\d+)?)\s*(?:以下|以内)/);
      if (minNum) min = Number(minNum[1]);
      if (maxNum) max = Number(maxNum[1]);
    }
  }

  // Explicit enum choices: "a / b / c" or "選択: A / B"
  if (
    inputKind === "text" &&
    !pattern &&
    (typeLower.includes("enum") ||
      typeLower.includes("選択") ||
      typeLower.includes("区分")) &&
    constraint.includes("/")
  ) {
    const parts = [
      ...new Set(
        constraint
          .split(/\s*\/\s*/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s.length <= 40),
      ),
    ];
    if (parts.length >= 2 && parts.length <= 12) {
      inputKind = "select";
      options = parts;
    }
  }

  return {
    index,
    id: field.id,
    name: field.name,
    type: field.type,
    inputKind,
    required: field.required,
    minLength,
    maxLength,
    min,
    max,
    integer: integer || undefined,
    pattern,
    options,
    example: field.example,
    constraint: field.constraint,
    errorMessage: field.error,
    region: field.region,
  };
}

/**
 * Evaluate a user-entered value against a derived `FieldValidationRule`.
 */
export function evaluateFieldValue(
  rule: FieldValidationRule,
  rawValue: string | boolean,
): FieldValidationResult {
  const fallback = (reason: string): FieldValidationResult => ({
    valid: false,
    reason,
    message: rule.errorMessage ? `${rule.errorMessage}（${reason}）` : reason,
  });

  if (rule.inputKind === "checkbox") {
    const checked = Boolean(rawValue);
    if (rule.required && !checked) {
      return fallback("必須チェックが未選択です");
    }
    return { valid: true, message: "OK" };
  }

  const value = String(rawValue ?? "").trim();
  if (!value) {
    if (rule.required) {
      return fallback("必須項目が未入力です");
    }
    return { valid: true, message: "任意（未入力可）" };
  }

  if (rule.inputKind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return fallback("メールアドレス形式ではありません");
  }
  if (rule.inputKind === "url" && !/^https?:\/\/\S+$/i.test(value)) {
    return fallback("http:// または https:// の URL を入力してください");
  }
  if (rule.inputKind === "number") {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback("数値で入力してください");
    }
    if (rule.integer && !Number.isInteger(num)) {
      return fallback("整数で入力してください");
    }
    if (rule.min !== undefined && num < rule.min) {
      return fallback(`${rule.min} 以上で入力してください`);
    }
    if (rule.max !== undefined && num > rule.max) {
      return fallback(`${rule.max} 以下で入力してください`);
    }
  }

  const charLen = [...value].length;
  if (rule.minLength !== undefined && charLen < rule.minLength) {
    return fallback(
      `${rule.minLength} 文字以上で入力してください（現在 ${charLen} 文字）`,
    );
  }
  if (rule.maxLength !== undefined && charLen > rule.maxLength) {
    return fallback(
      `${rule.maxLength} 文字以内で入力してください（現在 ${charLen} 文字）`,
    );
  }
  if (rule.pattern && isSafeRegex(rule.pattern)) {
    if (value.length > MAX_REGEX_INPUT_LENGTH) {
      return fallback(
        `正規表現チェックの上限（${MAX_REGEX_INPUT_LENGTH} 文字）を超えています`,
      );
    }
    if (!new RegExp(rule.pattern).test(value)) {
      return fallback(`形式 ${rule.pattern} に一致しません`);
    }
  }
  if (rule.options && !rule.options.includes(value)) {
    return fallback(
      `許可された選択肢（${rule.options.join(" / ")}）から選んでください`,
    );
  }

  return { valid: true, message: "OK（制約を満たしています）" };
}

export type PermissionDiffRow = {
  index: number;
  action: string;
  resource?: string;
  levelA: "allow" | "conditional" | "deny";
  levelB: "allow" | "conditional" | "deny";
  isDiff: boolean;
};

export function computePermissionRoleDiff(
  block: PermissionMatrix,
  roleA: string,
  roleB: string,
): { rows: PermissionDiffRow[]; diffCount: number } {
  const rows: PermissionDiffRow[] = block.actions.map((entry, index) => {
    const levelA = Object.hasOwn(entry.permissions, roleA)
      ? (entry.permissions[roleA] ?? "deny")
      : "deny";
    const levelB = Object.hasOwn(entry.permissions, roleB)
      ? (entry.permissions[roleB] ?? "deny")
      : "deny";
    return {
      index,
      action: entry.action,
      resource: entry.resource,
      levelA,
      levelB,
      isDiff: levelA !== levelB,
    };
  });
  return {
    rows,
    diffCount: rows.filter((r) => r.isDiff).length,
  };
}

// ---------------------------------------------------------------------------
// SLO Targets: Error Budget & Burn-Rate Calculator
// ---------------------------------------------------------------------------

export type SloErrorBudget =
  | {
      kind: "availability";
      targetPct: number;
      windowDays: number;
      windowLabel: string;
      budgetMinutes: number;
      budgetLabel: string;
    }
  | {
      kind: "percentile";
      percentile: number;
      allowedExceedPct: number;
      sampleRequests: number;
      budgetRequests: number;
      windowLabel: string;
      budgetLabel: string;
    };

export type SloOutageSimulation = {
  consumedPct: number;
  remaining: number;
  status: "ok" | "warn" | "exhausted";
  burnRate1h?: number;
};

function formatDurationMinutes(minutes: number): string {
  if (minutes < 1) {
    return `${Math.round(minutes * 60)}秒`;
  }
  if (minutes < 60) {
    return `${Number(minutes.toFixed(1))}分`;
  }
  const hours = Math.floor(minutes / 60);
  const remMin = Number((minutes - hours * 60).toFixed(1));
  return remMin > 0 ? `${hours}時間${remMin}分` : `${hours}時間`;
}

function detectSloWindow(text: string): { days: number; label: string } {
  if (/年間|365\s*日|1\s*年/.test(text)) return { days: 365, label: "365日間" };
  if (/28\s*日/.test(text)) return { days: 28, label: "28日間" };
  if (/週間|7\s*日|1\s*週/.test(text)) return { days: 7, label: "7日間" };
  if (/日次|24\s*時間|1\s*日/.test(text)) return { days: 1, label: "24時間" };
  return { days: 30, label: "30日間" };
}

/**
 * Parse availability (%) or latency percentile (p95/p99) SLO text into an error budget model.
 */
export function parseSloErrorBudget(
  objective: string,
  measurement?: string,
): SloErrorBudget | null {
  const combined = `${objective} ${measurement ?? ""}`;
  const win = detectSloWindow(combined);

  // Latency percentile SLO (e.g. "95パーセンタイル", "p95", "p99", "99パーセンタイル")
  const pctileMatch =
    objective.match(/(\d{2}(?:\.\d+)?)\s*パーセンタイル/) ??
    objective.match(/\bp(\d{2}(?:\.\d+)?)\b/i);
  if (pctileMatch) {
    const percentile = Number(pctileMatch[1]);
    if (percentile > 50 && percentile < 100) {
      const allowedExceedPct = Number((100 - percentile).toFixed(4));
      const sampleRequests = 10_000;
      const budgetRequests = Math.max(
        1,
        Math.round((sampleRequests * allowedExceedPct) / 100),
      );
      return {
        kind: "percentile",
        percentile,
        allowedExceedPct,
        sampleRequests,
        budgetRequests,
        windowLabel: win.label,
        budgetLabel: `許容超過率 ${allowedExceedPct}%（1万reqあたり ${budgetRequests}件）`,
      };
    }
  }

  // Availability / success-rate SLO (e.g. "99.9%", "99.95%", "99.5%以上")
  const pctMatch = objective.match(/(\d{2}(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const targetPct = Number(pctMatch[1]);
    if (targetPct >= 80 && targetPct < 100) {
      const totalMinutes = win.days * 24 * 60;
      const budgetMinutes = Number(
        (totalMinutes * ((100 - targetPct) / 100)).toFixed(2),
      );
      return {
        kind: "availability",
        targetPct,
        windowDays: win.days,
        windowLabel: win.label,
        budgetMinutes,
        budgetLabel: `許容ダウンタイム ${formatDurationMinutes(budgetMinutes)} / ${win.label}`,
      };
    }
  }

  return null;
}

/**
 * Simulate consuming an SLO error budget by a given outage duration (minutes) or slow request count.
 */
export function simulateSloOutage(
  budget: SloErrorBudget,
  consumedAmount: number,
): SloOutageSimulation {
  const amount = Math.max(0, consumedAmount);
  if (budget.kind === "availability") {
    const consumedPct =
      budget.budgetMinutes > 0
        ? Number(((amount / budget.budgetMinutes) * 100).toFixed(1))
        : 100;
    const remaining = Number(
      Math.max(0, budget.budgetMinutes - amount).toFixed(2),
    );
    // 1-hour burn rate relative to uniform budget consumption per hour
    const budgetPerHour = budget.budgetMinutes / (budget.windowDays * 24);
    const burnRate1h =
      budgetPerHour > 0 ? Number((amount / budgetPerHour).toFixed(1)) : 0;
    const status =
      consumedPct >= 100 ? "exhausted" : consumedPct >= 75 ? "warn" : "ok";
    return { consumedPct, remaining, status, burnRate1h };
  }

  const consumedPct =
    budget.budgetRequests > 0
      ? Number(((amount / budget.budgetRequests) * 100).toFixed(1))
      : 100;
  const remaining = Math.max(0, Math.round(budget.budgetRequests - amount));
  const status =
    consumedPct >= 100 ? "exhausted" : consumedPct >= 75 ? "warn" : "ok";
  return { consumedPct, remaining, status };
}

// ---------------------------------------------------------------------------
// Config Definitions: Env Diff Matrix & .env Snippet Generator
// ---------------------------------------------------------------------------

type ConfigItem = BlockOf<"config_definitions">["items"][number];

export type ConfigEnvMatrixRow = {
  key: string;
  kind: ConfigItem["kind"];
  required: boolean;
  secret: boolean;
  restartRequired: boolean;
  defaultValue?: string;
  valuesByEnv: Record<string, string | undefined>;
  differsAcrossEnvs: boolean;
};

export function extractConfigEnvironments(
  items: readonly ConfigItem[],
): string[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.values) continue;
    for (const env of Object.keys(item.values)) {
      seen.add(env);
    }
  }
  return [...seen];
}

export function buildConfigEnvMatrix(items: readonly ConfigItem[]): {
  environments: string[];
  rows: ConfigEnvMatrixRow[];
} {
  const environments = extractConfigEnvironments(items);
  const rows: ConfigEnvMatrixRow[] = items.map((item) => {
    const valuesByEnv: Record<string, string | undefined> = {};
    const distinctValues = new Set<string>();
    for (const env of environments) {
      const explicit =
        item.values && Object.hasOwn(item.values, env)
          ? item.values[env]
          : undefined;
      const effective = explicit ?? item.default;
      valuesByEnv[env] = effective;
      distinctValues.add(effective ?? "__UNSET__");
    }
    return {
      key: item.key,
      kind: item.kind,
      required: item.required,
      secret: Boolean(item.secret),
      restartRequired: Boolean(item.restart_required),
      defaultValue: item.default,
      valuesByEnv,
      differsAcrossEnvs: environments.length >= 2 && distinctValues.size > 1,
    };
  });
  return { environments, rows };
}

/**
 * Generate a safe `.env` template from `config_definitions` items (masking secrets).
 */
export function generateDotEnvSnippet(
  items: readonly ConfigItem[],
  env?: string,
): string {
  const lines: string[] = [];
  if (env) {
    lines.push(`# Environment: ${env}`);
  }
  for (const item of items) {
    const desc = item.description?.replace(/\s+/g, " ").trim();
    if (desc) lines.push(`# ${desc}`);
    if (item.secret) {
      lines.push(`# 秘匿値: シークレット管理から設定してください`);
      lines.push(`${item.key}=<SECRET_REQUIRED>`);
      continue;
    }
    const envVal =
      env && item.values && Object.hasOwn(item.values, env)
        ? item.values[env]
        : undefined;
    const val = envVal ?? item.default ?? "";
    const formatted = /[\s#"'=]/.test(val) ? JSON.stringify(val) : val;
    lines.push(`${item.key}=${formatted}`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Decision Record: ADR Lifecycle Strip
// ---------------------------------------------------------------------------

export type AdrLifecycleStep = {
  id: "proposed" | "accepted" | "deprecated" | "superseded";
  label: string;
  state: "done" | "current" | "upcoming" | "terminal";
  meta?: string;
};

export function buildAdrLifecycleSteps(
  status: BlockOf<"decision_record">["status"],
  date?: string,
  supersededBy?: string,
): AdrLifecycleStep[] {
  if (status === "proposed") {
    return [
      { id: "proposed", label: "提案中", state: "current", meta: date },
      { id: "accepted", label: "採用", state: "upcoming" },
    ];
  }
  if (status === "accepted") {
    return [
      { id: "proposed", label: "提案中", state: "done" },
      { id: "accepted", label: "採用", state: "current", meta: date },
    ];
  }
  if (status === "deprecated") {
    return [
      { id: "proposed", label: "提案中", state: "done" },
      { id: "accepted", label: "採用", state: "done" },
      { id: "deprecated", label: "非推奨", state: "terminal", meta: date },
    ];
  }
  return [
    { id: "proposed", label: "提案中", state: "done" },
    { id: "accepted", label: "採用", state: "done" },
    {
      id: "superseded",
      label: "置換済み",
      state: "terminal",
      meta: supersededBy ? "後継 ADR あり" : date,
    },
  ];
}

// ---------------------------------------------------------------------------
// Compare: Weighted Scorecard Evaluator
// ---------------------------------------------------------------------------

export type CompareCriterionScore = {
  label: string;
  weight: number;
  left: number;
  right: number;
};

export function computeWeightedCompareScore(
  rows: readonly CompareCriterionScore[],
): {
  leftTotal: number;
  rightTotal: number;
  maxTotal: number;
  winner: "left" | "right" | "tie";
} {
  let leftTotal = 0;
  let rightTotal = 0;
  let maxTotal = 0;
  for (const row of rows) {
    const w = Math.max(1, Math.min(5, Math.round(row.weight)));
    const l = Math.max(0, Math.min(5, Math.round(row.left)));
    const r = Math.max(0, Math.min(5, Math.round(row.right)));
    leftTotal += w * l;
    rightTotal += w * r;
    maxTotal += w * 5;
  }
  const winner =
    leftTotal > rightTotal ? "left" : rightTotal > leftTotal ? "right" : "tie";
  return { leftTotal, rightTotal, maxTotal, winner };
}

// ---------------------------------------------------------------------------
// QA Verification Report (checklist & acceptance_criteria)
// ---------------------------------------------------------------------------

export type QaStatus = "untested" | "pass" | "fail" | "blocked";

export type QaReportEntry = {
  id: string;
  label: string;
  status: QaStatus;
  note?: string;
};

const qaStatusBadge: Record<QaStatus, string> = {
  pass: "✅ Pass",
  fail: "❌ Fail",
  blocked: "⏸ Blocked",
  untested: "⬜ 未確認",
};

function escapeMarkdownCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function formatQaMarkdownReport(
  title: string,
  entries: readonly QaReportEntry[],
): string {
  let pass = 0;
  let fail = 0;
  let blocked = 0;
  let untested = 0;
  for (const e of entries) {
    if (e.status === "pass") pass += 1;
    else if (e.status === "fail") fail += 1;
    else if (e.status === "blocked") blocked += 1;
    else untested += 1;
  }
  const lines = [
    `### QA 検証結果: ${title}`,
    "",
    `- Pass: ${pass} / Fail: ${fail} / Blocked: ${blocked} / 未確認: ${untested}（全 ${entries.length} 件）`,
    "",
    "| ID | 確認項目 | 状態 | メモ |",
    "| --- | --- | --- | --- |",
  ];
  for (const entry of entries) {
    lines.push(
      `| \`${escapeMarkdownCell(entry.id)}\` | ${escapeMarkdownCell(entry.label)} | ${qaStatusBadge[entry.status]} | ${escapeMarkdownCell(entry.note ?? "")} |`,
    );
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Report Layout: RFC-4180 CSV Preview Generator
// ---------------------------------------------------------------------------

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildReportCsvPreview(block: BlockOf<"report_layout">): {
  headers: string[];
  sampleRow: string[];
  sourceRow: string[];
  csvText: string;
} {
  const fields = block.sections.flatMap((s) => s.fields);
  const headers = fields.map((f) => f.title);
  const sampleRow = fields.map((f) => f.example ?? "");
  const sourceRow = fields.map((f) => f.source);
  const csvText = [
    headers.map(escapeCsvCell).join(","),
    sampleRow.map(escapeCsvCell).join(","),
  ].join("\n");
  return { headers, sampleRow, sourceRow, csvText };
}
