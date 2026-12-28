// The run's controls (progress, error, cut-short banner, publish, footer), read as source (npstorey/civic-ai-tools#399):
//
//  1. ONE COMPONENT PER CONTROL. Each control's words are written in its own file and in neither mode's. That both modes
//     render it is `run-controls-driven.test.ts`'s.
//  2. NO HARD-CODED COLOUR in the five controls or in the files that place them, comments left out. `ResponsePanel.tsx`
//     keeps three washes of the comparison panel's own look, which are named here; its error block is the shared one.
//  3. THE RATIOS, computed from the values `globals.css` declares, by the WCAG relative-luminance formula: 4.5:1 for text
//     on its own ground, 3:1 for a mark. Every token the controls name is in the table or in the list of edges that
//     carry no meaning, so a colour added later is computed or fails here.
//
// Not measured: the colours of the steps themselves (`ProgressLog.tsx`, the answer view), and an instance's own accent
// (`SITE_BRAND_ACCENT`), which is configuration.
//
// Run with: npm test (or node --test --experimental-strip-types src/components/shared/run-controls-colours.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Each control's file, and words only it may write. */
const CONTROLS = {
  progress: { file: 'components/shared/RunProgress.tsx', words: 'Working on your answer' },
  error: { file: 'components/shared/RunError.tsx', words: 'role="alert"' },
  'cut-short': { file: 'components/shared/CutShortBanner.tsx', words: 'cut short due to token limits' },
  publish: { file: 'components/shared/PublishControl.tsx', words: 'Sign in to publish' },
  footer: { file: 'components/shared/RunFooter.tsx', words: 'AI-generated analysis may contain errors' },
} as const;

/** The files that place the controls: the query surface, each mode's own, and the comparison's panel. */
const CALLERS = [
  'components/shared/QuerySurface.tsx',
  'components/shared/McpResponseDisplay.tsx',
  'components/notebook/NotebookOutput.tsx',
  'components/notebook/NotebookProgress.tsx',
  'components/ResponsePanel.tsx',
];

/** The comparison panel's own look: its header's wash and its two "training data only" notes. */
const PANEL_LOOK = ['rgba(0, 183, 3, 0.1)', 'rgba(255, 179, 32, 0.08)', 'rgba(255, 179, 32, 0.08)'];

/** A file's code, comments left out (a `//` inside a string or an address is kept: it follows a colon or a quote). */
function code(rel: string): string {
  const file = path.join(SRC, rel);
  assert.ok(fs.existsSync(file), `${rel} exists`);
  return fs.readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

test('(a) each control is one component: its words are in its own file, once, and in neither mode\'s', () => {
  for (const [control, { file, words }] of Object.entries(CONTROLS)) {
    assert.ok(code(file).includes(words), `${file} writes the ${control} control's words`);
    const others = [...CALLERS, ...Object.values(CONTROLS).map((c) => c.file).filter((f) => f !== file)];
    assert.deepEqual(others.filter((f) => code(f).includes(words)), [], `no other file writes "${words}"`);
  }
});

/** A colour written as itself: a hex, a function of numbers, or a name in a style value. */
const COLOUR = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|\b(?:rgba?|hsla?|oklch|oklab|color-mix)\((?!\s*var\()[^)]*\)|(?<=['"]\s*|:\s*|\s)(?:white|black|red|green|blue|orange|yellow|gr[ae]y)(?=\s*['";])/g;

test('(c) the pattern reads a colour in each form it is written in, and no token', () => {
  const read = (s: string) => s.match(COLOUR) ?? [];
  assert.deepEqual(read(`color: '#666', b: '#e6a817', c: 'rgba(230, 168, 23, 0.08)', d: 'white', e: '1px solid #c89b00'`), ['#666', '#e6a817', 'rgba(230, 168, 23, 0.08)', 'white', '#c89b00']);
  assert.deepEqual(read(`'var(--white)', 'rgba(var(--caution-rgb), 0.08)', 'transparent', '/project#run-it-yourself', "whiteSpace: 'nowrap'"`), []);
});

for (const file of [...Object.values(CONTROLS).map((c) => c.file), ...CALLERS]) {
  test(`(c) no hard-coded colour in ${file}`, () => {
    const found = code(file).split('\n').flatMap((line, i) => (line.match(COLOUR) ?? []).map((colour) => ({ line: i + 1, colour })));
    const kept = file === 'components/ResponsePanel.tsx' ? PANEL_LOOK : [];
    assert.deepEqual(found.map((f) => f.colour), kept, found.map((f) => `${file}:${f.line} ${f.colour}`).join('\n'));
  });
}

// --- The ratios -------------------------------------------------------------------------------------------------

const ROOT = new Map(
  [...(/(?:^|[\s}]):root\s*\{([^}]*)\}/.exec(fs.readFileSync(path.join(SRC, 'app/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')) as RegExpExecArray)[1]
    .matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const),
);
type Rgb = [number, number, number];

function token(name: string): Rgb {
  const value = ROOT.get(name);
  assert.ok(value !== undefined, `${name} is defined in globals.css`);
  const ref = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value);
  if (ref) return token(ref[1]);
  assert.match(value, /^#[0-9a-fA-F]{6}$/, `${name} resolves to a hex colour`);
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
}
/** A token's wash at `alpha` over a ground. */
const wash = (name: string, alpha: number, ground: Rgb): Rgb => token(name).map((c, i) => c * alpha + ground[i] * (1 - alpha)) as Rgb;
const darker = (colour: Rgb, by: number): Rgb => colour.map((c) => c * by) as Rgb;

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const page = () => token('--background');
const CAUTION_WASH = 0.08;
const CAUTION_HOVER = 0.12;
const SUCCESS_WASH = 0.05;
const ACCENT_HOVER = 0.06;

/** Every pair the controls draw: what it is, the colour, its ground, and the ratio it needs. */
const PAIRS: [string, string, () => Rgb, () => Rgb, number][] = [
  ['progress', 'heading', () => token('--text-primary'), () => token('--white'), 4.5],
  ['progress', 'elapsed time, detail line, a row not reached, "Connecting..."', () => token('--text-muted'), () => token('--white'), 4.5],
  ['progress', 'sentence and rows', () => token('--text-secondary'), () => token('--white'), 4.5],
  ['progress', 'the check on a finished row', () => token('--white'), () => token('--success'), 4.5],
  ['progress', 'a finished row\'s mark', () => token('--success'), () => token('--white'), 3],
  ['progress', 'the active row\'s mark', () => token('--accent'), () => token('--white'), 3],
  ['progress', 'the mark of a row not reached', () => token('--border-field'), () => token('--white'), 3],
  ['error', 'sentence', () => token('--text-primary'), () => token('--white'), 4.5],
  ['error', 'reference and the fold\'s label', () => token('--text-secondary'), () => token('--white'), 4.5],
  ['error', 'error output', () => token('--text-primary'), () => token('--card-background'), 4.5],
  ['error', 'border', () => token('--error'), () => token('--white'), 3],
  ['error', 'button label', () => token('--accent'), () => token('--white'), 4.5],
  ['cut-short', 'text on its wash', () => token('--caution-text'), () => wash('--caution', CAUTION_WASH, page()), 4.5],
  ['cut-short', 'button label while pointed at', () => token('--caution-text'), () => wash('--caution', CAUTION_HOVER, wash('--caution', CAUTION_WASH, page())), 4.5],
  ['cut-short', 'edge and button outline', () => token('--caution-mark'), () => wash('--caution', CAUTION_WASH, page()), 3],
  ['publish', 'label', () => token('--accent'), page, 4.5],
  ['publish', 'label while pointed at', () => token('--accent'), () => wash('--accent', ACCENT_HOVER, page()), 4.5],
  ['publish', 'note', () => token('--text-muted'), page, 4.5],
  ['footer', 'Copy and Notebook', () => token('--text-muted'), page, 4.5],
  ['footer', '"Copied"', () => token('--success'), page, 4.5],
  ['footer', 'headline on the wash', () => token('--text-secondary'), () => wash('--success', SUCCESS_WASH, page()), 4.5],
  ['footer', 'time, tokens and who measured on the wash', () => token('--text-muted'), () => wash('--success', SUCCESS_WASH, page()), 4.5],
  ['footer', '"(limit reached)" on the wash', () => token('--caution-text'), () => wash('--success', SUCCESS_WASH, page()), 4.5],
  ['footer', 'label on the thinking segment', () => token('--white'), () => token('--timing-model'), 4.5],
  ['footer', 'label on the retrieval segment', () => token('--white'), () => token('--timing-data'), 4.5],
  ['footer', 'label on the thinking segment while pointed at', () => token('--white'), () => darker(token('--timing-model'), 0.9), 4.5],
  ['footer', 'label on the retrieval segment while pointed at', () => token('--white'), () => darker(token('--timing-data'), 0.9), 4.5],
  ['footer', 'thinking segment on the wash', () => token('--timing-model'), () => wash('--success', SUCCESS_WASH, page()), 3],
  ['footer', 'retrieval segment on the wash', () => token('--timing-data'), () => wash('--success', SUCCESS_WASH, page()), 3],
  ['footer', 'the focus outline inside a segment', () => token('--white'), () => token('--timing-data'), 3],
  ['footer', 'the narrow screen\'s label', () => token('--white'), () => token('--neutral-20'), 4.5],
  ['footer', 'accuracy line', () => token('--text-muted'), page, 4.5],
];

for (const control of Object.keys(CONTROLS)) {
  test(`(i) ${control}: every text is at least 4.5:1 on its ground and every mark 3:1`, () => {
    const short = PAIRS.filter(([of]) => of === control).flatMap(([, what, fg, bg, min]) => {
      const r = ratio(fg(), bg());
      return r >= min ? [] : [`${what}: ${r.toFixed(2)}:1, needs ${min}:1`];
    });
    assert.deepEqual(short, []);
  });
}

/** Names the table reads, and edges and rules that carry no meaning a reader needs. */
const COMPUTED = new Set([
  '--text-primary', '--text-secondary', '--text-muted', '--white', '--success', '--success-rgb', '--accent', '--accent-rgb', '--border-field', '--error',
  '--card-background', '--caution-text', '--caution-mark', '--caution-rgb', '--timing-model', '--timing-data', '--neutral-20',
]);
const NO_MEANING = new Set(['--border-color']);

test('(i) every token the controls name is defined, and is in the table or is an edge that carries no meaning', () => {
  for (const file of [...Object.values(CONTROLS).map((c) => c.file), 'components/notebook/NotebookProgress.tsx']) {
    for (const [, name] of code(file).matchAll(/var\((--[a-zA-Z0-9-]+)\)/g)) {
      assert.ok(ROOT.has(name), `${file} names ${name}, which globals.css does not define`);
      assert.ok(COMPUTED.has(name) || NO_MEANING.has(name), `${file} names ${name}, which no ratio here covers`);
    }
  }
});

test('(i) each wash is drawn at the strength the table computes', () => {
  const alphas = (file: string, name: string) => [...code(file).matchAll(new RegExp(`rgba\\(var\\(--${name}-rgb\\),\\s*([0-9.]+)\\)`, 'g'))].map((m) => Number(m[1]));
  const strongest = (file: string, name: string) => Math.max(0, ...alphas(file, name));
  assert.deepEqual([...new Set(alphas(CONTROLS['cut-short'].file, 'caution'))].sort(), [CAUTION_WASH, CAUTION_HOVER]);
  assert.equal(strongest(CONTROLS.footer.file, 'success'), SUCCESS_WASH);
  assert.equal(strongest(CONTROLS.publish.file, 'accent'), ACCENT_HOVER);
});
