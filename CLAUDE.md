# CLAUDE.md

The reference implementation of a record-publishing platform for AI-assisted analysis of civic open
data: users ask plain-language questions, the app answers them against live sources through MCP
servers, and packages each result as a **signed record package** anyone can verify independently.
Next.js (App Router) + TypeScript; reference deployment https://civicaitools.org/.

## Strategic context — what not to include in this repo

This repo is public. Strategic and relationship context — specific external stakeholders,
prospective collaborators, pre-meeting strategy, private outreach plans, named individuals' opinions
or quotes — lives in local-only planning docs outside this repo. In code, docs, commit messages,
issues, PRs, and starter prompts destined for this repo use neutral phrasing ("an external
stakeholder," "an upcoming demo"); if a prompt you received carries strategic context, scrub it.

## Secret hygiene

Never `cat`, `head`, `tail`, or otherwise dump `.env*`, `auth.json`, `credentials*`, `*.pem`, `*.key`, or
anything under `~/.ssh` or `~/.aws`; for one variable, `grep '^VAR_NAME=' .env.local` — the name, never the
value. Secrets belong in 1Password and reach a process through `op run`; `.env.local` should hold `op://`
references rather than literals (migration open: civic-ai-tools-website#101 — assume literals are still on
disk). `PUBLISHER_SIGNING_KEY` (still read under its prior-era name `EVIDENCE_SIGNING_KEY`) is the Ed25519
key anchoring the cryptographic chain over every published record: never generate, display, or handle a
signing key inside a Claude Code session — use a separate terminal. A sandboxed agent session **does**
execute the global pre-push sensitivity hook (measured via `GIT_TRACE=1`, even against a filesystem
remote) — don't design an owner-run leg around the assumption that it doesn't.

## Commands

| Command | Healthy output |
|---|---|
| `npm test` | `# fail 0` (`node --test` TAP summary; the pass total rises as tests are added and is not pinned here — read it from the latest merge-ref run) — `# fail 0` is the gate (#381) |
| `npm run build` | `✓ Compiled successfully`, then the Route (app) table |
| `npm run typecheck` | no output, exit 0 — **run after `npm run build`** (tsconfig includes `.next/types`, which the build emits) |
| `npm run lint` | `0 errors` — a small, moving baseline of warnings is expected; **zero errors** is the gate |
| `npm run check:compose-env` | `RESULT: PASS — every variable this profile reads can reach the container.` |
| `npm run check:standalone` | `[standalone-assets] OK — 4 runtime-read asset(s) present and byte-identical` — needs a standalone build first; `npm run build:standalone` does both |
| `npm run dev` | dev server on localhost:3000 |

CI (`.github/workflows/ci.yml`) has four named jobs and a test matrix. `build / test / lint / typecheck` runs the build,
typecheck, lint and compose-env commands plus a `.well-known` byte-identity check; `npm test` runs in
the `test (shard i/n)` matrix jobs it needs, split by file with `--test-shard` passed through
`NODE_OPTIONS` (`npm test -- --test-shard` is ignored: the flag lands after the globs), and its last
step fails unless every shard passed. The shards' `# tests` lines sum to the suite's total. `container image build` (#295) builds the real
image from the `.dockerignore`-filtered context — always-run and unfiltered, because the trigger for
that defect class is "any file the build type-checks changed", which a paths filter cannot enumerate.
`executor image build` (#490) builds the notebook executor image (`docker/executor/Dockerfile`) and
checks it through `scripts/executor-image-check.mjs`: the pins against `pip freeze`, that the pinned
set co-installs and imports, a non-root default user, a warm font cache for that user, and the parity
notebook run through the container driver — also always-run and unfiltered. `lambda executor image`
(#530) builds the image's `lambda` target and checks it through `scripts/lambda-image-check.mjs` under
the Lambda runtime interface emulator — also always-run and unfiltered. The four named jobs are
**required checks** in ruleset `17585984` (`protect-main`), with `Vercel` and `DCO`: six required
checks. The shard jobs are not; the required job fails unless every shard passed. Every job is
**credential-free by construction** — never add a `secrets.` reference or a placeholder-credential
`env:` block to make a step pass; the keyless build is the invariant it protects. `check:standalone` runs inside the container job, and also on a host in the
paths-filtered, deliberately-not-required `standalone.yml`: host and container are different
environments, and a green run on one is not evidence about the other. A stale `node_modules` fails
tests in ways that look like code defects — `npm ci` first.

## Information Architecture

Each page has one job — use this to decide where a new feature belongs.

| Route | Star of the page | User goal |
|---|---|---|
| `/` | The result content | "Show me why MCP matters" |
| `/explore` | The process (BPMN diagram, trace replay, live queries) | "Show me how this works" |
| `/about` | The prose | "Explain this to me" |
| `/project` | Mission + proof | "What is this project, and does it work?" |
| `/learn` | Educational content | "Teach me the concepts" |
| `/records` | The published registry | "Show me what's been published" |
| `/records/[slug]` | One signed analysis | "Let me scrutinize this analysis" |
| `/directory` | MCP-server inventory | "What sources can I connect to?" |
| `/roadmap` | Plans + commitments | "Where is this project going?" |
| `/dashboard` | The user's own publishes | "Manage my records" |
| `/ask` | The query form, signed-in | "Answer a question against live data and publish it" |

`/evidence` and `/api/evidence/*` are permanent prior-era aliases of `/records` and `/api/records/*`,
not a deprecation window. `/ask` is app-private in the host topology (`src/lib/host-routing.ts`): it
404s on the marketing host and is where the app host's `/` redirects.

## Where the detail lives

- [`docs/deploy.md`](docs/deploy.md) — env vars tier by tier, the driver seams, self-hosting, migrations.
- [`docs/db-migrations.md`](docs/db-migrations.md) — how a migration reports success and changes nothing.
- [`docs/api/records-publish.md`](docs/api/records-publish.md) — the record-publish contract.
- [`docs/design-principles.md`](docs/design-principles.md) — **read before touching the record detail
  page, chat output rendering, the provenance graph, or any other AI-output / attestation surface.**
  Five words: disclosure not validation, hierarchy not equality, narrative not metadata, axes not
  chips, user language not implementation language.
- [`docs/RETROSPECTIVE.md`](docs/RETROSPECTIVE.md) — session retrospectives, reverse-chronological.
- Canonical specs (package shape, signing, captureMethod, withdrawal, typed claims):
  [`civic-ai-tools/docs/architecture/`](https://github.com/npstorey/civic-ai-tools/tree/main/docs/architecture)
  — where this codebase diverges from a draft, the codebase wins and the spec gets updated.

## Rules

Each cost a real mistake; the incident sits in an HTML comment beside it. Path-scoped rules live in
`.claude/rules/`, loaded only when you open a matching file.

- **Read before reimplementing.** When told "make X behave like Y," read Y's implementation first;
  importing the existing component beats building a parallel one.
  <!-- A live-trace pass rebuilt progress rendering from scratch, duplicating ProgressLog, because it
       started from plan text without reading it. Cost a full pass. RETROSPECTIVE.md, 2026-02-27. -->
- **Cross-cutting formatters live in `src/lib/streaming.ts`** (`buildNarrativeSummary`,
  `buildProvenanceLine`, `datasetUrl`, `getEducationalAnnotation`, `getPortalCity`, `getDatasetName`)
  — don't re-declare one in a component; export from here for the second caller.
  <!-- Same sprint: generateGroupLabel had to be retro-exported from useStreamingComparison.ts.
       RETROSPECTIVE.md, "Export utilities proactively." -->
- **Composition over duplication.** `src/components/shared/McpResponseDisplay.tsx` is the canonical case:
  `ResponsePanel` (home/ask) and `LiveResponsePanel` (explore) both delegate to it — new MCP response
  features belong there so both surfaces get them.
  <!-- Explore grew its own response renderer before the unification. Same retrospective. -->
- **Never render a raw `err.message` in a streaming path.** Reader-facing errors go through
  `friendlyStreamError()`, LLM-facing tool-failure strings through `describeToolFailureForLlm()`
  (both in `src/lib/streaming.ts`).
  <!-- #154: raw error text (status codes, server names, stack fragments) reached the reader and the
       model, breaking the anti-hallucination guard. #271 is the follow-on typed payload. -->
- **Reference design tokens by name, never by hex.** `src/app/globals.css` defines a per-instance accent
  family (`--accent`, from `SITE_BRAND_ACCENT`), a fixed neutral scale, and fixed semantic status colors;
  `src/app/design-tokens.test.ts` fails on a token that resolves to nothing. Light mode only.
  <!-- #217 made look-and-feel a configuration seam. A literal hex silently opts that element out of
       an instance's brand: invisible here, wrong on every other instance. -->
- **`next build` in a sandboxed agent session: re-measure, don't assume.** Turbopack's PostCSS worker
  pool binds a TCP port, and a sandbox that denies binding kills the build. Measured 2026-08-19 it
  built repeatedly (exit 0) sandboxed; where binding is denied, `next build --webpack` skips the
  worker pool. CI's `build` job is the real gate.
  <!-- Blamed on Google Fonts egress for two days. Not a network problem — since #246 fonts are
       self-hosted (src/fonts/). Same restriction behind the socket-binding failures in #249. -->
- **`npm run typecheck` follows the bundler that built last.** It reads the route types the build emits
  into `.next/types`, so it is read after the build the gate uses (`npm run build`, Turbopack, as CI
  runs it), never after a `npm run build -- --webpack` left in place.
  <!-- R6's close (#665, F1 of its cold read): from `066ce57` (2026-10-20) the consent route's `DELETE`
       took an optional request. On main, `npm run build -- --webpack` and the `npm run typecheck` after
       it were red while CI's Turbopack build and its typecheck stayed green, so every required check
       was evidence about the Turbopack path only. A gate record that says "build, then typecheck" names
       which build; a cold read runs the webpack build and the typecheck after it once, since CI never
       does. -->
- **A route handler's `request` parameter is never optional.** Next's generated route type refuses
  `DELETE(request?: Request)`, and only the webpack build and the typecheck after it say so: pass a
  `Request`, even to a handler that reads nothing from it.
  <!-- Same incident: `DELETE(request?: Request)` passed every required check from `066ce57` until #665
       (merged `7c04e65`, 2026-10-27) made it `DELETE(request: Request)` and read the revoke's `Secure`
       flag from that request. -->
- **Touching `.env*` stalls a background agent.** Any read of a `.env*` file trips the global
  secret-read guard, and a subagent that hits it hangs to the 600s watchdog instead of failing fast.
  Ask the owner to run env edits in their own terminal.
  <!-- Repeated subagent stalls traced to .env* reads in agent sessions; the owner-run appends that
       replaced them had to be newline-defensive and verified structurally afterward. -->
- **The model-calling loop is one implementation, and a test keeps it that way.** Every
  tool-calling loop lives in `src/lib/model-loop/run-tool-loop.ts`; a caller supplies options
  through a factory beside it (`replay-loop.ts`, `compare-loop.ts`) and never carries its own
  loop. `src/lib/model-loop/model-call-registry.test.ts` is the guard, and every one of its three
  assertions is bidirectional: each fails when a file is not on its allowlist **and** when an
  allowlist entry no longer describes the tree. Run the suite, not a grep — the scan is derived
  from `git ls-files`, so it covers every file of the JavaScript/TypeScript family this repository
  tracks (tests excluded), wherever it sits, including under a directory that does not exist yet.
  Single-turn calls that pass no `tools` are a separate, allow-listed class and are not loop-class;
  the third assertion is narrower still and asks what a call *sends* (#348).
  <!-- Wave #325: three phases each fixed one instance of a defect that lived in a class, each
       honoring its blast zone exactly. #319 was fixed in openrouter-streaming.ts while
       openrouter.ts:120 kept the literal pre-fix condition and replay/route.ts kept it twice while
       feeding a signed attestation (#338). A zone scoped by file cannot see a defect scoped to a
       class. The same shape hit the preamble (#323 reopened) and the notebook path (notebook.ts:123).
       Wave #345 consolidated the three loops onto one core and replaced the grep with the registry
       test. Its cold read then found a FOURTH loop, scripts/eval-models.mjs, carrying the whole
       class — invisible to both the census and the first version of that test, because both were
       scoped to `src/` and to `.ts` (#356). A check scoped to a directory cannot see a defect
       scoped to a behaviour; that is the same lesson one level up. Wave #363 derived the universe
       from `git ls-files` and rewrote this sentence, which had inherited the two-directory claim.
       It also added the third assertion: the adversarial-eval pair (#348) was two call sites,
       neither of them a loop, sending the same rubric — legal under both earlier lists for as long
       as it existed, because both counted call sites and neither asked what a call sends. -->

- **A guard names the property, not the constant the issue named.** The prompt-reaching text is a
  class: `CROSS_SOURCE_PREAMBLE`, `SOCRATA_SKILL_FALLBACK`, `getSkillForPortal` and the per-source
  skill constants all reach the model through `composeSkillPrompt`.
  `src/lib/mcp/prompt-advertised-tools.test.ts` asserts over all of them that no surface names a
  tool `mcpTools` cannot call, and states its own anchors and blind spots in its header.
  <!-- #323 was closed against the preamble and reopened: the fallback advertised `search` and
       `fetch` at ten sites the guard could not read, and `getSkillForPortal` named one on the path
       where the skill fetch SUCCEEDS — the healthy path, unguarded through two waves. The fix was
       also the opposite of the assumed one: the server implements both tools, so the schemas were
       added rather than the text stripped. Measure the other side before deleting a capability. -->

- **A blast zone follows the record, not only the call graph.** Before scoping a change, ask what
  *reads what this change produces* — the signed package, the trace, the attestation keys, the
  notebook — not only what calls the code being edited. Those consumers are a different graph, and a
  zone derived correctly from the first one cannot see a defect in the second.
  <!-- Wave #363 made `search` and `fetch` model-callable, correctly, after measuring that the server
       implements both. Neither carries `type`, `dataset_id` or `portal` — the four fields
       `canonicalizeToolCall` keys on — so every search collapsed to `search:::`, two replay runs that
       searched for different things scored a Jaccard overlap of 1, and a SIGNED consistency
       attestation called them `highly_reproducible` at "Tool overlap: 100%". Every zone in that wave
       was drawn correctly from the call graph of the change; `AttestationDialog.tsx` calls none of the
       changed code, it reads the record the change produces. The same probe then showed the key had
       been wrong since before those tools existed: two `get_data` calls on one dataset with different
       `WHERE` clauses also collapsed to one key. A hand-picked field list is the defect; the key is
       now the tool name plus canonical JSON of every argument. -->
  The zone follows the configuration too. Before removing a default or a fallback, ask what *sets*
  the value the change now reads — templates, examples, setup scripts, other repositories — because a
  fallback hides every setter nothing ever read, and removing it activates all of them at once.
  <!-- Wave #434 P-S1 removed the server's literal default portal, drawn correctly from the code that
       reads the setting. The hub's MCP templates had set `DEFAULT_DOMAIN`, `CACHE_ENABLED` and
       `LOG_LEVEL` for months; the server read none of the three, and the fallback had hidden it. From
       that merge on, every fresh hub setup refused every `search`, and because the hub clones the
       server unpinned, no CI in either repository moved. The cold read found it by starting the built
       server with a template's environment (#434 F2; fixed by civic-ai-tools#216). -->

- **A criterion demonstrated on a fixture shaped so it cannot fail is not demonstrated.** When a
  contract says "a run with a rejected call" or "a fixture with a search and a fetch", it also says
  what shape makes the assertion able to fail — a rejected call on a dataset nothing else touched, a
  fixture whose entries cannot de-duplicate into the expected count. A green over a fixture that
  could only ever be green is the converse of a red that was never shown, and it is caught the same
  way: drive the shape that could have failed, and read the record last.
  <!-- Wave #384 P6 read back a package built from a run with `get_data`, `search`, `fetch` and one
       rejected call — the anchor's own instrument for "the signed graph names no portal the span did
       not carry" — and every assertion was green. The rejected call hit the SAME dataset as the
       successful one, so `dataSources` de-duplicated to one entry, which is the one shape in which
       the package could not be seen asserting, in signed bytes, that a rejected call's dataset had
       been accessed at a timestamp. The cold read's first drive with the rejected call on a
       different dataset found it. Every zone in that wave was drawn from the record's consumers, as
       the rule above prescribes, and three run-level formatters on that map still narrated the
       rejected call as "then counted records" — a consumer map says where to look; only a driven
       run says what is there. -->

- **Sandbox cleanup claims what it created; it never stops by status.** This project's sandbox scope is
  shared with production: the notebook executor creates a sandbox for every visitor's run in the same
  scope an agent's experiments use. Stop only sandboxes whose ids the run recorded at creation, ids an
  operator passed explicitly, or ones matching a signature the run's own creations carry (runtime,
  exposed port, created at or after the run's start on the API's own clock). Report everything else by
  id and leave it running. Report what was found alive *before* the cleanup acts, so a leak can never
  print as zero.
  <!-- 2026-09-17, the warm-VM hosting spike (branch `archive/poc-mcp-warm-vm`): its first cleanup
       stopped every live sandbox in the scope, and a production `python3.13` sandbox appeared in that
       scope while the spike was running — an owner-run command could have stopped a visitor's notebook
       mid-execution. The same check stopped strays before counting them, so a run that leaked would
       still have printed "STRAYS: 0". Both were fixed before any measurement was taken. -->

- **`Sandbox.list()` returns a promise of a paginator, and one page is not the count.** At the
  installed `@vercel/sandbox` 3.9.1 the call returns a promise of a `Paginator`, so it is awaited
  before `toArray()`, `pages()` or `for await`:
  `await (await Sandbox.list({ namePrefix, sortBy: 'name' })).toArray()`. The awaited value holds the
  first page's `sandboxes` and `pagination` at the top level, and only those three walk every page. A
  reader of `.sandboxes` counts the first page and nothing after it; a reader of the 1.x path
  `.json.sandboxes` finds no `json` field, so a plain read throws and optional chaining turns it into
  a confident zero. Before trusting a zero, read the returned object's own keys.
  <!-- Same spike, two instances of one shape. An auth probe read the wrong field of that listing and
       reported success whether or not it had authenticated, so a dry run created a sandbox that billed
       for four minutes with nothing configured; the first cleanup check then read only page one. An
       instrument that cannot fail is not an instrument — the fixture rule above, one level down.
       Corrected 2026-11-24: until then this rule described 1.10.2, the spike's version, where the call
       returned a wrapper `{ json, response, text }` with the rows at `.json.sandboxes`, and a bare call
       returned 20 rows of a scope holding 37. The repository pins `^3.9.1` (one lockfile copy, 3.9.1);
       the shape above is read from its `dist/sandbox.d.ts`, `dist/sandbox.js` and
       `dist/utils/paginator.js`. FX-S3 (#821, 2026-11-23) read its rows with `toArray()`; its close
       record wrote the call as `list({ … }).toArray()`, which leaves out the await on `list()`. -->
  When a ruling names the records a criterion is for, the criterion is driven on those records,
  read live — a fixture that *can* fail still says nothing about an instance it does not resemble.
  <!-- Wave #434 ruling D8 named the two May records whose calls were refused before outcome marking.
       P5 built their dated line and pinned it over synthetic fixtures that could fail, and its
       contrast fixture encoded those records' exact shape — one row count beside an unmarked
       refusal — as the "no line" case. The shipped predicate returned null on exactly the records the
       ruling was written for, and nobody drove them until the cold read (#434 F1; fixed in #463 by
       reading the trace, then checked by rendering all 20 published records before and after). -->

- **A sandbox network policy filters what starts, not what is already running.** An outbound
  allowlist refuses every host but the named ones for any process that begins after it is applied,
  and does nothing to a connection already open. Treat it as a property applied when a sandbox is
  created, not as a way to revoke reach: cutting off a source that is already talking means
  restarting it.
  <!-- 2026-09-17, the live-source hosting spike (branch `archive/poc-mcp-live-source`): under a
       deny-everything policy a warm MCP source answered 56 and 55 live calls over two minutes,
       twice, while a process spawned beside it in the same machine could not resolve the same host.
       It failed only when restarted (455 ms) or after its connection pool had gone idle 20 s
       (86 ms). The containment boundary is the source's own open connection, not the platform
       firewall. -->

- **A credential that is present is not a credential that works.** Before spending anything on the
  strength of one — a sandbox, a model loop, a paid API call — check it with one real call that can
  fail. A presence check answers "is a value set", which is a different question.
  <!-- Same spike: an env file holds `op://` references, so reading it directly handed the process a
       non-empty string that is not a credential. Every presence check passed and all ten model calls
       returned 401, after a sandbox had been created; the run measured nothing. The fix was a
       one-turn `max_tokens: 1` probe before anything is created, plus reading an already-resolved
       value from the environment (`op run …`) rather than the file. -->

- **A port of a library's internals is pinned to that library's version, and its agreement test is
  RE-READ on a bump, not merely re-run.** `shouldProxyDestination` (`src/lib/outbound-proxy.ts`) is
  a deliberate port of undici's `EnvHttpProxyAgent#shouldProxy` and `#parseNoProxy`: undici does not
  export the routing decision it makes, and the sign-in leg leaves through `node:http(s)`, which no
  global `fetch` dispatcher reaches, so that path has to make the SAME decision rather than a second
  one. `scripts/outbound-proxy.test.mjs` drives the same destination down both paths under the same
  `NO_PROXY` and fails when they part — **but only over the cases its table carries.** A bump that
  changes a branch the table does not exercise leaves the agreement green while the two paths have
  already parted, and the failure would surface as one instance's sign-in reaching a proxy its
  operator exempted. So on every `undici` bump the table is read against the new `#shouldProxy`
  before it is run, and `PORTED_FROM_UNDICI` in that suite is what makes the bump announce itself.
  <!-- #483 (merged at c895ab0, 2026-09-20): the port was verified line for line against undici
       6.28.0 as installed, `node_modules/undici/lib/dispatcher/env-http-proxy-agent.js` — the
       host taken with its port stripped and lower-cased and an IPv6 literal keeping its brackets;
       an empty list proxying everything; a leading `.` or `*` meaning a suffix match and anything
       else an exact one; an entry's `:port` applying only on that port; and `*` alone surviving
       NOT by the bare-string short-circuit, which prepending DEFAULT_NO_PROXY_HOSTS means the
       composed list never hits, but by the per-entry suffix branch matching the empty string.
       That last one is the shape of the hazard: a property that holds for a reason other than the
       one it appears to hold for is the property a bump silently takes away. -->

- **A dependency bump starts with three reads, before any claim tied to a version.** At its G0 —
  before a contract says "one fix" or "no code changes", or a comment moves to the new version —
  list every lockfile copy of the package (`packages` keys ending `/<name>`; `npm audit` names a
  package once while covering every copy), `git grep` the old version string outside the lockfile,
  and `grep -l package.json .claude/rules/*.md` and read what that loads. A path-scoped rule loads
  when a matching file is opened with Read or Edit; a `sed` and an `npm install` open nothing.
  <!-- IMPL WEB-DEPS's G0, 2026-10-27 (#671, merged b2868ab). Its contract, written from the audit
       summary, named one fix per package and no code changes, and both failed on contact: the
       audit's one undici entry also covered the copy nested under @vercel/sandbox (7.29.0), so the
       top-level pin alone left `npm audit --omit=dev` at one high; the old version strings sat in
       six comments tying a statement to the installed version; and the manifest edit, by `sed` and
       `npm install`, never loaded `.claude/rules/outbound-proxy.md`, which carries undici's re-read. -->

- **A Dependabot PR passes the same gates as any PR and merges only on the seat's GO, never on the
  bot's green alone.** Its checks measure what CI runs, and a major's breakage can sit where CI does
  not look, or in a ruling no check reads (which runtime the Node types follow). A major ruled out
  sits in `.github/dependabot.yml`'s `ignore` list with its lift condition beside it.
  <!-- The batch of 2026-10-27 (civic-ai-tools#284): twenty PRs in three repositories, opened the
       evening the configuration merged. typedstandards' ESLint 10 PR was green while its web app's
       lint, which that CI does not run, crashed under it (the crashing plugin sits under this
       repository's required lint); the hub's @types/node 26 PR was green against a Node 22
       runtime; both closed by ruling. Here, canonicalize 5 (#678) was green and merged only after
       200 tracked documents across the three repositories canonicalized byte-equal under both
       versions. -->

- **Nothing is piped into `grep -q` where pipefail is on.** grep exits at its first match, the
  producer dies of SIGPIPE (or gets EPIPE where SIGPIPE is ignored) on its next write, and pipefail
  makes the pipeline false — so a line that IS in the output reads as absent, and the reading built
  on it inverts. Read the output into a variable and match it there:
  `out=$(producer) && grep -q … <<< "$out"`. `scripts/pipefail-grep-q.test.mjs` scans every tracked
  file that sets pipefail and states its own blind spots; `scripts/grep-q-pipefail/drive.sh` drives
  the two reads it was written for.
  <!-- #508: `docker logs | grep -q` missed a present line 68/200 and called a log holding a write
       failure clean 53/200 (fixed in #513). Its closeout then found two more on main, both fixed in
       #514: `tar -tf | grep -qE` missed a layer holding usr/local/bin/docker 200/200 under GNU tar
       — the reading behind "the off variant ships no docker binary", where a miss is a false PASS —
       and the migrate guard's `printf | grep -Eq` failed open, no prompt at all, on every
       multi-line command with more than a pipe buffer of lines after the match. None of the three
       is a timing flake: the data was written before the read began. -->

- **A closing keyword closes an issue wherever GitHub finds one.** GitHub reads `close`, `fix` or
  `resolve`, in any of their forms, followed by an issue reference anywhere in a PR body, including
  prose that explains why the PR does not close that issue, and in every commit message that lands on
  main, across a line break or a blank line. The sentence's meaning does not matter. Where an issue
  must stay open past a merge, never write the keyword beside its number. Read
  `gh pr view <n> --json closingIssuesReferences` after every write to the body; it must read `[]`.
  It covers the body only, so before each push this must also print nothing:
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE '\b(close[sd]?|fix(e[sd])?|resolve[sd]?)[[:space:]:]*#[0-9]+'`.
  <!-- #794 (2026-11-18): the body said "Refs #790", as ruled, but one of its report lines quoted the
       header's closing keyword beside #790 to explain why it did not apply, and GitHub linked #790 to
       close at the merge; rewording the line cleared it. Commit 2f22f9c of #812 (2026-11-21): the
       subject ended with the keyword and the body began with "#786", across a blank line, and the
       merge closed #786 with its item 2 still open, while `closingIssuesReferences` read `[]`
       throughout. -->

- **An agent runs one command per Bash call, and one network or signing operation per call.** No
  `&&`, `||` or `;` chains: a commit, a push, a tag, a `gh` write and an `op run` each take a call of
  their own, and Node 24 is reached by prefixing `PATH` with its `bin` directory, not by
  `eval "$(fnm env)"`. The rule binds this repository's sessions and every brief one of them gives an
  agent, which states it in its own words. Two failures hide behind a compound call. A signing step
  beside a network step fails as a whole with an error that names the signing agent, so it reads as
  a locked vault. And a compound call is the shape that raises an owner permission prompt, which
  looks like a slow call from inside the session and like a stall from outside it.
  <!-- Recorded with Wave #345's lessons (2026-08-27/28): a signing step and a push in one call failed
       with "communication with agent failed"; each alone succeeded, and the failure had read as
       signing being unavailable to the session. 2026-11-21: one IMPL run was held three times on
       owner prompts, each a compound call (an `eval` of a command substitution, an `rm -rf`, a pipe
       into `tar`); its single commands raised none. 2026-11-22/23: briefs carrying the PATH prefix
       and one command per call ran four IMPLs of 100-170 calls each with no prompt. 2026-11-23: a
       read-only `;` chain prompted. 2026-11-24: an ORCH session's one call, a `mkdir`, a `cp -p` and
       a `chmod`, waited about twelve hours on an owner approval, and the session first reported
       itself idle. Proposed at FIX-1-2's close (#807). -->
