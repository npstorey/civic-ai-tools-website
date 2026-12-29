// The record page's heading over its actions follows the layout the page is drawn under, and follows it again when the
// reader changes the page order (npstorey/civic-ai-tools#399).
//
// The real `AnswerView` and the real heading, mounted on `src/components/sources/surface-test-harness.ts`; the change is
// the foot's own `<select>`. What the record page hands the view is `record-page-layout.test.ts`'s.
//
// Run with: npm test (or node --test --experimental-strip-types src/components/answer-view/actions-heading.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import type { LayoutPayload } from '@typedstandards/produce-core';
import { CONSENT_SURFACE_STUBS, SRC, h, mount, registerSurfaceHooks, sessions, textOf } from '../sources/surface-test-harness.ts';
import { recordInput } from './page-order-fixture.ts';
import { ANSWER_FIRST, ENVELOPE_ORDER } from '../../lib/answer-layout/index.ts';
import { ANSWER_FIRST_V2 } from '../../lib/answer-layout/version-2-layouts-fixture.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const AnswerView = (await load('components/answer-view/AnswerView.tsx')).default as ComponentType<Record<string, unknown>>;
const AnswerLayoutsProvider = (await load('components/answer-view/AnswerLayoutsProvider.tsx')).AnswerLayoutsProvider as ComponentType<Record<string, unknown>>;
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');

const HEADING = 'components/answer-view/ActionsHeading.tsx';
const id = (l: LayoutPayload) => `${l.name}@${l.version}`;

test('(h) the heading is the layout\'s: the new words under version 3, the old under an earlier one, and it follows the reader\'s change', async () => {
  assert.ok(fs.existsSync(path.join(SRC, HEADING)), 'the heading reads the layout');
  const ActionsHeading = (await load(HEADING)).default as ComponentType;
  assert.equal(ANSWER_FIRST.rendererVersion, 'answer-view/3', 'premise: the built-in is version 3');
  const actions = h('section', null, h('h2', { 'data-part': 'fixture-heading' }, h(ActionsHeading)));
  const offered = [ANSWER_FIRST, ENVELOPE_ORDER, ANSWER_FIRST_V2];
  const page = await mount(h(AnswerLayoutsProvider, { value: { default: ANSWER_FIRST, offered } }, h(AnswerView, { model: adaptRecord(recordInput()), sectionHeading: 'h2', actions })));
  await page.settle();
  const heading = () => textOf(page.elements().find((el) => el.props['data-part'] === 'fixture-heading')!);
  const choose = async (layout: LayoutPayload) => {
    await page.type(page.elements().find((el) => el.type === 'select')!, id(layout));
    await page.settle();
  };
  assert.equal(heading(), 'Check, download or share');
  await choose(ANSWER_FIRST_V2);
  assert.equal(heading(), 'Actions');
  await choose(ENVELOPE_ORDER);
  assert.equal(heading(), 'Check, download or share');
  page.unmount();
});
