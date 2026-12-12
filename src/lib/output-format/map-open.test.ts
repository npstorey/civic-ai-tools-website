// OF4 criterion 3 (Sprint OF-1, website #810), the page's half: what one click does (`openMapOnProvider`, shape (i),
// the seat's 7607899116, ruling 1). The window and `fetch` are fakes that record every call in order, so "the blank tab
// opens before the post" and "one click, one post" are read, not assumed. A real browser's popup blocker is the
// headless Chromium drive's (G0b) and the staging demo's.
//
// WHAT MAKES EACH CASE ABLE TO FAIL. Every outcome is driven from the same click with one answer changed, and each
// asserts the tab's fate (navigated, or closed) as well as the outcome, so a handler that left a blank tab open, or
// navigated it on a refusal, fails.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// By a computed path, so this file typechecks before the module exists.
const mod = (await import(pathToFileURL(path.join(HERE, 'map-open.ts')).href).catch(() => null)) as {
  openMapOnProvider?: (target: unknown, deps: unknown) => Promise<string>;
  MAP_SEND_ROUTE?: string;
} | null;

interface FakeTab { opener: unknown; location: { href: string }; closed: boolean; close(): void }
function harness(answer: (() => Promise<{ status: number; body: unknown }>) | 'network' | 'never', options: { noTab?: boolean } = {}) {
  const log: string[] = [];
  const posts: Array<{ url: string; init: RequestInit }> = [];
  const tab: FakeTab = { opener: { fake: 'opener' }, location: { href: 'about:blank' }, closed: false, close() { this.closed = true; log.push('close'); } };
  const deps = {
    open: (url: string, target: string) => { log.push(`open ${url} ${target}`); return options.noTab ? null : tab; },
    fetch: (url: string, init: RequestInit) => {
      log.push(`post ${url}`);
      posts.push({ url, init });
      if (answer === 'network') return Promise.reject(new TypeError('fixture: network'));
      if (answer === 'never') {
        return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      }
      return answer().then(({ status, body }) => ({ status, json: async () => body }));
    },
    boundMs: 80,
  };
  return { log, posts, tab, deps };
}
const answering = (status: number, body: unknown) => async () => ({ status, body });
function open() {
  assert.equal(typeof mod?.openMapOnProvider, 'function', 'map-open.ts has no openMapOnProvider');
  return mod!.openMapOnProvider!;
}
const LINK = 'https://squidmaps.io/m/fixture';

test('OF4 criterion 3 (red): a blank tab opens at the click, its opener cut, before the one post; on "opened" it goes to the link', async () => {
  const h = harness(answering(200, { outcome: 'opened', url: LINK }));
  const outcome = await open()({ run: 'a'.repeat(64) }, h.deps);
  assert.equal(outcome, 'opened');
  assert.deepEqual(h.log, ['open about:blank _blank', `post ${mod!.MAP_SEND_ROUTE}`], 'the tab did not open before the post, or more happened');
  assert.equal(h.tab.opener, null, 'the opener was not cut');
  assert.equal(h.tab.location.href, LINK);
  assert.equal(h.tab.closed, false);
  assert.equal(h.posts.length, 1);
  assert.equal(h.posts[0].init.method, 'POST');
  assert.equal(h.posts[0].init.body, JSON.stringify({ run: 'a'.repeat(64) }), 'the post names anything but the kept map');
});

test('OF4 criterion 3 (red): a record\'s click names the record and nothing else', async () => {
  const h = harness(answering(200, { outcome: 'opened', url: LINK }));
  await open()({ record: 'fixture-slug' }, h.deps);
  assert.equal(h.posts[0].init.body, JSON.stringify({ record: 'fixture-slug' }));
});

const ENDINGS: Array<[string, Parameters<typeof harness>[0], string]> = [
  ['the provider\'s limit (429, busy)', answering(429, { outcome: 'busy' }), 'busy'],
  ['a run\'s map the site no longer keeps (404, not-kept)', answering(404, { outcome: 'not-kept' }), 'swept'],
  ['a failure (502, failed)', answering(502, { outcome: 'failed' }), 'failed'],
  ['a refusal (403, refused)', answering(403, { outcome: 'refused' }), 'failed'],
  ['an "opened" carrying a link that is not https', answering(200, { outcome: 'opened', url: 'http://squidmaps.io/m/x' }), 'failed'],
  ['an answer that is not JSON', async () => ({ status: 200, body: undefined }), 'failed'],
  ['a network failure', 'network', 'failed'],
  ['a wait past the bound', 'never', 'failed'],
];
for (const [name, answer, expected] of ENDINGS) {
  test(`OF4 criterion 3 (red): ${name} closes the blank tab and ends "${expected}"`, async () => {
    const h = harness(answer);
    const outcome = await open()({ run: 'a'.repeat(64) }, h.deps);
    assert.equal(outcome, expected);
    assert.equal(h.tab.closed, true, 'the blank tab was left open');
    assert.equal(h.tab.location.href, 'about:blank', 'the tab was sent somewhere on a refusal');
    assert.equal(h.posts.length, 1, 'more than one post for one click');
  });
}

test('OF4 criterion 3 (red): when no tab could open at the click, an "opened" answer ends "failed", and nothing else opens', async () => {
  const h = harness(answering(200, { outcome: 'opened', url: LINK }), { noTab: true });
  const outcome = await open()({ run: 'a'.repeat(64) }, h.deps);
  assert.equal(outcome, 'failed');
  assert.deepEqual(h.log, ['open about:blank _blank', `post ${mod!.MAP_SEND_ROUTE}`]);
});
