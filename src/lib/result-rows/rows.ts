/**
 * Where a source's result holds its rows (CV-S S1, website `#857`). This commit carries the declaration's form only,
 * so the readers can take one; the rule itself, and the readers calling it, follow.
 */

/** Where a tool's result holds its rows: the path of member names to the list (`[]`, the result itself). */
export interface RowsDeclaration {
  readonly rows: readonly string[];
}

/** The declared tools, by the name the model calls them by. Empty at S1: every call takes today's rule. */
const DECLARED: ReadonlyMap<string, RowsDeclaration> = new Map();

/** The declaration for a tool's result, by the tool's name as the model called it; `undefined` for today's rule. */
export function rowsDeclarationFor(toolName: string): RowsDeclaration | undefined {
  return DECLARED.get(toolName);
}
