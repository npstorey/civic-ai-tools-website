/**
 * The row declarations (CV-S S2, website `#857`): the form only. The next commit fills the table, the left-out list
 * and this header, and routes the loop and the step composers through it. Nothing reads this file yet.
 */
import type { RowsDeclaration } from './rows.ts';

/** The declared tools, by `sourceId`, then by upstream name. */
export const ROWS_DECLARED: Readonly<Record<string, Readonly<Record<string, RowsDeclaration>>>> = Object.freeze({});

/** Every other source, by `sourceId`, with the reason it is left out. */
export const LEFT_OUT: Readonly<Record<string, string>> = Object.freeze({});

/** The declaration for a tool of a source, by the source's id and the tool's upstream name. */
export function rowsDeclarationFor(sourceId: string | undefined, upstreamName: string): RowsDeclaration | undefined {
  if (sourceId === undefined || !Object.hasOwn(ROWS_DECLARED, sourceId)) return undefined;
  const tools = ROWS_DECLARED[sourceId];
  return Object.hasOwn(tools, upstreamName) ? tools[upstreamName] : undefined;
}

/** The declaration for a call's tool, by the name the model called it by, in either spelling. */
export function rowsDeclarationForTool(toolName: string): RowsDeclaration | undefined {
  void toolName;
  return undefined;
}

/** The tool schemas without the arguments this site sets on a declared tool. */
export function withSiteSetArgumentsWithheld<T>(tools: T[]): T[] {
  return tools;
}
