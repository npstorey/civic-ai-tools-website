// S4 fix round, GR1-B (npstorey/civic-ai-tools#335), suspicion 12: a group's control while a member is set on its own.
//
// THE DEFECT (driven at b2214a6 by GR1-B's G0). When every member of a group holds one state and one of them is set on
// its own, the group's control is drawn pressed at that state, and the pressed button writes nothing (DR-8 A,
// `SourceStateControl.tsx`). The clear S11 promises ("A source set on its own follows its group again once you set the
// group to that source's setting", `copy.ts:212`) exists underneath (`setClassState` before a consent, the class write's
// `applyConsentMove` after one) but cannot be reached. With every member set on its own the control does nothing at all.
//
// THE FIX. Neither of a group's buttons is drawn pressed while any member is set on its own (`SourceGroups.tsx`), so a
// press reaches the clear. No new words.
//
// THE SEAT'S CONDITION (ruling 7447366991). In every state the fix reaches, two sentences stay true as written:
//   - S6, "… are now disabled" (and "enabled"): every source the line counts holds that state after the press;
//   - S2, "Both are set on their own, so this sets neither.": a press changes no member's state.
// "The states the fix reaches" are the ones it draws differently: every member of a group holding one state, On or Off,
// with one or more set on its own. Each is driven with BOTH buttons, from a fresh consent, at seven sources and at the
// 200-source fixture, in force and before a consent.
//
// WHAT IS DRIVEN. The real Settings overlay on the surface harness, reading and writing through the REAL `/api/flows`,
// `/api/sources/consent` and decision handlers, signed out (the cookie), on a site that can ask. A consent in force is
// written by a marked first-consent PUT (`ownComplete: true`), so `own` is exactly the flags a case names; every premise
// is read back before the click, and every outcome is read back from the route's GET after it.
//
// Run with: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, sessions, textOf, type HostElement, type Surface } from '../sources/surface-test-harness.ts';
import { attr, within } from '../ui/ui-test-helpers.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE });

for (const name of [
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'DATA_COMMONS_MCP_URL',
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
  'DATABASE_URL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-key';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv';
process.env.EXECUTOR_DRIVER = 'none';
process.env.RATE_LIMIT_SECRET = 'fixture';
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: { ...target, location: { href: `${ORIGIN}/settings`, origin: ORIGIN, pathname: '/settings', search: '' }, scrollTo() {} },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Record<string, unknown>>;
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');
const groups = await load('lib/sources/reader-groups.ts');
const consentLib = await load('lib/sources/consent.ts');
const hook = await load('components/sources/useSourceConsent.ts');
const { GROUP_TEXT, ABOUT_SET_ON_ITS_OWN } = await load('lib/sources/copy.ts');
const fixture = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'sources', 'fixtures', 'manifest-200.json'), 'utf8')) as { addresses: Record<string, string>; entries: Mod[] };
const AUSTIN = 'datahub_austintexas_gov';
const SETS_NEITHER = 'Both are set on their own, so this sets neither.';

beforeEach(() => {
  flows.setFlowsSourceInputsForTests?.(null);
  groups.setGroupManifestForTests?.(null);
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
});

type Net = ReturnType<typeof installFetch>;
function answers(): Net {
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}

function use200(): void {
  flows.setFlowsSourceInputsForTests({
    manifest: fixture.entries,
    variantInForce: (entry: Mod) => entry.hostings[0],
    addressFor: (id: string) => fixture.addresses[fixture.entries.find((e) => e.sourceId === id)?.base ?? id],
  });
  groups.setGroupManifestForTests(fixture.entries);
}

/** A consent in force through the real first-consent PUT, MARKED (`ownComplete: true`) so `own` is exactly the flags. */
async function consented(states: Record<string, string>, own: string[], fill = 'ask-first'): Promise<void> {
  const statement = await flows.buildFlowsStatement();
  const ids = (statement.sources as Mod[]).map((s) => s.sourceId as string);
  const all = Object.fromEntries(ids.map((id) => [id, states[id] ?? fill]));
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states: all, own, ownComplete: true, flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, `premise: the consent was written: ${await written.text()}`);
}

/** A cookie whose base version no longer matches: the consent is asked again, its states and flags kept. */
async function askedAgain(net: Net, states: Record<string, { state: string; own?: boolean }>): Promise<void> {
  const statement = await flows.buildFlowsStatement();
  const value = consentLib.encodeConsentCookie({
    v: 2,
    flows: '0'.repeat(64),
    states: Object.fromEntries(Object.entries(states).map(([id, s]) => [id, { ...s, since: '2026-11-01', version: (statement.sources as Mod[]).find((x) => x.sourceId === id)!.version }])),
  });
  net.jar.set(consentLib.CONSENT_COOKIE_NAME, value);
  const status = (await (await fetch('/api/sources/consent', { method: 'GET' })).json()) as Mod;
  assert.equal(status.inForce, false, 'premise: the cookie is asked again');
}

async function stored(): Promise<{ states: Record<string, string>; own: string[]; inForce: boolean }> {
  const body = (await (await fetch('/api/sources/consent', { method: 'GET' })).json()) as Mod;
  return { states: Object.fromEntries(Object.entries(body.states ?? {}).map(([id, e]) => [id, (e as Mod).state as string])), own: body.setOnItsOwn ?? [], inForce: body.inForce === true };
}

async function overlay(): Promise<Surface> {
  const s = await mount(h(SettingsOverlay, {}));
  await s.settle();
  return s;
}
const groupOf = (s: Surface, classId: string): HostElement => {
  const found = s.elements().filter((el) => el.props['data-group'] === classId);
  assert.equal(found.length, 1, `no one group for ${classId}`);
  return found[0];
};
function buttonsOf(el: HostElement): Array<{ word: string; pressed: string | null; el: HostElement }> {
  const group = [el, ...within(el)].find((node) => attr(node, 'role') === 'group');
  assert.ok(group, 'no role="group" control');
  return within(group).filter((node) => node.type === 'button').map((b) => ({ word: textOf(b), pressed: attr(b, 'aria-pressed'), el: b }));
}
const pressedOf = (el: HostElement) => buttonsOf(el).filter((b) => b.pressed === 'true').map((b) => b.word);
async function choose(s: Surface, el: HostElement, word: 'Enable' | 'Disable'): Promise<void> {
  const button = buttonsOf(el).find((b) => b.word === word);
  assert.ok(button, `no ${word} button`);
  await s.click(button.el);
  await s.settle();
}
const partIn = (el: HostElement, part: string): string[] => within(el).filter((node) => node.props['data-part'] === part).map(textOf);
const putsOf = (net: Net) => net.sent.filter((r) => r.method === 'PUT' && r.path === '/api/sources/consent');

// --- S11, red at b2214a6: the G0's cases A to D --------------------------------------------------------------------

test('GR1-B 12-A (in force, seven): Socrata Off, NYC City Record Off and set on its own; Disable on the group clears the mark (S11), and neither button is drawn pressed', async () => {
  const net = answers();
  await consented({ socrata: 'off', 'nyc-record': 'off' }, ['nyc-record']);
  assert.deepEqual((await stored()).own, ['nyc-record'], 'premise: only NYC City Record set on its own');
  const s = await overlay();
  const drawn = pressedOf(groupOf(s, 'socrata'));
  net.clear();
  await choose(s, groupOf(s, 'socrata'), 'Disable');
  const after = await stored();
  s.unmount();
  assert.deepEqual(after.own, [], `S11: setting the group to Disable did not clear NYC City Record's mark (${putsOf(net).length} writes sent)`);
  assert.deepEqual([after.states.socrata, after.states['nyc-record']], ['off', 'off'], 'a state moved');
  assert.deepEqual(drawn, [], `a group button was drawn pressed while a member is set on its own: ${drawn.join(', ')}`);
});

test('GR1-B 12-B (in force, 200): 157 Socrata members On, Austin On and set on its own; Enable on the group clears the mark (S11)', async () => {
  use200();
  const net = answers();
  const members = fixture.entries.filter((e) => (e.base ?? e.sourceId) === 'socrata').map((e) => e.sourceId as string);
  assert.equal(members.length, 157, 'premise: the fixture\'s Socrata group holds 157');
  await consented(Object.fromEntries(members.map((id) => [id, 'on'])), [AUSTIN]);
  assert.deepEqual((await stored()).own, [AUSTIN], 'premise: one member set on its own');
  const s = await overlay();
  const drawn = pressedOf(groupOf(s, 'socrata'));
  net.clear();
  await choose(s, groupOf(s, 'socrata'), 'Enable');
  const after = await stored();
  s.unmount();
  assert.deepEqual(after.own, [], `S11: setting the group to Enable did not clear the member's mark (${putsOf(net).length} writes sent)`);
  assert.equal(members.filter((id) => after.states[id] === 'on').length, 157, 'a member\'s state moved');
  assert.deepEqual(drawn, [], `a group button was drawn pressed while a member is set on its own: ${drawn.join(', ')}`);
});

test('GR1-B 12-C (before a consent, asked again): Socrata Off, NYC City Record Off and set on its own; Disable on the group, then Allow, clears the mark (S11)', async () => {
  const net = answers();
  await askedAgain(net, { socrata: { state: 'off', own: false }, 'nyc-record': { state: 'off', own: true } });
  const s = await overlay();
  const drawn = pressedOf(groupOf(s, 'socrata'));
  await choose(s, groupOf(s, 'socrata'), 'Disable');
  const unflag = [...hook.consentSnapshot().pendingUnflag];
  net.clear();
  assert.equal(await hook.allowConsent(), true, 'premise: Allow wrote');
  const after = await stored();
  s.unmount();
  assert.deepEqual(after.own, [], `S11: setting the group to Disable before the consent did not clear the mark Allow wrote (pendingUnflag ${JSON.stringify(unflag)})`);
  assert.deepEqual([after.states.socrata, after.states['nyc-record']], ['off', 'off'], 'a state moved');
  assert.deepEqual(drawn, [], `a group button was drawn pressed while a member is set on its own: ${drawn.join(', ')}`);
});

test('GR1-B 12-D (in force, seven): both members Off and both set on their own; Disable on the group clears both marks (S11)', async () => {
  const net = answers();
  await consented({ socrata: 'off', 'nyc-record': 'off' }, ['socrata', 'nyc-record']);
  const s = await overlay();
  const drawn = pressedOf(groupOf(s, 'socrata'));
  net.clear();
  await choose(s, groupOf(s, 'socrata'), 'Disable');
  const after = await stored();
  s.unmount();
  assert.deepEqual(after.own, [], `S11: Disable on the group (both already Off) did not clear either mark (${putsOf(net).length} writes sent)`);
  assert.deepEqual([after.states.socrata, after.states['nyc-record']], ['off', 'off'], 'a state moved');
  assert.deepEqual(drawn, [], `a group button was drawn pressed while every member is set on its own: ${drawn.join(', ')}`);
});

// --- The seat's condition: S6 and S2 stay true in every state the fix reaches ---------------------------------------

interface Reached {
  label: string;
  size: 7 | 200;
  inForce: boolean;
  /** The group's one state, and the members set on their own. */
  state: 'on' | 'off';
  own: (members: string[]) => string[];
}

const STATES_REACHED: Reached[] = [
  { label: 'seven, in force, both Off, NYC City Record set on its own', size: 7, inForce: true, state: 'off', own: () => ['nyc-record'] },
  { label: 'seven, in force, both On, NYC City Record set on its own', size: 7, inForce: true, state: 'on', own: () => ['nyc-record'] },
  { label: 'seven, in force, both Off, both set on their own', size: 7, inForce: true, state: 'off', own: () => ['socrata', 'nyc-record'] },
  { label: 'seven, in force, both On, both set on their own', size: 7, inForce: true, state: 'on', own: () => ['socrata', 'nyc-record'] },
  { label: '200, in force, all 157 On, Austin set on its own', size: 200, inForce: true, state: 'on', own: () => [AUSTIN] },
  { label: '200, in force, all 157 Off, Austin and one more set on their own', size: 200, inForce: true, state: 'off', own: (m) => [AUSTIN, m.find((id) => id !== AUSTIN && id !== 'socrata')!] },
  { label: 'seven, before a consent, both Off, NYC City Record set on its own', size: 7, inForce: false, state: 'off', own: () => ['nyc-record'] },
  { label: 'seven, before a consent, both On, both set on their own', size: 7, inForce: false, state: 'on', own: () => ['socrata', 'nyc-record'] },
];

for (const reached of STATES_REACHED) {
  for (const word of ['Enable', 'Disable'] as const) {
    test(`GR1-B 12, the seat's condition (${reached.label}; ${word}): neither button is drawn pressed, S6 "… are now ${word === 'Enable' ? 'enabled' : 'disabled'}" is true of every source it counts, and S2's "so this sets neither" holds of the members' states`, async () => {
      if (reached.size === 200) use200();
      const net = answers();
      const statement = await flows.buildFlowsStatement();
      const block = (groups.readerBlocks(statement.sources) as Mod[]).find((b) => b.kind === 'group' && b.classId === 'socrata')!;
      const members = (block.members as Mod[]).map((m) => m.sourceId as string);
      const own = reached.own(members);
      if (reached.inForce) await consented(Object.fromEntries(members.map((id) => [id, reached.state])), own);
      else await askedAgain(net, Object.fromEntries(members.map((id) => [id, { state: reached.state, own: own.includes(id) }])));
      const before = await stored();
      assert.deepEqual([...before.own].sort(), [...own].sort(), 'premise: the marks are as the case names');
      assert.ok(members.every((id) => before.states[id] === reached.state), 'premise: every member holds the group\'s one state');

      const s = await overlay();
      const head = groupOf(s, 'socrata');
      const drawn = pressedOf(head);
      const setsBefore = partIn(head, 'group-sets').join(' ');
      const target = word === 'Enable' ? 'on' : 'off';
      // The sources the line counts: every member but those set on their own to the other setting (premise 7).
      const left = members.filter((id) => own.includes(id) && before.states[id] !== target);
      const counted = members.filter((id) => !left.includes(id));
      net.clear();
      await choose(s, head, word);
      const line = partIn(groupOf(s, 'socrata'), 'group-changed');
      const setsAfter = partIn(groupOf(s, 'socrata'), 'group-sets').join(' ');
      if (!reached.inForce) assert.equal(await hook.allowConsent(), true, 'premise: Allow wrote');
      const after = await stored();
      s.unmount();

      assert.deepEqual(drawn, [], `a group button was drawn pressed while a member is set on its own: ${drawn.join(', ')}`);
      // S6 (and S7, S8): in force, the line is the one the counts give, and every source it counts holds that state.
      if (reached.inForce) {
        assert.equal(line.length, 1, `premise: one status line after the press: ${JSON.stringify(line)}`);
        const expected = GROUP_TEXT.changed(counted.length, left.length, block.reached, target === 'on' ? 'enabled' : 'disabled');
        assert.equal(line[0], expected, 'the status line is not the one the counts give');
        const wrong = counted.filter((id) => after.states[id] !== target);
        assert.deepEqual(wrong, [], `S6 says ${counted.length} ${counted.length === 1 ? 'is' : 'are'} now ${target === 'on' ? 'enabled' : 'disabled'}, but these are not: ${wrong.join(', ')}`);
        assert.deepEqual(left.filter((id) => after.states[id] !== before.states[id] || !after.own.includes(id)), [], 'S7: a source "left as it is" moved or lost its mark');
      } else {
        assert.deepEqual(line, [], `before a consent a line confirmed a change nothing wrote: ${JSON.stringify(line)}`);
      }
      // S2: wherever the group says it sets neither, the press changes no member's state.
      for (const [when, sets] of [['before', setsBefore], ['after', setsAfter]] as const) {
        if (!sets.includes(SETS_NEITHER)) continue;
        const moved = members.filter((id) => after.states[id] !== before.states[id]);
        assert.deepEqual(moved, [], `S2 read "${SETS_NEITHER}" ${when} the press, and the press moved: ${moved.join(', ')}`);
      }
      // S11, the ruled sentence about following the group again: a source set on its own to the group's new setting
      // follows the group (its mark is cleared); one set to the other setting keeps its mark.
      const stillMarked = own.filter((id) => after.own.includes(id));
      assert.deepEqual(stillMarked.sort(), [...left].sort(), `${ABOUT_SET_ON_ITS_OWN} does not hold: marked after the press ${JSON.stringify(stillMarked)}, expected ${JSON.stringify(left)}`);
      console.log(`# CONDITION ${reached.label}; ${word}: S2 before ${JSON.stringify(setsBefore)}; S2 after ${JSON.stringify(setsAfter)}; line ${JSON.stringify(line)}; states before ${JSON.stringify(members.slice(0, 3).map((id) => before.states[id]))} after ${JSON.stringify(members.slice(0, 3).map((id) => after.states[id]))}; own after ${JSON.stringify(after.own)}`);
    });
  }
}
