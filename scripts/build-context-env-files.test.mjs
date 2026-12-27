// The build context holds no environment file, whatever the file is called.
//
// THE RULE (`.dockerignore`, `docs/deploy.md` "Supplying your environment"). Configuration reaches a container when it
// runs, never when its image is built, so no environment file enters the build context: not `.env`, not its dotted
// variants, and not a file named `<anything>.env`, which is how the guide's own commands name the operator's file
// (`/path/to/your.env`). The guide also asks for that file outside the checkout.
//
// HOW IT IS READ. `excluded` below applies `.dockerignore` as the builder does: patterns are matched from the context
// root, a pattern that matches a directory covers what is under it, and the last matching line decides. It covers the
// syntax this file uses (`*`, `**/`, `!`, `#`) and fails on any other. Every name here is invented; the test opens no
// environment file. CI's `container image build` job builds the real image from the real filtered context.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const repo = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function parse(text) {
  return text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).map((line) => {
    const negated = line.startsWith('!');
    const pattern = negated ? line.slice(1) : line;
    assert.doesNotMatch(pattern, /[?[\]\\]/, `a pattern this test does not read: ${line}`);
    const source = pattern.split(/(\*\*\/|\*)/).map((part) =>
      part === '**/' ? '(?:.*/)?' : part === '*' ? '[^/]*' : part.replace(/[.+^${}()|]/g, '\\$&')).join('');
    return { negated, matches: new RegExp(`^${source}(?:/.*)?$`) };
  });
}

function excluded(path, patterns) {
  let out = false;
  for (const { negated, matches } of patterns) if (matches.test(path)) out = !negated;
  return out;
}

const PATTERNS = parse(repo('.dockerignore'));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);

test('the reader applies .dockerignore as the builder does, on paths whose answer is known', () => {
  for (const path of ['node_modules/x/index.js', 'docs/deploy.md', 'src/a/b.test.ts', 'scripts/preflight-env.mjs']) assert.ok(excluded(path, PATTERNS), path);
  for (const path of ['package.json', 'src/app/layout.tsx', 'scripts/check-standalone-assets.mjs', 'next-env.d.ts']) assert.ok(!excluded(path, PATTERNS), path);
});

test('no environment file enters the build context, by any of the names it goes by', () => {
  const names = ['.env', '.env.local', '.env.production', 'your.env', 'invented-instance.env', 'settings/invented.env', 'src/lib/invented.env', 'a/b/c/.env'];
  assert.deepEqual(names.filter((name) => !excluded(name, PATTERNS)), []);
});

test('the name the guide gives the operator\'s file is one the build context leaves out', () => {
  const named = [...new Set([...repo('docs/deploy.md').matchAll(/--env-file[= ]\/path\/to\/([\w.-]+)/g)].map(([, name]) => name))];
  assert.deepEqual(named, ['your.env']);
  assert.ok(named.every((name) => excluded(name, PATTERNS)));
});

test('the guide asks for the file outside the checkout, and the guide check writes its own there', () => {
  assert.match(repo('docs/deploy.md').replace(/\s+/g, ' '), /Keep that file outside the checkout/);
  assert.match(repo('scripts/self-hosting-guides.mjs'), /outside the checkout/);
});

test('no tracked file is named as an environment file, so the build loses nothing to the pattern', () => {
  assert.ok(tracked.includes('package.json'));
  assert.deepEqual(tracked.filter((path) => /\.env$/.test(path)), []);
});
