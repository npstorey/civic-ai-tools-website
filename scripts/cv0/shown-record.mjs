/**
 * The per-call record of what the AI was shown (schema `cv0-plan/3`, "The record"): for each source call of a row, in
 * both parts, the characters of the tool message the AI received for it and the number of rows that message showed.
 *
 * READ FROM WHAT WAS SENT, NEVER RECOMPUTED. The harness's recording fetch (`recordingFetch`, scripts/eval-models.mjs)
 * keeps the messages of each request a CV0 row sends, as sent; this module reads the last request's, which carries
 * every tool message the AI received. A tool message is matched to its call by the call number the loop writes on its
 * first line under a present step (`[call N]`), and otherwise by its order: the loop answers each call it runs, in
 * the order it runs them, before the next request. A call whose tool message no request carried is recorded with
 * `sent: false` and no counts: the AI never received it.
 *
 * ROWS SHOWN, read from the message:
 *   - the loop cut the result by rows (`[Truncated: showing N of M rows]`): N, `cut: 'rows'`;
 *   - the loop cut it by characters (`[Truncated: result was N characters]`): no whole row was shown, so `null`,
 *     `cut: 'characters'` (v3, re-issued);
 *   - otherwise the rows of the message's body, as the site reads rows (`rowsOfResult`), `cut: 'none'`; `null` for a
 *     body that is not rows (a failed call's error, a text result).
 * `characters` is the whole tool message's length, the call-number line included.
 */
import { rowsOfResult } from '../../src/lib/output-format/plain-map.ts';
import { isSourceCall } from './whole-results.mjs';

const CALL_LINE = /^\[call (\d+)\]\n/;
const ROWS_MARKER = /\n\[Truncated: showing (\d+) of (\d+) rows\]$/;
const CHARACTERS_MARKER = /\n\[Truncated: result was \d+ characters\]$/;

/** What one tool message showed: its characters, the rows it showed and how the loop cut it. */
export function shownOfMessage(content) {
  const text = typeof content === 'string' ? content : '';
  const body = text.replace(CALL_LINE, '');
  const byRows = body.match(ROWS_MARKER);
  if (byRows) return { characters: text.length, rowsShown: Number(byRows[1]), cut: 'rows' };
  if (CHARACTERS_MARKER.test(body)) return { characters: text.length, rowsShown: null, cut: 'characters' };
  const rows = rowsOfResult(body);
  return { characters: text.length, rowsShown: rows ? rows.length : null, cut: 'none' };
}

/**
 * The per-call record of one row: `{ call, name, sent, characters, rowsShown, cut }` for each source call, by
 * position. `sentMessages` is the last request's messages as sent (`null` when the row sent none).
 */
export function shownRecord(toolCalls, sentMessages) {
  const byPosition = new Map();
  let order = 0;
  for (const message of Array.isArray(sentMessages) ? sentMessages : []) {
    if (message?.role !== 'tool') continue;
    order += 1;
    const numbered = typeof message.content === 'string' ? message.content.match(CALL_LINE) : null;
    const position = numbered ? Number(numbered[1]) : order;
    if (position <= toolCalls.length && !byPosition.has(position)) byPosition.set(position, message.content);
  }
  const record = [];
  toolCalls.forEach((call, index) => {
    const position = index + 1;
    if (!isSourceCall(call)) return;
    if (!byPosition.has(position)) {
      record.push({ call: position, name: call.name, sent: false, characters: null, rowsShown: null, cut: null });
      return;
    }
    record.push({ call: position, name: call.name, sent: true, ...shownOfMessage(byPosition.get(position)) });
  });
  return record;
}
