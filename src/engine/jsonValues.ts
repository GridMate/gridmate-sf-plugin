/** JSON values as GridMate stores them in text fields, and as export files hold them. */

/** A stored value as JSON, or the text itself when it isn't JSON. */
export function parseValue(raw: unknown): unknown {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return JSON.parse(String(raw));
  } catch {
    return String(raw);
  }
}

/** A value as GridMate stores it: text stays as is, anything else is written as JSON. */
export function serializeValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** JSON with sorted keys, so that two values differing only in key order or spacing compare equal. */
export function canonicalValue(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, sort((v as { [k: string]: unknown })[k])])
      );
    }
    return v;
  };
  const parsed = typeof value === 'string' ? parseValue(value) : value;
  return JSON.stringify(sort(parsed ?? null));
}
