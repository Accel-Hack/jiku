import { apiParameterKey, foreignKeySignature } from "../contracts";
import { type Block, specBlockIssues } from "../document";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}

function isJsonNull(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === "number" && !Number.isFinite(value))
  );
}

function equalJsonElement(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || isJsonNull(a)) {
    return b === undefined || isJsonNull(b);
  }
  if (b === undefined || isJsonNull(b)) return false;
  return equalValue(a, b);
}

export function equalValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (isJsonNull(a)) return isJsonNull(b);
  if (isJsonNull(b)) return false;
  if (typeof a !== "object" || typeof b !== "object") return false;
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;
  if (aIsArray) {
    const arrA = a as readonly unknown[];
    const arrB = b as readonly unknown[];
    if (arrA.length !== arrB.length) return false;
    for (let i = 0; i < arrA.length; i++) {
      if (!equalJsonElement(arrA[i], arrB[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  let definedA = 0;
  for (const key in objA) {
    if (!Object.hasOwn(objA, key)) continue;
    const valA = objA[key];
    if (valA === undefined) continue;
    definedA += 1;
    if (!Object.hasOwn(objB, key)) return false;
    const valB = objB[key];
    if (valB === undefined || !equalValue(valA, valB)) return false;
  }
  let definedB = 0;
  for (const key in objB) {
    if (!Object.hasOwn(objB, key)) continue;
    if (objB[key] !== undefined) definedB += 1;
  }
  return definedA === definedB;
}

export function diverged(
  base: unknown,
  proposal: unknown,
  current: unknown,
): boolean {
  return (
    !equalValue(base, proposal) &&
    !equalValue(base, current) &&
    !equalValue(current, proposal)
  );
}

// Compare positions relative to entries inserted with the same key on both sides.
// A reorder within the same group of existing entries does not move an insertion.
function insertionAnchors(
  order: string[],
  original: ReadonlyMap<string, unknown>,
) {
  const anchors = new Map<string, string | null>();
  let precedingAddition: string | null = null;
  for (const key of order) {
    anchors.set(key, precedingAddition);
    if (!original.has(key)) precedingAddition = key;
  }
  return anchors;
}

// Both the merge and its conflict report compare the same surviving keys.
export function resolveThreeWayOrder(
  original: ReadonlyMap<string, unknown>,
  proposed: ReadonlyMap<string, unknown>,
  live: ReadonlyMap<string, unknown>,
) {
  const draftOrder = [...proposed.keys()];
  const liveOrder = [...live.keys()];
  const sharedDraft = draftOrder.filter((key) => live.has(key));
  const sharedLive = liveOrder.filter((key) => proposed.has(key));
  const sharedBase = [...original.keys()].filter(
    (key) => proposed.has(key) && live.has(key),
  );
  const draftExisting = sharedDraft.filter((key) => original.has(key));
  const reordered = !equalValue(sharedBase, draftExisting);
  let conflict = false;
  if (!equalValue(sharedDraft, sharedLive)) {
    const liveExisting = sharedLive.filter((key) => original.has(key));
    conflict =
      reordered &&
      !equalValue(sharedBase, liveExisting) &&
      !equalValue(draftExisting, liveExisting);
    if (!conflict && sharedDraft.length > draftExisting.length) {
      const draftAnchors = insertionAnchors(sharedDraft, original);
      const liveAnchors = insertionAnchors(sharedLive, original);
      conflict = sharedDraft.some(
        (key) => draftAnchors.get(key) !== liveAnchors.get(key),
      );
    }
  }
  return {
    primary: reordered ? draftOrder : liveOrder,
    secondary: reordered ? liveOrder : draftOrder,
    conflict,
  };
}

export function mergeOrderedKeys(
  order: { primary: string[]; secondary: string[] },
  surviving: ReadonlyMap<string, unknown>,
): string[] {
  const primaryKeys = order.primary.filter((k) => surviving.has(k));
  const primaryIndex = new Map<string, number>();
  for (let i = 0; i < primaryKeys.length; i++) {
    primaryIndex.set(primaryKeys[i]!, i);
  }
  // Place secondary-only additions beside their preceding surviving neighbour in O(N).
  const insertedAtSlot = new Map<number, string[]>();
  const addedSecondary = new Set<string>();
  let slot = 0;
  for (const key of order.secondary) {
    if (!surviving.has(key)) continue;
    const existing = primaryIndex.get(key);
    if (existing !== undefined) {
      slot = existing + 1;
    } else if (!addedSecondary.has(key)) {
      addedSecondary.add(key);
      let bucket = insertedAtSlot.get(slot);
      if (!bucket) {
        bucket = [];
        insertedAtSlot.set(slot, bucket);
      }
      bucket.push(key);
    }
  }
  if (insertedAtSlot.size === 0) return primaryKeys;
  const result: string[] = [];
  const leading = insertedAtSlot.get(0);
  if (leading) result.push(...leading);
  for (let i = 0; i < primaryKeys.length; i++) {
    result.push(primaryKeys[i]!);
    const trailing = insertedAtSlot.get(i + 1);
    if (trailing) result.push(...trailing);
  }
  return result;
}

type FieldMergeResult = {
  value: unknown;
  conflicts: string[];
};

type FieldStrategy =
  | {
      kind: "keyed-array";
      keyOf: (item: Record<string, unknown>) => string | null;
      fallbackKeyOf?: (item: Record<string, unknown>) => string | null;
      optional?: boolean;
      itemFields?: Record<string, FieldStrategy>;
      displayKey?: (key: string, item: Record<string, unknown>) => string;
    }
  | {
      kind: "record";
      optional?: boolean;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringField(field: string) {
  return (item: Record<string, unknown>): string | null => {
    const val = item[field];
    return typeof val === "string" && val.length > 0 ? val : null;
  };
}

function tryBuildKeyMap(
  items: readonly unknown[],
  keyOf: (item: Record<string, unknown>) => string | null,
): Map<string, Record<string, unknown>> | null {
  const map = new Map<string, Record<string, unknown>>();
  for (const item of items) {
    if (!isRecord(item)) return null;
    const key = keyOf(item);
    if (key === null || map.has(key)) return null;
    map.set(key, item);
  }
  return map;
}

function buildKeyedMaps(
  baseArr: readonly unknown[],
  propArr: readonly unknown[],
  currArr: readonly unknown[],
  strategy: Extract<FieldStrategy, { kind: "keyed-array" }>,
): {
  original: Map<string, Record<string, unknown>>;
  proposed: Map<string, Record<string, unknown>>;
  live: Map<string, Record<string, unknown>>;
} | null {
  const tryWith = (keyOf: (item: Record<string, unknown>) => string | null) => {
    const original = tryBuildKeyMap(baseArr, keyOf);
    const proposed = tryBuildKeyMap(propArr, keyOf);
    const live = tryBuildKeyMap(currArr, keyOf);
    return original && proposed && live ? { original, proposed, live } : null;
  };
  return (
    tryWith(strategy.keyOf) ??
    (strategy.fallbackKeyOf ? tryWith(strategy.fallbackKeyOf) : null)
  );
}

function mergeKeyedArrayField(
  path: string,
  baseVal: unknown,
  propVal: unknown,
  currVal: unknown,
  strategy: Extract<FieldStrategy, { kind: "keyed-array" }>,
): FieldMergeResult {
  if (equalValue(propVal, currVal)) return { value: currVal, conflicts: [] };
  if (equalValue(baseVal, currVal)) return { value: propVal, conflicts: [] };
  if (equalValue(baseVal, propVal)) return { value: currVal, conflicts: [] };

  const baseArr = Array.isArray(baseVal)
    ? baseVal
    : baseVal === undefined
      ? []
      : null;
  const propArr = Array.isArray(propVal)
    ? propVal
    : propVal === undefined
      ? []
      : null;
  const currArr = Array.isArray(currVal)
    ? currVal
    : currVal === undefined
      ? []
      : null;
  if (!baseArr || !propArr || !currArr) {
    return { value: propVal, conflicts: [path] };
  }

  const maps = buildKeyedMaps(baseArr, propArr, currArr, strategy);
  if (!maps) {
    return { value: propVal, conflicts: [path] };
  }

  const { original, proposed, live } = maps;
  const order = resolveThreeWayOrder(original, proposed, live);
  const conflicts: string[] = [];
  if (order.conflict) conflicts.push(`${path}.order`);

  const mergedByKey = new Map<string, Record<string, unknown>>(live);
  const allKeys = new Set([
    ...original.keys(),
    ...proposed.keys(),
    ...live.keys(),
  ]);

  for (const key of allKeys) {
    const origItem = original.get(key);
    const propItem = proposed.get(key);
    const liveItem = live.get(key);
    const label = strategy.displayKey
      ? strategy.displayKey(key, propItem ?? liveItem ?? origItem ?? {})
      : key;
    const itemPath = `${path}.${label}`;

    if (origItem !== undefined && propItem === undefined) {
      // Removed by proposal.
      if (liveItem !== undefined && !equalValue(origItem, liveItem)) {
        conflicts.push(itemPath);
      }
      mergedByKey.delete(key);
      continue;
    }

    if (propItem === undefined) {
      // Not in base or proposal; keep liveItem untouched.
      continue;
    }

    if (origItem !== undefined && liveItem === undefined) {
      // Removed by current.
      if (!equalValue(origItem, propItem)) {
        conflicts.push(itemPath);
        mergedByKey.set(key, propItem);
      }
      continue;
    }

    if (origItem === undefined && liveItem === undefined) {
      // Added by proposal only.
      mergedByKey.set(key, propItem);
      continue;
    }

    if (origItem === undefined && liveItem !== undefined) {
      // Added on both sides with the same key.
      if (!equalValue(propItem, liveItem)) {
        conflicts.push(itemPath);
        mergedByKey.set(key, propItem);
      }
      continue;
    }

    // Present in all three sides.
    if (equalValue(propItem, liveItem)) {
      mergedByKey.set(key, liveItem as Record<string, unknown>);
    } else if (equalValue(origItem, propItem)) {
      mergedByKey.set(key, liveItem as Record<string, unknown>);
    } else if (equalValue(origItem, liveItem)) {
      mergedByKey.set(key, propItem);
    } else {
      const nested = mergeStructuredObject(
        itemPath,
        origItem as Record<string, unknown>,
        propItem,
        liveItem as Record<string, unknown>,
        strategy.itemFields ?? {},
      );
      mergedByKey.set(key, nested.value);
      conflicts.push(...nested.conflicts);
    }
  }

  const orderedKeys = mergeOrderedKeys(order, mergedByKey);
  const resultArray = orderedKeys.flatMap((k) => {
    const item = mergedByKey.get(k);
    return item ? [item] : [];
  });

  if (
    resultArray.length === 0 &&
    strategy.optional &&
    !(Array.isArray(propVal) && propVal.length === 0) &&
    !(Array.isArray(currVal) && currVal.length === 0)
  ) {
    return { value: undefined, conflicts };
  }
  return { value: resultArray, conflicts };
}

function setOwnProperty(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function mergeRecordField(
  path: string,
  baseVal: unknown,
  propVal: unknown,
  currVal: unknown,
  strategy: Extract<FieldStrategy, { kind: "record" }>,
): FieldMergeResult {
  if (equalValue(propVal, currVal)) return { value: currVal, conflicts: [] };
  if (equalValue(baseVal, currVal)) return { value: propVal, conflicts: [] };
  if (equalValue(baseVal, propVal)) return { value: currVal, conflicts: [] };

  const baseRec = isRecord(baseVal)
    ? baseVal
    : baseVal === undefined
      ? {}
      : null;
  const propRec = isRecord(propVal)
    ? propVal
    : propVal === undefined
      ? {}
      : null;
  const currRec = isRecord(currVal)
    ? currVal
    : currVal === undefined
      ? {}
      : null;
  if (!baseRec || !propRec || !currRec) {
    return { value: propVal, conflicts: [path] };
  }

  const merged: Record<string, unknown> = {};
  const conflicts: string[] = [];
  const allKeys = new Set([
    ...Object.keys(currRec),
    ...Object.keys(propRec),
    ...Object.keys(baseRec),
  ]);

  for (const key of allKeys) {
    const hasBase = Object.hasOwn(baseRec, key);
    const hasProp = Object.hasOwn(propRec, key);
    const hasCurr = Object.hasOwn(currRec, key);
    const bVal = hasBase ? baseRec[key] : undefined;
    const pVal = hasProp ? propRec[key] : undefined;
    const cVal = hasCurr ? currRec[key] : undefined;

    if (equalValue(pVal, cVal)) {
      if (hasCurr) setOwnProperty(merged, key, cVal);
    } else if (equalValue(bVal, cVal)) {
      if (hasProp) setOwnProperty(merged, key, pVal);
    } else if (equalValue(bVal, pVal)) {
      if (hasCurr) setOwnProperty(merged, key, cVal);
    } else if (isRecord(bVal) && isRecord(pVal) && isRecord(cVal)) {
      const nested = mergeStructuredObject(
        `${path}.${key}`,
        bVal,
        pVal,
        cVal,
        {},
      );
      setOwnProperty(merged, key, nested.value);
      conflicts.push(...nested.conflicts);
    } else {
      conflicts.push(`${path}.${key}`);
      if (hasProp) setOwnProperty(merged, key, pVal);
    }
  }

  if (Object.keys(merged).length === 0 && strategy.optional) {
    return { value: undefined, conflicts };
  }
  return { value: merged, conflicts };
}

function mergeStructuredObject(
  prefix: string,
  baseObj: Record<string, unknown>,
  propObj: Record<string, unknown>,
  currObj: Record<string, unknown>,
  fieldStrategies: Record<string, FieldStrategy>,
): { value: Record<string, unknown>; conflicts: string[] } {
  const result: Record<string, unknown> = {};
  const conflicts: string[] = [];
  const keys = new Set([
    ...Object.keys(propObj),
    ...Object.keys(currObj),
    ...Object.keys(baseObj),
  ]);

  for (const key of keys) {
    const bVal = Object.hasOwn(baseObj, key) ? baseObj[key] : undefined;
    const pVal = Object.hasOwn(propObj, key) ? propObj[key] : undefined;
    const cVal = Object.hasOwn(currObj, key) ? currObj[key] : undefined;
    const path = prefix ? `${prefix}.${key}` : key;
    const strategy = Object.hasOwn(fieldStrategies, key)
      ? fieldStrategies[key]
      : undefined;

    if (strategy?.kind === "keyed-array") {
      const merged = mergeKeyedArrayField(path, bVal, pVal, cVal, strategy);
      if (merged.value !== undefined) setOwnProperty(result, key, merged.value);
      conflicts.push(...merged.conflicts);
    } else if (strategy?.kind === "record") {
      const merged = mergeRecordField(path, bVal, pVal, cVal, strategy);
      if (merged.value !== undefined) setOwnProperty(result, key, merged.value);
      conflicts.push(...merged.conflicts);
    } else if (equalValue(pVal, cVal)) {
      if (cVal !== undefined) setOwnProperty(result, key, cVal);
    } else if (equalValue(bVal, cVal)) {
      if (pVal !== undefined) setOwnProperty(result, key, pVal);
    } else if (equalValue(bVal, pVal)) {
      if (cVal !== undefined) setOwnProperty(result, key, cVal);
    } else {
      conflicts.push(path);
      if (pVal !== undefined) setOwnProperty(result, key, pVal);
    }
  }

  return { value: result, conflicts };
}

const byId = stringField("id");
const byName = stringField("name");
const byTitle = stringField("title");
const byKey = stringField("key");

function fkKeyOf(item: Record<string, unknown>): string | null {
  if (
    !Array.isArray(item.columns) ||
    typeof item.table !== "string" ||
    !Array.isArray(item.references)
  ) {
    return null;
  }
  return foreignKeySignature({
    columns: item.columns as string[],
    table: item.table,
    references: item.references as string[],
  });
}

function fkDisplayKey(_key: string, item: Record<string, unknown>): string {
  const cols = Array.isArray(item.columns) ? item.columns.join(",") : "";
  const table = typeof item.table === "string" ? item.table : "";
  return `${cols}->${table}`;
}

function apiParamKeyOf(item: Record<string, unknown>): string | null {
  if (typeof item.in !== "string" || typeof item.name !== "string") return null;
  return apiParameterKey({ in: item.in, name: item.name });
}

function apiParamDisplayKey(
  _key: string,
  item: Record<string, unknown>,
): string {
  return `${String(item.in ?? "")}:${String(item.name ?? "")}`;
}

function blockFieldStrategies(
  block: Block,
): Record<string, FieldStrategy> | null {
  switch (block.type) {
    case "data_model":
      if (block.mode === "physical") {
        return {
          groups: { kind: "keyed-array", keyOf: byId, optional: true },
          tables: {
            kind: "keyed-array",
            keyOf: byName,
            itemFields: {
              columns: { kind: "keyed-array", keyOf: byName },
              indexes: { kind: "keyed-array", keyOf: byName, optional: true },
              foreign_keys: {
                kind: "keyed-array",
                keyOf: fkKeyOf,
                displayKey: fkDisplayKey,
                optional: true,
              },
            },
          },
        };
      }
      return {
        entities: { kind: "keyed-array", keyOf: byId },
      };
    case "screen_flow":
      return {
        groups: { kind: "keyed-array", keyOf: byId, optional: true },
        screens: { kind: "keyed-array", keyOf: byId },
        journeys: { kind: "keyed-array", keyOf: byId, optional: true },
      };
    case "api_operation":
      return {
        parameters: {
          kind: "keyed-array",
          keyOf: apiParamKeyOf,
          displayKey: apiParamDisplayKey,
          optional: true,
        },
        responses: { kind: "record" },
      };
    case "job_flow":
      return {
        groups: { kind: "keyed-array", keyOf: byId, optional: true },
        jobs: {
          kind: "keyed-array",
          keyOf: byId,
          itemFields: {
            steps: { kind: "keyed-array", keyOf: byId, optional: true },
          },
        },
        triggers: {
          kind: "keyed-array",
          keyOf: stringField("target"),
          optional: true,
        },
      };
    case "field_definitions":
      return {
        fields: { kind: "keyed-array", keyOf: byId, fallbackKeyOf: byName },
      };
    case "screen_layout":
      return {
        regions: {
          kind: "keyed-array",
          keyOf: byId,
          itemFields: {
            items: {
              kind: "keyed-array",
              keyOf: stringField("field"),
              optional: true,
            },
          },
        },
      };
    case "architecture":
      if (block.mode === "logical") {
        return {
          nodes: { kind: "keyed-array", keyOf: byId },
        };
      }
      return {
        environments: {
          kind: "keyed-array",
          keyOf: byTitle,
          itemFields: {
            nodes: { kind: "keyed-array", keyOf: byId },
          },
        },
      };
    case "requirements":
      return {
        items: { kind: "keyed-array", keyOf: byId },
      };
    case "runbook":
      return {
        steps: { kind: "keyed-array", keyOf: byId },
      };
    case "use_case":
      return {
        main_flow: { kind: "keyed-array", keyOf: byId },
        extensions: { kind: "keyed-array", keyOf: byId, optional: true },
      };
    case "crud_matrix":
      return {
        resources: { kind: "keyed-array", keyOf: byId },
        functions: {
          kind: "keyed-array",
          keyOf: byId,
          itemFields: {
            access: { kind: "keyed-array", keyOf: stringField("resource") },
          },
        },
      };
    case "permission_matrix":
      return {
        roles: { kind: "keyed-array", keyOf: byId },
      };
    case "config_definitions":
      return {
        items: { kind: "keyed-array", keyOf: byKey },
      };
    case "glossary_items":
      return {
        items: {
          kind: "keyed-array",
          keyOf: byId,
          fallbackKeyOf: stringField("term"),
        },
      };
    case "checklist":
      return {
        items: { kind: "keyed-array", keyOf: byId, fallbackKeyOf: byTitle },
      };
    case "state_transitions":
      if (block.mode === "single") {
        return {
          flags: { kind: "keyed-array", keyOf: byId, optional: true },
          states: { kind: "keyed-array", keyOf: byName, optional: true },
          invariants: { kind: "keyed-array", keyOf: byId, optional: true },
        };
      }
      return {
        flags: { kind: "keyed-array", keyOf: byId, optional: true },
        axes: {
          kind: "keyed-array",
          keyOf: byId,
          itemFields: {
            states: { kind: "keyed-array", keyOf: byName, optional: true },
          },
        },
        invariants: { kind: "keyed-array", keyOf: byId, optional: true },
      };
    case "swimlane":
      return {
        steps: { kind: "keyed-array", keyOf: byId },
      };
    case "data_flow":
      if (block.mode === "pipeline") {
        return {
          stages: { kind: "keyed-array", keyOf: byId },
        };
      }
      return null;
    case "record_layout":
      return {
        fields: { kind: "keyed-array", keyOf: byName },
      };
    case "code_tabs":
      return {
        tabs: { kind: "keyed-array", keyOf: byTitle },
      };
    case "decision_table":
      return {
        condition_domains: { kind: "record", optional: true },
        rules: {
          kind: "keyed-array",
          keyOf: (item) =>
            Array.isArray(item.values) ? canonicalJson(item.values) : null,
          displayKey: (_key, item) =>
            Array.isArray(item.values)
              ? item.values
                  .map((v) => (Array.isArray(v) ? `[${v.join(",")}]` : String(v)))
                  .join("|")
              : _key,
        },
      };
    case "acceptance_criteria":
      return {
        scenarios: {
          kind: "keyed-array",
          keyOf: byTitle,
          itemFields: {
            cases: { kind: "keyed-array", keyOf: byId, optional: true },
          },
        },
      };
    case "diagram":
      return {
        nodes: { kind: "record", optional: true },
        edges: { kind: "record", optional: true },
      };
    default:
      return null;
  }
}

function sameBlockVariant(a: Block, b: Block): boolean {
  if (a.type !== b.type) return false;
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  return aRec.mode === bRec.mode && aRec.format === bRec.format;
}

export type BlockElementMergeResult = {
  merged: Block;
  /** True when the block still has a conflict (field/item conflict or post-merge schema violation). */
  hasConflict: boolean;
  /** Pinpointed conflicting sub-paths within the block, when available. */
  detail?: string[];
};

/**
 * Attempts element-level 3-way merge for structured blocks whose sub-collections
 * have unique keys. Returns null when the block type/variant is not eligible and
 * should fall back to whole-block conflict handling.
 */
export function tryMergeStructuredBlock(
  original: Block,
  proposed: Block,
  live: Block,
): BlockElementMergeResult | null {
  if (
    !sameBlockVariant(original, proposed) ||
    !sameBlockVariant(original, live)
  ) {
    return null;
  }
  const strategies = blockFieldStrategies(original);
  if (!strategies) return null;

  const { value, conflicts } = mergeStructuredObject(
    "",
    original as Record<string, unknown>,
    proposed as Record<string, unknown>,
    live as Record<string, unknown>,
    strategies,
  );
  const merged = value as Block;
  // Guard against cross-element or partial-merge invariant violations (e.g., deleted node still
  // referenced by an edge, overlapping fixed-width fields, or an index gaining both columns and
  // expression). Never leak a schema-invalid block into page.result; fall back to proposed so
  // use_result, UI schema diagnostics, and hasOutsideConflictEdits remain sound.
  const invalidMerged = specBlockIssues(merged).length > 0;
  if (conflicts.length > 0) {
    return {
      merged: invalidMerged ? proposed : merged,
      hasConflict: true,
      detail: conflicts,
    };
  }
  if (invalidMerged) {
    return { merged: proposed, hasConflict: true };
  }
  return { merged, hasConflict: false };
}
