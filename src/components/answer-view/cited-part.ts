// The cited-values part of the answer, as every adapter builds it (CV3a, website #837). Pure: no React, no DOM.
//
// One function, so the three surfaces cannot drift: the list is read from the run's or the record's bytes
// (`readCitedValues`), each place is checked against the markdown the view will draw (`placeMarks`), and the part names
// each call as the surface's steps do. An answer that is not markdown (a notebook cell's outputs) draws no marks and
// keeps the list. An answer with nothing to draw (`none`, `absent`, `unavailable`) gets no part: no cited value is
// shown where the answer is not (A14).
//
// CV3b: an answer with cited values reads S7.b on its author line (W8 = B, C_W8 = A), by the list's count, where the
// surface names the model and the instance (`author`).
//
// Relative, extension-carrying imports, so the module runs under `node --test` with no loader.

import { AUTHOR, type AnswerPart } from './view-model.ts';
import { buildCitedValuesPart, placeMarks, readCitedValues, type CallRef } from '../../lib/cited-values/reader.ts';

export interface CiteAnswerOptions {
  surface: 'run' | 'published';
  /** The list as the route or the record states it; anything not a non-empty list is no list. */
  list: unknown;
  resultRowsOf: (call: number) => number | null;
  callRefOf: (call: number) => CallRef;
  /** A change the surface makes to the markdown after the marks are placed (the comparison's dataset links). */
  transform?: (markdown: string) => string;
  /** CV3b: who the author line names, for S7.b; absent, the answer's author lines stay as handed. */
  author?: { modelName: string | null; instance: string | null };
}

/** The answer part with its cited values; the part itself, the transform applied, when the answer cites nothing. */
export function citeAnswer(answer: AnswerPart, options: CiteAnswerOptions): AnswerPart {
  const transform = options.transform ?? ((markdown: string) => markdown);
  const content = answer.content;
  const list = readCitedValues(options.list);
  if (list === undefined || (content.kind !== 'markdown' && content.kind !== 'cell-outputs')) {
    return content.kind === 'markdown' && options.transform ? { ...answer, content: { kind: 'markdown', markdown: transform(content.markdown) } } : answer;
  }
  const placed = content.kind === 'markdown' ? placeMarks(content.markdown, list) : { markdown: '', marked: new Set<number>() };
  const cited = buildCitedValuesPart({
    surface: options.surface,
    entries: list,
    marked: placed.marked,
    marksDrawn: content.kind === 'markdown',
    resultRowsOf: options.resultRowsOf,
    callRefOf: options.callRefOf,
  });
  const author = options.author;
  return {
    ...answer,
    ...(content.kind === 'markdown' ? { content: { kind: 'markdown', markdown: transform(placed.markdown) } } : {}),
    ...(author !== undefined
      ? { authors: answer.authors.map((a) => (a.key === 'answer' ? { ...a, text: AUTHOR.answerCited(author.modelName, cited.entries.length, author.instance) } : a)) }
      : {}),
    cited,
  };
}
