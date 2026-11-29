/**
 * No server file calls a `'use client'` export (S4 W2d fix round 1, npstorey/civic-ai-tools#335).
 *
 * WHY A TEST. Next compiles a module that starts with `'use client'` into client references when a server module imports
 * it: a component imported that way can be rendered, and its props passed, but a function imported that way cannot be
 * called on the server. The call throws ("Attempted to call X() from the server but X is on the client") and the page
 * answers 500. W2d's `/settings` page called `tabFromQuery`, exported from the client module `SettingsOverlay.tsx`,
 * and every gate was green while a direct load of `/settings` answered 500: under `node --test` the directive is a
 * string and nothing else, so a test that calls the page in Node cannot see the boundary. This scan reads the source
 * for the shape instead.
 *
 * WHAT IS SCANNED. The universe is derived, not listed: `git ls-files src/app`, every tracked file there whose name
 * matches /\.(c|m)?[jt]sx?$/ and not /\.test\./. A file whose first statement is not the `'use client'` directive is a
 * server file. Each of its static imports is resolved (`@/` to `src/`, and relative paths) to a tracked source file; a
 * module whose first statement is `'use client'` is a client module. Every value binding imported from a client module
 * (a default, a named binding or a namespace; `import type` and `type` specifiers are skipped) is looked up in the
 * server file's code, with comments and string contents blanked: a call (`name(`), a member call (`name.x(`), or `new
 * name(` is a finding. Rendering it (`<name`) and passing it (`prop={name}`) are not.
 *
 * A file that exists but has not been `git add`ed is not tracked and is not scanned; it is seen once it is staged. If
 * git cannot answer, the scan throws rather than scanning something narrower.
 *
 * BLIND SPOTS, stated so a green is not read for more than it says.
 *   - Only files under `src/app/` are server files here. A server module elsewhere (`src/lib/`, say) that calls a client
 *     export, and a server file that reaches a client export through such a module, are not seen.
 *   - A file under `src/app/` without the directive that is only ever imported by client code is a client module in
 *     the build; it is still scanned as a server file, so a finding there may be one the build would not make.
 *   - Imports from packages (bare specifiers) are not resolved: a package's client export called on the server is not
 *     seen. Neither is a dynamic `import()`, a `require`, or a re-export (`export … from`), which calls nothing here.
 *   - A client export read as a value on the server (a constant, or a property of one) is not a call, and is not seen,
 *     although on the server it is a client reference and not the value. Nor is a call made through an alias assigned
 *     from the binding (`const f = name; f()`).
 *   - The source is read as text, not parsed: a call inside a template literal's `${}` is blanked with the literal and
 *     not seen, and a quote inside a regular expression literal or in JSX text ("Don't") can make the reader take code
 *     for a string, so a call after it may not be seen.
 *
 * Run with: npm test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SOURCE = /\.(c|m)?[jt]sx?$/;
const TEST = /\.test\.(c|m)?[jt]sx?$/;
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];

/** Every tracked file under `dir`, from git; throws when git cannot answer. */
function tracked(dir: string): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', dir], { cwd: REPO_ROOT, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

/** The source with comments and the contents of string and template literals replaced by spaces (lengths kept). */
export function blank(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? src.length : end;
      out += ' '.repeat(stop - i);
      i = stop;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out += c + src.slice(i + 1, j).replace(/[^\n]/g, ' ') + c;
      i = j + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Whether the module's first statement is the `'use client'` directive. */
export function isClientModule(src: string): boolean {
  const lead = src.replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, '');
  return /^(['"])use client\1/.test(lead);
}

interface Import { specifier: string; names: string[] }

/** The value bindings of each static import (type-only imports and specifiers left out). */
export function importsOf(src: string): Import[] {
  const found: Import[] = [];
  for (const m of src.matchAll(/(^|[\n;])\s*import\s+(?!type\s)([\s\S]*?)\s+from\s+(['"])([^'"]+)\3/g)) {
    const clause = m[2];
    const names: string[] = [];
    const braces = /\{([\s\S]*?)\}/.exec(clause);
    const outside = clause.replace(/\{[\s\S]*?\}/, '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of outside) {
      const ns = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part);
      if (ns) names.push(ns[1]);
      else if (/^[A-Za-z_$][\w$]*$/.test(part)) names.push(part);
    }
    if (braces) {
      for (const spec of braces[1].split(',').map((s) => s.trim()).filter(Boolean)) {
        if (/^type\s/.test(spec)) continue;
        const local = /\sas\s+([A-Za-z_$][\w$]*)$/.exec(spec)?.[1] ?? spec;
        if (/^[A-Za-z_$][\w$]*$/.test(local)) names.push(local);
      }
    }
    found.push({ specifier: m[4], names });
  }
  return found;
}

/** The uses of `name` in (blanked) code that call it: `name(`, `name.x(`, `new name(`. */
export function callsOf(code: string, name: string): string[] {
  const esc = name.replace(/\$/g, '\\$');
  const call = new RegExp(`(?<![\\w$.])(new\\s+)?${esc}(\\s*\\.\\s*[A-Za-z_$][\\w$]*)*\\s*\\(`, 'g');
  return [...code.matchAll(call)].map((m) => m[0].replace(/\s+/g, ''));
}

/** Resolves an import of `from` (repository-relative) to a repository-relative file, or null for a package. */
function resolve(from: string, specifier: string, exists: (p: string) => boolean): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = join('src', specifier.slice(2));
  else if (specifier.startsWith('.')) base = normalize(join(dirname(from), specifier));
  else return null;
  for (const ext of EXTENSIONS) if (exists(base + ext)) return base + ext;
  return null;
}

export interface Finding { file: string; module: string; name: string; calls: string[] }

/** Every server file in `files` that calls a value it imports from a client module, given a reader of sources. */
export function findServerCallsToClient(files: string[], read: (p: string) => string | null): Finding[] {
  const findings: Finding[] = [];
  const exists = (p: string) => read(p) !== null;
  for (const file of files) {
    const src = read(file);
    if (src === null || isClientModule(src)) continue;
    const code = blank(src);
    for (const { specifier, names } of importsOf(src)) {
      const target = resolve(file, specifier, exists);
      if (target === null) continue;
      const targetSrc = read(target);
      if (targetSrc === null || !isClientModule(targetSrc)) continue;
      // The import statement itself is not a use: count calls in the code with every import line blanked.
      const body = code.replace(/(^|[\n;])\s*import\s[\s\S]*?\sfrom\s+(['"])\s*\2/g, (s) => s.replace(/[^\n]/g, ' '));
      for (const name of names) {
        const calls = callsOf(body, name);
        if (calls.length > 0) findings.push({ file, module: target, name, calls });
      }
    }
  }
  return findings;
}

/** A tracked file under `src/` (an import resolves only to one), read from the working tree; null otherwise. */
const TRACKED_SRC = new Set(tracked('src'));
const readRepo = (p: string): string | null => {
  const full = join(REPO_ROOT, p);
  return TRACKED_SRC.has(p) && existsSync(full) ? readFileSync(full, 'utf8') : null;
};

test('premise: the scan reads the tracked server files under src/app, and sees a client module when one is imported', () => {
  const files = tracked('src/app').filter((f) => SOURCE.test(f) && !TEST.test(f));
  assert.ok(files.length > 50, `only ${files.length} tracked source files under src/app`);
  const server = files.filter((f) => { const s = readRepo(f); return s !== null && !isClientModule(s); });
  assert.ok(server.includes('src/app/(app)/settings/page.tsx'), 'the settings page is not read as a server file');
  assert.ok(server.includes('src/app/layout.tsx'), 'the root layout is not read as a server file');
  const settingsImports = importsOf(readRepo('src/app/(app)/settings/page.tsx') ?? '');
  const overlay = settingsImports.find((i) => i.specifier === '@/components/settings/SettingsOverlay');
  assert.ok(overlay, 'the settings page no longer imports the overlay: re-read this premise');
  assert.equal(isClientModule(readRepo('src/components/settings/SettingsOverlay.tsx') ?? ''), true, "the overlay is not read as a 'use client' module");
});

test('the instrument can fail: a server file that calls a client function is found; one that renders a client component is not', () => {
  const sources: Record<string, string> = {
    'src/components/fixture/Widget.tsx': "'use client';\nexport function pick(v: string) { return v; }\nexport default function Widget() { return null; }\nexport type Kind = 'a';\n",
    'src/app/fixture/calls/page.tsx': "import Widget, { pick, type Kind } from '@/components/fixture/Widget';\n// pick('in a comment') is not a call\nexport default function Page() { const k: Kind = 'a'; const label = 'pick(x)'; return <Widget value={pick(k)} label={label} />; }\n",
    'src/app/fixture/renders/page.tsx': "import Widget, { pick } from '@/components/fixture/Widget';\nexport default function Page() { return <Widget onPick={pick} />; }\n",
    'src/app/fixture/client/page.tsx': "'use client';\nimport { pick } from '@/components/fixture/Widget';\nexport default function Page() { return pick('x'); }\n",
    'src/app/fixture/relative/page.tsx': "import * as W from '../../../components/fixture/Widget';\nexport default function Page() { return W.pick('x'); }\n",
  };
  const read = (p: string) => sources[p] ?? null;
  const found = findServerCallsToClient(Object.keys(sources), read);
  assert.deepEqual(found.map((f) => `${f.file} ${f.name} ${f.calls.join(',')}`), [
    'src/app/fixture/calls/page.tsx pick pick(',
    'src/app/fixture/relative/page.tsx W W.pick(',
  ]);
});

test("no server file under src/app calls a value it imports from a 'use client' module (the call throws on the server, and the page answers 500)", () => {
  const files = tracked('src/app').filter((f) => SOURCE.test(f) && !TEST.test(f));
  const found = findServerCallsToClient(files, readRepo);
  assert.deepEqual(
    found.map((f) => `${f.file} calls ${f.name} [${f.calls.join(' ')}], exported from the client module ${f.module}`),
    [],
    "a server file calls a 'use client' export; move the function to a module without the directive and import it from there",
  );
});
