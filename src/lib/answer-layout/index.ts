// The answer view's layouts (LAYOUT-WEB W4 P1, design §7.1, spec §8.14): the
// two built-ins, the renderer's part list, the one table that maps a layout's
// part names to the view's, and the rule that places every part.
//
// Pure, and safe for a client component to import: no React, no DOM, no
// `node:` module, no environment read. The reading of an instance's setting
// and the check through produce-core's builder live beside it, in
// `reading.ts`, which is server-only; this half is what `AnswerView.tsx`
// imports. The payload type is produce-core's (`LayoutPayload`), imported as a
// type only, so this module carries no copy of the builder.
//
// Relative, extension-carrying imports (the convention of src/lib since #345):
// the test runner has no path mapping.

import type { LayoutPayload } from '@typedstandards/produce-core';

export type { LayoutPayload };

// --- The two built-ins -------------------------------------------------------------

/** The disclosure both built-ins carry. */
const DISCLOSURE = {
  label: 'Learn more about how this analysis was produced',
  order: ['A', 'B', 'C', 'D', 'E', 'G', 'signers', 'verification'],
  openByDefault: false,
};

/** The renderer version that knows the three names below and draws the group, the folded steps and the fixed lines. */
export const REGROUPED_RENDERER = 'answer-view/3';

/** Whether a layout is drawn by the rules of `answer-view/3`. Any other version is drawn as `answer-view/2` draws it. */
export function isRegrouped(layout: Pick<LayoutPayload, 'rendererVersion'>): boolean {
  return layout.rendererVersion === REGROUPED_RENDERER;
}

/**
 * `answer-first` v3 (npstorey/civic-ai-tools#399): the answer first, then its map, then everything that says where it
 * came from (the sources, the cited values, where the question went, the status) in one run, then the steps, folded.
 * The version moved because a built-in may not share a held node's name and version with other fields (`checkNoTwins`),
 * and `rendererVersion` moved because the renderer's part vocabulary changed (spec §8.14.4): `map`, `cited-values` and
 * `where-it-went` are names in `answer-view/3`. The published nodes of v1 (`770ed52e…`, the §8.14.1 example payload) and
 * v2 (`c1ed3951…`) stay held, and are drawn as they were.
 */
export const ANSWER_FIRST: LayoutPayload = {
  name: 'answer-first',
  version: 3,
  appliesTo: ['default', 'datHere'],
  order: ['answer', 'map', 'sources', 'cited-values', 'where-it-went', 'status', 'steps', 'citation', 'attestations', 'disclosure', 'actions'],
  disclosure: DISCLOSURE,
  steps: { placement: 'below', openByDefault: false },
  rendererVersion: REGROUPED_RENDERER,
};

/**
 * `envelope-order` v3: the order the surfaces had before the answer moved first (design §2), with the same disclosure
 * as `answer-first` and the steps open. The envelope comes first, so the answer follows A to E as it did when it was
 * section F (§2.2); the steps sit above the answer, and the sources line under it (§2.1); the citation follows the
 * signers (§2.2); the actions close the view. v3 names the three new parts where v2 drew them.
 */
export const ENVELOPE_ORDER: LayoutPayload = {
  name: 'envelope-order',
  version: 3,
  appliesTo: ['default', 'datHere'],
  order: ['status', 'disclosure', 'steps', 'attestations', 'answer', 'cited-values', 'map', 'sources', 'where-it-went', 'citation', 'actions'],
  disclosure: DISCLOSURE,
  steps: { placement: 'below', openByDefault: true },
  rendererVersion: REGROUPED_RENDERER,
};

/** The built-ins, the default first. */
export const BUILT_IN_LAYOUTS: readonly LayoutPayload[] = [ANSWER_FIRST, ENVELOPE_ORDER];

/** The layouts an instance offers a reader, and the one it renders with when the reader has not chosen. */
export interface InstanceLayouts {
  default: LayoutPayload;
  /** Every layout the toggle offers, the default among them, in the order the toggle lists them. */
  offered: readonly LayoutPayload[];
}

/** An instance with no layout setting: `answer-first` by default, and both built-ins offered. */
export const BUILT_IN_INSTANCE_LAYOUTS: InstanceLayouts = { default: ANSWER_FIRST, offered: BUILT_IN_LAYOUTS };

// --- The renderer's part list, and the name map -----------------------------------
//
// The renderer holds the part names and each part's default place: the order
// of these tables is where each part renders at this phase's base (website
// main 641a82f). The layout vocabulary is the §8.14.1 example's names (spec
// §8.14.4: the renderer's vocabulary, identified by `rendererVersion`); the
// view keeps its own names, and each row maps one to the other. A row with no
// layout name is a part the surface adds that no layout can name; it renders
// at its default place on every layout.

/**
 * The page's parts, in their default places, for a layout of `answer-view/1` or `answer-view/2`. The map and the cited
 * values are inside the answer part there, and have no name.
 */
export const PAGE_PARTS = [
  { name: 'status', view: 'status-row' },
  { name: 'answer', view: 'answer' },
  { name: 'citation', view: 'citation' },
  { name: 'steps', view: 'steps' },
  // UX-2 P2: the reviews, a page part since answer-view/2 (a disclosure section before it).
  { name: 'attestations', view: 'attestations' },
  { name: 'sources', view: 'sources' },
  // R6 W4: "Where this question went". No layout names it; it renders after the sources line.
  { name: null, view: 'where-it-went' },
  { name: 'disclosure', view: 'disclosure' },
  { name: 'actions', view: 'actions' },
] as const;

/**
 * The page's parts for a layout of `answer-view/3`: the map, the cited values and "Where this question went" are parts a
 * layout can name. Unnamed, each is drawn after the part before it here: the map and the cited values after the answer.
 */
export const REGROUPED_PAGE_PARTS = [
  { name: 'status', view: 'status-row' },
  { name: 'answer', view: 'answer' },
  { name: 'map', view: 'map' },
  { name: 'cited-values', view: 'cited-values' },
  { name: 'citation', view: 'citation' },
  { name: 'steps', view: 'steps' },
  { name: 'attestations', view: 'attestations' },
  { name: 'sources', view: 'sources' },
  { name: 'where-it-went', view: 'where-it-went' },
  { name: 'disclosure', view: 'disclosure' },
  { name: 'actions', view: 'actions' },
] as const;

/** The view's name for a page part. */
export type PagePartView = (typeof REGROUPED_PAGE_PARTS)[number]['view'];

/** The view's page parts before `answer-view/3`, in their default places (`view-model.ts`'s `PART_ORDER`). */
export const PAGE_PART_VIEWS: readonly PagePartView[] = PAGE_PARTS.map((p) => p.view);

/**
 * The disclosure's sections, in their default places. F (the answer again) is
 * a name the §8.14.1 example does not use; Provenance Graph, Additional
 * Artifacts and Adversarial evaluations are the record's sections W1 placed
 * after the envelope, which the example does not name either. Unnamed, each
 * renders where it renders at the base. `surface-extras` is what a surface
 * adds inside the disclosure (the comparison's skill excerpts); no layout
 * names it.
 */
export const DISCLOSURE_SECTIONS = [
  { name: 'A', view: 'question' },
  { name: 'B', view: 'instructions' },
  { name: 'C', view: 'environment' },
  { name: 'D', view: 'trace' },
  { name: 'E', view: 'notebook' },
  { name: 'F', view: 'answer-again' },
  { name: 'G', view: 'summary' },
  { name: 'signers', view: 'signers' },
  { name: 'provenance-graph', view: 'provenance-graph' },
  { name: 'additional-artifacts', view: 'additional-artifacts' },
  { name: 'evaluations', view: 'evaluations' },
  { name: 'verification', view: 'verification' },
  { name: null, view: 'surface-extras' },
] as const;

/** The view's name for a disclosure section. */
export type DisclosureSectionView = (typeof DISCLOSURE_SECTIONS)[number]['view'];

/**
 * The record's own sections, which the record page hands the view by name:
 * four disclosure sections, and the reviews, a page part since UX-2 P2.
 */
export type RecordSectionView = 'provenance-graph' | 'additional-artifacts' | 'evaluations' | 'attestations' | 'verification';

// --- The placement rule ---------------------------------------------------------------

/** Where each part renders under a layout, and the names in it the renderer does not know. */
export interface Placement<V extends string> {
  order: V[];
  unknown: string[];
}

/**
 * Places every part of `table` under the names a layout gives (spec §8.14.4;
 * the W4 amendment's item 7):
 *   - a known name renders where the layout puts it, once (a repeated name
 *     keeps its first place);
 *   - a part the layout does not name renders at its default place: directly
 *     after the part that precedes it in `table`, or first when nothing does —
 *     so it is never dropped (layout rule 2);
 *   - a name the renderer does not know renders nothing, and is returned in
 *     `unknown` so the reading can say so.
 * Applied to the table's own names in the table's order, it returns the
 * table's order: the default places.
 */
export function placeParts<V extends string>(
  table: ReadonlyArray<{ readonly name: string | null; readonly view: V }>,
  named: readonly string[],
): Placement<V> {
  const byName = new Map<string, V>();
  for (const row of table) if (row.name !== null) byName.set(row.name, row.view);
  const order: V[] = [];
  const unknown: string[] = [];
  for (const name of named) {
    const view = byName.get(name);
    if (view === undefined) {
      if (!unknown.includes(name)) unknown.push(name);
    } else if (!order.includes(view)) {
      order.push(view);
    }
  }
  table.forEach((row, i) => {
    if (order.includes(row.view)) return;
    // Every row before this one is already placed, named or not.
    const after = i === 0 ? -1 : order.indexOf(table[i - 1].view);
    order.splice(after + 1, 0, row.view);
  });
  return { order, unknown };
}

/** The page's parts under `layout`, by the part names its renderer version knows. */
export function pageOrder(layout: LayoutPayload): Placement<PagePartView> {
  return placeParts<PagePartView>(isRegrouped(layout) ? REGROUPED_PAGE_PARTS : PAGE_PARTS, layout.order);
}

/** The parts that say where an answer came from: `sources`, `cited-values`, `where-it-went` and `status`. */
export const GROUP_PARTS: readonly PagePartView[] = ['sources', 'cited-values', 'where-it-went', 'status-row'];

/** Where the group's heading goes: the first of the four parts, when they stand together in `order`; null when they do not. */
export function groupStart(order: readonly PagePartView[]): PagePartView | null {
  const places = GROUP_PARTS.map((part) => order.indexOf(part));
  const first = Math.min(...places);
  return first >= 0 && Math.max(...places) === first + GROUP_PARTS.length - 1 ? order[first] : null;
}

/** The disclosure's sections under `layout`. */
export function disclosureOrder(layout: LayoutPayload): Placement<DisclosureSectionView> {
  return placeParts(DISCLOSURE_SECTIONS, layout.disclosure.order);
}

/** Every name in `layout` the renderer does not know: the page's, then the disclosure's. */
export function unknownPartNames(layout: LayoutPayload): string[] {
  return [...pageOrder(layout).unknown, ...disclosureOrder(layout).unknown];
}

// --- The reader's choice, and the page's line --------------------------------------------

/** A layout's identity: its name and its own version. */
export function layoutId(layout: Pick<LayoutPayload, 'name' | 'version'>): string {
  return `${layout.name}@${layout.version}`;
}

/**
 * The offered layout a stored choice names (UX-2 P2, Q3, ruled in relay 25):
 * the one with its exact `name@version`, else the one the instance offers now
 * under the same name, so a reader's choice survives a version bump; none when
 * the instance offers no layout of that name, or the value is not a
 * `name@version`.
 */
function offeredFor(raw: string, offered: readonly LayoutPayload[]): LayoutPayload | undefined {
  const exact = offered.find((l) => layoutId(l) === raw);
  if (exact !== undefined) return exact;
  const m = /^(.+)@(\d+)$/.exec(raw);
  if (m === null) return undefined;
  return offered.find((l) => l.name === m[1]);
}

/** A stored choice, read against what the instance offers: the offered layout's id it resolves to, or "no choice". */
export function parseStoredLayoutChoice(raw: string | null, offered: readonly LayoutPayload[]): string | null {
  if (raw === null) return null;
  const found = offeredFor(raw, offered);
  return found === undefined ? null : layoutId(found);
}

/** The layout a view renders with: the reader's choice when the instance offers it (by name, Q3), else the instance's default. */
export function selectLayout(layouts: InstanceLayouts, chosen: string | null): LayoutPayload {
  if (chosen !== null) {
    const found = offeredFor(chosen, layouts.offered);
    if (found !== undefined) return found;
  }
  return layouts.default;
}

/** The built-ins' names in a reader's words. */
const READER_NAMES = new Map([[layoutId(ANSWER_FIRST), 'Answer first'], [layoutId(ENVELOPE_ORDER), 'Record order']]);

const ownName = (layout: Pick<LayoutPayload, 'name' | 'version'>) => `${layout.name} v${layout.version}`;

/**
 * A layout as the foot's line names it: a built-in by its reader's name beside its name and version, any other layout
 * (an operator's, or an earlier version of a built-in) by its own name and version.
 */
export function layoutDisplayName(layout: Pick<LayoutPayload, 'name' | 'version'>): string {
  const readerName = READER_NAMES.get(layoutId(layout));
  return readerName === undefined ? ownName(layout) : `${readerName} (${ownName(layout)})`;
}

/** A layout as the foot's menu names it: a built-in by its reader's name alone, any other as the line does. */
export function layoutMenuName(layout: Pick<LayoutPayload, 'name' | 'version'>): string {
  return READER_NAMES.get(layoutId(layout)) ?? ownName(layout);
}

/** Rule 5: the line at the foot of the view that says which layout rendered it. */
export function layoutLine(layout: Pick<LayoutPayload, 'name' | 'version'>): string {
  return `Shown under layout ${layoutDisplayName(layout)}`;
}
