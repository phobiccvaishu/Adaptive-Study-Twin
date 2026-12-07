/**
 * Robust JSON extraction from model output.
 *
 * Fixes the old bug where parsing broke if the model wrote anything after the
 * JSON: we scan for the first balanced object/array (respecting strings and
 * escapes) and parse only that.
 */

export function extractJSON(text) {
  if (typeof text !== 'string') throw new Error('Model output is not text');
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '');

  for (let start = 0; start < cleaned.length; start++) {
    const ch = cleaned[start];
    if (ch !== '{' && ch !== '[') continue;
    const end = findBalancedEnd(cleaned, start);
    if (end === -1) continue;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      // not valid JSON from this opening bracket; keep scanning
    }
  }
  throw new Error('No valid JSON found in model output');
}

function findBalancedEnd(s, start) {
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      const open = stack.pop();
      if ((c === '}' && open !== '{') || (c === ']' && open !== '[')) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/**
 * Minimal JSON-schema validator covering what the app's schemas use:
 * type (object/array/string/number/integer/boolean), properties, required,
 * items, enum, minItems/maxItems, minLength, minimum/maximum.
 * Returns a list of error strings (empty when valid).
 */
export function validateSchema(value, schema, path = '$') {
  const errors = [];
  if (!schema) return errors;
  const t = schema.type;
  const typeOk = {
    object: () => value !== null && typeof value === 'object' && !Array.isArray(value),
    array: () => Array.isArray(value),
    string: () => typeof value === 'string',
    number: () => typeof value === 'number' && Number.isFinite(value),
    integer: () => Number.isInteger(value),
    boolean: () => typeof value === 'boolean',
  };
  if (t && typeOk[t] && !typeOk[t]()) {
    errors.push(`${path}: expected ${t}`);
    return errors;
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: not one of ${schema.enum.join(', ')}`);
  if (t === 'string' && schema.minLength && value.trim().length < schema.minLength) errors.push(`${path}: too short`);
  if ((t === 'number' || t === 'integer')) {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  }
  if (t === 'object') {
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(`${path}.${key}: missing`);
    }
    for (const [key, sub] of Object.entries(schema.properties || {})) {
      if (key in value) errors.push(...validateSchema(value[key], sub, `${path}.${key}`));
    }
  }
  if (t === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: needs at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: at most ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => errors.push(...validateSchema(v, schema.items, `${path}[${i}]`)));
  }
  return errors;
}
