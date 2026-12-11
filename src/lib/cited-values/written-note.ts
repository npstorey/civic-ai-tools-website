/**
 * The note under section F on the record page (CV3b2, Sprint CV-1, website #837; W12 = B, C_W12 = B, F_W12_hash = B,
 * W16 = B). Pure and browser-safe.
 *
 * WHEN. Where the site changed the AI's text, the loop states the hash of the text as written on the trace's
 * `synthesis` span, `output.written_hash` (lowercase hex SHA-256; `run-tool-loop.ts`), and the text itself is in no byte
 * of the record. The note is drawn only from that attribute: no hash, no note, whatever the list holds.
 *   - The record's list holds cited values: S8.b.many or S8.b.one, by the list's count (the count line's count).
 *   - It holds none (the site took out a reference it could not resolve): S8.d.
 * Then S8.hash.b with the hash's first 12 hex digits. A value that is not a 64-digit hex hash is read as no hash.
 */
import { citedWord, type CitedWordSurface } from './words.ts';
import { attributeValue } from '../evidence/query-step.ts';

/** The trace's span name for the answer's generation, and the attribute the loop writes on it. */
export const SYNTHESIS_SPAN_NAME = 'synthesis';
export const WRITTEN_HASH_ATTRIBUTE = 'output.written_hash';

const HEX_SHA256 = /^[0-9a-f]{64}$/;

/**
 * `output.written_hash` on the trace's last `synthesis` span (the answer the record keeps is the last one generated), or
 * null when the trace states none or cannot be read.
 */
export function writtenHashOfTrace(trace: unknown): string | null {
  if (typeof trace !== 'object' || trace === null) return null;
  const resourceSpans = (trace as { resourceSpans?: unknown }).resourceSpans;
  if (!Array.isArray(resourceSpans)) return null;
  let last: { name?: unknown; attributes?: unknown } | null = null;
  for (const rs of resourceSpans) {
    const scopeSpans = (rs as { scopeSpans?: unknown } | null)?.scopeSpans;
    if (!Array.isArray(scopeSpans)) continue;
    for (const ss of scopeSpans) {
      const spans = (ss as { spans?: unknown } | null)?.spans;
      if (!Array.isArray(spans)) continue;
      for (const span of spans) {
        if ((span as { name?: unknown } | null)?.name === SYNTHESIS_SPAN_NAME) last = span as { name?: unknown; attributes?: unknown };
      }
    }
  }
  if (last === null) return null;
  const value = attributeValue(last, WRITTEN_HASH_ATTRIBUTE)?.stringValue;
  return typeof value === 'string' && HEX_SHA256.test(value) ? value : null;
}

/** The note: S8.b.* by `count`, or S8.d when `count` is 0, then S8.hash.b; in the surface's form (W16 = B). */
export function writtenNote(count: number, writtenHash: string, surface: CitedWordSurface): string {
  const sentence = count === 0
    ? citedWord('S8.d', {}, surface)
    : count === 1
      ? citedWord('S8.b.one', {}, surface)
      : citedWord('S8.b.many', { count }, surface);
  return `${sentence} ${citedWord('S8.hash.b', { hash12: writtenHash.slice(0, 12) })}`;
}
