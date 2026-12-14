/**
 * Deterministic, zero-dependency JSON Schema subset validator for verifying
 * structured payload examples and Layer 4 extension-block schemas.
 */

const MAX_SCHEMA_DEPTH = 32;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function jsonDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => jsonDeepEqual(item, b[idx]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (key) => Object.hasOwn(b, key) && jsonDeepEqual(a[key], b[key]),
    );
  }
  return false;
}

function matchesJsonSchemaType(value: unknown, expected: string): boolean {
  switch (expected) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return isPlainObject(value);
    default:
      return true;
  }
}

function validateNode(
  schema: unknown,
  value: unknown,
  path: string,
  depth: number,
  errors: string[],
): void {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (typeof schema === "boolean") {
    if (!schema) {
      errors.push(`${path}: スキーマが false のため値を許容しません。`);
    }
    return;
  }
  if (!isPlainObject(schema)) return;

  if (schema.nullable === true && value === null) {
    return;
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type)
      ? schema.type.filter((t): t is string => typeof t === "string")
      : typeof schema.type === "string"
        ? [schema.type]
        : [];
    if (
      allowed.length > 0 &&
      !allowed.some((expected) => matchesJsonSchemaType(value, expected))
    ) {
      errors.push(
        `${path}: 型が不一致です（期待: ${allowed.join(" | ")}）。`,
      );
      return;
    }
  }

  if (Object.hasOwn(schema, "const")) {
    if (!jsonDeepEqual(value, schema.const)) {
      errors.push(
        `${path}: 値が固定値 ${JSON.stringify(schema.const)} と一致しません。`,
      );
    }
  }

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.some((candidate) => jsonDeepEqual(value, candidate))) {
      errors.push(
        `${path}: 値が許可された列挙値（${schema.enum.map((v) => JSON.stringify(v)).join(", ")}）に含まれていません。`,
      );
    }
  }

  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) {
      errors.push(`${path}: 文字列長が最小値 ${schema.minLength} 未満です。`);
    }
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
      errors.push(`${path}: 文字列長が最大値 ${schema.maxLength} を超えています。`);
    }
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    if (typeof schema.minimum === "number") {
      if (schema.exclusiveMinimum === true) {
        if (value <= schema.minimum) {
          errors.push(`${path}: 値が ${schema.minimum} 以下です（超過必須）。`);
        }
      } else if (value < schema.minimum) {
        errors.push(`${path}: 値が最小値 ${schema.minimum} 未満です。`);
      }
    }
    if (
      typeof schema.exclusiveMinimum === "number" &&
      value <= schema.exclusiveMinimum
    ) {
      errors.push(`${path}: 値が ${schema.exclusiveMinimum} 以下です（超過必須）。`);
    }
    if (typeof schema.maximum === "number") {
      if (schema.exclusiveMaximum === true) {
        if (value >= schema.maximum) {
          errors.push(`${path}: 値が ${schema.maximum} 以上です（未満必須）。`);
        }
      } else if (value > schema.maximum) {
        errors.push(`${path}: 値が最大値 ${schema.maximum} を超えています。`);
      }
    }
    if (
      typeof schema.exclusiveMaximum === "number" &&
      value >= schema.exclusiveMaximum
    ) {
      errors.push(`${path}: 値が ${schema.exclusiveMaximum} 以上です（未満必須）。`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${path}: 配列要素数が最小値 ${schema.minItems} 未満です。`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      errors.push(`${path}: 配列要素数が最大値 ${schema.maxItems} を超えています。`);
    }
    if (schema.uniqueItems === true) {
      let duplicate = false;
      for (let i = 0; i < value.length && !duplicate; i += 1) {
        for (let j = i + 1; j < value.length; j += 1) {
          if (jsonDeepEqual(value[i], value[j])) {
            duplicate = true;
            break;
          }
        }
      }
      if (duplicate) {
        errors.push(`${path}: 配列要素に重複があります（uniqueItems）。`);
      }
    }
    if (schema.items !== undefined && !Array.isArray(schema.items)) {
      for (let i = 0; i < value.length; i += 1) {
        validateNode(schema.items, value[i], `${path}[${i}]`, depth + 1, errors);
      }
    }
  }

  if (isPlainObject(value)) {
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (typeof req === "string" && !Object.hasOwn(value, req)) {
          errors.push(`${path}.${req}: 必須プロパティが欠落しています。`);
        }
      }
    }
    const props = isPlainObject(schema.properties) ? schema.properties : undefined;
    for (const [key, propVal] of Object.entries(value)) {
      if (props && Object.hasOwn(props, key)) {
        validateNode(props[key], propVal, `${path}.${key}`, depth + 1, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key}: 未定義プロパティは許可されていません。`);
      } else if (isPlainObject(schema.additionalProperties)) {
        validateNode(
          schema.additionalProperties,
          propVal,
          `${path}.${key}`,
          depth + 1,
          errors,
        );
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      validateNode(sub, value, path, depth + 1, errors);
    }
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const matched = schema.anyOf.some((sub) => {
      const subErrors: string[] = [];
      validateNode(sub, value, path, depth + 1, subErrors);
      return subErrors.length === 0;
    });
    if (!matched) {
      errors.push(`${path}: anyOf のどの候補スキーマにも一致しません。`);
    }
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    let matches = 0;
    for (const sub of schema.oneOf) {
      const subErrors: string[] = [];
      validateNode(sub, value, path, depth + 1, subErrors);
      if (subErrors.length === 0) matches += 1;
    }
    if (matches !== 1) {
      errors.push(
        `${path}: oneOf の候補スキーマに 1 件だけ一致する必要があります（一致: ${matches} 件）。`,
      );
    }
  }
  if (schema.not !== undefined) {
    const subErrors: string[] = [];
    validateNode(schema.not, value, path, depth + 1, subErrors);
    if (subErrors.length === 0) {
      errors.push(`${path}: not スキーマに一致してはなりません。`);
    }
  }
}

/**
 * Validates a JSON example value against a JSON Schema (subset) and returns
 * deterministic validation error strings (empty array when valid).
 */
export function validateJsonSchemaExample(
  schema: unknown,
  value: unknown,
  rootPath = "$",
): string[] {
  const errors: string[] = [];
  validateNode(schema, value, rootPath, 0, errors);
  return errors;
}
