/**
 * JSON read with every number kept as the source wrote it (CV2a, website #837; the precision ruling 7495646815).
 *
 * WHY NOT `JSON.parse`. A source writes a cell as a JSON number, and `JSON.parse` reads it as a double: the text
 * `9007199254740993` becomes 9007199254740992, `0.10000000000000001` becomes 0.1, and `2.50` becomes 2.5. The cited
 * value is recorded from the digits the source wrote (`value.ts`), so the reader that finds a cell keeps them:
 * `parseRaw` returns a tree in which each number is a `RawNumber` holding its text, and `stringifyRaw` writes such a
 * tree back with those digits, so the row numbers this site adds for the model (`step.ts`) change no digit of a cell.
 *
 * Strings, booleans and null are read as `JSON.parse` reads them. An object's members are own properties in the order
 * `JSON.parse` gives (a `__proto__` member included, as data). Text that is not JSON throws a `SyntaxError`.
 */

/** A JSON number, as its text. */
export class RawNumber {
  readonly raw: string;
  constructor(raw: string) {
    this.raw = raw;
  }
}

export type RawJson = null | boolean | string | RawNumber | RawJson[] | { [key: string]: RawJson };

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
const SPACE = /[ \t\n\r]*/y;

/** Parse `text` as JSON, numbers kept as `RawNumber`. Throws `SyntaxError` on text that is not JSON. */
export function parseRaw(text: string): RawJson {
  let at = 0;
  const fail = (): never => {
    throw new SyntaxError(`not JSON at offset ${at}`);
  };
  const space = () => {
    SPACE.lastIndex = at;
    SPACE.exec(text);
    at = SPACE.lastIndex;
  };
  const value = (): RawJson => {
    space();
    const c = text[at];
    if (c === '{') {
      at += 1;
      const object: { [key: string]: RawJson } = {};
      space();
      if (text[at] === '}') {
        at += 1;
        return object;
      }
      for (;;) {
        space();
        if (text[at] !== '"') fail();
        const key = string();
        space();
        if (text[at] !== ':') fail();
        at += 1;
        Object.defineProperty(object, key, { value: value(), enumerable: true, writable: true, configurable: true });
        space();
        if (text[at] === ',') {
          at += 1;
          continue;
        }
        if (text[at] === '}') {
          at += 1;
          return object;
        }
        fail();
      }
    }
    if (c === '[') {
      at += 1;
      const array: RawJson[] = [];
      space();
      if (text[at] === ']') {
        at += 1;
        return array;
      }
      for (;;) {
        array.push(value());
        space();
        if (text[at] === ',') {
          at += 1;
          continue;
        }
        if (text[at] === ']') {
          at += 1;
          return array;
        }
        fail();
      }
    }
    if (c === '"') return string();
    if (text.startsWith('true', at)) {
      at += 4;
      return true;
    }
    if (text.startsWith('false', at)) {
      at += 5;
      return false;
    }
    if (text.startsWith('null', at)) {
      at += 4;
      return null;
    }
    NUMBER.lastIndex = at;
    const number = NUMBER.exec(text);
    if (!number) return fail();
    at = NUMBER.lastIndex;
    return new RawNumber(number[0]);
  };
  const string = (): string => {
    STRING.lastIndex = at;
    const token = STRING.exec(text);
    if (!token) return fail();
    at = STRING.lastIndex;
    return JSON.parse(token[0]) as string;
  };
  const result = value();
  space();
  if (at !== text.length) fail();
  return result;
}

/** Write a tree back as compact JSON, each `RawNumber` as its own text. */
export function stringifyRaw(value: RawJson): string {
  if (value instanceof RawNumber) return value.raw;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stringifyRaw).join(',')}]`;
  return `{${Object.keys(value).map((key) => `${JSON.stringify(key)}:${stringifyRaw(value[key])}`).join(',')}}`;
}

/** Whether a tree node is an object of members (not an array, a number or null). */
export function isRawObject(value: RawJson | undefined): value is { [key: string]: RawJson } {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value) && !(value instanceof RawNumber);
}

/** The rows of a result, read as `rowsOfResult` reads them (a bare array of objects, or an object whose `data` is
 *  one), numbers kept; `undefined` when it is not rows. With the envelope, so a caller can write it back. CV-S S0a
 *  (scratch): `rowsKey` names the envelope's member holding the rows (`rowsKeyForTool`), `data` by default. */
export function rawRowsOf(text: string, rowsKey = 'data'): { rows: { [key: string]: RawJson }[]; envelope?: { [key: string]: RawJson } } | undefined {
  let parsed: RawJson;
  try {
    parsed = parseRaw(text);
  } catch {
    return undefined;
  }
  if (Array.isArray(parsed)) return parsed.every(isRawObject) ? { rows: parsed as { [key: string]: RawJson }[] } : undefined;
  if (isRawObject(parsed) && Object.hasOwn(parsed, rowsKey) && Array.isArray(parsed[rowsKey])) {
    const data = parsed[rowsKey] as RawJson[];
    return data.every(isRawObject) ? { rows: data as { [key: string]: RawJson }[], envelope: parsed } : undefined;
  }
  return undefined;
}
