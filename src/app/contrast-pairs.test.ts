/**
 * Guard: four colour pairs meet WCAG 2.2 AA contrast (#876).
 *
 * Each ratio is computed from the values the shipped stylesheet declares, by
 * the WCAG relative-luminance formula: a token is resolved through its `var()`
 * chain in `:root`, and a drawn colour is read from the rule that draws it, so
 * a rule that stops reading the token fails here as surely as a token whose
 * value drifts.
 *
 *  1. `--text-muted` on `--card-background`: muted text on a card fill, 4.5:1.
 *  2. `--error` on white: error text, 4.5:1.
 *  3. The `.ui-field` input, textarea and select border on the field's own
 *     background (white): the boundary of a form control, 3:1 (1.4.11).
 *  4. A visited link against an unvisited one (`a:visited` against `a`): they
 *     must differ by more than hue (1.4.1). Browsers apply only colour
 *     properties to `:visited`, so the difference has to be a lightness step.
 *     3:1 against `--accent` is out of reach for any colour that is also
 *     4.5:1 text on white: lighter needs a luminance of at least 0.397, which
 *     4.5:1 on white caps at 0.183, and the darkest colour, black, is 2.98:1.
 *     The step asserted here is 2.5:1, with the visited colour still 4.5:1 on
 *     white and on a card fill.
 *
 * WHAT IS COMPARED: the stylesheet's own defaults. `--accent` is also written
 * at runtime from `SITE_BRAND_ACCENT` (src/lib/brand-config.ts); pair 4 is
 * computed against the default accent only.
 *
 * Run with: npm test
 *   (or: node --test --experimental-strip-types src/app/contrast-pairs.test.ts)
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GLOBALS_CSS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'globals.css');
const CSS = fs.readFileSync(GLOBALS_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The `:root` block's custom properties, by name. */
function rootProperties(): Map<string, string> {
  const root = /(?:^|[\s}]):root\s*\{([^}]*)\}/.exec(CSS);
  assert.ok(root, 'globals.css has a :root block');
  const out = new Map<string, string>();
  for (const m of root[1].matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

const ROOT = rootProperties();

/** A value resolved through `var()` until it is a `#RRGGBB` or `#RGB` literal. */
function resolve(value: string, seen: string[] = []): string {
  const v = value.trim();
  const ref = /^var\(\s*(--[a-zA-Z0-9-]+)\s*\)$/.exec(v);
  if (ref) {
    assert.ok(!seen.includes(ref[1]), `var() cycle through ${ref[1]}`);
    const next = ROOT.get(ref[1]);
    assert.ok(next !== undefined, `${ref[1]} is defined in :root`);
    return resolve(next, [...seen, ref[1]]);
  }
  if (v.toLowerCase() === 'white') return '#FFFFFF';
  assert.match(v, /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, `"${v}" resolves to a hex colour`);
  return v;
}

/** The declarations of the top-level rule whose selector list is exactly `selector`. */
function ruleDeclarations(selector: string): Map<string, string> {
  const want = selector.replace(/\s+/g, ' ').trim();
  for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].replace(/\s+/g, ' ').trim() !== want) continue;
    const out = new Map<string, string>();
    for (const d of m[2].matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)) out.set(d[1], d[2].trim());
    return out;
  }
  assert.fail(`globals.css has a rule for "${want}"`);
}

/** The colour in a `border` shorthand (`1px solid <colour>`). */
function borderColour(shorthand: string): string {
  const colour = /(var\([^)]*\)|#[0-9a-fA-F]{3,6}\b|white)/.exec(shorthand);
  assert.ok(colour, `"${shorthand}" names a colour`);
  return colour[1];
}

function luminance(hex: string): number {
  const h = hex.slice(1);
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function atLeast(fg: string, bg: string, min: number, what: string) {
  const r = ratio(fg, bg);
  assert.ok(r >= min, `${what}: ${fg} against ${bg} is ${r.toFixed(2)}:1, needs ${min}:1`);
}

const FIELD_SELECTOR = '.ui-field input, .ui-field textarea, .ui-field select';

test('the luminance formula reads the WCAG reference values', () => {
  assert.equal(ratio('#000000', '#FFFFFF').toFixed(2), '21.00');
  assert.equal(ratio('#757575', '#FFFFFF').toFixed(2), '4.61');
  assert.equal(ratio('#103FEF', '#FFFFFF').toFixed(2), '7.05');
});

test('--text-muted on --card-background is at least 4.5:1', () => {
  atLeast(resolve('var(--text-muted)'), resolve('var(--card-background)'), 4.5, 'muted text on a card fill');
});

test('--text-muted on white stays at least 4.5:1', () => {
  atLeast(resolve('var(--text-muted)'), '#FFFFFF', 4.5, 'muted text on white');
});

test('--error as text on white is at least 4.5:1', () => {
  atLeast(resolve('var(--error)'), '#FFFFFF', 4.5, 'error text on white');
});

test('the .ui-field input, textarea and select border is at least 3:1 on the field background', () => {
  const rule = ruleDeclarations(FIELD_SELECTOR);
  const border = rule.get('border');
  assert.ok(border, `${FIELD_SELECTOR} declares a border`);
  const background = rule.get('background-color');
  assert.ok(background, `${FIELD_SELECTOR} declares a background-color`);
  atLeast(resolve(borderColour(border)), resolve(background), 3, 'form field border');
});

test('a visited link differs from an unvisited one by a lightness step, and stays readable', () => {
  const unvisited = ruleDeclarations('a').get('color');
  const visited = ruleDeclarations('a:visited').get('color');
  assert.ok(unvisited && visited, 'a and a:visited each declare a color');
  atLeast(resolve(visited), resolve(unvisited), 2.5, 'visited against unvisited link');
  atLeast(resolve(visited), '#FFFFFF', 4.5, 'visited link on white');
  atLeast(resolve(visited), resolve('var(--card-background)'), 4.5, 'visited link on a card fill');
});
