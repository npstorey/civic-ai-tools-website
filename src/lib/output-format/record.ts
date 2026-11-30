/**
 * The format a run was asked for, from its trace into its record (OF2, Sprint OF-1, website #810; the seat's S4, S8 and
 * criterion 7).
 *
 * A run in a format other than "Auto" states it on its root span as `analysis.output_format` (`OUTPUT_FORMAT_ATTRIBUTE`,
 * `{ id, version }` as JSON text), written by the route that ran it. At publish the packager reads it back here and
 * writes `extensions["org.civicaitools.output-format"] = { preset: { id, version } }`.
 *
 * WRITTEN FROM THE ROOT SPAN AND NOTHING ELSE. The publish body comes from the browser, and the publish route passes its
 * extensions through as received; so a key of this name in the request is replaced by the root span's, and when the
 * root span states no format (this site's "Auto" runs) it is dropped. A request that carries no such key is handed back
 * untouched, the same object, so an "Auto" record's bytes are what they were before formats existed (the legacy hash
 * chain hashes insertion order).
 *
 * ABSENCE MEANS "NOT RECORDED", NEVER "AUTO" (the seat's ruling 7146180428, item 6). A root span with no attribute is
 * this site's "Auto" run, but also any trace that recorded none: a BlobRef trace, a trace made before formats existed,
 * another producer's. So a record with no `org.civicaitools.output-format` key states nothing about the format, as an
 * absent run attribute states nothing (`packager.ts`, `extractRunAttributes`); a surface that reads the key renders a
 * missing key as not stated.
 *
 * An attribute that is present but is not exactly `{ id, version }`, both strings, THROWS rather than reading as absent,
 * as the harness's own run attributes do (`extractRunAttributes`): a record that silently lost the format it was asked
 * for would state something false.
 *
 * WHAT A MAP-FORMAT RUN PRESENTED (OF3a): the root span's `analysis.output_format_result`, `{ outcome, counts?, map? }`
 * as the present step left it (`present-step.ts`), is written beside `preset`, in that order. It is checked before it
 * is written, and a value that does not hold THROWS, as a malformed `preset` does: `outcome` is `{ drawn: true }` or
 * `{ drawn: false, reason }` with one of the four reasons; a drawn outcome carries `counts` and `map`, and the map draws
 * `counts.drawn` features; a map is carried only when drawn; `counts` are carried exactly when rows were read
 * (`no-location-columns`, `no-located-rows`, or drawn) and add up, `drawn + withoutLocation + beyondCap = returned`;
 * and the map's feature ids are unique (`assertUniqueFeatureIds`, the producer's own check: the schema does not
 * enforce it). An outcome with no `preset` throws too. With no such attribute, a format run's record carries `preset`
 * alone: the run recorded no outcome.
 *
 * THE MAP IS CHECKED BEFORE IT IS WRITTEN (OF3-FX5, website #810). `withOutputFormatExtension`, the packager's one
 * call, writes a map only when `plainMapProblem` finds none: the map is the plain map the map spec's schema admits
 * (the vendored `schema/squidmaps-map.d7cdb725.schema.json`), and each point meets the builder's point condition. A map
 * that fails throws `OutputFormatMapError`, and the publish route refuses the request with
 * `OUTPUT_FORMAT_MAP_INVALID_CODE`; any other `OutputFormatAttributeError` is refused with
 * `OUTPUT_FORMAT_RESULT_INVALID_CODE`. `map-check-oracle.test.ts` proves the check against the schema with `ajv`.
 * The reader `outputFormatResultOfTrace` does not run the check: the map part reads a run's trace through it, and
 * draws each point that meets the point condition (`pointsOfMap`, `map-part.ts`).
 */
import { OUTPUT_FORMAT_ATTRIBUTE, OUTPUT_FORMAT_RESULT_ATTRIBUTE } from './attribute-names.ts';
import { OUTPUT_FORMAT_EXTENSION_KEY, type OutputFormatRef } from './registry.ts';
import { assertUniqueFeatureIds, DuplicateFeatureIdError, NO_MAP_REASONS, type MapPresentation } from './plain-map.ts';

/** A root-span `analysis.output_format` that is not `{ id, version }`. */
export class OutputFormatAttributeError extends Error {
  constructor(message: string) {
    super(`${OUTPUT_FORMAT_ATTRIBUTE}: ${message}`);
    this.name = 'OutputFormatAttributeError';
  }
}

/** A presented map that is not the plain map the map spec's schema admits (`plainMapProblem`). */
export class OutputFormatMapError extends OutputFormatAttributeError {
  constructor(message: string) {
    super(message);
    this.name = 'OutputFormatMapError';
  }
}

/** The publish route's refusal of a record whose map fails the check: its code and reader text. */
export const OUTPUT_FORMAT_MAP_INVALID_CODE = 'output_format_map_invalid';
export const OUTPUT_FORMAT_MAP_INVALID_ERROR = 'The record\'s map does not match the map format\'s schema.';
/** The publish route's refusal of any other output-format attribute the reader refuses: its code and reader text. */
export const OUTPUT_FORMAT_RESULT_INVALID_CODE = 'output_format_result_invalid';
export const OUTPUT_FORMAT_RESULT_INVALID_ERROR = 'The record\'s output format result is not well formed.';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
/** A text's length as the schema counts it: in code points. */
const codePoints = (text: string): number => [...text].length;
/** The member of `value` that is not in `allowed`, if any. */
const memberBeyond = (value: Record<string, unknown>, allowed: readonly string[]): string | undefined =>
  Object.keys(value).find((key) => !allowed.includes(key));
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const between = (value: unknown, min: number, max: number): boolean => isFiniteNumber(value) && value >= min && value <= max;

const MAP_MEMBERS = ['name', 'description', 'basemap', 'extent', 'view', 'legend', 'features'] as const;
const FEATURE_MEMBERS = ['type', 'id', 'geometry', 'properties'] as const;

/**
 * What keeps `map` from being a plain map the map spec's schema admits, or null when nothing does. The rules are the
 * schema's for the members a plain map carries, and the plain map's own, which are narrower:
 *   - the seven required members and no other; `name` text of 1 to 100 code points; `description` text of at most
 *     100,000; `basemap`, `view` and `legend` null; `extent` exactly `{ zoom: { mode: "range", min, max } }`, `min`
 *     and `max` numbers in [0, 22];
 *   - `features` an array, each exactly `{ type: "Feature", id, geometry, properties }`: `id` text of at least one
 *     code point, unique within the map; `geometry` exactly `{ type: "Point", coordinates }`; `properties` an object
 *     carrying at most `name`, as text, a number or a boolean;
 *   - the builder's point condition (`plain-map.ts`): `coordinates` two finite numbers, longitude in [-180, 180] and
 *     latitude in [-90, 90].
 */
export function plainMapProblem(map: unknown): string | null {
  if (!isObject(map)) return 'is not an object';
  for (const key of MAP_MEMBERS) if (!Object.hasOwn(map, key)) return `has no ${key}`;
  if (memberBeyond(map, MAP_MEMBERS) !== undefined) return 'carries a member the plain map does not';
  if (typeof map.name !== 'string' || codePoints(map.name) < 1 || codePoints(map.name) > 100) return 'name is not text of 1 to 100 characters';
  if (typeof map.description !== 'string' || codePoints(map.description) > 100_000) return 'description is not text of at most 100,000 characters';
  if (map.basemap !== null || map.view !== null || map.legend !== null) return 'basemap, view or legend is not null';
  const extent = map.extent;
  if (!isObject(extent) || memberBeyond(extent, ['zoom']) !== undefined || !isObject(extent.zoom)) return 'extent is not a zoom range';
  const zoom = extent.zoom;
  if (memberBeyond(zoom, ['mode', 'min', 'max']) !== undefined || zoom.mode !== 'range' || !between(zoom.min, 0, 22) || !between(zoom.max, 0, 22)) {
    return 'extent is not a zoom range';
  }
  if (!Array.isArray(map.features)) return 'features is not an array';
  const ids = new Set<string>();
  for (const [index, feature] of map.features.entries()) {
    const at = `feature ${index + 1}`;
    if (!isObject(feature)) return `${at} is not an object`;
    for (const key of FEATURE_MEMBERS) if (!Object.hasOwn(feature, key)) return `${at} has no ${key}`;
    if (memberBeyond(feature, FEATURE_MEMBERS) !== undefined) return `${at} carries a member the plain map does not`;
    if (feature.type !== 'Feature') return `${at} is not a Feature`;
    if (typeof feature.id !== 'string' || codePoints(feature.id) < 1) return `${at} has no id`;
    if (ids.has(feature.id)) return `${at} repeats an id`;
    ids.add(feature.id);
    const geometry = feature.geometry;
    if (!isObject(geometry) || memberBeyond(geometry, ['type', 'coordinates']) !== undefined || geometry.type !== 'Point') return `${at} is not a Point`;
    const coordinates = geometry.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length !== 2 || !between(coordinates[0], -180, 180) || !between(coordinates[1], -90, 90)) {
      return `${at} is not at two finite coordinates in range`;
    }
    const properties = feature.properties;
    if (!isObject(properties) || memberBeyond(properties, ['name']) !== undefined) return `${at} carries a property other than name`;
    if (Object.hasOwn(properties, 'name') && !['string', 'boolean'].includes(typeof properties.name) && !isFiniteNumber(properties.name)) {
      return `${at} has a name that is not text, a number or a boolean`;
    }
  }
  return null;
}

type SpanLike = { parentSpanId?: unknown; attributes?: Array<{ key?: unknown; value?: { stringValue?: unknown } }> };

/** The trace's root span (the first span with no parent), walked as the harness walks it. */
function rootSpan(trace: unknown): SpanLike | undefined {
  const spans = (trace as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: unknown }> }> } | null | undefined)
    ?.resourceSpans?.[0]?.scopeSpans?.[0]?.spans;
  if (!Array.isArray(spans)) return undefined;
  return (spans as SpanLike[]).find((s) => s && !s.parentSpanId);
}

/** The format the run's root span states, or undefined when it states none (an "Auto" run, or a trace that recorded none). */
export function outputFormatOfTrace(trace: unknown): OutputFormatRef | undefined {
  const attribute = rootSpan(trace)?.attributes?.find((a) => a?.key === OUTPUT_FORMAT_ATTRIBUTE);
  if (!attribute) return undefined;
  const text = attribute.value?.stringValue;
  if (typeof text !== 'string') throw new OutputFormatAttributeError('is not text');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new OutputFormatAttributeError('is not JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new OutputFormatAttributeError('is not an object');
  const keys = Object.keys(parsed);
  const { id, version } = parsed as Record<string, unknown>;
  if (keys.length !== 2 || typeof id !== 'string' || typeof version !== 'string') {
    throw new OutputFormatAttributeError('is not exactly { id, version }, both strings');
  }
  return { id, version };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** What the run's root span states it presented, checked; undefined when it states nothing. */
export function outputFormatResultOfTrace(trace: unknown): MapPresentation | undefined {
  const attribute = rootSpan(trace)?.attributes?.find((a) => a?.key === OUTPUT_FORMAT_RESULT_ATTRIBUTE);
  if (!attribute) return undefined;
  const fail = (problem: string): never => {
    throw new OutputFormatAttributeError(`${OUTPUT_FORMAT_RESULT_ATTRIBUTE} ${problem}`);
  };
  const text = attribute.value?.stringValue;
  if (typeof text !== 'string') return fail('is not text');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('is not JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('is not an object');
  const value = parsed as Record<string, unknown>;
  if (Object.keys(value).some((k) => !['outcome', 'counts', 'map'].includes(k))) return fail('carries a member other than outcome, counts and map');
  const outcome = value.outcome as Record<string, unknown> | undefined;
  if (outcome === null || typeof outcome !== 'object') return fail('has no outcome');
  const drawn = outcome.drawn;
  const outcomeKeys = Object.keys(outcome);
  if (drawn === true) {
    if (outcomeKeys.length !== 1) return fail('states a reason for a drawn map');
  } else if (drawn === false) {
    if (outcomeKeys.length !== 2 || !NO_MAP_REASONS.includes(outcome.reason as never)) return fail('states no known reason for no map');
  } else {
    return fail('outcome.drawn is not a boolean');
  }
  const readRows = drawn === true || outcome.reason === 'no-location-columns' || outcome.reason === 'no-located-rows';
  const counts = value.counts as Record<string, unknown> | undefined;
  if (readRows !== (counts !== undefined)) return fail(readRows ? 'carries no counts' : `carries counts on ${String(outcome.reason)}`);
  if (counts !== undefined) {
    const keys = Object.keys(counts);
    if (keys.length !== 4 || !['returned', 'drawn', 'withoutLocation', 'beyondCap'].every((k) => isCount(counts[k]))) {
      return fail('counts are not four non-negative whole numbers');
    }
    const { returned, drawn: drawnCount, withoutLocation, beyondCap } = counts as Record<string, number>;
    if (drawnCount + withoutLocation + beyondCap !== returned) return fail('counts do not add up to returned');
  }
  const map = value.map as { features?: unknown } | undefined;
  if ((drawn === true) !== (map !== undefined)) return fail(drawn === true ? 'carries no map for a drawn outcome' : 'carries a map for no map');
  if (map !== undefined) {
    if (map === null || typeof map !== 'object' || !Array.isArray(map.features)) throw new OutputFormatMapError(`${OUTPUT_FORMAT_RESULT_ATTRIBUTE} map has no features`);
    if (map.features.length !== (counts as Record<string, number>).drawn) return fail('map does not draw counts.drawn features');
    try {
      assertUniqueFeatureIds(map as { features: Array<{ id?: unknown }> });
    } catch (error) {
      if (error instanceof DuplicateFeatureIdError) throw new OutputFormatMapError(`${OUTPUT_FORMAT_RESULT_ATTRIBUTE} ${error.message}`);
      throw error;
    }
  }
  return value as unknown as MapPresentation;
}

/**
 * The extensions a record carries, given the request's and the run's trace: the request's, with
 * `org.civicaitools.output-format` written from the root span (replacing one the request carried) or, when the root span
 * states no format, removed. Untouched, the same object, when neither the request nor the run names a format.
 */
export function withOutputFormatExtension(
  extensions: Record<string, unknown> | undefined,
  trace: unknown,
): Record<string, unknown> | undefined {
  const format = outputFormatOfTrace(trace);
  const presented = outputFormatResultOfTrace(trace);
  if (presented && !format) throw new OutputFormatAttributeError(`${OUTPUT_FORMAT_RESULT_ATTRIBUTE} is stated on a run that states no format`);
  if (presented?.map !== undefined) {
    const problem = plainMapProblem(presented.map);
    if (problem !== null) throw new OutputFormatMapError(`${OUTPUT_FORMAT_RESULT_ATTRIBUTE} map ${problem}`);
  }
  const requested = extensions !== undefined && Object.hasOwn(extensions, OUTPUT_FORMAT_EXTENSION_KEY);
  if (!format && !requested) return extensions;
  const rest = Object.fromEntries(Object.entries(extensions ?? {}).filter(([key]) => key !== OUTPUT_FORMAT_EXTENSION_KEY));
  if (!format) return Object.keys(rest).length > 0 ? rest : undefined;
  return {
    ...rest,
    [OUTPUT_FORMAT_EXTENSION_KEY]: {
      preset: { id: format.id, version: format.version },
      ...(presented
        ? {
            outcome: presented.outcome,
            ...(presented.counts !== undefined ? { counts: presented.counts } : {}),
            ...(presented.map !== undefined ? { map: presented.map } : {}),
          }
        : {}),
    },
  };
}
