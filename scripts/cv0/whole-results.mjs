/**
 * Each whole result kept beside its answer (CV0), and the row numbers part 2's by-number way adds.
 *
 * RED STUB: the exports, answering wrong. The keeper is the next commit's.
 */

export function numberRows(text) {
  return { text, numbered: false, collision: false };
}

/** Stub: keeps nothing. */
export function createWholeResultKeeper() {
  return {
    onEvent() {},
    wrap(transport) {
      return transport;
    },
    get() {
      return undefined;
    },
    positions() {
      return [];
    },
  };
}

export function isSourceCall() {
  return false;
}

export function wholeResultsOf() {
  return { entries: [], problems: [] };
}

export function writeWholeResults() {
  return [];
}

export function keepRowWholeResults() {
  return [];
}

export function verifyWholeResults() {
  return [];
}
