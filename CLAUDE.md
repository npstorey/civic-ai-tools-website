# CLAUDE.md

The reference implementation of a record-publishing platform for AI-assisted analysis of civic open data. The app answers
plain-language questions against live sources through MCP servers and packages each result as a **signed record package**
anyone can verify. Next.js (App Router) + TypeScript; reference deployment https://civicaitools.org/.

## Boundaries

- **This repo is public.** Specific stakeholders, prospective collaborators, strategy, outreach plans and individuals'
  opinions or quotes never land here: not in code, docs, commit messages, issues, PRs or prompts. Write "an external stakeholder"; scrub any prompt that carries more.
- **Secrets.** Never dump `.env*`, `auth.json`, `credentials*`, `*.pem`, `*.key`, `~/.ssh` or `~/.aws`; for one variable,
  `grep` its name, never the value. Secrets reach a process through `op run`; assume `.env.local` still holds
  literals (#101). Never generate, display or handle a signing
  key (`PUBLISHER_SIGNING_KEY`, prior-era `EVIDENCE_SIGNING_KEY`) in an agent session.
- **Touching `.env*` stalls a background agent** until its watchdog fires. The owner runs env edits.
- **Never push to `main`** or bypass a hook. The pre-push guard runs in sandboxed sessions too.

## Commands

| Command | Healthy output |
|---|---|
| `npm test` | `# fail 0`; read the pass total from the latest merge-ref run |
| `npm run build` | `✓ Compiled successfully`, then the Route (app) table |
| `npm run typecheck` | no output, exit 0; run it after `npm run build` |
| `npm run lint` | `0 errors`; warnings are a moving baseline |
| `npm run check:compose-env` | `RESULT: PASS` |
| `npm run check:standalone` | `[standalone-assets] OK`; `npm run build:standalone` builds first, then checks |
| `npm run dev` | dev server on localhost:3000 |

Run `npm ci` before believing red. `main` requires six checks: `build / test / lint / typecheck` (which fails unless every
test shard passed), `container image build`, `executor image build`, `lambda executor image`, `Vercel` and `DCO`. CI is
**credential-free by construction**: never add a `secrets.` reference or a placeholder-credential `env:` block. Job detail:
[`docs/agent-guide.md`](docs/agent-guide.md#ci).

## Where a feature belongs

Each page has one job.

| Route | User goal |
|---|---|
| `/` | "Show me why MCP matters" (the result) |
| `/explore` | "Show me how this works" (diagram, replay, live queries) |
| `/about` | "Explain this to me" |
| `/project` | "What is this project, and does it work?" |
| `/learn` | "Teach me the concepts" |
| `/records` | "Show me what's been published" |
| `/records/[slug]` | "Let me scrutinize this analysis" |
| `/directory` | "What sources can I connect to?" |
| `/roadmap` | "Where is this project going?" |
| `/dashboard` | "Manage my records" |
| `/ask` | "Answer a question against live data and publish it" (signed in) |

`/evidence` and `/api/evidence/*` are permanent aliases of `/records` and `/api/records/*`. `/ask` 404s on the marketing
host; the app host's `/` redirects to it (`src/lib/host-routing.ts`).

## Where the detail lives

- [`docs/design-principles.md`](docs/design-principles.md): **read before touching the record detail page, chat output
  rendering, the provenance graph, or any other AI-output or attestation surface.** Disclosure not validation, hierarchy
  not equality, narrative not metadata, axes not chips, user language not implementation language.
- [`docs/deploy.md`](docs/deploy.md): env vars, driver seams, self-hosting. [`docs/db-migrations.md`](docs/db-migrations.md):
  how a migration reports success and changes nothing.
- [`docs/api/records-publish.md`](docs/api/records-publish.md): the record-publish contract.
- [`docs/RETROSPECTIVE.md`](docs/RETROSPECTIVE.md): session retrospectives, newest first.
- Specifications: [`civic-ai-tools/docs/architecture/`](https://github.com/npstorey/civic-ai-tools/tree/main/docs/architecture).
  Where this codebase diverges, the codebase wins and the spec is updated.

## Rules

Each cost a real mistake. [`docs/agent-guide.md`](docs/agent-guide.md#rules) has every rule's full text and incident: read
its entry before working in the area a rule covers, and before changing the rule. `.claude/rules/` files load when a
matching file is opened with Read or Edit.

### Code

- **Read before reimplementing.** Told "make X behave like Y", read Y first; import it rather than build a parallel one.
- **Cross-cutting formatters live in `src/lib/streaming.ts`.** Never re-declare one in a component.
- **Composition over duplication.** New MCP response features go in `src/components/shared/McpResponseDisplay.tsx`, which
  both response panels use.
- **Never render a raw `err.message` in a streaming path.** Readers get `friendlyStreamError()`, the model gets
  `describeToolFailureForLlm()`.
- **Reference design tokens by name, never by hex** (`src/app/globals.css`). Light mode only.
- **A route handler's `request` parameter is never optional.** Only the webpack build catches it.
- **The model-calling loop is one implementation:** `src/lib/model-loop/run-tool-loop.ts`. A caller supplies options through
  a factory beside it. `model-call-registry.test.ts` guards this; run the suite, not a grep.
- **A guard names the property, not the constant the issue named.** All prompt-reaching text goes through
  `composeSkillPrompt`; `src/lib/mcp/prompt-advertised-tools.test.ts` checks it names no tool the model cannot call.

### Scope and evidence

- **A blast zone follows the record, not only the call graph.** Ask what reads what the change produces (the signed
  package, trace, attestation keys, notebook). Before removing a default or fallback, ask what sets the value it hid:
  templates, scripts, other repositories.
- **A criterion demonstrated on a fixture shaped so it cannot fail is not demonstrated.** Name the shape that makes the
  assertion able to fail, and drive it. When a ruling names records, drive those records, read live.
- **A credential that is present is not a credential that works.** Make one real call that can fail before spending on it.
- **`npm run typecheck` follows the bundler that built last.** Read it after the Turbopack build CI runs, never after
  `npm run build -- --webpack`.
- **`next build` in a sandboxed agent session: re-measure, don't assume.** Where port binding is denied, use
  `next build --webpack`. CI's build is the gate.

### Sandboxes

- **Sandbox cleanup claims what it created; it never stops by status.** The scope is shared with production visitors' runs.
  Stop only ids the run recorded or an operator passed, or ones matching the run's own creation signature. Report the rest,
  and report what was alive before cleanup acts.
- **`Sandbox.list()` returns a promise of a paginator, and one page is not the count.** Use
  `await (await Sandbox.list({ namePrefix, sortBy: 'name' })).toArray()`; `.sandboxes` is the first page only.
- **A sandbox network policy filters what starts, not what is already running.** To cut off a live connection, restart the
  source.

### Dependencies

- **A dependency bump starts with three reads:** every lockfile copy of the package, `git grep` of the old version string
  outside the lockfile, and the `.claude/rules/` files that name `package.json`.
- **A port of a library's internals is pinned to that library's version, and its agreement test is RE-READ on a bump, not
  merely re-run.** On every `undici` bump, compare `shouldProxyDestination` (`src/lib/outbound-proxy.ts`) with the new
  `#shouldProxy` first: `.claude/rules/outbound-proxy.md`.
- **A Dependabot PR passes the same gates as any PR** and merges only on the seat's GO. A major ruled out goes in
  `.github/dependabot.yml`'s `ignore` list with its lift condition.

### Shell and GitHub

- **Nothing is piped into `grep -q` where pipefail is on.** Use `out=$(producer) && grep -q … <<< "$out"`.
- **A closing keyword closes an issue wherever GitHub finds one,** negated prose and commit messages included. If an issue
  must stay open, never write `close`, `fix` or `resolve` (any form) before its number. After each write to a PR body,
  `gh pr view <n> --json closingIssuesReferences` must read `[]`. Before each push this must print nothing:
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE '\b(close[sd]?|fix(e[sd])?|resolve[sd]?)[[:space:]:]*#[0-9]+'`
- **An agent runs one command per Bash call, and one network or signing operation per call.** No `&&`, `||` or `;` chains.
  Reach Node 24 by prefixing `PATH` with its `bin`, not `eval "$(fnm env)"`. State this rule in every agent brief.
