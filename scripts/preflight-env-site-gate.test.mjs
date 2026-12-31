// The site gate's settings, as the preflight reads them and as the site does (#550).
//
// `scripts/preflight-env.mjs` cannot import TypeScript, so it repeats the rules
// of `src/lib/site-gate.ts`. This file asks both the same question over every
// kind of value the two gate settings can hold, and over the two switches. The
// preflight must fail exactly where the site would refuse every request, name
// the same setting, and never print a value.
//
// It also holds the two places a blank line could reach a container from: the
// compose file passes all four settings in the null form, which leaves a name
// the host does not set unset, and the example file carries them commented out.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENV_SPEC, evaluateEnv, renderReport } from './preflight-env.mjs';

const { readSiteGate, readSwitch, askSignedOutInForce } = await import('../src/lib/site-gate.ts');

const USERNAME = 'SITE_GATE_USERNAME';
const SECOND = 'SITE_GATE_PASSWORD';
const SETTINGS = [USERNAME, SECOND, 'SITE_ASK_SIGNED_OUT', 'SITE_HIDE_COMPARISON'];
const repo = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Everything the default profile requires, so that only the gate can fail the run. */
const REQUIRED = Object.fromEntries(ENV_SPEC.filter((s) => s.tier === 'required').map((s) => [s.name, 'present']));
const check = (settings) => {
  const result = evaluateEnv({ ...REQUIRED, ...settings });
  return { result, report: renderReport(result) };
};
const settingsOf = (username, password) => ({
  ...(username === undefined ? {} : { [USERNAME]: username }),
  ...(password === undefined ? {} : { [SECOND]: password }),
});

// Every value that is not blank carries "zq", so a report that printed one would be seen.
const BLANK = [undefined, '', ' ', '\n', '\t '];
const USERNAMES = [...BLANK, 'zq-name', 'zq name', 'zq:name', ':', ' zq-name', 'zq-name ', 'zq-name\n', 'zq-näme'];
const PASSWORDS = [...BLANK, 'zq-word', 'zq word', 'zq:word', ' zq-word', 'zq-word ', 'zq-word\r\n', 'zq-wörd'];

test('the preflight fails exactly where the site is closed, and names the same settings', () => {
  const seen = { off: 0, on: 0, misconfigured: 0 };
  for (const username of USERNAMES) {
    for (const password of PASSWORDS) {
      const settings = settingsOf(username, password);
      const gate = readSiteGate(settings);
      const { result, report } = check(settings);
      const label = JSON.stringify([username, password]);
      seen[gate.state] += 1;
      assert.equal(result.ok, gate.state !== 'misconfigured', label);
      assert.deepEqual(result.siteGateErrors, gate.names ?? [], label);
      for (const name of gate.names ?? []) assert.match(report, new RegExp(`- ${name}: `), label);
      assert.match(report, gate.state === 'misconfigured' ? /RESULT: FAIL — the site password/ : /RESULT: PASS/, label);
      assert.doesNotMatch(report, /zq/, 'a value reached the report');
    }
  }
  assert.deepEqual(seen, { off: 1, on: 3 * 4, misconfigured: USERNAMES.length * PASSWORDS.length - 13 });
});

test('each row of the ruled table, by name', () => {
  const rows = [
    [undefined, undefined, []],
    ['zq-name', 'zq-word', []],
    ...[undefined, '', '  '].map((blank) => ['zq-name', blank, [SECOND]]),
    ...[undefined, '', '  '].map((blank) => [blank, 'zq-word', [USERNAME]]),
    ['', '', [USERNAME, SECOND]],
    ['zq:name', 'zq-word', [USERNAME]],
    ['zq-name ', 'zq-word', [USERNAME]],
    ['zq-name', 'zq-word\n', [SECOND]],
  ];
  for (const [username, password, names] of rows) {
    const settings = settingsOf(username, password);
    assert.deepEqual(check(settings).result.siteGateErrors, names, JSON.stringify([username, password]));
    assert.deepEqual(readSiteGate(settings).names ?? [], names, JSON.stringify([username, password]));
  }
});

test('a switch set to anything but on or off is named, and the site reads it as off', () => {
  for (const name of ['SITE_ASK_SIGNED_OUT', 'SITE_HIDE_COMPARISON']) {
    for (const raw of [undefined, '', '  ', 'on', 'ON', ' On ', 'off', 'OFF', '1', 'true', 'zq']) {
      const { result, report } = check({ ...settingsOf('zq-name', 'zq-word'), ...(raw === undefined ? {} : { [name]: raw }) });
      const named = result.valueErrors.map((e) => e.name);
      assert.deepEqual(named, readSwitch(raw) === 'unrecognized' ? [name] : [], `${name}=${raw}`);
      assert.equal(result.ok, named.length === 0, `${name}=${raw}`);
      assert.doesNotMatch(report, /zq/);
    }
  }
});

test('signed-out asking without a working gate is said, and does not fail the run by itself', () => {
  const says = /SITE_ASK_SIGNED_OUT is on and does nothing/;
  for (const [username, password] of [[undefined, undefined], ['zq-name', 'zq-word'], ['zq-name', undefined], ['', '']]) {
    for (const raw of ['on', ' ON', undefined, 'off', '1']) {
      const settings = { ...settingsOf(username, password), ...(raw === undefined ? {} : { SITE_ASK_SIGNED_OUT: raw }) };
      const expected = readSwitch(raw) === 'on' && !askSignedOutInForce(settings);
      const { report } = check(settings);
      assert.equal(says.test(report), expected, JSON.stringify(settings));
    }
  }
  assert.equal(check({ SITE_ASK_SIGNED_OUT: 'on' }).result.ok, true);
});

test('the compose file passes the four settings in the null form, and the example file comments them out', () => {
  const compose = repo('docker-compose.yml');
  const example = repo('.env.example');
  for (const name of SETTINGS) {
    const lines = compose.split('\n').filter((line) => line.includes(name) && !line.trim().startsWith('#'));
    assert.deepEqual(lines.map((line) => line.trim()), [`${name}:`], 'one null-form line');
    assert.match(example, new RegExp(`^# ${name}=`, 'm'), `${name} is in the example file, commented out`);
    assert.doesNotMatch(example, new RegExp(`^\\s*${name}=`, 'm'), 'an uncommented blank line would close the site');
  }
});
