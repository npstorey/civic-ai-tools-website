/**
 * Guard: no file this repository tracks spells an open-data portal hostname
 * unless it is classified as something other than a default (#407).
 *
 * The instance's default portal is configuration, not a literal. A hostname
 * written into a route, a component or the skill text the model reads makes one
 * deployment's city the silent default of every instance built from this
 * repository — invisible on the reference instance, wrong everywhere else. It is
 * the same defect class as a hex colour written past a design token (#217), and
 * the same one the server carries in its own tree.
 *
 * WHAT THIS GUARD NAMES, AND WHAT IT DOES NOT
 *
 * It names a *convention*, not the five hostnames #407 happened to list: the
 * `data.<org>.<tld>` / `opendata.<org>.<tld>` / `<org>.data.socrata.com` shapes
 * that open-data portals are published under, plus the aggregate endpoints this
 * codebase reaches by name. Its blind spots are stated so no one reads a green
 * as more than it is:
 *
 *   - A portal outside that convention (`performance.cityofchicago.org` was one,
 *     a bare IP, a vanity domain) is NOT matched. The guard cannot enumerate
 *     every hostname a portal might use; it catches the shape they nearly all
 *     take.
 *   - `*.test.ts` and `*.test.tsx` are OUT of scope, deliberately. A test file is
 *     not a run input and reaches no reader. The cost of that boundary is real
 *     and worth writing down: a test that hardcodes a portal can keep passing
 *     while the resolver it should be exercising regresses, which is why the
 *     resolver is pinned by behaviour elsewhere and not only by this scan.
 *   - A hostname assembled at runtime from parts, or read from a fixture this
 *     list excepts, is not matched. This is a source scan.
 *   - Only the extensions in `SCANNED_EXTENSIONS` are read. JSON, CSV, YAML and
 *     `.env*` templates are tracked too and are NOT in this universe.
 *
 * THE UNIVERSE IS `git ls-files`, NOT A DIRECTORY (Wave N11 #434 F-W). This
 * guard used to walk `src/` with `readdirSync`, so a default written anywhere
 * else was invisible to it: a default portal literal placed in `scripts/` went
 * green on CI (draft #462, part 1), and five tracked files outside `src/`
 * already spelled a hostname nobody had classified. It now reads every tracked
 * file of the scanned extensions, wherever it sits, tests excluded — the
 * `model-call-registry.test.ts` precedent (#363) — so a directory that does
 * not exist yet is in scope the day it lands. Paths below are repository
 * paths, and one path may carry more than one classification; the hit counts
 * of a path's entries sum.
 *
 * AND THE INSTALLED ROUTER PACKAGE (#599 W2). The skill text and the tool
 * schemas moved out of `src/lib/mcp/` into `@typedstandards/civic-typed-router`,
 * which no `git ls-files` lists. A guard over the tracked tree alone would have
 * gone on passing over text that is no longer in it, so the universe also takes
 * the package's installed runtime files (`routerFiles`), and their hostnames are
 * classified and counted below like any other path.
 *
 * EVERY EXCEPTION CARRIES ITS CLASSIFICATION. A hostname may stay in the tree
 * only as a fixture, as marketing copy, as a reference table of portals the
 * project has tested, as the fixed domain of a named data-source server, or as
 * documentation — never as a run-input default. The second test below holds
 * that line. `EXCEPTIONS` is populated as of #407, so that test is no longer
 * vacuous: it is the only assertion that can fail when someone tries to keep a
 * run-input default by excepting it.
 *
 * THE TEST OF A RUN-INPUT DEFAULT, since the list is now a set of claims about
 * which hostnames are not one. A hostname is a run-input default when a run
 * that named no portal INHERITS it — when it becomes the `portal` argument of a
 * call, a span attribute on the trace, or a line in a document derived from the
 * record. It is not one when it is data captured from a past run, prose about a
 * deployment, a menu of portals offered as choices, the fixed home of a server
 * this codebase routes to by name, or a comment. Each entry below states which,
 * and a wrong classification is a claim standing in the tree.
 *
 * TWO EXTENSIONS #407 MADE, AND WHY EACH WAS NEEDED.
 *
 *   - `server-endpoint` joined the classifications. `api.datacommons.org` and
 *     `data.boston.gov` are not one instance's city and cannot be configured
 *     away: they are where a NAMED server this codebase routes to lives, or
 *     where the data that server fronts actually is. Sweeping them in with the
 *     city defaults would have said something false about them, and excepting
 *     them as "documentation" would have said nothing at all.
 *   - EVERY EXCEPTION DECLARES ITS HIT COUNT, and the first test checks it.
 *     Exceptions are matched by PATH, so without this a file on the list is
 *     unguarded for as long as it stays on it — and the list's own first
 *     customer, `components/QueryForm.tsx`, is a file that carried a run-input
 *     default AND a reference table in the same 12 lines. A count is stable
 *     under every edit that does not add a hostname, and fails on the one that
 *     does: a sixth portal added to a five-portal menu, or a run-input default
 *     written into a file whose other hostnames are legitimately excepted. It
 *     is bidirectional for the same reason the model-call registry's
 *     assertions are — it fails when the tree grows past the claim AND when the
 *     claim outlives the tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Why a portal hostname is allowed to remain at a given path. */
type Classification =
  /** Test or preview data that never reaches a run input or a reader. */
  | 'fixture'
  /** Prose about the reference deployment, on a marketing surface. */
  | 'marketing-copy'
  /** A table of portals the project has tested, offered as choices, not defaults. */
  | 'reference-table'
  /**
   * The fixed domain of a NAMED data-source server this codebase routes to —
   * its own host, or the host the data it fronts actually lives on. Not one
   * instance's city and not configurable per instance: an operator who points
   * at a different server names a different server, they do not re-home this
   * one.
   */
  | 'server-endpoint'
  /** Developer documentation, not shipped text. */
  | 'documentation'
  /**
   * A value a run is started with when the caller supplied none. Never
   * exceptable — this member exists so the rule can be asserted rather than
   * only described.
   */
  | 'run-input-default';

interface Exception {
  /** Repository path, as `git ls-files` prints it. */
  readonly path: string;
  readonly classification: Classification;
  /**
   * How many hostname occurrences this classification covers. Checked, so the
   * exception guards the file rather than exempting it: adding a hostname to an
   * excepted file fails until someone states what the new one is.
   */
  readonly hits: number;
  /** Why this hostname is not a run-input default, in one sentence. */
  readonly why: string;
}

/**
 * The classified universe. Under `src/`, measured at `77e51bd`: 102 hits across 24 files, of
 * which #407 took 7 files to zero and classified the 17 below. An entry here is
 * a claim that the hostnames at that path are not a default any run can inherit.
 *
 * Six of the seven were routed through the resolver in `site-config.ts` — the
 * two compare routes, the notebook route, `QuerySurface`, `McpFlowDiagram` and
 * `McpResponseDisplay`. The seventh, `lib/notebook-author/helpers/fetch_socrata.py`,
 * had no run input to route: its single hit was a docstring example, and it was
 * neutralized to the `<portal>` placeholder the same docstring already used.
 * That distinction is worth the extra line, because the helper embeds verbatim
 * into a signed notebook cell, so the fix there is about shipped text rather
 * than about where a run is sent.
 *
 * 7 + 17 = 24. `QueryForm.tsx` is in the 17 and not the 7: it carried a
 * run-input default and a reference table twelve lines apart, and went 6 hits
 * to 5 rather than to zero — which is why exceptions are counted, not merely
 * listed by path.
 *
 * Outside `src/`, measured at `b42acdf` when the universe became `git ls-files`:
 * 32 hits across 5 files, classified at the foot of the list. One of them,
 * `scripts/rehearse-instance-identity.ts`, handed `generateNotebook` a hostname
 * in its run-portal slot; that argument is now `null` rather than classified,
 * because a hostname in a run-input slot is the one thing no classification
 * may cover, even where the call it rehearses names the same portal.
 */
const EXCEPTIONS: readonly Exception[] = [
  {
    path: 'src/lib/bpmn/traces.ts',
    classification: 'fixture',
    hits: 21,
    why: 'Captured tool-call arguments from past runs, replayed on /explore as a recording of what those runs did; nothing here starts a run.',
  },
  {
    path: 'src/app/(marketing)/learn/page.tsx',
    classification: 'marketing-copy',
    hits: 1,
    why: 'Teaching copy on /learn quoting a real tool call so a reader can see what one looks like; the page starts no run. Its skill-text excerpts left with P10-33 and its set-up example moved to /project (UX-2 P10, site Q3 = P).',
  },
  {
    path: 'src/app/(marketing)/project/page.tsx',
    classification: 'marketing-copy',
    hits: 2,
    why: 'The local set-up example in "Run it yourself", moved from /learn by UX-2 P10 (site Q3 = P): a configuration and a command naming a portal for the reader to replace; the page starts no run.',
  },
  // UX-2 P3b-2 (Q7 = A) removed the form's `PORTALS` menu, and with it this list's `src/components/QueryForm.tsx` row
  // (`reference-table`, 5 hits): the form now names no portal hostname.
  {
    path: 'src/lib/streaming.ts',
    classification: 'reference-table',
    hits: 6,
    why: "`getPortalCity`'s portal-to-city display map, which translates a portal a run already named into a reader's word for it and supplies none when it does not recognise one. San Francisco appears under its current address and its old one, which published records name.",
  },
  {
    path: 'src/lib/query-presentation.ts',
    classification: 'reference-table',
    hits: 3,
    why: "The suggested questions' own portals (#868 D2 = A): each question names a city, and the portal travels with it to the run only when a reader clicks that suggestion, as a choice they made; a run that names no portal inherits none of these, and a locked instance hides every one not its own.",
  },
  {
    path: 'src/lib/notebook-author/tool-to-cell.ts',
    classification: 'server-endpoint',
    hits: 4,
    why: 'Citation labels and dataset URLs for the Boston OpenContext server, which is CKAN-native and fronts exactly this domain — a resource id from that server is on that host, so the citation states where the fetched data actually lives.',
  },
  {
    path: 'src/components/SkillPromptDisclosure.tsx',
    classification: 'reference-table',
    hits: 3,
    why: 'Curated excerpts of the skill text, shown to a reader so they can see the dataset knowledge the model was given; a disclosure surface, not an input.',
  },
  {
    path: 'src/lib/notebook-author/helpers/fetch_opencontext.py',
    classification: 'server-endpoint',
    hits: 3,
    why: "The CKAN DataStore API base URL of the Boston server this helper exists to call — that server's address, not a portal a run chooses, and the URL the embedded cell genuinely requests.",
  },
  {
    path: 'src/components/notebook/__dev__/sampleExecutedNotebook.ts',
    classification: 'fixture',
    hits: 2,
    why: 'A hand-built executed-notebook sample for the dev preview route, never reachable from a run.',
  },
  {
    path: 'src/lib/mcp/registry.ts',
    classification: 'server-endpoint',
    hits: 1,
    why: "Google Data Commons' hosted MCP endpoint, named in the comment on endpoint normalization; the default itself is the router package's (`dist/civic/env.js` below), overridable through `DATA_COMMONS_MCP_URL`.",
  },
  {
    path: 'src/lib/sources/copy.ts',
    classification: 'server-endpoint',
    hits: 1,
    why: "Boston OpenContext's what-line on the Sources rows (R6 PL, ruling D1 = A) names the domain that server fronts, so a reader knows whose data it is; it is reader text, and no run reads it. (Router 0.11.0's Analyze Boston row, two more, left with the pack: CKAN-2-WEB P1.)",
  },
  {
    path: 'src/lib/notebook-author/helpers/fetch_data_commons.py',
    classification: 'server-endpoint',
    hits: 2,
    why: "The Data Commons observation API this helper calls; the same third-party service address as the registry entry above, and likewise the URL the embedded cell genuinely requests.",
  },
  {
    path: 'src/app/(app)/dev/notebook-preview/NotebookPreviewClient.tsx',
    classification: 'fixture',
    hits: 1,
    why: 'The portal prop of the dev-only /dev/notebook-preview page, which states on its face that it drives no live traffic and renders the fixture above.',
  },
  {
    path: 'src/components/notebook/NotebookOutput.tsx',
    classification: 'documentation',
    hits: 1,
    why: 'A worked example inside the JSDoc of the `portal` prop, describing the shape of a value the caller supplies.',
  },
  {
    path: 'src/lib/mcp/client.ts',
    classification: 'documentation',
    hits: 1,
    why: "A code comment recording where the Data Commons hosted endpoint lives, beside the routing that reaches it.",
  },
  {
    path: 'src/lib/notebook-author/fixtures/README.md',
    classification: 'documentation',
    hits: 1,
    why: 'The recorded argument list that produced the checked-in pre-stamp package, written down so the fixture can be regenerated and audited.',
  },
  {
    path: 'scripts/eval-models.mjs',
    classification: 'fixture',
    hits: 15,
    why: "The evaluation's question set: each question names its city in its own text and carries that city's portal beside it, so a harness run for that question starts on the portal the question is about; it is the harness's input data, not an instance's default, and nothing in the app runs from it.",
  },
  {
    path: 'scripts/rehearse-instance-identity.ts',
    classification: 'fixture',
    hits: 2,
    why: "The portal a synthetic rehearsal call names in its own arguments, on a `.example.gov` host, once for the notebook and once for the package; the rehearsal's run-portal argument is `null`, so no run inherits it.",
  },
  {
    path: 'docs/project-plan.md',
    classification: 'documentation',
    hits: 4,
    why: 'Early planning prose: a sketched request body and trace, and an open question about whether queries should default to a portal — the question this guard now answers.',
  },
  {
    path: 'docs/RETROSPECTIVE.md',
    classification: 'documentation',
    hits: 2,
    why: 'Session retrospectives naming the Data Commons endpoint and the Boston server domain while recounting how #407 and its probes were measured.',
  },
  {
    path: 'docs/api/records-publish.md',
    classification: 'documentation',
    hits: 1,
    why: 'A worked publish request in the API contract, whose tool call names the portal it addressed.',
  },
  {
    path: 'docs/model-evaluation-2026-10.md',
    classification: 'documentation',
    hits: 7,
    why: "The October 2026 model evaluation's record of San Francisco's portal move (the old host redirecting to the new one) and the reference answer read from the new host; it reports what the portals did, and nothing runs from it.",
  },
  {
    path: 'docs/model-evaluation-2026-11.md',
    classification: 'documentation',
    hits: 1,
    why: "The November 2026 model evaluation's appendix of reviewed citation failures, quoting one reviewer's reason, which quotes an answer naming Los Angeles's portal beside the dataset id it cited; it reports what a model wrote, and nothing runs from it.",
  },
  {
    path: 'docs/flows-changelog.md',
    classification: 'server-endpoint',
    hits: 5,
    why: "The flows change log naming NYC City Record's one host: twice in the 2026-10-21 entry's row for that source (R8 G9 leg 4), the host that server queried and its sandbox could reach; three times in the S2-B entry, the portal City Record's requests now reach through the Socrata server and the holder no longer named for it. The same for every instance, never a portal a run chooses.",
  },
  // The installed router package (#599 W2): the model-facing text that left
  // src/lib/mcp/{socrata-skill,tools,boston-skill,registry}.ts, where it was
  // 21 + 11 + 3 + 2 = 37 hits. 36 of them are here and one stayed in
  // registry.ts; the package adds 6 of its own (two header comments, and four
  // hits in the 0.2.0 `description`, `freshness` and `freshnessSource` lines,
  // which the bare prompt does not read). Read from the installed files, so a
  // package bump that brings a hostname fails here until it is classified.
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/socrata.js',
    classification: 'reference-table',
    hits: 30,
    why: "The Well-Tested Domains table, the per-portal Key Datasets lookup, the `data.<org>.<tld>` naming-convention templates and the worked examples of the `portal` argument in the Socrata tool descriptions (28, moved from socrata-skill.ts and tools.ts); a header comment, and the source's routing description naming a state portal as an example — portals offered to the model as choices, while the one default the text states is interpolated from the resolved run portal and is absent when the run has none.",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/boston.js',
    classification: 'server-endpoint',
    hits: 9,
    why: "The domain the Boston OpenContext server fronts, in its guidance, its tool descriptions, a comment, and its routing description, freshness line and their citation (5 moved from boston-skill.ts and tools.ts, 4 the package's own).",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/prompt-frame.js',
    classification: 'server-endpoint',
    hits: 1,
    why: "The cross-source preamble's Boston OpenContext entry naming the domain that server fronts (moved from socrata-skill.ts).",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/data-commons.js',
    classification: 'server-endpoint',
    hits: 2,
    why: "Google Data Commons' hosted MCP endpoint, the named server's own host: in a code comment (moved from tools.ts) and, since router 0.9.0, in the entry's `id` (G0-C1 = A, npstorey/civic-ai-tools#317), which names that address. Never a portal a run chooses or inherits.",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/env.js',
    classification: 'server-endpoint',
    hits: 3,
    why: "Google Data Commons' hosted MCP endpoint as the package's default address, which `readMcpEnvFromProcess` applies when `DATA_COMMONS_MCP_URL` is unset — a third-party public service every instance reaches at the same address, not one deployment's city, and the trace records it as real configured routing for exactly that reason (#258 A9; moved from registry.ts). Since router 0.10.0 (S3-B W2, npstorey/civic-ai-tools#318, G0-6 = A), two more: `data.cityofnewyork.us` in `SOCRATA_PACK_PORTALS` and in its comment, the one portal the NYC City Record pack reads (the host its data lives on, as in nyc-record.js's row below), which the router compares a one-portal lock against to leave the pack out when the lock names another portal. A table of a named pack's fixed portal, never a portal a run chooses or inherits.",
  },
  // Router 0.6.0 (R8 W3): NYC City Record's entry names the one host its
  // server queries, in a header comment and in its variant's outbound list.
  // Router 0.8.0 (S2-B): City Record is a pack over Socrata whose filter fixes
  // that portal, named in its header comments, its seven query recipes and
  // their intro, its filter and its inventory id.
  // Router 0.13.1 (S6 B1, hub #346): its corrected freshness line names the
  // portal its queries reach, one more.
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/nyc-record.js',
    classification: 'server-endpoint',
    hits: 14,
    why: "The one portal the NYC City Record pack reads (its City Record Online dataset, dg92-zbpx), fixed by the pack's filter and named in its header comments, its query recipes, the filter, its inventory id, since router 0.9.0 its `api` member and, since router 0.13.1, its freshness line; the pack's, every instance's the same, never a portal a run chooses or inherits.",
  },
  // Router 0.12.0 (CKAN-2 P2, hub #329; CKAN-2-WEB P1, W13): the hosted CKAN server offers seven tools of its own,
  // each call naming its portal in `server_url`, and the Analyze Boston pack is retired (`boston-ckan.js` is gone).
  // The server's guidance and words name Boston's portal as the one to name for a Boston question; the retired pack's
  // row keeps the one portal it read.
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/ckan.js',
    classification: 'reference-table',
    hits: 3,
    why: "Boston's CKAN portal as the CKAN guidance names it (`CKAN_GUIDANCE`, from the hub's docs/skills/ckan.md): as the example of a portal's base URL, as the portal for Boston questions, and in the doc comment saying so. A portal the model is told to name for a question about Boston, a choice and not a default: every call names its own `server_url`, and nothing inherits this one.",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/ckan-words.js',
    classification: 'reference-table',
    hits: 2,
    why: "The CKAN server's words: its description names Boston's portal (\"Boston's portal, Analyze Boston, is data.boston.gov\"), and the preamble's Boston rule (`CKAN_BOSTON_RULE`) routes a Boston question to it with that `server_url`. A choice for a question about Boston, never a portal a run chooses or inherits without naming it.",
  },
  {
    path: 'node_modules/@typedstandards/civic-typed-router/dist/civic/retired.js',
    classification: 'server-endpoint',
    hits: 2,
    why: "The retired Analyze Boston pack's row (`RETIRED_PACKS`): its inventory id and the one portal it read, frozen so a record made while it was offered still names it. Never a portal a run chooses or inherits: no run is offered the pack.",
  },
];

/**
 * The shapes an open-data portal hostname is published under, plus the named
 * aggregate endpoints. Not the five constants #407 listed — those are instances
 * of this class, and a guard written over them would pass the sixth.
 */
const PORTAL_HOSTNAME =
  /\b(?:data|opendata)\.[a-z0-9-]+\.(?:gov|us|org|com|net|io)\b|\b[a-z0-9-]+\.data\.socrata\.com\b|\bapi\.datacommons\.org\b/gi;

const SCANNED_EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|py|md)$/;
const OUT_OF_SCOPE = /\.test\.(?:ts|tsx|js|jsx|mjs)$/;

/**
 * ONE CAVEAT ON `documentation`, found by driving a notebook rather than by
 * reading the tree (#407). The Python helpers under
 * `lib/notebook-author/helpers/` are embedded VERBATIM into cell 3 of every
 * executed notebook, and an executed notebook is an extension of a signed
 * record package. Text in them is therefore shipped, not developer-facing, and
 * `documentation` — "not shipped text" — is the wrong classification for it.
 * `fetch_socrata.py` had one worked example naming a city in its `portal`
 * docstring; it rode into every instance's signed notebooks and this phase
 * replaced it with the `<portal>` placeholder the same docstring already used
 * one line above. `fetch_data_commons.py` and `fetch_opencontext.py` keep their
 * hostnames as `server-endpoint`: those are the URLs the embedded cell actually
 * requests, so the notebook stating them is the notebook stating what it does.
 * `fetch_ckan.py` (CKAN-1 P3) names no host: it requests the `server_url` each
 * call carried.
 */
interface Hit {
  readonly path: string;
  readonly line: number;
  readonly hostname: string;
}

/** Every tracked file of the scanned extensions, tests excluded, as repository paths. */
function sourceFiles(): string[] {
  const tracked = execFileSync('git', ['ls-files', '-z', '--full-name'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  // A path the index tracks but the working tree has deleted is not a file to read.
  return tracked.filter(
    (name) => SCANNED_EXTENSIONS.test(name) && !OUT_OF_SCOPE.test(name) && fs.existsSync(path.join(REPO_ROOT, name)),
  );
}

/**
 * The installed router package's runtime files, as paths from the repository
 * root (#599 W2). The skill text, the tool schemas and the Data Commons default
 * address left this tree for `@typedstandards/civic-typed-router`; what the
 * model reads is now these files, so the guard reads them too. The shipped
 * runtime only (`dist/**\/*.js`): its type declarations, README and changelog
 * are not run.
 */
const ROUTER_DIST = 'node_modules/@typedstandards/civic-typed-router/dist';

function routerFiles(): string[] {
  const root = path.join(REPO_ROOT, ROUTER_DIST);
  const files = fs.existsSync(root)
    ? (fs.readdirSync(root, { recursive: true }) as string[])
        .map((rel) => `${ROUTER_DIST}/${rel.split(path.sep).join('/')}`)
        .filter((rel) => rel.endsWith('.js'))
        .sort()
    : [];
  assert.ok(
    files.includes(`${ROUTER_DIST}/civic/socrata.js`),
    `PREMISE: the installed router package yielded ${files.length} runtime files and not civic/socrata.js; ` +
      'the text the model reads is not in the universe (run npm ci)',
  );
  return files;
}

function portalHits(): Hit[] {
  const tracked = sourceFiles();
  assert.ok(
    tracked.some((f) => !f.startsWith('src/')) && tracked.length > 300,
    `PREMISE: git ls-files yielded ${tracked.length} scanned files; the universe is not the tree`,
  );
  const files = [...tracked, ...routerFiles()];
  return files.flatMap((file) =>
    fs
      .readFileSync(path.join(REPO_ROOT, file), 'utf8')
      .split('\n')
      .flatMap((text, index) => {
        const found = text.match(PORTAL_HOSTNAME);
        if (found === null) return [];
        return found.map((hostname) => ({
          path: file,
          line: index + 1,
          hostname: hostname.toLowerCase(),
        }));
      }),
  );
}

test('no tracked file, and no runtime file of the installed router package, spells a portal hostname unless the exception list classifies it', () => {
  const excepted = new Set(EXCEPTIONS.map((entry) => entry.path));
  const offenders = portalHits().filter((hit) => !excepted.has(hit.path));

  const report = offenders.map((hit) => `${hit.path}:${hit.line}  ${hit.hostname}`);


  assert.deepEqual(
    report,
    [],
    `A portal hostname is configuration, not a literal (#407). The instance's ` +
      `default portal comes from one nullable resolver in src/lib/site-config.ts; ` +
      `absent means the run inputs carry no default and say so. Either route this ` +
      `site through that resolver, or add an EXCEPTIONS entry above classifying ` +
      `the hostname as a fixture, marketing copy, a reference table, a named ` +
      `server's own endpoint or documentation — and note that ` +
      `'run-input-default' is not an exception the list will accept.` +
      `\n\n${report.join('\n')}`,
  );
});

test('every exception still describes the tree, hostname for hostname', () => {
  const counted = new Map<string, number>();
  for (const hit of portalHits()) {
    counted.set(hit.path, (counted.get(hit.path) ?? 0) + 1);
  }

  // Bidirectional, and both directions are the point. An excepted file that
  // GREW a hostname is the run-input default someone parked behind a
  // classification that does not cover it; an excepted file that SHRANK is a
  // claim outliving the tree it describes. Both read as a mismatched pair.
  const claimed = new Map<string, number>();
  for (const entry of EXCEPTIONS) claimed.set(entry.path, (claimed.get(entry.path) ?? 0) + entry.hits);
  const drifted = [...claimed].flatMap(([entryPath, hits]) => {
    const actual = counted.get(entryPath) ?? 0;
    const classes = EXCEPTIONS.filter((e) => e.path === entryPath).map((e) => `${e.hits} ${e.classification}`).join(' + ');
    return actual === hits ? [] : [`${entryPath} — classified ${classes}, found ${actual}`];
  });

  assert.deepEqual(
    drifted,
    [],
    `An exception states how many hostnames its classification covers, because ` +
      `exceptions are matched by PATH and would otherwise exempt a whole file ` +
      `(#407). A file that grew one: say what the new hostname is — if a run ` +
      `that named no portal can inherit it, it is a run-input default and ` +
      `belongs in the resolver, not on this list. A file that lost one, or that ` +
      `no longer exists: drop or correct the entry.\n\n${drifted.join('\n')}`,
  );
});

test('no exception classifies a hostname as a run-input default', () => {
  const smuggled = EXCEPTIONS.filter(
    (entry) => entry.classification === 'run-input-default',
  ).map((entry) => `${entry.path} — ${entry.why}`);

  assert.deepEqual(
    smuggled,
    [],
    'A run-input default cannot be excepted; that is the defect #407 names. ' +
      'Route the site through the resolver in src/lib/site-config.ts instead.',
  );
});
