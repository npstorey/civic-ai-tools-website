// OF-W (Sprint OF-1, website #810; the owner's W3 = A and W4 = A): the site's reader text names the thing that writes
// the answer "the AI", the service behind it "the AI provider", and data items "rows". This guard keeps the old words
// out.
//
// WHAT IS READ. The universe of `portal-default-is-configured.test.ts`: every file `git ls-files` lists, not a
// directory, of the extensions the TypeScript compiler parses (`.ts .tsx .js .jsx .mjs .cjs`), tests and declaration
// files excluded. In each file, the parser of `src/app/record-word-census.test.ts`: every JSX text node, string
// literal, no-substitution template literal, and each text part of a template literal (head, middles, tail; never a
// `${…}` substitution). Comments, identifiers and module specifiers are never read, and a part that is a path (it
// starts with `/`, `@/`, `./` or `../`, or holds a `/records` segment, as the record census's `isPath`) is skipped.
//
// WHAT FAILS. A token of one of the words below that no `EXCEPTIONS` entry covers:
//   - "the model" (W3: in the answering role it is "the AI");
//   - "AI model" (W3, the same);
//   - "model service", "model endpoint", "model API key" (the provider: "the AI provider");
//   - "model call(s)", "model output" ("model" used attributively for this site's answering system);
//   - "records" and "results" (W4: data items are "rows"), and a singular "record" counting data items ("1 record",
//     "a single record", or a template part ending in "record" that the next substitution pluralizes).
// The guard cannot tell a word's sense, so every other use sits in `EXCEPTIONS`, classed: an identity label, text only
// the AI reads, an operator's configuration message, "record" as a published analysis, "result" as one whole returned
// set, a sentence of the versioned flows statement the owner kept (`flows-statement`, K10-S = A), a sentence that quotes
// the hub's published producer profile word for word (`hub-quoted`, K10-H = A), a part the OF2/OF3 phases own (by
// path), a `pending` wording the owner has yet to rule, or `other` with its kind. A failure names each uncovered token's
// line. S4 W4-B (K10 = A) removed the five S4 path entries: every token left in S4's files has an exact entry.
//
// BIDIRECTIONAL. Each entry covers exactly `count` tokens: an entry whose words moved fails, and so does a second
// copy of an excepted text. An entry names its text whole (`text`, whitespace collapsed and trimmed), or a `phrase`
// inside a part whose other words are another entry's, or nothing (a path entry: every token in the file no other
// entry covers). `pending` entries leave the list when the owner's ruled texts land; OF-W's twelve landed together
// (OA-1414), and none is pending now.
//
// WITH THE RECORD CENSUS. `record-word-census.test.ts` forbids a record word in its files unless its ALLOWLIST holds
// the text. This guard's entries in those files that hold a record word name a text that ALLOWLIST holds, so neither
// guard asks for an edit the other forbids (the last test below reads its source to check).
//
// BLIND SPOTS, stated.
//   - Files of other kinds are not read: `public/bpmn/mcp-query-flow.bpmn`, Markdown, Python helpers, JSON, the talk
//     deck. `docs/` is not this guard's. The diagram's lane for the AI, ruled `name="The AI"` (OA-1414), is pinned by
//     an exact-string test at the end of this file; the rest of that file is not read.
//   - A word assembled at run time from parts, or read from data or from a package (the router's tool and skill
//     text), is not seen.
//   - A singular "record" counting items in any other shape ("one record" is read; "each record" is not).
//   - "a model" and "AI models" in a general statement are left alone by rule; they are not read.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// --- The words ------------------------------------------------------------------------------------------------------

type Word = 'the model' | 'AI model' | 'provider' | 'model call/output' | 'records' | 'results' | 'item record';

const PATTERNS: ReadonlyArray<readonly [Word, RegExp]> = [
  ['the model', /\bthe\s+model\b/gi],
  ['AI model', /\bAI\s+model\b/gi],
  ['provider', /\bmodel\s+(?:service|endpoint|API\s+key)\b/gi],
  ['model call/output', /\bmodel\s+(?:calls?|output)\b/gi],
  ['records', /\brecords\b/gi],
  ['results', /\bresults\b/gi],
  ['item record', /\b(?:\d+|a single|one)\s+record\b/gi],
];

/** A template head or middle ending in "record", which the next substitution pluralizes (`record${n === 1 ? '' : 's'}`). */
const PLURALIZED_RECORD = /\brecord$/i;

// --- The exceptions -------------------------------------------------------------------------------------------------

/** What an `other` entry is. */
type OtherKind = 'path' | 'code value' | 'verb' | 'domain noun' | 'protocol name' | 'outcome sense' | 'developer output' | 'stored entry';

type Kind =
  | 'identity' // names or counts a model ("The model: {name}")
  | 'model-facing' // text only the AI reads
  | 'operator' // an operator's configuration message or log line
  | 'published-record' // "record(s)": a published analysis
  | 'one-set' // "result(s)": one whole returned set, or an answer
  | 'pending' // a wording row the owner has yet to rule (OF-W Part 2): leaves when the ruled text lands
  | 'flows-statement' // a sentence inside the versioned flows statement, kept by K10-S = A (changing it re-asks)
  | 'hub-quoted' // quotes the hub's published producer profile word for word; changes with the hub (K10-H = A)
  | 'of2-of3' // strings OF2 or OF3 own (path entry)
  | 'other';

interface Exception {
  /** Repository path, as `git ls-files` prints it. */
  readonly path: string;
  readonly kind: Kind;
  /** For `other`: what the text is. */
  readonly other?: OtherKind;
  /** The part's whole text, whitespace collapsed and trimmed. */
  readonly text?: string;
  /** A phrase inside a part; covers only the tokens inside it. */
  readonly phrase?: string;
  /** How many tokens this entry covers in its file. */
  readonly count: number;
  /** The inventory rows it stands for (`ofw/inventory.md`, `file:line` at 1237fc8). */
  readonly rows: string;
}

const EXCEPTIONS: readonly Exception[] = [
  { path: "scripts/eval-models.mjs", kind: 'other', other: 'developer output', text: "--calibrate takes the probe's results file", count: 1, rows: ':651' },
  { path: "scripts/eval-models.mjs", kind: 'other', other: 'developer output', text: "=== Results saved to", count: 1, rows: ':1956' },
  { path: "scripts/eval-models.mjs", kind: 'other', other: 'developer output', text: "is not a probe's results file (mode", count: 1, rows: ':1787' },
  { path: "scripts/eval-models.mjs", kind: 'other', other: 'path', text: "eval-results-", count: 1, rows: ':1858' },
  { path: "scripts/eval-report.mjs", kind: 'other', other: 'developer output', text: ") and not the results themselves, so whether a search listed an id cannot be settled either way for these", count: 1, rows: ':314' },
  { path: "scripts/eval-report.mjs", kind: 'other', other: 'developer output', text: ". The run file records each search's row and column counts (", count: 1, rows: ':314' },
  { path: "scripts/eval-report.mjs", kind: 'other', other: 'developer output', text: "Results file", count: 1, rows: ':197' },
  { path: "scripts/eval-report.mjs", kind: 'other', other: 'path', text: "eval-results-probe-20261109T164604Z.json", count: 1, rows: ':52' },
  { path: "scripts/eval-report.mjs", kind: 'other', other: 'path', text: "eval-results-run-20261113T134831Z.json", count: 1, rows: ':51' },
  { path: "scripts/layout-measure/lib/checks.mjs", kind: 'other', other: 'developer output', text: "[...document.querySelectorAll('.query-results')].pop()", count: 1, rows: ':184' },
  { path: "scripts/layout-measure/lib/checks.mjs", kind: 'other', other: 'developer output', text: "reported: the results' last line", count: 1, rows: ':190' },
  { path: "scripts/layout-measure/lib/reads.mjs", kind: 'other', other: 'developer output', text: "the send arrow enabled (the model list read)", count: 1, rows: ':70' },
  { path: "scripts/layout-measure/run.mjs", kind: 'other', other: 'code value', text: "record", count: 1, rows: ':160 (a file-name part, read as a pluralized record)' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "'1' or 'true' states, as this operator's own statement, that the model endpoint is set to send questions only to providers that do not train on them; the consent card and the privacy page then say so, in those words, and that the site cannot read the setting. A fork fills in its own: set it only if your endpoint account is set that way (unset: nothing is said)", count: 2, rows: ':713' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "How a question's data sources reach the model: 'all-sources' (the default) sends every offered source's guidance and tools on the first request; 'in-loop' sends a directory and the tool load_source, with find_source beside it when a first step narrowed the list, and a source's guidance and tools after the model loads it. Any other value is refused", count: 2, rows: ':387' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "Path to a file holding the model catalog — the container-friendly delivery of MODEL_CATALOG, same schema; setting both is refused", count: 1, rows: ':340' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "RFC 3161 timestamp authority endpoint for signed records (default: https://freetsa.org/tsr; a failed or unreachable authority degrades to an untimestamped record, never a failed publish)", count: 1, rows: ':647' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "Seal records only: '1'/'true' turns the public state off — both publish routes refuse a request for it (an absent visibility included) and the dialog and dashboard show it unavailable; records already public stay public. Off by default", count: 2, rows: ':490' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "Serve ONE Socrata portal: '1'/'true' makes SITE_DEFAULT_PORTAL the only Socrata portal the query routes and the model's socrata__get_data/socrata__fetch calls (or get_data/fetch, the bare names) use; a request or call naming another is refused. Data Commons and Boston OpenContext stay outside it. A lock to a Socrata portal other than New York City's removes NYC City Record (a pack fixed to New York City's portal) from what the site offers, lists and finds. Off by default", count: 1, rows: ':363' },
  { path: "scripts/preflight-env.mjs", kind: 'operator', text: "Transparency-log entries endpoint for signed records (default: https://rekor.sigstore.dev/api/v1/log/entries; a failed or unreachable log degrades to a record with no log entry, never a failed publish)", count: 1, rows: ':648' },
  { path: "scripts/update-portals.mjs", kind: 'other', other: 'developer output', text: "Results:", count: 1, rows: ':540' },
  { path: "scripts/update-portals.mjs", kind: 'other', other: 'developer output', text: "records loaded", count: 1, rows: ':327' },
  { path: "src/app/(app)/evidence/page.tsx", kind: 'other', other: 'verb', text: "Published analyses of civic data, made with AI assistance. Each one records its queries, data sources and model, and says where something was not recorded. Anyone can check that an analysis is unchanged.", count: 1, rows: ':21' },
  { path: "src/app/(marketing)/about/page.tsx", kind: 'one-set', text: "But easier access doesn&apos;t mean easier understanding. AI can retrieve data quickly, but interpreting that data &mdash; understanding its limitations, recognizing when results are incomplete or misleading, and drawing responsible conclusions &mdash; requires critical literacy that the tools alone don&apos;t provide. A confident-sounding AI answer about crime trends or housing data can be wrong, decontextualized, or missing crucial caveats.", count: 1, rows: ':153' },
  { path: "src/app/(marketing)/about/page.tsx", kind: 'other', other: 'protocol name', text: "Civic AI Tools is an open-source project that connects AI assistants to government open data using the Model Context Protocol.", count: 1, rows: ':13' },
  { path: "src/app/(marketing)/about/page.tsx", kind: 'other', other: 'protocol name', text: "connectors for civic data. Our landscape research (April 2026) also found official government connectors from the US Census Bureau and France. It reports a US Digital Corps pilot in which query accuracy rose from near 0% to 95% with MCP, the Model Context Protocol.", count: 1, rows: ':236' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'identity', phrase: "one AI model", count: 1, rows: ':42' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'identity', text: "The model this site starts on. In the October 2026 run it got the main answer right on 8 of 11 questions, and partly right on the other three, at about half a cent a question in that run: under a tenth of what Sonnet 5.5 and Opus 5.5 cost. It was also the fastest of those three, with a median of 15 seconds.", count: 1, rows: ':385' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'identity', text: "This site reaches it through OpenRouter, which passes each question to one of several companies that run the model. This site lets only three of those companies answer its questions: Cohere, GMICloud and Xiaomi. OpenRouter picks among the three for each question, and if none of them can take it, the question fails rather than going to another company.", count: 1, rows: ':420' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'identity', text: "When an author publishes an analysis they had kept private, a second model first reviews it against a fixed checklist. The reviewer is the first model on this site&apos;s list of reviewers that did not write the analysis. Earlier analyses keep the model names recorded with them.", count: 1, rows: ':453' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'one-set', text: "&mdash; conflating results from different datasets when multiple are queried in one session", count: 1, rows: ':510' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'one-set', text: "&mdash; reporting numbers that weren&apos;t in the query results", count: 1, rows: ':506' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'one-set', text: "In this site&apos;s results, expand &ldquo;How was the AI guided?&rdquo; to see the specific instructions and domain knowledge that shaped the AI&apos;s approach to your question.", count: 1, rows: ':169' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'one-set', text: "LLMs have a finite context window. System prompts, conversation history, tool results, and the response itself all compete for that space. This site uses a fresh context for each query, maximizing room for reasoning. In longer sessions (Claude Code, Cursor), older context is automatically summarized to free space &mdash; which is one reason why the same query can produce different results in different environments.", count: 2, rows: ':356' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'code value', text: "{ results: [...], count: 5 }", count: 1, rows: ':271' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'domain noun', text: "&mdash; their knowledge is frozen at a point in time. When asked about current government records, a model without data access has no choice but to draw on whatever it absorbed during training. This often means hedging with phrases like &ldquo;as of my last update&rdquo; or, worse, generating plausible-sounding but entirely fabricated statistics &mdash; a phenomenon called", count: 1, rows: ':150' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'outcome sense', text: "&mdash; generating SoQL with incorrect column names or unsupported functions, leading to errors or misleading results", count: 1, rows: ':509' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'outcome sense', text: "Full evaluation methodology and results (November 2026, with three open-weight models):", count: 1, rows: ':457' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'path', text: "https://github.com/npstorey/civic-ai-tools/blob/main/docs/research/model-evaluation-results.md", count: 1, rows: ':475' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'path', text: "model-evaluation-results.md", count: 1, rows: ':479' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'other', other: 'protocol name', phrase: "the Model Context Protocol", count: 1, rows: ':43' },
  { path: "src/app/(marketing)/learn/page.tsx", kind: 'published-record', phrase: "verifiable records", count: 1, rows: ':68' },
  { path: "src/app/(marketing)/project/page.tsx", kind: 'other', other: 'verb', text: "records how that direction was decided.", count: 1, rows: ':178' },
  { path: "src/app/(marketing)/project/page.tsx", kind: 'published-record', text: "serves signed records from a static site, and", count: 1, rows: ':199' },
  { path: "src/app/(marketing)/project/page.tsx", kind: 'published-record', text: "signs, views and verifies records from a terminal.", count: 1, rows: ':190' },
  { path: "src/components/DirectoryClient.tsx", kind: 'other', other: 'domain noun', text: "Campaign finance (FEC) is covered, but actual election results are not.", count: 1, rows: ':771' },
  { path: "src/components/DirectoryClient.tsx", kind: 'other', other: 'domain noun', text: "Elections & Voting Results", count: 1, rows: ':771' },
  { path: "src/components/DirectoryClient.tsx", kind: 'other', other: 'domain noun', text: "Property Records", count: 1, rows: ':775' },
  { path: "src/components/NarrationExplainer.tsx", kind: 'one-set', text: "Summarizes results like \"Found 5 datasets\" or \"Retrieved 100 rows\"", count: 1, rows: ':15' },
  { path: "src/components/ResponsePanel.tsx", kind: 'other', other: 'domain noun', phrase: "current government records", count: 2, rows: ':341, :362' },
  { path: "src/components/SkillPromptDisclosure.tsx", kind: 'one-set', text: "## DATE RANGE GUIDELINES (to avoid timeouts) | Dataset Type | Safe Range | |--------------|------------| | NYC 311 (~10k/day) | Up to 30 days | | Chicago 311 (~5k/day) | Up to 30 days | | Housing Violations (~500/day) | Up to 90 days | ## ERROR HANDLING - 400 Bad Request: Check field names (case-sensitive), validate data types - 404 Not Found: Verify dataset ID format (4x4: abcd-1234) - Empty results: Try broader query, check field values with sample data first", count: 1, rows: ':94' },
  { path: "src/components/SkillPromptDisclosure.tsx", kind: 'one-set', text: "Timeouts, empty results, and safe date ranges", count: 1, rows: ':83' },
  { path: "src/components/answer-view/AnswerView.tsx", kind: 'other', other: 'verb', text: "The notebook metadata records the sandbox runtime versions used at execution.", count: 1, rows: ':617' },
  { path: "src/components/answer-view/WhereItWent.tsx", kind: 'identity', text: "The model:", count: 1, rows: ':155' },
  { path: "src/components/evidence/AttestationDialog.tsx", kind: 'one-set', text: "Re-runs the exact same prompt and tools N times to measure how stable the results are. Each run uses your API key and may take 30-120 seconds.", count: 1, rows: ':689' },
  { path: "src/components/evidence/AttestationDialog.tsx", kind: 'one-set', text: "Results (", count: 1, rows: ':754' },
  { path: "src/components/evidence/AttestationDialog.tsx", kind: 'other', other: 'developer output', text: "[attestation] could not load the model list this instance offers", count: 2, rows: ':185, :198' },
  { path: "src/components/explore/LiveResponsePanel.tsx", kind: 'one-set', text: "This query is taking longer than usual. Complex queries on this site are subject to token and tool-call limits &mdash; the analysis may be cut short. Don&apos;t close this tab &mdash; results will appear when complete.", count: 1, rows: ':190' },
  { path: "src/components/shared/McpResponseDisplay.tsx", kind: 'model-facing', text: "Continue the analysis below. Do NOT re-query the data — synthesize from the results already described.", count: 1, rows: ':764' },
  { path: "src/components/shared/QuerySurface.tsx", kind: 'one-set', text: "Results", count: 1, rows: ':362' },
  { path: "src/components/shared/QuerySurface.tsx", kind: 'other', other: 'code value', text: "notebook-results", count: 1, rows: ':408' },
  { path: "src/components/shared/QuerySurface.tsx", kind: 'other', other: 'code value', text: "query-results max-w-6xl mx-auto px-6", count: 2, rows: ':358, :408' },
  { path: "src/components/shared/QuerySurface.tsx", kind: 'other', other: 'code value', text: "results", count: 1, rows: ':358' },
  { path: "src/hooks/useLiveTrace.ts", kind: 'one-set', text: "Connection lost before the query finished. Partial results may be shown.", count: 1, rows: ':509' },
  { path: "src/lib/bpmn/animation.ts", kind: 'one-set', text: "— evaluating results...", count: 1, rows: ':112' },
  { path: "src/lib/bpmn/animation.ts", kind: 'other', other: 'code value', text: "AI Model", count: 6, rows: ':39, :40, :41, :42, :43, :44' },
  { path: "src/lib/bpmn/traces.ts", kind: 'one-set', text: "Evaluating results", count: 6, rows: ':126, :294, :336, :430, :472, :762' },
  { path: "src/lib/evidence/trust-signal.ts", kind: 'one-set', text: "The notebook was run end-to-end in a signed sandbox; its outputs are the executed results.", count: 1, rows: ':816' },
  { path: "src/lib/evidence/trust-signal.ts", kind: 'other', other: 'stored entry', text: "Status was derived from pre-attestation lifecycle records.", count: 1, rows: ':449' },
  { path: "src/lib/evidence/trust-signal.ts", kind: 'other', other: 'verb', text: "The stated signer matches the identity our registry records for the signing key.", count: 1, rows: ':574' },
  { path: "src/lib/evidence/trust-signal.ts", kind: 'published-record', text: "Lifecycle from earlier-format records", count: 1, rows: ':448' },
  { path: "src/lib/flows/statement.ts", kind: 'flows-statement', text: "the searches and queries the AI model writes to answer your question, which can include words from your question", count: 1, rows: 'K10-1 (:289), kept by K10-S = A' },
  { path: "src/lib/flows/statement.ts", kind: 'flows-statement', text: "the notebook the AI model writes for your question, which includes your question's text", count: 1, rows: 'K10-2 (:471), kept by K10-S = A' },
  { path: "src/lib/flows/statement.ts", kind: 'other', other: 'code value', text: "Model endpoint", count: 1, rows: 'K10-3 (:519), the model recipient\'s key' },
  { path: "src/lib/mcp/hosting/bridge-source.ts", kind: 'other', other: 'code value', phrase: "This is not \"no records\"", count: 1, rows: ':115 (website #927: the hosted server\'s own message, matched and never shown)' },
  { path: "src/lib/mcp/hosting/stopped-source-fixture.ts", kind: 'other', other: 'code value', phrase: "This is not \"no records\"", count: 2, rows: ':34, :101 (the same message, as the tests\' stand-in server says it)' },
  { path: "src/lib/model-catalog.ts", kind: 'operator', text: "\") is a deployment name — an operator's label for a resource — so it cannot stand in for the model identity that signed records will assert.", count: 2, rows: ':796' },
  { path: "src/lib/model-catalog.ts", kind: 'operator', text: "has an empty or non-string \"model\". Give it the model identity this instance will assert in signed records, or remove it, then restart the server.", count: 2, rows: ':788' },
  { path: "src/lib/model-client.ts", kind: 'operator', text: "No model API key is configured:", count: 1, rows: ':103' },
  { path: "src/lib/model-resolver.ts", kind: 'identity', text: "The model \"", count: 1, rows: ':88' },
  { path: "src/lib/model-resolver.ts", kind: 'operator', text: "is required when this instance does not use the built-in model endpoint.", count: 1, rows: ':146' },
  { path: "src/lib/notebook-author/notebook-validation-reading.ts", kind: 'other', other: 'verb', text: "The package records no result for that check, as in a package published before notebooks carried one. An absence, not a failure.", count: 1, rows: ':114' },
  { path: "src/lib/notebook-author/phase-d.ts", kind: 'other', other: 'code value', text: "head = _df.head(5).to_dict(\"records\")", count: 1, rows: ':127' },
  { path: "src/lib/notebook-author/phase-d.ts", kind: 'other', other: 'code value', text: "head = df.head(5).to_dict(\"records\")", count: 1, rows: ':171' },
  { path: "src/lib/openrouter-streaming.ts", kind: 'one-set', text: "Analyzing results and deciding next step...", count: 1, rows: ':224' },
  { path: "src/lib/openrouter-streaming.ts", kind: 'operator', text: "[model endpoint dialect:", count: 1, rows: ':65' },
  { path: "src/lib/output-format/present-step.ts", kind: 'of2-of3', count: 1, rows: 'OF2/OF3-owned: every token in the file' },
  { path: "src/lib/privacy-facts.ts", kind: 'one-set', text: "The site's own logs record which steps ran, how long they took, how large their results were, and the kind of any error.", count: 1, rows: 'K10-5 (:202)' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "to anyone who opens it. The public list of records shows your name.", count: 1, rows: 'K10-7 (:245)' },
  { path: "src/lib/privacy-facts.ts", kind: 'identity', text: "which AI model answered", count: 1, rows: 'K10-8 (:360)' },
  { path: "src/lib/privacy-facts.ts", kind: 'other', other: 'code value', text: "Model endpoint", count: 1, rows: 'K10-10 (:658), the key equal to K10-3' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "Published records, and the parts of a record uploaded while it is being prepared, are stored with Vercel Blob, a file storage service.", count: 1, rows: 'K10-13 (:694)' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "Published records, and the parts of a record uploaded while it is being prepared, are stored in a file store the operator runs or rents.", count: 1, rows: 'K10-14 (:705)' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "Accounts and records are kept in a Postgres database run by a managed database service (Neon).", count: 1, rows: 'K10-15 (:846)' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "Accounts and records are kept in a Postgres database the operator runs or rents.", count: 1, rows: 'K10-16 (:857)' },
  { path: "src/lib/privacy-facts.ts", kind: 'other', other: 'verb', text: "It records", count: 1, rows: 'K10-18 (:1160)' },
  { path: "src/lib/privacy-facts.ts", kind: 'other', other: 'verb', text: "It also records", count: 1, rows: 'K10-19 (:1161)' },
  { path: "src/lib/privacy-facts.ts", kind: 'published-record', text: "This site seals records only: a record you publish is stored and signed, but never listed or shown publicly,", count: 1, rows: 'K10-20 (:1294)' },
  { path: "src/lib/privacy-facts.ts", kind: 'other', other: 'verb', text: ", which records the pages you visit on this site. A published record's address includes its title,", count: 1, rows: 'K10-21 (:1347)' },
  { path: "src/lib/publish-scope.ts", kind: 'other', other: 'code value', text: "records:publish", count: 1, rows: ':34' },
  { path: "src/lib/result-rows/declarations.ts", kind: 'other', other: 'code value', text: "records", count: 1, rows: ':42 (CV-S S2: the CKAN server\'s member name)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model chose which sources to load, from those this question could use.", count: 1, rows: 'K10-28 (:804), bundle :88' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "Every source this question could use was given to the model from the start.", count: 1, rows: 'K10-29 (:814)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model was shown", count: 1, rows: 'K10-30 (:842), bundle :106' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model was first shown", count: 1, rows: 'K10-31 (:855), bundle :106' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model searched for sources, using the words: “", count: 1, rows: 'K10-32 (:866), bundle :205' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model searched for sources with no search words.", count: 1, rows: 'K10-33 (:867), bundle :205' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model asked for another search, using the words: “", count: 1, rows: 'K10-34 (:879), bundle :196' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model asked for another search, with no search words.", count: 1, rows: 'K10-35 (:880), bundle :196' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model was not offered a search for sources.", count: 1, rows: 'K10-36 (:889), bundle :115' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model was offered a search for sources. The search method is recorded as", count: 1, rows: 'K10-37 (:891), bundle :115' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "This record does not include the text of the system prompt (the instructions the model was given before the question).", count: 1, rows: 'K10-53 (:1010)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "This record does not include the text of the system prompt (the instructions the model was given before the question), or a hash of it.", count: 1, rows: 'K10-54 (:1012)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The model was given", count: 1, rows: 'K10-55 (:1030), bundle :448' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The text of the system prompt the model was given, kept outside the signed record. It is shown only if it matches the hash this record states.", count: 1, rows: 'K10-56 (:1039)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "The text of the system prompt the model was given, as the signed record includes it.", count: 1, rows: 'K10-57 (:1041)' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "that a first step narrowed; the record does not name the model that made that step", count: 1, rows: 'S6 B2-5, the v2 bundle\'s trace.selectionSpan.requestModel, its words for an absent value' },
  { path: "src/lib/sources/copy.ts", kind: 'hub-quoted', text: "Tried to narrow the list of sources shown to the AI, and did not; the record does not name the model", count: 1, rows: 'S7 W0, the v2 bundle\'s trace.selectionSpan.requestModel, its words for a failed step that names no model' },
  { path: "src/lib/sources/copy.ts", kind: 'identity', text: "That step sends your question to the model you asked,", count: 1, rows: 'S6 B2 W509, the research check\'s fold (:987): the model the reader picked, named after it' },
  { path: "src/lib/streaming.ts", kind: 'other', other: 'code value', text: "no model api key", count: 1, rows: ':370' },
  { path: "src/lib/streaming.ts", kind: 'other', other: 'domain noun', text: "Search legislative records", count: 1, rows: ':1232' },
  { path: "src/lib/streaming.ts", kind: 'other', other: 'domain noun', text: "bills, laws and other legislative records", count: 1, rows: ':1230' },
];

// --- The reader -----------------------------------------------------------------------------------------------------

interface Hit {
  readonly path: string;
  /** The line the token sits on (1-based). */
  readonly line: number;
  readonly word: Word;
  /** The part's text, whitespace collapsed and trimmed. */
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();
const isPath = (s: string): boolean => /^(\/|@\/|\.\.?\/)/.test(s) || /\/records\b/i.test(s);

function isModuleSpecifier(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) return true;
  if (ts.isLiteralTypeNode(parent) && parent.parent && ts.isImportTypeNode(parent.parent)) return true;
  if (ts.isCallExpression(parent)) {
    if (parent.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
    if (ts.isIdentifier(parent.expression) && parent.expression.text === 'require') return true;
  }
  return false;
}

/** Every token of the words in a source's text parts. */
function wordsIn(file: string, source: string): Hit[] {
  const kind = /\.[cm]?[jt]sx$/.test(file) ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const hits: Hit[] = [];
  const lineOf = (pos: number): number => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const visit = (node: ts.Node): void => {
    let cooked: string | null = null;
    if (ts.isJsxText(node)) cooked = node.text;
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) cooked = node.text;
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) cooked = node.text;
    if (cooked !== null && !isModuleSpecifier(node) && !isPath(cooked)) {
      const text = collapse(cooked);
      const start = node.getStart(sf);
      const raw = source.slice(start, node.getEnd());
      for (const [word, pattern] of PATTERNS) {
        const found = [...text.matchAll(pattern)];
        const rawFound = [...raw.matchAll(pattern)];
        found.forEach((m, i) => {
          const at = rawFound.length === found.length ? start + (rawFound[i].index ?? 0) : start;
          hits.push({ path: file, line: lineOf(at), word, text, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
        });
      }
      if ((ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) && PLURALIZED_RECORD.test(cooked)) {
        const at = text.length - 'record'.length;
        hits.push({ path: file, line: lineOf(node.getEnd() - 1), word: 'item record', text, start: at, end: text.length });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** The entry that covers a hit: a whole-text entry, then a phrase holding the token, then a path entry. */
function coveringEntry(hit: Hit, entries: readonly Exception[]): Exception | undefined {
  const whole = entries.find((e) => e.text !== undefined && e.text === hit.text);
  if (whole) return whole;
  const phrase = entries.find((e) => {
    if (e.phrase === undefined) return false;
    for (let i = hit.text.indexOf(e.phrase); i !== -1; i = hit.text.indexOf(e.phrase, i + 1)) {
      if (i <= hit.start && hit.end <= i + e.phrase.length) return true;
    }
    return false;
  });
  if (phrase) return phrase;
  return entries.find((e) => e.text === undefined && e.phrase === undefined);
}

interface Reading {
  uncovered: Hit[];
  used: Map<Exception, number>;
}

function check(hits: readonly Hit[], exceptions: readonly Exception[]): Reading {
  const used = new Map<Exception, number>(exceptions.map((e) => [e, 0]));
  const uncovered: Hit[] = [];
  for (const hit of hits) {
    const entry = coveringEntry(hit, exceptions.filter((e) => e.path === hit.path));
    if (entry === undefined) uncovered.push(hit);
    else used.set(entry, (used.get(entry) ?? 0) + 1);
  }
  return { uncovered, used };
}

/** The universe: every tracked file of the parsed kinds, tests and declaration files excluded. */
function universe(): string[] {
  const tracked = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  return tracked.filter(
    (name) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) && !/\.test\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) && !/\.d\.ts$/.test(name) &&
      fs.existsSync(path.join(ROOT, name)),
  );
}

const FILES = universe();
const HITS: Hit[] = FILES.flatMap((f) => wordsIn(f, fs.readFileSync(path.join(ROOT, f), 'utf8')));
const READING = check(HITS, EXCEPTIONS);

// --- The instrument, shown able to fail -----------------------------------------------------------------------------

test('the reader finds each word in each kind of text part, and skips paths, specifiers, substitutions, comments and identifiers', () => {
  const fixture = [
    "import x from './records/a';",
    '// the model writes the records',
    'const theModel = 1;',
    "const a = 'The model writes the answer';",
    'const b = `Sent to the model service`;',
    'const c = `Retrieved ${n} record${n === 1 ? "" : "s"} and ${m} results`;',
    "const d = '/records/abc';",
    "const e = 'Retrieved 1 record from a dataset, and the AI model endpoint';",
    'export function F() { return <p title="One extra model call">Counting\n  records</p>; }',
  ].join('\n');
  const seen = wordsIn('fixture.tsx', fixture).map((h) => `${h.line}:${h.word}`);
  assert.deepEqual(seen.sort(), [
    '4:the model',
    '5:provider',
    '5:the model',
    '6:item record',
    '6:results',
    '8:AI model',
    '8:item record',
    '8:provider',
    '9:model call/output',
    '10:records',
  ].sort(), `the reader read: ${JSON.stringify(seen)}`);
});

test('a planted string fails the guard, and a second copy of an excepted text fails its count', () => {
  const planted = wordsIn('src/planted.ts', "export const S = 'The model chose these rows.';");
  assert.equal(check(planted, []).uncovered.length, 1, 'a planted "The model" was not reported');
  const allow: Exception[] = [{ path: 'src/planted.ts', kind: 'identity', text: 'The model: GPT', count: 1, rows: '-' }];
  const twice = wordsIn('src/planted.ts', "export const A = 'The model: GPT';\nexport const B = 'The model: GPT';");
  assert.equal(check(twice, allow).used.get(allow[0]), 2, 'the entry did not count the second copy');
});

// --- The guard ------------------------------------------------------------------------------------------------------

test('the universe is git ls-files, and it holds the files this guard is known to read', () => {
  assert.ok(FILES.length > 400, `PREMISE: git ls-files yielded ${FILES.length} parsed files`);
  for (const f of ['src/lib/streaming.ts', 'src/components/composer/copy.ts', 'scripts/preflight-env.mjs']) assert.ok(FILES.includes(f), `${f} is not read`);
});

test('the guard: no token of the old words outside EXCEPTIONS', () => {
  assert.equal(
    READING.uncovered.length,
    0,
    `${READING.uncovered.length} token(s) no EXCEPTIONS entry covers (the AI / the AI provider / rows):\n` +
      READING.uncovered.map((h) => `  ${h.path}:${h.line}  [${h.word}]  ${JSON.stringify(h.text.length > 160 ? `${h.text.slice(0, 160)}…` : h.text)}`).join('\n'),
  );
});

test('the guard: every EXCEPTIONS entry covers exactly its count of tokens, in a file the guard reads', () => {
  const problems: string[] = [];
  for (const e of EXCEPTIONS) {
    const named = e.text ?? e.phrase;
    if (e.text !== undefined && e.phrase !== undefined) problems.push(`${e.path} ${e.rows}: an entry names a text or a phrase, not both`);
    if (!FILES.includes(e.path)) problems.push(`${e.path} ${e.rows}: the guard does not read this file`);
    if (named === undefined && e.kind !== 'of2-of3') problems.push(`${e.path} ${e.rows}: only an of2-of3 entry may name a path alone`);
    if ((e.kind === 'other') !== (e.other !== undefined)) problems.push(`${e.path} ${e.rows}: an \`other\` entry, and only one, names its kind`);
    const n = READING.used.get(e) ?? 0;
    if (n !== e.count) problems.push(`${e.path} ${e.rows} (${e.kind}) ${JSON.stringify(named ?? '(path)')}: covers ${n} token(s), expected ${e.count}`);
  }
  assert.deepEqual(problems, []);
});

const S4_PATHS = ['src/lib/sources/copy.ts', 'src/lib/sources/consent.ts', 'src/lib/sources/source-name.ts', 'src/lib/privacy-facts.ts', 'src/lib/flows/statement.ts'];

// S4 W4-B (K10 = A): S4's files hold no path entry; every token left in them is named whole. The kept counts by file
// are the inventory's: the statement's 3 (K10-S's 2 and the key), privacy-facts' 12 kept, identity and key rows, and
// copy.ts's 15 hub-quoted rows (K10-H); consent.ts and source-name.ts hold none. S6 B2 adds copy.ts's one identity row,
// W509's "the model you asked" as the research check's fold words it, and one hub-quoted row, the v2 bundle's words for a
// record that does not name the model that narrowed its list. S7 W0 adds one hub-quoted row, the same bundle's words for
// a failed step whose span names no model, so copy.ts keeps 18 and the files 33.
test('the guard (S4 W4-B, K10 = A): S4\'s files hold no path entry, and their exact entries are the 33 kept tokens', () => {
  assert.deepEqual(EXCEPTIONS.filter((e) => S4_PATHS.includes(e.path) && e.text === undefined && e.phrase === undefined).map((e) => e.path), [], 'a path entry in S4\'s files');
  const kept = Object.fromEntries(S4_PATHS.map((p) => [p, EXCEPTIONS.filter((e) => e.path === p).reduce((n, e) => n + e.count, 0)]));
  assert.deepEqual(kept, { 'src/lib/sources/copy.ts': 18, 'src/lib/sources/consent.ts': 0, 'src/lib/sources/source-name.ts': 0, 'src/lib/privacy-facts.ts': 12, 'src/lib/flows/statement.ts': 3 });
  assert.deepEqual(EXCEPTIONS.filter((e) => e.kind === 'flows-statement').map((e) => e.path), ['src/lib/flows/statement.ts', 'src/lib/flows/statement.ts'], 'K10-S: the statement\'s two sentences');
  assert.equal(EXCEPTIONS.filter((e) => e.kind === 'hub-quoted').length, 17, 'K10-H: the fifteen hub-quoted sentences, and the v2 bundle\'s two');
});

test('the guard: OF2/OF3 entries under src/lib/output-format/ only', () => {
  for (const e of EXCEPTIONS) {
    if (e.kind === 'of2-of3') assert.ok(e.path.startsWith('src/lib/output-format/'), `${e.path}: an of2-of3 entry outside output-format`);
  }
});

test('with the record census: an entry in a file it reads names a record word only where its ALLOWLIST holds the text', () => {
  const census = fs.readFileSync(path.join(ROOT, 'src/app/record-word-census.test.ts'), 'utf8');
  const filesBlock = census.slice(census.indexOf('const FILES'), census.indexOf('];', census.indexOf('const FILES')));
  const censusFiles = [...filesBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(censusFiles.length > 30, `PREMISE: read ${censusFiles.length} files from the record census`);
  const problems = EXCEPTIONS.filter((e) => censusFiles.includes(e.path) && /\brecords?\b/i.test(e.text ?? e.phrase ?? ''))
    .filter((e) => !census.includes(e.text ?? e.phrase ?? ''))
    .map((e) => `${e.path} ${e.rows}: ${JSON.stringify(e.text ?? e.phrase)} is not in the record census's ALLOWLIST`);
  assert.deepEqual(problems, []);
});

// The blind spot above, closed for its one ruled text (OA-1414; the seat's 7290073233, Q3): the explore diagram's lane
// for the AI is named "The AI" (it read "AI Model"), which `bpmn-js` renders from this file.
test('the explore diagram\'s lane for the AI is named "The AI" (public/bpmn/mcp-query-flow.bpmn)', () => {
  const bpmn = fs.readFileSync(path.join(ROOT, 'public/bpmn/mcp-query-flow.bpmn'), 'utf8');
  const lanes = [...bpmn.matchAll(/<bpmn:participant id="Participant_AI" name="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(lanes, ['The AI']);
});
