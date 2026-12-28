// The two built-in layouts at version 2 (`answer-view/2`), written out for the tests that hold what version 2 draws:
// the site shipped them until version 3 (npstorey/civic-ai-tools#399), and a layout of an earlier renderer version is
// drawn as it was. A golden or a digest captured under them is compared under them.
//
// Test data only: `BUILT_IN_LAYOUTS` holds the current versions, and no source module reads this file.
// `answer-first` v2 is also a committed layout node, and `index.test.ts` holds the copy here equal to that node's fields.
//
// Relative, extension-carrying imports (the convention of src/lib since #345).

import type { InstanceLayouts, LayoutPayload } from './index.ts';

const DISCLOSURE = {
  label: 'Learn more about how this analysis was produced',
  order: ['A', 'B', 'C', 'D', 'E', 'G', 'signers', 'verification'],
  openByDefault: false,
};

export const ANSWER_FIRST_V2: LayoutPayload = {
  name: 'answer-first',
  version: 2,
  appliesTo: ['default', 'datHere'],
  order: ['status', 'answer', 'citation', 'steps', 'attestations', 'sources', 'disclosure', 'actions'],
  disclosure: DISCLOSURE,
  steps: { placement: 'beside', openByDefault: true },
  rendererVersion: 'answer-view/2',
};

export const ENVELOPE_ORDER_V2: LayoutPayload = {
  name: 'envelope-order',
  version: 2,
  appliesTo: ['default', 'datHere'],
  order: ['status', 'disclosure', 'steps', 'attestations', 'answer', 'sources', 'citation', 'actions'],
  disclosure: DISCLOSURE,
  steps: { placement: 'beside', openByDefault: true },
  rendererVersion: 'answer-view/2',
};

/** An instance as it was at version 2: `answer-first` by default, and both offered. */
export const VERSION_2_LAYOUTS: InstanceLayouts = { default: ANSWER_FIRST_V2, offered: [ANSWER_FIRST_V2, ENVELOPE_ORDER_V2] };
