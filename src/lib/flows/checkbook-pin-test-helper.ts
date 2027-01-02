/**
 * Test only. The flows statement as it read while this site ran NYC Checkbook's package at 1.6.3, before #927 moved it
 * to 1.9.0. Two lines of that source's row moved, the package's version and the line on how current its data is, and
 * with the first of them the row's own `version`. A pin read before the move is compared through this, so the pin still
 * holds the rest of the statement to the byte.
 */
import assert from 'node:assert/strict';
import { computeSourceVersion, type FlowsStatement } from './statement.ts';

/** NYC Checkbook's `version` in the statement at the package 1.6.3, as the entries before 2027-01-02 record it. */
export const CHECKBOOK_VERSION_AT_1_6_3 = 'bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4';
export const FRESHNESS_AT_1_6_3 = 'Live: every call queries Checkbook NYC as it stands, and the server spaces its requests at least 1.1 seconds apart.';
export const FRESHNESS_AT_1_9_0 = 'Live: every record comes from Checkbook NYC at the time of the call, and the server spaces its requests at least 1.1 seconds apart.';

/** `statement` with NYC Checkbook's row read back to 1.6.3's. */
export function beforeCheckbook190(statement: FlowsStatement): FlowsStatement {
  const copy = JSON.parse(JSON.stringify(statement)) as FlowsStatement;
  const row = copy.sources.find((source) => source.sourceId === 'nyc-checkbook');
  assert.ok(row, 'premise: the statement has an NYC Checkbook row');
  const variant = row.variant as unknown as { version?: string };
  assert.equal(variant.version, '1.9.0', 'premise: the row states the package 1.9.0');
  assert.equal(row.freshness, FRESHNESS_AT_1_9_0, 'premise: the row states 1.9.0\'s line on how current its data is');
  variant.version = '1.6.3';
  row.freshness = FRESHNESS_AT_1_6_3;
  row.version = computeSourceVersion(row);
  assert.equal(row.version, CHECKBOOK_VERSION_AT_1_6_3, 'more than the package\'s version moved the row\'s own version');
  return copy;
}
