// npstorey/civic-ai-tools#379: the flows statement's line about a hosted source's error output, against what the bridge does.
//
// The bridge starts a source's own server two ways (`../mcp/hosting/bridge-source.ts`): a source this site gives a key
// has its error output piped through the bridge, and any other source's reaches the command log directly ('inherit').
// The statement's basis names the one that is true of each source. `HOSTED_SOURCE_KEY_VARIABLE` says which sources take
// a key; `../mcp/hosting/lifecycle.ts` reads the same table to start the bridge.
//
// THE SHAPE THAT CAN FAIL. Both kinds are set up at once: NYC Charter and NYC Checkbook take no key, NYS Open
// Legislation and U.S. Census take one. One sentence for all four fails for two of them.
//
// RED AT 7aa43819: every hosted source's basis said 'inherit'.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

for (const name of ['NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CENSUS_HOSTING']) process.env[name] = 'sandbox';
for (const name of ['NYS_LEGISLATION_API_KEY', 'CENSUS_API_KEY']) process.env[name] = 'fixture';
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';

const { buildFlowsStatementFor } = await import('./statement.ts');
const { HOSTED_SOURCE_KEY_VARIABLE } = await import('../mcp/registry.ts');

const INHERIT = "not measured: what the source's own server writes to its error output, which reaches the sandbox's command log (bridge-source.ts, stderr: 'inherit')";
const PIPE = "not measured: what the source's own server writes to its error output, which the bridge reads and passes to the sandbox's command log (bridge-source.ts, stderr: 'pipe', for a source with a key)";

const hosted = buildFlowsStatementFor(null).sources.filter((source) => source.variant.kind === 'npm-package');
const basisOf = (sourceId: string): readonly string[] => {
  const source = hosted.find((candidate) => candidate.sourceId === sourceId);
  const sandbox = source?.recipients.find((recipient) => recipient.role === 'sandbox-platform');
  return sandbox?.keptBy.flatMap((line) => line.basis ?? []) ?? [];
};

test('premise: four hosted sources are set up, two with a key and two without', () => {
  assert.deepEqual(hosted.map((source) => source.sourceId).sort(), ['nyc-charter', 'nyc-checkbook', 'nys-legislation', 'us-census']);
  assert.deepEqual(Object.keys(HOSTED_SOURCE_KEY_VARIABLE).sort(), ['nys-legislation', 'us-census']);
  const bridge = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mcp', 'hosting', 'bridge-source.ts'), 'utf8');
  assert.match(bridge, /stderr: VALUE_FORMS\.length === 0 \? 'inherit' : 'pipe'/, 'the bridge no longer starts the two kinds this way');
});

test('a source with a key states that the bridge reads its error output; a source without one that it reaches the log directly', () => {
  for (const [sourceId, line] of [['nyc-charter', INHERIT], ['nyc-checkbook', INHERIT], ['nys-legislation', PIPE], ['us-census', PIPE]]) {
    const basis = basisOf(sourceId);
    assert.equal(basis.length, 4, `${sourceId}'s basis has ${basis.length} lines`);
    assert.equal(basis[3], line, sourceId);
  }
  // The three lines before it are the same for every hosted source.
  for (const { sourceId } of hosted) assert.deepEqual(basisOf(sourceId).slice(0, 3), basisOf('nyc-charter').slice(0, 3), sourceId);
});
