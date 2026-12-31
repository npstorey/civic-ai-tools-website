// #516 P7 — the privacy page and the publish dialog say the same thing about a
// hash-only record, in the same words.
//
// WHAT IS DRIVEN. The real dialog (`src/components/PublishEvidenceDialog.tsx`),
// mounted through `src/components/publish-dialog-test-harness.ts` as its own
// test (`publish-dialog-hash-only.test.ts`) mounts it, and the real facts module
// (`src/lib/privacy-facts.ts`). The words the dialog renders beside its
// hash-only choice, and beside its title field, are read from the dialog's
// rendered tree; the page's are its constants, and the statement the page
// builds must carry them. Either side changing alone fails here.
//
// WHY THE DIALOG IS RENDERED RATHER THAN READ AS SOURCE. The words are JSX
// text split across source lines; a source read would compare the file's
// layout, and would keep passing if the dialog moved the words into a
// variable this test did not know about.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types src/lib/privacy-hash-only-words.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
// Typed here because the installed `@types/node` predates `registerHooks`.
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..');

// The resolver the dialog's own test registers before the harness's hooks.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`#516 P7 hash-only words test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === '/api/records/signing-status') return Response.json({ signingConfigured: true, sealOnly: false });
  throw new TypeError(`the dialog asked for ${url}, which this test does not answer`);
}) as typeof fetch;

const { mountPublishDialog, textOf, fire } = await import(pathToFileURL(path.join(SRC, 'components', 'publish-dialog-test-harness.ts')).href);
const facts = await import('./privacy-facts.ts');

const PROPS = {
  queryText: 'A fixture question about noise reports',
  output: 'A fixture answer.',
  toolCalls: [],
  evidenceTrace: { resourceSpans: [] },
  model: 'fixture-fast',
  portal: 'data.example.org',
};

const dialog = await mountPublishDialog(PROPS);
await dialog.settle();

// UX-1 P1: the hash-only words render on the hash-only choice only while it is
// selected; while "Include full text" is selected (the default) they sit
// behind the Question text section's disclosure. Both places are read.
const hashSelected = await mountPublishDialog(PROPS);
await hashSelected.settle();
fire(hashSelected.inputLabelled('Hash only'), 'onChange');
await hashSelected.settle();

type Node = { type: unknown; props: { children?: unknown; name?: unknown; className?: unknown } };
const isNode = (n: unknown): n is Node => n !== null && typeof n === 'object' && !Array.isArray(n) && 'props' in (n as object);
/** Every element under `el`, in document order. */
function descendants(el: Node): Node[] {
  const out: Node[] = [];
  const walk = (n: unknown) => {
    if (Array.isArray(n)) { for (const c of n) walk(c); return; }
    if (!isNode(n)) return;
    out.push(n);
    walk(n.props.children);
  };
  walk(el.props.children);
  return out;
}
const classes = (el: Node) => String(el.props.className ?? '').split(/\s+/);

/** Collapse runs of whitespace: JSX text broken across lines renders single-spaced. */
const squash = (value: string) => value.replace(/\s+/g, ' ').trim();

/** The words on the hash-only choice, read while it is selected. */
function hashOnlyWords(): string {
  const label = hashSelected.elements().find((el: { type: unknown }) => el.type === 'label' && textOf(el).includes('Hash only'));
  assert.ok(label, 'the dialog has no hash-only choice');
  const text = squash(textOf(label));
  assert.ok(text.startsWith(facts.HASH_ONLY_CHOICE_LABEL), `the hash-only choice's label reads: ${text.slice(0, 40)}`);
  const words = text.slice(facts.HASH_ONLY_CHOICE_LABEL.length).trim();
  assert.ok(words.length > 0, 'the hash-only choice carries no words beside its label');
  return words;
}

/** The words behind the Question text section's disclosure, read while "Include full text" is selected. */
function hashOnlyWordsBehindDisclosure(): string {
  const section = (dialog.elements() as Node[]).find((el) => el.type === 'fieldset'
    && descendants(el).some((d) => d.type === 'input' && d.props.name === 'promptVisibility'));
  assert.ok(section, 'the dialog has no Question text section');
  const disclosures = descendants(section!).filter((el) => el.type === 'details' && classes(el).includes('ui-disclosure'));
  assert.equal(disclosures.length, 1, 'the Question text section does not carry one disclosure while full text is selected');
  const body = descendants(disclosures[0]).find((el) => classes(el).includes('ui-disclosure-body'));
  assert.ok(body, 'the disclosure has no body');
  return squash(textOf(body));
}

test("the page's hash-only words are the dialog's, word for word", () => {
  assert.equal(facts.HASH_ONLY_RECORD_WORDS, hashOnlyWords());
  assert.equal(facts.HASH_ONLY_RECORD_WORDS, hashOnlyWordsBehindDisclosure());
});

test("the page's title words are the dialog's, word for word", () => {
  assert.ok(
    squash(dialog.text()).includes(facts.RECORD_TITLE_IS_PUBLIC),
    `the dialog does not say: ${facts.RECORD_TITLE_IS_PUBLIC}`,
  );
});

// UX-2 PW2, criterion 5 (G0-4 B; the research check's S4 and S6, ruled by
// G0-10 R1, #729 comment 6690939748): both shared sentences name the saved
// item "analysis", on the page and in the dialog alike. Written out here, so
// the two sides moving together to other words still fails.
const S4_HASH_ONLY_RULED =
  'The analysis keeps a fingerprint of your question instead of its text. Anyone who knows or guesses the exact ' +
  'wording can confirm it matches. The answer, summary and data queries may still contain its words.';
const S6_TITLE_RULED = 'The title is public and becomes the address of the analysis.';

test('PW2 criterion 5 (S4, S6): the two shared sentences read their ruled words on the page and in the dialog', () => {
  assert.equal(facts.HASH_ONLY_RECORD_WORDS, S4_HASH_ONLY_RULED, 'the page\'s hash-only words');
  assert.equal(facts.RECORD_TITLE_IS_PUBLIC, S6_TITLE_RULED, 'the page\'s title words');
  assert.equal(hashOnlyWords(), S4_HASH_ONLY_RULED, 'the dialog\'s hash-only words');
  assert.ok(squash(dialog.text()).includes(S6_TITLE_RULED), `the dialog does not say: ${S6_TITLE_RULED}`);
});

// #550: a site that cannot sign publishes nothing and states neither (`privacy-cannot-sign.test.ts`), so the pair is set.
test('the page states both, with nothing configured but the signing pair', () => {
  const pair = {
    PUBLISHER_SIGNING_KEY: 'fixture', // gitleaks:allow
    PUBLISHER_KEY_ID: 'fixture',
  };
  const saved = Object.fromEntries(Object.keys(pair).map((name) => [name, process.env[name]]));
  Object.assign(process.env, pair);
  let sections: { statements: { id: string; parts: unknown[] }[] }[];
  try {
    sections = facts.buildPrivacySections(null);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  const statements = sections.flatMap((section) => section.statements);
  const said =(id: string) => statements.find((s) => s.id === id)?.parts.filter((p): p is string => typeof p === 'string').join('') ?? '';
  assert.ok(said('prompt-text').includes(facts.HASH_ONLY_RECORD_WORDS), `the page's hash-only statement reads: ${said('prompt-text')}`);
  assert.equal(said('record-title'), facts.RECORD_TITLE_IS_PUBLIC);
});
