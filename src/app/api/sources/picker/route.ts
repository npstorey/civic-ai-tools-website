import { InventoryIntegrityError } from '@/lib/mcp/inventory';
import { pickerEntries } from '@/lib/mcp/picker-entries';

/**
 * GET /api/sources/picker: what the picker reads of the sources this site offers (S6 B1, npstorey/civic-ai-tools#346;
 * Q1 = A as R2 rules it).
 *
 * The seam's output over the loaded inventory: each entry's id, alias, name and description, the fields the reader's
 * search scores, and its place and base, the fields card 2 = B's words read; and the ids the search may return under
 * this site's portal lock (`src/lib/mcp/picker-entries.ts`). The browser searches them itself, so the reader's words
 * never leave the page. Read once when the question box mounts, before the picker opens. Nothing here calls a source
 * or any other host; it sets no cookie.
 *
 * When the inventory failed its check, the answer is 503 with the reader-facing words only (the typed error's), and
 * the picker lists the site's set-up sources as it does before any words.
 */
export async function GET(): Promise<Response> {
  let body: string;
  try {
    body = JSON.stringify(pickerEntries());
  } catch (error) {
    if (!(error instanceof InventoryIntegrityError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
