'use client';

/**
 * The words over a record's check, download, links and citation (npstorey/civic-ai-tools#399): the layout's, as the page
 * order is. An `answer-view/3` layout reads "Check, download or share"; an earlier one keeps the word it was published
 * with. `AnswerView` says which layout it draws, the reader's choice included, so the heading follows a change of the page
 * order. The layout's own name for the part, `actions`, is the same in all three.
 */

import { createContext, useContext } from 'react';
import { isRegrouped, type LayoutPayload } from '@/lib/answer-layout';

/** The layout the answer view around this is drawn under; null outside one. */
export const DrawnLayoutContext = createContext<LayoutPayload | null>(null);

export default function ActionsHeading() {
  const layout = useContext(DrawnLayoutContext);
  return <>{layout !== null && isRegrouped(layout) ? 'Check, download or share' : 'Actions'}</>;
}
