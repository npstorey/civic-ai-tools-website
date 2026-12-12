/**
 * The map part's model (OF3b, Sprint OF-1, website #810; criteria 8 to 11): what the answer view shows beside a
 * map-format answer, built from a run's trace or from a record's bytes, and nothing else.
 *
 * TWO SOURCES, ONE SHAPE.
 *   - A run (`mapPartFromTrace`): the root span's `analysis.output_format` names a map format and its
 *     `analysis.output_format_result` states what was presented, checked by `record.ts`'s reader, the one the packager
 *     uses. The part carries the plot, the count line, the table and "Download map data" (the map data as the record
 *     will keep it), or W8's sentence.
 *   - A record (`mapPartFromRecord`): `extensions["org.civicaitools.output-format"]`. The part carries "Output format:
 *     {name}", then the same outcome as the run's (the plot, the count line and the table), built by the same
 *     `mapOutcomePart` from the record's own copy of the map (OF3-FX3; the owner's ruling, 7245134216), or W8's
 *     sentence. No download (K4 = A; the seat's fold 3 and 7245529951). A record with no such key has no part: absence
 *     is "not recorded", never "Auto".
 *
 * ONLY WHAT IS DRAWN. The part receives each point's id, coordinates and name, the counts' sentences and the dataset's
 * name; the record page passes no other byte of the extension to the client (the map's free-text fields are not read).
 * Every value is rendered as text by React, so markup in a row's name shows as text.
 *
 * THE DATASET. The call the presented rows came from is the last accepted `present_result` call's `result` (the record
 * states the last accepted call's outcome, `present-step.ts`), named as the map's own name was built; a call that named
 * none is "the data the AI chose" (OF3a's stand-in, kept here by the seat's 7175461805).
 *
 * Pure and client-safe: no React, no DOM, no `node:` module, nothing from the trace builder.
 */
import { OUTPUT_FORMAT_EXTENSION_KEY, isMapFormat, outputFormatLabel } from './registry.ts';
import { outputFormatOfTrace, outputFormatResultOfTrace } from './record.ts';
import { UNNAMED_DATA, type MapPresentation, type PlainMapSpec } from './plain-map.ts';
import { PRESENT_STEP_NAME } from './attribute-names.ts';
import { presentedDatasetName } from '../streaming.ts';
import {
  mapAltText,
  mapCaption,
  mapCountLine,
  mapLabelLine,
  mapRowLine,
  mapSourceStepLine,
  mapStepLine,
  MAP_STEP_REFUSED,
  MAP_STEP_REPLACED,
  noMapSentence,
  recordFormatLine,
} from './map-words.ts';

/** One point the plot and the table draw. */
export interface MapPoint {
  id: string;
  longitude: number;
  latitude: number;
  /** The row's label column's value, as text; absent when the row carried none. */
  name?: string;
}

/** What was presented, in the reader's words. */
export type MapOutcomePart =
  | {
      kind: 'drawn'; countLine: string; caption: string; alt: string; points: MapPoint[];
      /** Under the table (fold 6): what "Row" counts, and, when the call's label column is known, what "Label" holds. */
      rowLine: string;
      labelLine?: string;
      /** O1, under the count line: the step the mapped rows came from, when the calls name it (`presentedStep`). */
      sourceLine?: string;
    }
  | {
      kind: 'none'; sentence: string;
      /** O1, under the "No map" sentence, for an accepted choice only (no location column; no located rows). */
      sourceLine?: string;
    };

/** The map part. */
export interface MapPartModel {
  /** `run`: the plot, the table and the download; `record`: the format line, the plot and the table, no download (K4 = A). */
  surface: 'run' | 'record';
  /** The record: "Output format: {name}". */
  formatLine?: string;
  /** Absent on a record whose run recorded no outcome (the key holds `preset` alone). */
  outcome?: MapOutcomePart;
  /** The run: the map data as the record keeps it, for "Download map data". */
  download?: { fileName: string; json: string };
  /** W10's steps line: what the run's map is, the line of the step whose choice the record states. */
  stepLine?: string;
  /**
   * OF4 finding 1 (criterion 6): each map step's own line, one per present call in call order (`mapStepLines`): a
   * refused choice reads `MAP_STEP_REFUSED`, an accepted one a later accepted choice replaced reads `MAP_STEP_REPLACED`,
   * and the last accepted choice, or a call whose outcome was not recorded, reads `stepLine`. Absent when every map
   * step reads `stepLine`.
   */
  stepLines?: string[];
}

/** OF4 (website #810): what the map's button names to the site's route: a live run's kept map, or a record. */
export type MapSendTarget = { run: string } | { record: string };

/** A call as both a run and a record state it, for the dataset reading. */
interface CallLike {
  name?: string;
  operationType?: string;
  args?: Record<string, unknown>;
  presentOutcome?: string;
}

const isPresent = (call: CallLike): boolean => call.operationType === PRESENT_STEP_NAME || call.name === PRESENT_STEP_NAME;

const lastAccepted = (calls: readonly CallLike[]): CallLike | undefined =>
  [...calls].reverse().find((c) => isPresent(c) && c.presentOutcome === 'accepted');

/** The label column the presented rows were labelled by: the last accepted present call's `label` argument (fold 6). */
export function presentedLabelColumn(calls: readonly CallLike[]): string | undefined {
  const label = lastAccepted(calls)?.args?.label;
  return typeof label === 'string' && label.length > 0 ? label : undefined;
}

/** The dataset the presented rows came from: see the header. */
export function presentedDataset(calls: readonly CallLike[]): string {
  const accepted = lastAccepted(calls);
  const named = accepted ? presentedDatasetName(accepted.args ?? {}, calls.map((c) => ({ args: c.args ?? {} }))) : undefined;
  return named ?? UNNAMED_DATA;
}

/**
 * O1 (OF3-FX3): the step that holds the call the presented rows came from: the last accepted present call's `result`,
 * which counts every call from 1, the site's own steps included (OF3b reading 1). Both surfaces number their steps the
 * same way: the record page's "Step {n}" is the nth signed query (`buildRecordStepView`), and the run's card {n} after
 * "Show all steps" is the nth call (`ProgressLog.tsx`), and a record's queries are the run's calls in order
 * (`packager.ts`). Undefined when there is no accepted choice, or when its `result` names no data call in `calls`.
 *
 * Except where the run's steps are rounds (CV3b): a live answer with cited values heads each round "Step {r}" and
 * numbers a round's cards from 1 (`ProgressLog.tsx`), so the count is no step a reader finds there, and the line names
 * the call by its round instead (`mapPartFromTrace`'s `nameCall`, CV3c3).
 */
export function presentedStep(calls: readonly CallLike[]): number | undefined {
  const result = lastAccepted(calls)?.args?.result;
  if (typeof result !== 'number' || !Number.isInteger(result) || result < 1 || result > calls.length) return undefined;
  return isPresent(calls[result - 1]) ? undefined : result;
}

/** A point's name as text: the schema allows text, a number or a boolean. */
function nameText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/** A coordinate the map part draws: a finite number in [min, max]. */
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/**
 * The points of a map, read field by field: id, coordinates and name only. OF3-FX5 (requirement 3): a point is drawn
 * only from two finite numbers, longitude in [-180, 180] and latitude in [-90, 90], the builder's point condition
 * (`plain-map.ts`); any other feature is left out, so a record's map never throws here, on either surface.
 */
export function pointsOfMap(map: Pick<PlainMapSpec, 'features'>): MapPoint[] {
  const features: unknown = map?.features;
  if (!Array.isArray(features)) return [];
  const points: MapPoint[] = [];
  for (const f of features as Array<{ id?: unknown; geometry?: { coordinates?: unknown } | null; properties?: unknown } | null>) {
    const coordinates = f?.geometry?.coordinates;
    if (!Array.isArray(coordinates)) continue;
    const [longitude, latitude] = coordinates as unknown[];
    if (!inRange(longitude, -180, 180) || !inRange(latitude, -90, 90)) continue;
    const name = nameText((f!.properties as Record<string, unknown> | null | undefined)?.name);
    points.push({ id: String(f!.id), longitude, latitude, ...(name !== undefined ? { name } : {}) });
  }
  return points;
}

/**
 * The outcome in the reader's words (W7, W8, W9), from what was presented and the dataset's name; with `step`
 * (`presentedStep`, or that call's name where the steps are rounds: `mapPartFromTrace`'s `nameCall`), O1's line naming
 * the step the rows came from.
 */
export function mapOutcomePart(presented: MapPresentation, dataset: string, labelColumn?: string, step?: number | string): MapOutcomePart {
  if (presented.outcome.drawn && presented.counts && presented.map && presented.map.features.length > 0) {
    const c = presented.counts;
    return {
      kind: 'drawn',
      countLine: mapCountLine(c),
      caption: mapCaption(c.drawn, dataset),
      alt: mapAltText(c.drawn, c.withoutLocation, dataset),
      points: pointsOfMap(presented.map),
      rowLine: mapRowLine(c.returned),
      ...(labelColumn !== undefined ? { labelLine: mapLabelLine(labelColumn) } : {}),
      ...(step !== undefined ? { sourceLine: mapSourceStepLine('drawn', step, c.returned, c.drawn) } : {}),
    };
  }
  const why = presented.outcome.drawn ? 'no-located-rows' : presented.outcome.reason;
  // O1 names a step only for an accepted choice: no-result-named and result-failed name no call that returned rows.
  const accepted = (why === 'no-location-columns' || why === 'no-located-rows') && presented.counts !== undefined;
  return {
    kind: 'none',
    sentence: noMapSentence(why, presented.counts?.returned),
    ...(accepted && step !== undefined ? { sourceLine: mapSourceStepLine('none', step, presented.counts!.returned) } : {}),
  };
}

/** W10's steps line: "This site mapped {drawn} of {returned} rows from {dataset}", or W8's sentence. */
export function mapStepWords(presented: MapPresentation, dataset: string): string {
  if (presented.outcome.drawn && presented.counts) return mapStepLine(presented.counts.drawn, presented.counts.returned, dataset);
  const part = mapOutcomePart(presented, dataset);
  return part.kind === 'none' ? part.sentence : part.countLine;
}

/**
 * OF4 finding 1 (criterion 6): each present call's line, in call order. The record states one choice's outcome, the
 * last accepted call's, else the last refused call's (`present-step.ts`, "WHAT THE RECORD STATES"), so only that
 * call's step reads `line`; any other refused choice reads its refusal, and an earlier accepted choice reads that it
 * was replaced. A call whose outcome the run did not record (a record whose trace cannot be read) reads `line`, as
 * every map step did before.
 */
export function mapStepLines(calls: readonly CallLike[], line: string): string[] {
  const presents = calls.filter(isPresent);
  let lastAccepted = -1;
  let lastRefused = -1;
  presents.forEach((c, i) => {
    if (c.presentOutcome === 'accepted') lastAccepted = i;
    if (c.presentOutcome === 'refused') lastRefused = i;
  });
  const stated = lastAccepted >= 0 ? lastAccepted : lastRefused;
  return presents.map((c, i) => {
    if (i === stated) return line;
    if (c.presentOutcome === 'refused') return MAP_STEP_REFUSED;
    if (c.presentOutcome === 'accepted') return MAP_STEP_REPLACED;
    return line;
  });
}

/** `stepLines`, carried only when some map step reads other than `stepLine`, so a run whose every map step is its
 *  map's own choice has the model it had before finding 1's fix. */
function withOwnStepLines(calls: readonly CallLike[], stepLine: string): { stepLines?: string[] } {
  const lines = mapStepLines(calls, stepLine);
  return lines.some((l) => l !== stepLine) ? { stepLines: lines } : {};
}

/** The file "Download map data" saves. */
export const MAP_DATA_FILE_NAME = 'map-data.json';

/**
 * A run's map part, from its trace and its calls; null under "Auto", in a format that is not a map, or before the
 * trace states an outcome (a run that did not complete states none). A trace that cannot be read has no part.
 *
 * `nameCall` (CV3c3, website #837): where the run's steps are numbered by round, not by call (a live answer with cited
 * values, `adaptComparison`), the name of the call at a position (from 1) as the marks and the steps give it; O1's line
 * then names that call in place of "step {n}". Absent: "step {n}", the call's place in the run, as `presentedStep` reads it.
 */
export function mapPartFromTrace(trace: unknown, calls: readonly CallLike[], nameCall?: (call: number) => string): MapPartModel | null {
  let presented: MapPresentation | undefined;
  try {
    const format = outputFormatOfTrace(trace);
    if (!format || !isMapFormat(format)) return null;
    presented = outputFormatResultOfTrace(trace);
  } catch {
    return null;
  }
  if (!presented) return null;
  const dataset = presentedDataset(calls);
  const stepLine = mapStepWords(presented, dataset);
  const step = presentedStep(calls);
  return {
    surface: 'run',
    outcome: mapOutcomePart(presented, dataset, presentedLabelColumn(calls), step !== undefined && nameCall ? nameCall(step) : step),
    stepLine,
    ...withOwnStepLines(calls, stepLine),
    ...(presented.map ? { download: { fileName: MAP_DATA_FILE_NAME, json: JSON.stringify(presented.map, null, 2) } } : {}),
  };
}

/** A record's queries, as the dataset reading needs them. */
interface RecordQueryLike {
  tool?: string;
  operationType?: string;
  arguments?: Record<string, unknown>;
  presentOutcome?: string;
}

/** Each present span's `tool.present_outcome`, in span order; empty for a trace that cannot be read (a BlobRef). */
export function presentOutcomesOfTrace(trace: unknown): Array<string | undefined> {
  const spans = (trace as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: unknown }> }> } | null | undefined)
    ?.resourceSpans?.[0]?.scopeSpans?.[0]?.spans;
  if (!Array.isArray(spans)) return [];
  const attr = (span: { attributes?: Array<{ key?: unknown; value?: { stringValue?: unknown } }> }, key: string): unknown =>
    span.attributes?.find((a) => a?.key === key)?.value?.stringValue;
  return (spans as Array<{ name?: unknown; attributes?: Array<{ key?: unknown; value?: { stringValue?: unknown } }> }>)
    .filter((span) => span?.name === 'mcp_tool_call' && attr(span, 'tool.operation_type') === PRESENT_STEP_NAME)
    .map((span) => {
      const v = attr(span, 'tool.present_outcome');
      return typeof v === 'string' ? v : undefined;
    });
}

/** The format's name on the record page: the registry's, or the record's own id for a format this site does not know. */
function formatName(preset: { id?: unknown; version?: unknown }): string | null {
  if (typeof preset.id !== 'string' || typeof preset.version !== 'string') return null;
  return outputFormatLabel({ id: preset.id, version: preset.version }) ?? preset.id;
}

/**
 * A record's map part, from its bytes: null when the record carries no `org.civicaitools.output-format` key, or one
 * that is not well formed (nothing about the format is shown then, as for a record with no key).
 */
export function mapPartFromRecord(pkg: { extensions?: Record<string, unknown>; queries?: readonly RecordQueryLike[]; trace?: unknown }): MapPartModel | null {
  const ext = pkg.extensions?.[OUTPUT_FORMAT_EXTENSION_KEY] as Record<string, unknown> | undefined;
  if (ext === null || typeof ext !== 'object') return null;
  const preset = ext.preset as { id?: unknown; version?: unknown } | undefined;
  if (preset === null || typeof preset !== 'object') return null;
  const label = formatName(preset);
  if (label === null) return null;
  const isMap = isMapFormat({ id: String(preset.id), version: String(preset.version) });
  const base: MapPartModel = { surface: 'record', formatLine: recordFormatLine(label) };
  if (!isMap || ext.outcome === undefined) return base;
  const presented = { outcome: ext.outcome, counts: ext.counts, map: ext.map } as MapPresentation;
  // A record's queries do not state a present call's outcome; its trace does, on each present span in call order.
  const outcomes = presentOutcomesOfTrace(pkg.trace);
  let nth = 0;
  const calls = (pkg.queries ?? []).map((q) => {
    const present = q.operationType === PRESENT_STEP_NAME;
    return {
      name: q.tool,
      operationType: q.operationType,
      args: q.arguments ?? {},
      presentOutcome: present ? outcomes[nth++] : undefined,
    };
  });
  const dataset = presentedDataset(calls);
  try {
    // OF3-FX3 (7245134216): the page draws this outcome as the run does, so it carries no line saying it does not.
    const outcome = mapOutcomePart(presented, dataset, presentedLabelColumn(calls), presentedStep(calls));
    const stepLine = mapStepWords(presented, dataset);
    return { ...base, outcome, stepLine, ...withOwnStepLines(calls, stepLine) };
  } catch {
    return base;
  }
}
