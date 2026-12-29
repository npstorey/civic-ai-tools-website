// The record adapter: a published record — its package, as stored and as the
// page resolved it, and its row — in, the answer view's model out (LAYOUT-WEB
// W3 P2, design §4.2 option A: the third adapter). Pure — no React, no DOM, no
// read of its own; the page (`src/app/(app)/evidence/[slug]/page.tsx`, a server
// component) calls it with what it loaded and the instance it declares, and
// hands the model to `AnswerView`, a client component. So the model is plain
// data: a function or a class instance cannot cross that boundary.
//
// It reads a record and places its parts; it never rewrites one (layout rule
// 1). What each part reads:
//   1. the status row: the notebook's own reading of whether it ran, then, for
//      an A-G-format record, the spec link and the notebook download (W1's
//      ruling D1); under it, the refused-request line and the record-level
//      unrecorded-outcomes sentence (D2), the request list read against the
//      trace once (D1, #430);
//   2. the answer, through the component every surface uses: for a record
//      carrying an executed notebook whose rendering cell's text is byte-equal
//      to the record's signed `output`, that cell's outputs as
//      `adapt-notebook.ts` takes them; otherwise the record's `output` (#115;
//      the W3 fix, ruling 1: the record shows what it signed);
//   3. the citation: the page's `CitationBlock`, under this instance's line;
//   4. the steps: one per signed `queries[]` entry (`buildRecordStepView`);
//   5. no sources line (see `record-page-layout.test.ts`'s W3 P2 header);
//   6. the disclosure: A-G as W1 placed them — A the question (or its hash),
//      B the skill prompt when the record carries its text, C the model and
//      environment (with "Sources chosen by", read from the record's own
//      `routing`, R10 P1), D each call's signed fields raw, E the notebook, F
//      the answer again, G the summary.
//
// WHO WROTE EACH PART (design §6), only where the record states it:
//   - the question is the package's `prompt`: "written by the person who asked";
//   - the answer, by the model `cost.model` names;
//   - the citation and the steps are written by this instance when it renders;
//   - B: this instance composed the instructions only for a record its own chat
//     flow captured (`captureMethod` `chat-flow-stream`: the package's signed
//     label, else the row's, which the publish route writes from the same
//     field). `serverAddressPolicy` (`packager.ts`) asks the same question of
//     the same label. Otherwise no line;
//   - G: the record states no producer for its summary, so no line;
//   - the status row, D and E: §6 gives no words (the owner's ruling A).
//
// Relative, extension-carrying imports, so the module runs under `node --test`
// with no loader, as the two run adapters beside it do.

import { adaptNotebook, renderingCellText } from './adapt-notebook.ts';
import { readerServerName, SERVERS_LABEL, USED_SOURCES_LABEL } from './adapt-comparison.ts';
import { AUTHOR, type AnswerPart, type AnswerViewModel, type EnvironmentItem, type RecordInstructionsSection, type RecordPromptComponent, type RecordTraceEntry, type StatusFact, type StepsPart } from './view-model.ts';
import { buildChatEvidenceView } from './buildChatEvidenceView.ts';
import { buildRecordStepView, mapLineOfCall, stepsAuthorLine } from '../../lib/answer-view/steps.ts';
import {
  describeQueryOutcome,
  describeRefusedRequests,
  describeUnrecordedOutcomes,
  readRefusalsFromTrace,
} from '../../lib/evidence/query-step.ts';
import { describeSkillDisclosure } from '../../lib/evidence/skill-disclosure.ts';
import { earlierSystemPromptHashes } from '../../lib/evidence/prompt-hashes.ts';
import { dataSourcesLine, datasetLine } from '../../lib/evidence/data-sources-line.ts';
import { shownOperationType, upstreamToolName } from '../../lib/mcp/operation-types.ts';
import { formatModelName, estimateCostUsd } from '../../lib/models.ts';
import {
  NOTEBOOK_EXTENSION_KEY,
  readNotebookProvenanceOfNotebook,
} from '../../lib/notebook-author/notebook-provenance-reading.ts';
import { reproductionAssertionFor } from '../../lib/notebook-author/reproduction-assertion.ts';
// Type-only: erased at compile time.
import type { EvidencePackage } from '../../lib/evidence/packager.ts';
import type { BlobRef } from '../../lib/evidence/blob-ref.ts';
import type { Notebook } from '../../lib/notebook-author/cells.ts';
import type { PublishedLayout } from '../../lib/answer-layout/published-line.ts';
import type { FlowsStatement } from '../../lib/flows/statement.ts';
import { whereItWentFromPackage } from '../../lib/flows/where-it-went.ts';
import { mapPartFromRecord } from '../../lib/output-format/map-part.ts';
import { PRESENT_STEP_NAME } from '../../lib/output-format/attribute-names.ts';
import { SEARCH_OPERATION, searchReadingsByQuery, searchStepOutcome } from '../../lib/flows/search-words.ts';
import { attributesOf, chooserCardItems, chooserFromPackage, SELECTION_SPAN_NAME, spansOfTrace } from '../../lib/flows/source-chooser.ts';
import { withCurrentLoadAliases } from '../../lib/flows/recorded-alias.ts';
import { CONTENT_SHAPE } from '../../lib/sources/copy.ts';
import { CITED_VALUES_EXTENSION_KEY } from '../../lib/cited-values/record.ts';
import { citeAnswer } from './cited-part.ts';
import { citeOutcomesOfTrace, citeStepLine, isCitingCall } from '../../lib/cited-values/step-line.ts';
import { writtenHashOfTrace, writtenNote } from '../../lib/cited-values/written-note.ts';

/** What the page resolved before rendering (`resolvePackageForRender`). */
export interface ResolvedPackageData {
  /** The package with a BlobRef `output` fetched into a string, and a BlobRef `skillText` blanked. */
  pkg: EvidencePackage;
  outputIsBlob: boolean;
  outputBlobRef: BlobRef | null;
  /** The output is a blob the page could not fetch: `pkg.output` holds a placeholder, not the model's words. */
  outputUnavailable?: boolean;
  /**
   * The output is a blob whose fetched bytes verify-core's check (`verifyBlobRef`)
   * found to match the record's reference, and `pkg.output` holds those bytes.
   * The blob note says "verified" only when this is true.
   */
  outputVerified?: boolean;
  /**
   * The output is a blob whose fetched bytes did not verify against the
   * record's reference: `pkg.output` holds a placeholder, and the bytes are not shown.
   */
  outputMismatch?: boolean;
  skillTextIsBlob: boolean;
  skillTextBlobRef: BlobRef | null;
}

/** The fields of the record's row the view reads; nothing else of the row reaches the model. */
export interface RecordRowInput {
  slug: string;
  /** The row's summary: G when the package carries none. */
  summary: string;
  contentProfile: string | null;
  captureMethod: string | null;
}

export interface RecordAdapterInput {
  /** The package as stored, or null when none was loaded. */
  stored: EvidencePackage | null;
  /** What the page resolved from it; null when there is no package. */
  resolution: ResolvedPackageData | null;
  row: RecordRowInput;
  /** The instance's declared host (`getInstanceAttribution().host`), or null. */
  instance: string | null;
  /** LAYOUT-WEB W4 P2: the layout the record's publication attestation names, as the page looked it up. */
  publishedLayout?: PublishedLayout;
  /**
   * R6 W4 (D1): the flows statement this site serves, built by the page at
   * render; null when it could not be built. A record whose reference has its
   * hash reads its kept-by lines from it; any other record says "not recorded".
   */
  servedStatement?: FlowsStatement | null;
  /** CV3b (contract Q2): the cited-values setting is on (`citedValuesSettingOn`), so the citation reads W2's rename. */
  citedValuesSetting?: boolean;
  /**
   * OF4 (the seat's R2): the record is withdrawn, as the page's lifecycle read decides it
   * (`resolveRecordAttestations(...).lifecycle.status === 'withdrawn'`, `src/lib/evidence/lifecycle.ts`). Its map
   * stays, and no button offers to send it to the map provider.
   */
  withdrawn?: boolean;
}

/**
 * The answer part's words when the output blob could not be fetched. The site
 * wrote them, so they sit under no author line (design §6: nothing the site
 * wrote sits under a label that names the model).
 */
export const OUTPUT_UNAVAILABLE =
  'The answer is not shown: the stored copy of this analysis’s output could not be fetched. The package hash below identifies the analysis for audit.';

/**
 * The answer part's words when the output blob was fetched and its bytes do
 * not match the record's reference. The site wrote them, so they sit under no
 * author line, as `OUTPUT_UNAVAILABLE` does.
 */
export const OUTPUT_DOES_NOT_MATCH =
  'The answer is not shown: the stored copy of this analysis’s output does not match the analysis’s reference to it. The package hash below identifies the analysis for audit.';

/** The spec section the status row links an A-G-format record to: §8.7's heading,
 *  "8.7 Profile requirements: datHere and scripted-recomputation"
 *  (typed-standards-specification.md:780 at hub af8faa7). The fragment is
 *  GitHub's anchor for that heading; `dathere-spec-link.test.ts` holds it. */
export const DATHERE_SPEC_URL =
  'https://github.com/npstorey/civic-ai-tools/blob/main/docs/architecture/typed-standards-specification.md#87-profile-requirements-dathere-and-scripted-recomputation';

/** The org.civicaitools.environment extension (spec §8.7.1 requirement 3), or null when absent or malformed. */
function environmentExtension(pkg: EvidencePackage): {
  modelVersion?: string;
  temperature?: number;
  mcpServers?: Array<{ url: string; name?: string }>;
  host?: string;
} | null {
  const ext = pkg.extensions?.['org.civicaitools.environment'];
  if (!ext || typeof ext !== 'object') return null;
  return ext as ReturnType<typeof environmentExtension> & object;
}

/**
 * C's servers value (R7 P4, ruling a2; UX pass row 12): each entry as a reader
 * reads it (`readerServerName`): a manifest source by its reader name with its
 * host or pinned version, anything else as stored, its host, or its raw value
 * when the URL parses with an empty host (a hosted source's purl) or does not
 * parse.
 */
export function mcpServerHosts(servers: Array<{ url: string; name?: string }> | undefined): string | undefined {
  return servers?.map(readerServerName).join(', ');
}

/**
 * The record's estimated cost at the listed price (S6 B2, S5; #771): `cost`'s tokens at its model's prices, and each
 * selection call's tokens, as its span states them, at the selecting model's own prices. `cost` is the loop's count and holds no selection call,
 * which is made outside the loop, so nothing is counted twice. `null`, the honest blank, when any model priced here has
 * no known price; a selection whose span states no tokens adds nothing.
 */
function recordCostUsd(pkg: EvidencePackage): number | null {
  let total = estimateCostUsd(pkg.cost.model, pkg.cost.promptTokens || 0, pkg.cost.completionTokens || 0);
  for (const call of selectionCalls(pkg)) {
    if (total === null) return null;
    const part = call.model !== undefined ? estimateCostUsd(call.model, call.prompt, call.completion) : null;
    total = part === null ? null : total + part;
  }
  return total;
}

/**
 * Each selection call the record's trace states tokens for: its model and its tokens, as its span states them. A span
 * that states no tokens is left out. The estimate prices these calls, and the token rows count them (S6 B2 r2, Q3).
 */
function selectionCalls(pkg: EvidencePackage): Array<{ model: string | undefined; prompt: number; completion: number }> {
  const calls: Array<{ model: string | undefined; prompt: number; completion: number }> = [];
  for (const span of spansOfTrace(pkg.trace) ?? []) {
    if (span === null || typeof span !== 'object' || (span as { name?: unknown }).name !== SELECTION_SPAN_NAME) continue;
    const attrs = attributesOf(span);
    // An OTLP trace states an integer as a string (`intValue: "15000"`).
    const count = (key: string): number => {
      const value = Number(attrs.get(key));
      return Number.isFinite(value) && value > 0 ? value : 0;
    };
    const prompt = count('gen_ai.response.prompt_tokens');
    const completion = count('gen_ai.response.completion_tokens');
    if (prompt === 0 && completion === 0) continue;
    const model = attrs.get('gen_ai.request.model');
    calls.push({ model: typeof model === 'string' ? model : undefined, prompt, completion });
  }
  return calls;
}

/**
 * The token rows (S6 B2 r2, Q3 = A): the record's `cost` count, which holds the loop's calls, plus each selection call's
 * tokens, the same calls the estimate prices. A count the record does not state stays "—".
 */
function recordTokenRows(pkg: EvidencePackage): { prompt: string; completion: string; total: string } {
  const calls = selectionCalls(pkg);
  const prompt = calls.reduce((sum, call) => sum + call.prompt, 0);
  const completion = calls.reduce((sum, call) => sum + call.completion, 0);
  const shown = (value: number | undefined, extra: number) => (typeof value === 'number' ? (value + extra).toLocaleString() : '—');
  return {
    prompt: shown(pkg.cost.promptTokens, prompt),
    completion: shown(pkg.cost.completionTokens, completion),
    total: shown(pkg.cost.totalTokens, prompt + completion),
  };
}

/**
 * The answer: what the record signed (the W3 fix, ruling 1).
 *   - An output blob the page could not fetch, or whose bytes did not verify,
 *     is not shown: the site says so, under no author line.
 *   - A record carrying an executed notebook whose rendering cell holds outputs
 *     answers with that cell's outputs, taken by the executed run's own adapter
 *     so the two cannot differ, ONLY when the cell's text (`renderingCellText`)
 *     is byte-equal to the signed `output`. Otherwise a later divergence would
 *     put unsigned text in the answer's place; the cell stays in E.
 *   - Any other record answers with its `output`, under the model's line; a
 *     record with no output text answers `none`, the site's sentence, under no
 *     line (design §6).
 */
function recordAnswer(pkg: EvidencePackage, notebook: unknown, modelName: string, resolution: ResolvedPackageData | null): AnswerPart {
  if (resolution?.outputUnavailable === true) {
    return { content: { kind: 'unavailable', text: OUTPUT_UNAVAILABLE }, authors: [], streaming: false };
  }
  if (resolution?.outputMismatch === true) {
    return { content: { kind: 'unavailable', text: OUTPUT_DOES_NOT_MATCH }, authors: [], streaming: false };
  }
  if (typeof pkg.output !== 'string') {
    return { content: { kind: 'none' }, authors: [], streaming: false };
  }
  if (notebook !== undefined && readNotebookProvenanceOfNotebook(notebook).state === 'executed') {
    const outputs = buildChatEvidenceView({ notebook: notebook as Notebook, prompt: '', model: '', portal: '', toolCalls: [] }).renderingCellOutputs;
    if (outputs !== null && outputs.length > 0 && renderingCellText(outputs) === pkg.output) {
      return adaptNotebook({
        notebook: notebook as Notebook,
        prompt: '',
        model: pkg.cost.model,
        portal: '',
        toolCalls: [],
        instance: null,
        socrataMcpUrl: null,
      }).answer;
    }
  }
  return {
    content: { kind: 'markdown', markdown: pkg.output },
    authors: [{ key: 'answer', text: AUTHOR.answer(modelName) }],
    streaming: false,
  };
}

export function adaptRecord(input: RecordAdapterInput): AnswerViewModel {
  const { row, instance } = input;
  const pkg = input.resolution?.pkg ?? input.stored;
  const isDatHere = row.contentProfile === 'datHere';
  const bundleHref = `/api/records/${row.slug}/bundle`;

  const notebook = pkg?.extensions?.[NOTEBOOK_EXTENSION_KEY];
  const reading = notebook !== undefined ? readNotebookProvenanceOfNotebook(notebook) : null;

  // The status row (ruling D1): the notebook's reading, then the A-G links.
  const facts: StatusFact[] = [
    ...(reading !== null ? [{ text: reading.label }] : []),
    ...(isDatHere
      ? [{ text: 'Typed Standards §8.7', href: DATHERE_SPEC_URL, external: true }, { text: 'Download notebook (.ipynb)', href: bundleHref }]
      : []),
  ];

  // The citation is the page's block, under this instance's line (renamed with the cited-values setting on, CV3b).
  const recordCitation = { author: AUTHOR.citation(instance, input.citedValuesSetting === true) };

  if (pkg === null) {
    // No package to load: the parts that need none — the status links, the
    // citation, and G from the row.
    return {
      status: { facts, refused: null, unrecorded: null },
      answer: { content: { kind: 'absent' }, authors: [], streaming: false },
      citation: null,
      recordCitation,
      steps: null,
      sources: null,
      disclosure: { answerAgain: false, summary: { kind: 'stated', author: null, text: row.summary } },
      ...(input.publishedLayout !== undefined ? { publishedLayout: input.publishedLayout } : {}),
    };
  }

  // Ruling D1 (#430): the request list read against its trace once; a declined
  // reading leaves every entry as its own fields say. Read by the refused line,
  // the steps and D, so the three cannot disagree.
  const fromTrace = readRefusalsFromTrace(pkg);
  // R6 W4: where the question went, from the trace alone; null for a package with no trace.
  const whereItWent = whereItWentFromPackage(pkg, input.servedStatement ?? null);
  const modelName = formatModelName(pkg.cost.model);
  // The datasets the record names, from the entries its "Data sources used" line reads.
  const looked = datasetLine(pkg.dataSources, pkg.trace);

  // A search call (S3-B W2) reads its own words from the trace, paired by position as the harness pairs them.
  const searches = searchReadingsByQuery(pkg.trace, pkg.queries);
  // A load's alias read as the record meant it (CKAN-1 P3, A-C6): a record made before router 0.11.0 that loaded
  // `boston` loaded Boston OpenContext, whose alias the Boston pack now has.
  // OF3b (website #810; W11): the format the record states, read from its bytes; none for a record with no key.
  const map = mapPartFromRecord(pkg as unknown as Parameters<typeof mapPartFromRecord>[0]);
  // OF4 finding 1: each map step states its own call's outcome (`stepLines`), on the steps and in D alike.
  const mapLines = map?.stepLines ?? map?.stepLine;
  // CV3b (website #837): each citing call's outcome as the trace states it, for its step line (D8 = A).
  const citeOutcomes = citeOutcomesOfTrace(pkg.queries, pkg.trace);
  const stepView = buildRecordStepView(withCurrentLoadAliases(pkg.queries, pkg), fromTrace.refused, searches, mapLines, citeOutcomes);
  const steps: StepsPart | null = stepView.steps.length > 0
    ? { kind: 'step-view', author: stepsAuthorLine(instance), view: stepView, closing: [] }
    : null;

  // B: the skill prompt, asked of the package AS STORED — the page's resolution
  // blanks a BlobRef `skillText`, and the disclosure has to see the reference
  // to answer `blob` rather than `hash-only` (#411, D3).
  //
  // R10 P1b (#694): B is built for every record. One that carries no text says
  // so and lists its composition's components (P1b-e); one whose trace states
  // more than one prompt lists the earlier ones by hash beside the one the
  // record states (the ruling on P1b-a).
  const skillDisclosure = describeSkillDisclosure(input.stored?.skillMetadata ?? pkg.skillMetadata);
  const captureMethod = pkg.metadata.captureMethod ?? row.captureMethod;
  const statedPromptHash = skillDisclosure.kind === 'none' ? null : skillDisclosure.hash ?? null;
  const recordInstructions: RecordInstructionsSection = {
    author: captureMethod === 'chat-flow-stream' ? AUTHOR.instructions(instance) : null,
    disclosure: skillDisclosure,
    earlierPromptHashes: earlierSystemPromptHashes(pkg.trace, statedPromptHash),
    components: compositionComponents(pkg),
  };

  // C · Model + environment, with what the old format's Resources Used carried
  // (W1 ruling D7), for every format.
  const env = environmentExtension(pkg);
  const envMcpHosts = mcpServerHosts(env?.mcpServers);
  const cost = recordCostUsd(pkg);
  const tokens = recordTokenRows(pkg);
  const skillHash = pkg.skillMetadata?.systemPromptHash;
  // "Data sources used" (CKAN-2-WEB P2, M6 = A): this site's line, a pack by its name and portal, CKAN by its portals.
  const dataSourcesSummary = dataSourcesLine(pkg.dataSources, pkg.trace);
  const blobFields: string[] = [];
  if (input.resolution?.outputIsBlob) blobFields.push('output');
  if (input.resolution?.skillTextIsBlob) blobFields.push('skill text');
  const environment: EnvironmentItem[] = [
    { label: 'Model', value: modelName },
    ...(env?.modelVersion && env.modelVersion !== pkg.cost.model ? [{ label: 'Model version', value: env.modelVersion }] : []),
    ...(env?.temperature !== undefined ? [{ label: 'Temperature', value: String(env.temperature) }] : []),
    ...(env?.host ? [{ label: 'Publishing host', value: env.host }] : []),
    ...(envMcpHosts ? [{ label: SERVERS_LABEL, value: envMcpHosts }] : []),
    // R10 P5: the content profile in the reader's words, then its raw value as small print.
    ...contentShapeItems(row.contentProfile),
    { label: USED_SOURCES_LABEL, value: dataSourcesSummary ?? '—' },
    // The system prompt's hash, its first twelve characters, under the label
    // section B shows it by in full (R10 P1b fix round 1: one value, one name).
    ...(skillHash ? [{ label: 'System prompt hash', value: skillHash.slice(0, 12), mono: true }] : []),
    { label: 'Prompt tokens', value: tokens.prompt },
    { label: 'Completion tokens', value: tokens.completion },
    { label: 'Total tokens', value: tokens.total },
    { label: 'Estimated cost at the listed price', value: cost !== null ? `~$${cost.toFixed(cost < 0.01 ? 4 : 2)}` : '—' },
    { label: 'Duration', value: pkg.cost.durationMs ? `${(pkg.cost.durationMs / 1000).toFixed(1)}s` : '—' },
    { label: 'Tool calls', value: String(pkg.queries.length) },
    ...(blobFields.length > 0 ? [{ label: 'Blob-stored fields', value: blobFields.join(', ') }] : []),
    // R10 P1 (#682): what chose the sources, from the record's `routing`; "not recorded" when it has none.
    ...chooserCardItems(whereItWent?.chooser ?? chooserFromPackage(pkg)),
  ];

  // D · each call's signed fields, raw (W1 ruling D6). #384 F5: what the call
  // returned is stated through the one formatter every renderer shares, reading
  // the trace as the refused line does. The signed duration is shown raw only
  // when the outcome sentence does not state it (LAYOUT-W1 P3, #413).
  let nthPresent = 0;
  const recordTrace: RecordTraceEntry[] = pkg.queries.map((q, i) => {
    const ownMapLine = q.operationType === PRESENT_STEP_NAME && mapLines !== undefined ? mapLineOfCall(mapLines, nthPresent++) : undefined;
    // CV3b: the citing step's line, as its step reads it (W16 = B on this page); null where its outcome is not stated.
    const citeLine = isCitingCall(q) ? citeStepLine(q.arguments, citeOutcomes.get(i), 'published', false) : null;
    // A search is the instance's own step (S3-B W2): its words, never "No result summary was recorded".
    const outcome = citeLine !== null
      ? { kind: 'answered-by-site' as const, text: citeLine }
      : q.operationType === SEARCH_OPERATION
      ? { kind: 'answered-by-site' as const, text: searchStepOutcome(searches.get(i)) }
      // OF3b (W10): the map format's step is the site's own; its outcome is the map's step line, never "no summary".
      : ownMapLine !== undefined
        ? { kind: 'answered-by-site' as const, text: /[.!?]$/.test(ownMapLine) ? ownMapLine : `${ownMapLine}.` }
        : describeQueryOutcome(q, { refusedInTrace: fromTrace.refused.has(i) });
    const duration = outcome.kind === 'unrecorded' ? q.duration_ms : undefined;
    // The recorded type, or "look up" for a lookup, which a record states as `unknown` (#890 item 1).
    const shownType = shownOperationType(q.tool, q.operationType);
    return {
      // Read, and shown, by the upstream name (W2 P2): the name the model called stays where the record states it.
      label: `${upstreamToolName(q.tool)}${shownType ? ` (${shownType})` : ''}`,
      ...(q.datasetId ? { datasetId: q.datasetId } : {}),
      ...(q.portal ? { portal: q.portal } : {}),
      ...(duration !== undefined ? { durationMs: duration } : {}),
      argumentsJson: JSON.stringify(q.arguments, null, 2) ?? null,
      outcome: outcome.text,
    };
  });

  // CV3a (website #837): the record's cited values, from its own bytes, whatever the setting reads now. Each place is
  // checked against the answer text drawn (for a BlobRef output, the text fetched and verified: the packager checked
  // none, contract §5 item 6); a record whose answer is not shown shows none of its cited values (A14). On this page a
  // step is a call (`buildRecordStepView`).
  const answer = citeAnswer(recordAnswer(pkg, notebook, modelName, input.resolution), {
    surface: 'published',
    list: (pkg.extensions?.[CITED_VALUES_EXTENSION_KEY] as { values?: unknown } | null | undefined)?.values,
    resultRowsOf: (call) => pkg.queries[call - 1]?.resultRows ?? null,
    callRefOf: (call) => ({ kind: 'step', call }),
    // CV3b: S7.b names this instance only for a record its own chat flow captured, as B's line does.
    author: { modelName, instance: captureMethod === 'chat-flow-stream' ? instance : null },
  });
  // CV3b2 (W12 = B, W16 = B): where the site changed the AI's text, the note under F, by the list's count, with the
  // written text's hash; only beside an answer the page shows, so no note speaks of a text that is not there.
  const writtenHash = writtenHashOfTrace(pkg.trace);
  const answerShown = answer.content.kind === 'markdown' || answer.content.kind === 'cell-outputs';
  const answerWrittenNote = writtenHash !== null && answerShown ? writtenNote(answer.cited?.entries.length ?? 0, writtenHash, 'published') : null;

  return {
    status: {
      facts,
      // Ruling D2: under the status row, outside the disclosure; each null when it has nothing to say.
      refused: describeRefusedRequests(pkg.queries, fromTrace.refused),
      unrecorded: describeUnrecordedOutcomes(pkg),
    },
    answer,
    citation: null,
    recordCitation,
    steps,
    sources: null,
    disclosure: {
      question: { author: AUTHOR.questionAsked(), prompt: pkg.prompt.text || null, hash: pkg.prompt.hash || null },
      ...(recordInstructions ? { recordInstructions } : {}),
      environment,
      recordTrace,
      // E: what the page may claim about re-executing the notebook, read off the
      // notebook in hand (#416); the bundle download for an A-G-format record
      // only — the bundle route refuses any other profile.
      ...(notebook !== undefined
        ? { recordNotebook: { notebook, slug: row.slug, assertion: reproductionAssertionFor(notebook), bundleHref: isDatHere ? bundleHref : null } }
        : {}),
      answerAgain: true,
      // Only after verify-core's check passed on the bytes the page renders
      // (the W3 fix); no note for a blob that was not fetched or did not
      // verify. X29 (UX-2 P5): "verified" is reserved for the act (R18 C).
      ...(input.resolution?.outputIsBlob && input.resolution.outputBlobRef && input.resolution.outputVerified === true
        ? { answerNote: `Answer kept outside the signed record · ${input.resolution.outputBlobRef.size.toLocaleString()} bytes` }
        : {}),
      ...(answerWrittenNote !== null ? { answerWrittenNote } : {}),
      // G: the package's summary, else the row's, under no author line.
      summary: { kind: 'stated', author: null, text: pkg.summary ?? row.summary },
    },
    ...(input.publishedLayout !== undefined ? { publishedLayout: input.publishedLayout } : {}),
    ...(whereItWent !== null ? { whereItWent } : {}),
    ...(looked !== null ? { datasetLine: looked } : {}),
    ...(map !== null ? { map } : {}),
    // OF4 (criterion 1): what the map's button sends, for a drawn map: the record, which the server reads itself.
    // Nothing for a withdrawn record (R2); the map-send route refuses one on the same lifecycle read.
    ...(map?.outcome?.kind === 'drawn' && input.withdrawn !== true ? { mapSend: { record: row.slug } } : {}),
  };
}

/**
 * The composition's components as the record lists them
 * (`extensions["org.civicaitools.composition"].components[]`): each one's id,
 * and its version and guidance hash where it states them (R10 P1b, P1b-e).
 * An entry with no string id is not listed; nothing is supplied that the
 * record does not state.
 */
function compositionComponents(pkg: EvidencePackage): RecordPromptComponent[] {
  const composition = (pkg.extensions as Record<string, unknown> | undefined)?.['org.civicaitools.composition'];
  const components = (composition as { components?: unknown } | null | undefined)?.components;
  if (!Array.isArray(components)) return [];
  return components.flatMap((entry): RecordPromptComponent[] => {
    const c = entry as { id?: unknown; version?: unknown; guidanceHash?: unknown } | null;
    if (typeof c?.id !== 'string' || c.id.length === 0) return [];
    return [{
      id: c.id,
      ...(typeof c.version === 'string' && c.version.length > 0 ? { version: c.version } : {}),
      ...(typeof c.guidanceHash === 'string' && c.guidanceHash.length > 0 ? { guidanceHash: c.guidanceHash } : {}),
    }];
  });
}

/**
 * Section C's "Content shape" card (R10 P5): `datHere` and `default` in the
 * reader's words, each followed by its raw value as small print in an item of
 * its own, the way the system prompt hash is shown. A record with no content
 * profile (the column is nullable; records before ADR-0004 carry none) shows
 * the `default` shape, because the specification treats absence as `default`
 * (§8.7; ADR-0004; `docs/api/records-publish.md`), and its small print reads
 * "not stated", never a value the record does not carry (Principle 3; fix
 * round 1, W4). A value outside the two is shown as it is, with no small print.
 */
function contentShapeItems(contentProfile: string | null | undefined): EnvironmentItem[] {
  const shapeOf = contentProfile ?? 'default';
  const shape = shapeOf === 'datHere' ? CONTENT_SHAPE.datHere : shapeOf === 'default' ? CONTENT_SHAPE.default : null;
  if (shape === null) return [{ label: CONTENT_SHAPE.label, value: shapeOf }];
  return [
    { label: CONTENT_SHAPE.label, value: shape },
    { label: CONTENT_SHAPE.rawLabel, value: contentProfile ?? CONTENT_SHAPE.notStated, mono: true },
  ];
}
