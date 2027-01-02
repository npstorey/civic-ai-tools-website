// Website #927: the agency codes the model reads for New York City spending are the ones Checkbook NYC uses. Education
// is 040, the Police Department is 056 and Finance is 836; a wrong one sends a question to another agency's records.
//
// WHAT IS READ. Every text the model is sent when NYC Checkbook is set up: the all-sources prompt, the first in-loop
// prompt and the one after the source is loaded, and every tool offered beside them, as JSON. In each, a code stated
// for one of the three agencies, before its name or after it, is compared with the agency's own.
//
// WHAT MAKES IT ABLE TO FAIL. The reader is run on planted wrong codes in both orders, and the texts must state each of
// the three at least once, so a text that stopped stating them, or a reader that found none, fails.
//
// BLIND SPOT. A code stated more than a few words from its agency's name, or an agency named in other words than
// `AGENCIES` lists, is not read.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

// Every fetch is refused, so each source's guidance is its fallback and no server is reached.
globalThis.fetch = (async () => {
  throw new TypeError('fetch failed');
}) as typeof fetch;

for (const name of ['SOURCE_ROUTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CENSUS_HOSTING']) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:9/dc/mcp';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
for (const level of ['log', 'warn'] as const) console[level] = () => {};

const { readMcpEnvFromProcess } = await import('./registry.ts');
const { createInLoopRouting, directorySet, DIRECTORY_SET_RULE } = await import('./routing-mode.ts');
const { composeSystemPrompt } = await import('./socrata-skill.ts');
const { mcpToolsFor, offeredMcpTools } = await import('./tools.ts');

const NOW = new Date('2027-01-02T12:00:00Z');
const AGENCIES = [
  { agency: 'Education', code: '040', names: 'Education' },
  { agency: 'Police', code: '056', names: 'Police(?: Department)?|NYPD' },
  { agency: 'Finance', code: '836', names: 'Finance' },
] as const;

/** Each code `text` states for one of the three agencies: "056 for NYPD", "Police `056`", "Education (040)". */
function codesStated(text: string): Array<{ agency: string; code: string; stated: string }> {
  return AGENCIES.flatMap(({ agency, code, names }) => [
    ...text.matchAll(new RegExp(`\\b(?:${names})\\b[^.;,\\n\\d]{0,20}(?<!\\d)(?<code>\\d{3})(?!\\d)`, 'g')),
    ...text.matchAll(new RegExp(`(?<!\\d)(?<code>\\d{3})(?!\\d)[^.;,\\n\\d\\w]{0,4}(?:(?:for|is|means)\\b)?[^.;,\\n\\d\\w]{0,4}(?:the )?(?:Department of )?(?:${names})\\b`, 'g')),
  ].map((match) => ({ agency, code, stated: match.groups!.code })));
}
const wrongIn = (text: string) => codesStated(text).filter((found) => found.stated !== found.code);

const configured = readMcpEnvFromProcess();

test('the reader finds a code before or after its agency, and a wrong one', () => {
  assert.deepEqual(wrongIn("'056' for NYPD, '040' for Education. Police `056`, Education `040`, Finance `836`."), []);
  assert.equal(codesStated("'056' for NYPD, '040' for Education. Police `056`, Education `040`, Finance `836`.").length, 5);
  for (const planted of ["'002' for NYPD", 'Education `042`', 'Finance (002)', '057 for the Department of Finance']) assert.equal(wrongIn(planted).length, 1, planted);
});

test('every code the model reads for Education, Police and Finance is the agency\'s own', async () => {
  assert.equal(configured.nycCheckbookHosting, 'sandbox', 'premise: NYC Checkbook is set up');
  const offered = offeredMcpTools(mcpToolsFor(undefined), configured, undefined);
  const directory = directorySet(configured, { enforced: false, states: {} });
  const routing = await createInLoopRouting({
    configured, directory, searchable: directory, rule: DIRECTORY_SET_RULE, selection: undefined, now: NOW,
    callTool: async () => assert.fail('a source was called'),
  });
  const first = `${routing.systemPrompt()}\n${JSON.stringify(routing.tools())}`;
  const { outcome } = await routing.loadStep.load('nyc_checkbook', {} as never);
  assert.equal(outcome, 'loaded', 'premise: NYC Checkbook loads');
  const texts = {
    'the all-sources prompt': (await composeSystemPrompt({ configured, now: NOW })).prompt,
    'the all-sources tools': JSON.stringify(offered),
    'the first in-loop prompt and tools': first,
    'the in-loop prompt after the load': routing.systemPrompt(),
    'the in-loop tools after the load': JSON.stringify(routing.tools()),
  };
  for (const [name, text] of Object.entries(texts)) assert.deepEqual(wrongIn(text), [], name);
  const states = (name: keyof typeof texts, agency: string) => codesStated(texts[name]).some((found) => found.agency === agency);
  for (const name of ['the all-sources prompt', 'the in-loop prompt after the load'] as const) {
    for (const { agency } of AGENCIES) assert.ok(states(name, agency), `${name} states no code for ${agency}`);
  }
  for (const name of ['the all-sources tools', 'the in-loop tools after the load'] as const) {
    for (const agency of ['Education', 'Police']) assert.ok(states(name, agency), `${name} state no code for ${agency}`);
  }
});
