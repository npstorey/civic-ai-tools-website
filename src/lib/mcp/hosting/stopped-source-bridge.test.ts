// The bridge of a source that stops sending once its data service refuses it (website #927).
//
// The source's server stops for the life of its process; the sandbox it runs in stops after ten idle minutes, and the
// next call starts a fresh process, which would send again. So the bridge keeps the time of the refusal on the sandbox's
// disk and sends nothing for the wait its config states, then lets one request through.
//
// WHAT RUNS. The bridge's own text, as a process, over HTTP, with the stand-ins of `stopped-source-fixture.ts`.
//
// SHAPED TO FAIL.
//   - Requests are counted in a file outside the child, so a second process's request is a second line. The stand-in's
//     own lock keeps one process at one request, so the count can only pass one by a second process sending: the
//     scenario ends the child and then the bridge, and a bridge that kept nothing counts three.
//   - The refused call's answer is made to arrive AFTER the answers of the calls that waited behind it, the one order in
//     which "the first answer that says it has stopped is the refused call" names the wrong call.
//   - The stand-in's messages are the release's own, whole, in each form and through each tool that words them: a
//     setting that reads a form amiss answers that refusal as an ordinary error, and a second process sends.
//   - An ordinary error quotes, as an argument's value, its name or the data service's own words, the phrase alone and
//     each of the two whole messages: a bridge that reads one anywhere but at the start of the text waits.
//   - The five calls after the wait go to a process that stood through it: a bridge that asked its old child again
//     counts none, one that started a child per call counts five.
//   - The sources with no setting get the refused call's message and an error that carries the mark: a bridge that
//     acted on either without the setting changes them.
//
// Run with: npm test

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bridgeConfig } from './bridge-source.ts';
import { cleanUp, freePort, MARK, newDisk, PHRASE, REFUSED_MESSAGE, runBridge, SOURCE_WORD, stopSetting, TOKEN, until, type Disk } from './stopped-source-fixture.ts';

after(cleanUp);

const HOUR = 60 * 60_000;
/** Long enough that a wait started in a test still stands at its last assertion, short enough to sit through once. */
const SHORT = 4_000;

interface ToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

/** The bridge on a disk, with the setting or without it, and the calls a test sends it. */
async function startBridge(disk: Disk, setting: object = {}) {
  const port = await freePort();
  const config = { package: 'stand-in-child', version: '1.0.0', pinDir: path.join(disk.dir, 'pin'), port, ...setting };
  const bridge = await runBridge(disk, bridgeConfig(config), port);
  const headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
  let id = 0;
  /** The raw body the bridge answered with. */
  const raw = async (name: string, args: Record<string, unknown> = {}): Promise<string> =>
    (await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: (id += 1), method: 'tools/call', params: { name, arguments: args } }) })).text();
  const call = async (name: string, args?: Record<string, unknown>): Promise<ToolResult> => (JSON.parse(await raw(name, args)) as { result?: ToolResult }).result ?? {};
  return { ...bridge, raw, call };
}

interface Mark { sent: boolean; until: string }
const markOf = (result: ToolResult): Mark | undefined => result._meta?.[MARK] as Mark | undefined;
const textOf = (result: ToolResult): string => (result.content ?? []).map((part) => part.text ?? '').join(' ');
const stoppedAt = (disk: Disk): number => Date.parse((JSON.parse(readFileSync(disk.stopFile, 'utf8')) as { stoppedAt: string }).stoppedAt);
const TOOLS = ['search_contracts', 'search_spending', 'search_budget', 'search_payroll', 'search_revenue'];
const passed = (time: string) => new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(time) - Date.now()) + 50));

// --- A. One request, and none after it, in each of the three forms a refusal takes -------------------------------------

for (const [mode, asked] of (['403', '429', 'bot'] as const).flatMap((each) => [[each, 'search_contracts'], [each, 'smart_search']] as const)) {
  const form = `${mode}, ${asked}`;
  const disk = newDisk();
  const counted: Record<string, number> = {};
  const answers: Record<string, ToolResult[]> = {};
  let raw = '';
  let fileBeforeTheAnswer = false;
  let output = '';

  before(async () => {
    disk.control({ mode });
    const first = await startBridge(disk, stopSetting(disk, HOUR));
    raw = await first.raw(asked);
    fileBeforeTheAnswer = existsSync(disk.stopFile);
    answers.refused = [(JSON.parse(raw) as { result: ToolResult }).result];
    counted['the refused call'] = disk.sent();
    answers.later = [await first.call('search_contracts'), ...(await Promise.all(TOOLS.map((name) => first.call(name))))];
    counted['later calls, over every tool'] = disk.sent();
    process.kill(disk.started()[0]);
    await until('a second child', () => disk.started().length === 2);
    answers['after a child exit'] = [await first.call('search_contracts')];
    counted['after a child exit'] = disk.sent();
    output += first.output();
    await first.end();
    const second = await startBridge(disk, stopSetting(disk, HOUR));
    answers['after a bridge restart'] = [await second.call('search_spending')];
    counted['after a bridge restart'] = disk.sent();
    output += second.output();
  });

  test(`a refusal (${form}): the service receives one request and none after it, over other tools, a child exit and a bridge restart`, () => {
    assert.deepEqual(counted, { 'the refused call': 1, 'later calls, over every tool': 1, 'after a child exit': 1, 'after a bridge restart': 1 });
  });

  test(`a refusal (${form}): the refused call is marked sent, every later one not sent, until the same time`, () => {
    const marks = Object.fromEntries(Object.entries(answers).map(([when, all]) => [when, all.map((each) => [each.isError, markOf(each)?.sent])]));
    assert.deepEqual(marks, {
      refused: [[true, true]], later: Array.from({ length: 6 }, () => [true, false]), 'after a child exit': [[true, false]], 'after a bridge restart': [[true, false]],
    });
    const times = new Set(Object.values(answers).flat().map((each) => markOf(each)?.until));
    assert.deepEqual([...times], [new Date(stoppedAt(disk) + HOUR).toISOString()]);
  });

  test(`a refusal (${form}): the time was on the disk before the answer, and nothing the source said is passed on or logged`, () => {
    assert.ok(fileBeforeTheAnswer, 'the refused call was answered with no time on the disk');
    for (const said of [raw, JSON.stringify(answers), output]) {
      assert.ok(!said.includes(SOURCE_WORD) && !said.includes(PHRASE) && !said.includes('Checkbook'), `the source's words were passed on: ${said}`);
    }
  });
}

test('the refused call is the one marked sent when its answer arrives after those of the calls behind it', async () => {
  const disk = newDisk();
  disk.control({ mode: '403', delayMs: 300, answerLastMs: 300 });
  const bridge = await startBridge(disk, stopSetting(disk, HOUR));
  const order: string[] = [];
  const answers = await Promise.all(TOOLS.map(async (name) => { const result = await bridge.call(name); order.push(name); return [name, markOf(result)?.sent]; }));
  assert.equal(disk.sent(), 1);
  const [asked] = disk.sentFor();
  assert.equal(order.at(-1), asked, 'premise: the refused call was answered last');
  assert.deepEqual(Object.fromEntries(answers), Object.fromEntries(TOOLS.map((name) => [name, name === asked])));
});

test('a message that the server sent nothing starts the wait too, and is marked not sent', async () => {
  const disk = newDisk();
  disk.control({ mode: 'ok', acts: 'locked_message' });
  const bridge = await startBridge(disk, stopSetting(disk, HOUR));
  const first = markOf(await bridge.call('search_contracts'));
  assert.equal(first?.sent, false);
  assert.equal(first?.until, new Date(stoppedAt(disk) + HOUR).toISOString());
  disk.control({ mode: 'ok' });
  assert.deepEqual([markOf(await bridge.call('search_contracts'))?.sent, disk.sent()], [false, 0]);
});

// --- B. After the wait ---------------------------------------------------------------------------------------------------

/** A bridge whose source was refused, once the wait has passed: the child that was refused is still the running one. */
async function throughAWait(then: '403' | 'ok') {
  const disk = newDisk();
  disk.control({ mode: '403' });
  const bridge = await startBridge(disk, stopSetting(disk, SHORT));
  const first = markOf(await bridge.call('search_contracts'));
  disk.control({ mode: then, delayMs: 200 });
  await passed(first?.until ?? new Date(Date.now() + SHORT).toISOString());
  assert.deepEqual([disk.sent(), disk.started().length], [1, 1], 'premise: one request, by the one child, before the wait passed');
  const five = await Promise.all(TOOLS.map((name) => bridge.call(name)));
  return { disk, bridge, first, five };
}

test('after the wait, five calls together make one more request, by one fresh process, and a second refusal starts a new wait', async () => {
  const { disk, bridge, first, five } = await throughAWait('403');
  assert.deepEqual([disk.sent(), disk.started().length], [2, 2], 'requests, and processes started');
  assert.deepEqual(five.map((each) => markOf(each)?.sent).sort(), [false, false, false, false, true]);
  const [time, ...others] = new Set(five.map((each) => markOf(each)?.until));
  assert.deepEqual(others, [], 'the five were given one time');
  assert.ok(Date.parse(String(time)) >= Date.parse(String(first?.until)) + SHORT, 'the new wait does not start at the second refusal');
  const later = await bridge.call('search_contracts');
  assert.ok(Date.now() < Date.parse(String(time)), 'premise: the new wait still stands');
  assert.deepEqual([markOf(later)?.sent, disk.sent()], [false, 2]);
});

test('after the wait, a request that is answered ends it: every call is answered and the file is gone', async () => {
  const { disk, bridge, five } = await throughAWait('ok');
  assert.deepEqual(five.map(textOf), TOOLS.map((name) => `rows from ${name}`));
  assert.equal(disk.started().length, 2, 'processes started');
  assert.equal(existsSync(disk.stopFile), false, 'the file is still there');
  assert.equal(textOf(await bridge.call('search_contracts')), 'rows from search_contracts');
  assert.equal(disk.sent(), 1 + TOOLS.length + 1);
});

test('a wait that passed while no bridge ran: the next call is sent', async () => {
  const disk = newDisk();
  disk.control({ mode: 'ok' });
  writeFileSync(disk.stopFile, JSON.stringify({ stoppedAt: new Date(Date.now() - 2 * HOUR).toISOString() }));
  const bridge = await startBridge(disk, stopSetting(disk, HOUR));
  assert.equal(textOf(await bridge.call('search_contracts')), 'rows from search_contracts');
  assert.deepEqual([disk.sent(), existsSync(disk.stopFile)], [1, false]);
});

const UNREADABLE: Record<string, (file: string) => void> = {
  'a file that is not JSON': (file) => writeFileSync(file, '{"stoppedAt":"2026-'),
  'an empty file': (file) => writeFileSync(file, ''),
  'a file with no time': (file) => writeFileSync(file, '{}'),
  'a file whose time is a number': (file) => writeFileSync(file, '{"stoppedAt":0}'),
  'a file whose time is not a time': (file) => writeFileSync(file, '{"stoppedAt":"long ago"}'),
  'a file whose time is in the future': (file) => writeFileSync(file, JSON.stringify({ stoppedAt: new Date(Date.now() + 30 * 24 * HOUR).toISOString() })),
  'something that cannot be read as a file': (file) => mkdirSync(file),
};
for (const [name, write] of Object.entries(UNREADABLE)) {
  test(`${name} is a wait that starts now, never no wait`, async () => {
    const disk = newDisk();
    disk.control({ mode: 'ok' });
    write(disk.stopFile);
    const from = Date.now();
    const bridge = await startBridge(disk, stopSetting(disk, HOUR));
    const result = await bridge.call('search_contracts');
    assert.deepEqual([markOf(result)?.sent, disk.sent()], [false, 0]);
    const time = Date.parse(String(markOf(result)?.until));
    assert.ok(time >= from + HOUR && time <= Date.now() + HOUR, `the wait ends at ${markOf(result)?.until}`);
  });
}

test('a file that cannot be written: the wait is held in memory, and the log says so in the bridge\'s own words', async () => {
  const disk = newDisk();
  disk.control({ mode: '403' });
  const bridge = await startBridge(disk, stopSetting(disk, HOUR, path.join(disk.dir, 'no-such-folder', 'stopped.json')));
  const answers = [await bridge.call('search_contracts'), await bridge.call('search_contracts')];
  process.kill(disk.started()[0]);
  await until('a second child', () => disk.started().length === 2);
  answers.push(await bridge.call('search_contracts'));
  assert.deepEqual([answers.map((each) => markOf(each)?.sent), disk.sent()], [[true, false, false], 1]);
  assert.match(bridge.output(), /^BRIDGE_STOP_NOT_WRITTEN \w+$/m);
});

// --- D. What starts no wait ------------------------------------------------------------------------------------------------

for (const acts of ['bad_value', 'phrase_in_answer'] as const) {
  test(`${acts === 'bad_value' ? 'an ordinary error' : 'an answer whose text holds the phrase'} passes unchanged and starts no wait`, async () => {
    const plain = newDisk();
    const disk = newDisk();
    const [without, bridge] = [await startBridge(plain), await startBridge(disk, stopSetting(disk, HOUR))];
    assert.deepEqual(await bridge.call('x', { stand_in: acts }), await without.call('x', { stand_in: acts }));
    assert.equal(existsSync(disk.stopFile), false);
    assert.equal(textOf(await bridge.call('search_contracts')), 'rows from search_contracts');
    assert.equal(disk.sent(), 1);
  });
}

/** The whole message of a call that sent nothing, as the published 1.9.0 answers it after a 403. */
const NOT_SENT_MESSAGE =
  'Error: Checkbook NYC refused requests from this network at 2027-01-01T12:00:00.000Z (HTTP 403). This server has stopped sending requests to Checkbook NYC, and sent nothing for this call. Asking again will not help and could make the block last longer. Report it to whoever runs this server. The server must be restarted, after a person has checked, before it will send anything again.';
const QUOTED = {
  'the phrase': PHRASE,
  'the refused call\'s whole message': REFUSED_MESSAGE,
  'that message without its first word': REFUSED_MESSAGE.replace(/^Error: /, ''),
  'the whole message of a call that sent nothing': NOT_SENT_MESSAGE,
};
const QUOTING: Record<string, (said: string) => Record<string, unknown>> = {
  'an argument\'s value': (said) => ({ status: said }),
  'an argument\'s name': (said) => ({ [said]: '1' }),
  'the data service\'s own words': (said) => ({ purpose: said }),
};
for (const [where, args] of Object.entries(QUOTING)) {
  for (const [what, said] of Object.entries(QUOTED)) {
    test(`an ordinary error that quotes ${what} as ${where} is passed on as it is and starts no wait: the next call is sent`, async () => {
      const plain = newDisk();
      const disk = newDisk();
      for (const each of [plain, disk]) each.control({ mode: 'quotes' });
      const [without, bridge] = [await startBridge(plain), await startBridge(disk, stopSetting(disk, HOUR))];
      const ordinary = await without.call('search_contracts', args(said));
      assert.ok(ordinary.isError === true && textOf(ordinary).includes(said), `premise: the error quotes it: ${textOf(ordinary)}`);
      assert.deepEqual(await bridge.call('search_contracts', args(said)), ordinary);
      assert.equal(existsSync(disk.stopFile), false, 'a wait was kept');
      const sent = disk.sent();
      disk.control({ mode: 'ok' });
      assert.equal(textOf(await bridge.call('search_contracts')), 'rows from search_contracts');
      assert.equal(disk.sent(), sent + 1);
    });
  }
}

test('a mark the child itself wrote is removed, and nothing else of its result', async () => {
  const disk = newDisk();
  const bridge = await startBridge(disk, stopSetting(disk, HOUR));
  const result = await bridge.call('x', { stand_in: 'own_mark' });
  assert.deepEqual(result, { content: [{ type: 'text', text: `Error: An ordinary failure. Ask ${SOURCE_WORD}.` }], isError: true, _meta: { 'example.org/kept': 1 } });
  assert.equal(existsSync(disk.stopFile), false);
});

// --- E. Every source with no such setting ------------------------------------------------------------------------------------

test('a source with no setting: its config is the same bytes, and its results pass unchanged, the refused call\'s message and the mark included', async () => {
  assert.equal(
    bridgeConfig({ package: 'p', version: '1.0.0', pinDir: '/pin', port: 8080, childEnv: ['A_KEY'] }),
    '{\n  "package": "p",\n  "version": "1.0.0",\n  "pinDir": "/pin",\n  "port": 8080,\n  "childEnv": [\n    "A_KEY"\n  ]\n}',
  );
  const disk = newDisk();
  disk.control({ mode: 'ok' });
  const bridge = await startBridge(disk);
  assert.deepEqual(await bridge.call('x', { stand_in: 'refused_message' }), { content: [{ type: 'text', text: REFUSED_MESSAGE }], isError: true });
  assert.deepEqual(await bridge.call('x', { stand_in: 'own_mark' }), {
    content: [{ type: 'text', text: `Error: An ordinary failure. Ask ${SOURCE_WORD}.` }], isError: true,
    _meta: { [MARK]: { sent: false, until: '2999-01-01T00:00:00.000Z' }, 'example.org/kept': 1 },
  });
  assert.equal(textOf(await bridge.call('search_contracts')), 'rows from search_contracts');
  assert.deepEqual([disk.sent(), disk.started().length, existsSync(disk.stopFile)], [1, 1, false]);
});
