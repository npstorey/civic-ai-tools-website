#!/usr/bin/env node
/**
 * Instance environment preflight.
 *
 * Checks the PRESENCE (never the value) of the environment variables an
 * instance of civic-ai-tools-website needs to run, and prints a grouped
 * pass/fail table. Several of these vars fail silently or with a generic
 * error when absent (DATABASE_URL, the storage credentials,
 * PUBLISHER_SIGNING_KEY, the MCP endpoints, the model key), so a one-shot
 * "is everything wired?" check removes that failure mode.
 *
 * INSTANCE-AWARE: an instance is not one fixed deployment shape. The four
 * driver-selector variables — DB_DRIVER, BLOB_DRIVER, EXECUTOR_DRIVER,
 * MODEL_API_KIND — pick which backing service each seam talks to, and which
 * OTHER variables are load-bearing follows from that choice. This script
 * resolves the selectors first, then resolves every other variable's tier
 * against them, so a self-hosted instance is neither passed while unrunnable
 * nor nagged about variables its profile will never read. See `resolveSpec`
 * below.
 *
 * SECRET HYGIENE (absolute): for every variable except the four driver
 * selectors, this script reads only whether `process.env[NAME]` is a
 * non-empty string — it never prints, logs, hashes, stores, or transmits any
 * value, not even its length. The four selectors are the sole exception and
 * are not secrets: their value space is a closed set of non-secret enum
 * literals (see DRIVER_SEAMS). Even for those, the raw string is never
 * echoed: it is matched against the known literals, and the output carries
 * only a matched literal — an unmatched selector is reported by variable
 * NAME alone. No unbounded input from the environment reaches the output,
 * which is what the "never echoed" test in the suite pins down.
 *
 * ONE VARIABLE IS COMPARED WITHOUT BEING READ OUT: `MODEL_API_BASE_URL`, whose
 * value `requiredWhenCustomized` (below) tests for equality against a coded
 * default. The comparison yields a boolean and nothing else — the value is
 * never printed, and the row it promotes is reported by NAME like every other.
 * It is called out here rather than folded into the sentence above because
 * "reads only presence" stopped being literally true of this script when the
 * condition was added, and an endpoint URL is infrastructure even though it is
 * not a credential.
 *
 * ONE SWITCH IS COMPARED AGAINST A CLOSED SET: `NYC_CHARTER_HOSTING` (#617
 * P3), through `allowedValues` and `requiredWhenValue` (below). Its value
 * space is non-secret (`sandbox`, or unset); the trimmed value is compared and
 * discarded, and an unrecognized value is reported by NAME with the allowed
 * set, never echoed. `SOURCE_BRIDGE_SECRET` is read for presence only, like
 * every other secret here.
 *
 * ONE SWITCH IS READ AS A BOOLEAN: `SITE_PORTAL_LOCKED` (#436), which
 * `requiredWhenFlagOn` (below) parses exactly as the app does — `1`/`true`, any
 * case, trimmed, is on. Only that boolean leaves the parse; the value is never
 * printed, and the row it promotes is reported by NAME.
 *
 * TWO SETTINGS ARE CHECKED FOR THEIR SHAPE: `SITE_GATE_USERNAME` and
 * `SITE_GATE_PASSWORD` (#550), because the site refuses every request while
 * either is present and not usable: blank, a space or line break at either end,
 * or a `:` in the username. `evaluateSiteGate` (below) repeats the app's rule
 * and yields the names to fix and nothing else. The two switches beside them,
 * `SITE_ASK_SIGNED_OUT` and `SITE_HIDE_COMPARISON`, take `on` or `off` in any
 * case (`allowedValues` with `anyCase`).
 *
 * `op run` is recommended for local use so the op:// references in
 * .env.local resolve into this process's environment:
 *
 *   op run --env-file=.env.local -- node scripts/preflight-env.mjs
 *
 * Any env-injection mechanism is acceptable — CI secrets, container
 * secrets, a secret manager — as long as the values reach this process's
 * environment some other way. The one hard line: never a plaintext literal
 * in a checked-in or local dot-file.
 *
 * Exit code is 0 when every REQUIRED variable (as resolved for the selected
 * profile) is present and the selectors are all recognized; 1 otherwise, so
 * the script can gate a deploy check or a CI step. Missing RECOMMENDED or
 * OPTIONAL variables are reported but never fail the run.
 *
 * GROUPS (#195): beyond per-variable tiers, some variable sets are
 * all-or-nothing in the code — a partial set is indistinguishable from an
 * empty one at run time, so the feature silently stays off. ENV_GROUPS
 * declares those sets and a partially set group emits a WARN naming the
 * missing members. Warn-only, never a failure: each member keeps its own
 * tier above, and the group check adds the set semantics on top.
 *
 * The pure check logic (`evaluateEnv`, `resolveSpec`, `ENV_SPEC`) is exported
 * and covered by scripts/preflight-env.test.mjs (run:
 * `node --test scripts/preflight-env.test.mjs`).
 */

import { fileURLToPath } from 'node:url';

/**
 * The four driver seams. Each maps a selector variable to its closed set of
 * accepted values and the value the code substitutes when the selector is
 * unset. The defaults MUST mirror the app: src/lib/db/index.ts,
 * src/lib/storage/index.ts, src/lib/sandbox/execute.ts, src/lib/model-client.ts
 * each read `env.X || '<default>'` and throw on anything outside `values`.
 *
 * MODEL_API_KIND is a seam and not a plain row on purpose. It selects a WIRE
 * DIALECT, and which other variables are load-bearing follows from that choice
 * exactly as it does for the storage and executor seams — `azure-openai`
 * promotes MODEL_API_VERSION and MODEL_API_BASE_URL to required. The
 * alternative idiom (`requiredUnlessAllPresent`) does not fit: it DEMOTES a
 * required tier when a substitute set is present, and this is a PROMOTION
 * driven by a selector, which is what `requiredWhen` already expresses.
 *
 * These are the only variables whose VALUE this script reads (see the secret
 * hygiene note at the top): they are non-secret enum selectors, and only a
 * matched literal from `values` is ever printed.
 */
export const DRIVER_SEAMS = {
  db: { env: 'DB_DRIVER', default: 'neon-http', values: ['neon-http', 'node-postgres'] },
  blob: { env: 'BLOB_DRIVER', default: 'vercel-blob', values: ['vercel-blob', 's3'] },
  executor: { env: 'EXECUTOR_DRIVER', default: 'vercel-sandbox', values: ['vercel-sandbox', 'container', 'lambda', 'none'] },
  model: { env: 'MODEL_API_KIND', default: 'openai-compatible', values: ['openai-compatible', 'azure-openai'] },
};

/**
 * The variables the app actually reads (grepped from `process.env.*` across
 * src/, plus the two scripts/-only eval-harness knobs, marked as such).
 *
 * Tiers are declared for the DEFAULT profile (every selector unset) and then
 * resolved per instance by `resolveSpec`:
 *   - required:    the instance's load-bearing path fails without it.
 *   - recommended: a feature degrades or a fallback kicks in; not fatal.
 *   - optional:    nice-to-have / analytics / dev-only / profile-specific knob.
 * `hasFallback: true` means the code substitutes a hardcoded default (or a
 * degraded in-process path) when the var is absent, so its absence is a soft
 * note rather than a hard miss.
 *
 * Two optional fields make a tier conditional on the selected drivers. Both
 * are keyed by DRIVER_SEAMS seam name:
 *   - `onlyWhen: { <seam>: '<driver>' }` — NOT APPLICABLE under any other
 *     driver for that seam. A not-applicable entry is dropped from the report
 *     entirely rather than reported as absent: an instance must not be nagged
 *     about a variable its profile will never read.
 *   - `requiredWhen: { <seam>: '<driver>' }` — tier becomes 'required' under
 *     that driver; otherwise the declared `tier` stands.
 *   - `notWhen: { <seam>: '<driver>' }` — NOT APPLICABLE under that driver,
 *     applicable under every other. The inverse of `onlyWhen`, for a variable
 *     every driver but one reads: since #547 the executor seam's `none`
 *     declares an instance that runs no notebooks, and the variables only
 *     notebook execution reads are dropped under it, not under any driver.
 *
 * An orthogonal field records WHERE a value is consumed, which is what a
 * deployment needs in order to deliver it (scripts/check-compose-env.mjs reads
 * this field; it has no effect on the preflight report):
 *   - `readBy` omitted — the running server process. A container deployment
 *     delivers it in the container's environment.
 *   - `readBy: 'build'` — inlined at `next build` and unreadable afterwards
 *     (every NEXT_PUBLIC_* value). A run-time pass-through cannot change it;
 *     it must be a build argument.
 *   - `readBy: 'build-and-runtime'` — read by the server AND baked into
 *     statically prerendered pages, so it must be supplied at both times or
 *     prerendered and dynamic pages disagree. Constraint: because a build
 *     argument that is not passed can arrive as an empty string rather than
 *     absent, a variable marked either build tier must treat empty as absent.
 *   - `readBy: 'external-tool'` — not read by the app at all (an operator
 *     script or an eval harness); enumerated here for completeness only, and
 *     never something a deployment must deliver to the container.
 *
 * TWO ACCEPTED NAMES. Used by the publisher-identity set (thirteen rows) and,
 * since website#30 P1, by the model credential — MODEL_API_KEY, whose
 * prior-era spelling is OPENROUTER_API_KEY. The mechanism is the same in both
 * cases; only the rename it serves differs, so nothing below is specific to
 * the publisher prefix beyond its worked example:
 *   - `priorEraName: 'EVIDENCE_X'` — the entry's `name` is the CANONICAL
 *     `PUBLISHER_X` spelling introduced by the 2026-08-19 vocabulary
 *     settlement (Appendix J of the Typed Standards specification;
 *     civic-ai-tools#160), and the prior-era spelling is still read by the
 *     app. Presence is satisfied by EITHER name; the report shows the one that
 *     answered and warns when it was the prior-era one. The precedence rule
 *     mirrors `src/lib/publisher-env.ts` exactly — the CANONICAL name wins
 *     whenever it is DEFINED, empty string included, because empty is a value
 *     in this set (`TRUST_REGISTRY_LEGACY_URL=''` omits a URL from signed
 *     output) and a preflight that disagreed with the app's own resolver would
 *     pass a configuration the app then refuses.
 *
 * A conditional field that is keyed by VARIABLE rather than by seam
 * (website#30 P6 F2):
 *   - `requiredWhenCustomized: { <VAR>: '<the app's coded default>' }` — tier
 *     becomes 'required' when <VAR> is set to anything other than the coded
 *     default named here. This is the "differs from its default" promotion,
 *     and it exists because a driver seam cannot express it: a seam is a
 *     closed set of enum literals, and a base URL is an open-valued setting
 *     whose DEFAULT is what a coded fallback depends on.
 *
 *     THE CASE IT WAS MINTED FOR, measured. `src/lib/model-resolver.ts`
 *     (`isBuiltInEndpoint`, `loadCatalog`) keeps the built-in model list only
 *     while the dialect is `openai-compatible` AND the base URL is the coded
 *     default; against ANY other endpoint, under EITHER dialect, a catalog is
 *     required and the first request is refused by name without one. The seam
 *     covered only the `azure-openai` half of that, so
 *     `openai-compatible` + a custom `MODEL_API_BASE_URL` + no catalog passed
 *     preflight and was then refused by the app — the exact failure a
 *     preflight exists to prevent, on the check `docs/instance-setup.md` §5.3
 *     makes step 1 of bringing an instance up.
 *
 *     THE COMPARISON MIRRORS THE APP'S OWN READ and is deliberately not
 *     trimmed: `getModelApiBaseUrl()` is `process.env.MODEL_API_BASE_URL ||
 *     DEFAULT_BASE_URL`, so empty falls back to the default and any other
 *     string — whitespace included — is a custom endpoint. A trimming
 *     comparison here would pass a configuration the app refuses, which is the
 *     same failure mode the two-name precedence rule above is written to avoid.
 *
 * A field that expresses ALTERNATIVES rather than drivers — the case where two
 * variable sets satisfy the same need and an instance picks one:
 *   - `requiredUnlessAllPresent: ['A', 'B', ...]` — the entry's declared
 *     'required' tier is DEMOTED TO 'optional' when every named variable is
 *     present. Used for the sign-in providers: an instance needs *a* provider,
 *     and a complete OIDC triple satisfies that need without GitHub. Demoted
 *     to 'optional' rather than 'recommended' on purpose — for an OIDC-only
 *     instance an absent GitHub pair is a deliberate configuration choice, not
 *     a degraded feature, and 'recommended' would emit a "feature(s) will
 *     degrade" nag. Same no-nagging principle as `onlyWhen`; the entry stays
 *     listed so the operator can still see the option exists.
 *
 * WHEN AN ENTRY CARRIES AN ALTERNATIVE AND EITHER PROMOTION, the alternative
 * wins: `resolveSpec` checks `requiredUnlessAllPresent` FIRST, so a profile
 * that makes a NEED load-bearing does not make THIS variable load-bearing
 * while a sibling already supplies it. The model catalog is the case that
 * forced the question — MODEL_CATALOG and MODEL_CATALOG_PATH are two
 * deliveries of one document, and the app REFUSES both being set, so a profile
 * that promotes the need must promote at most the delivery that is still
 * absent. Promotion-first would have failed a correctly-configured instance by
 * demanding the variable it was refused for setting. The two promotions are
 * ORed: the catalog rows carry both (`azure-openai` under the seam, a custom
 * base URL under the variable condition), which is exactly the app's own rule
 * — built-in catalog only at the default endpoint in the default dialect.
 * Inert for every row that shipped before the model seam: no other entry
 * carries more than one of these fields.
 *
 * A field keyed by a SWITCH rather than by a seam or a value (#436):
 *   - `requiredWhenFlagOn: '<VAR>'` — tier becomes 'required' when <VAR> is
 *     on, parsed as the app's `parseBooleanFlag` parses it
 *     (`src/lib/host-routing.ts`): `1`/`true`, any case, trimmed; anything
 *     else, unset included, is off. `requiredWhenCustomized` cannot express
 *     this: it promotes on any value other than a coded default, so `0` and
 *     `false` would promote too. Minted for SITE_DEFAULT_PORTAL, which a
 *     portal-locked instance cannot run without — every query refuses.
 *
 * Two fields for a switch with a CLOSED VALUE SET that is not a driver seam
 * (#617 P3). A seam's default is a driver every default profile runs, and a
 * hosted source's switch is off by default, so it is not a seam:
 *   - `allowedValues: ['<v>', …]` — when the variable is present, its trimmed
 *     value must be one of these, or the run fails naming the variable and
 *     the set (the value itself is never printed). Unset is always allowed.
 *     Trimmed because the app's reader trims (`readMcpEnv` in
 *     `@typedstandards/civic-typed-router`). `anyCase: true` beside it compares
 *     in lower case, for a switch the app reads in any case.
 *   - `requiredWhenValue: { <VAR>: '<v>' }` — tier becomes 'required' when
 *     <VAR>'s trimmed value is exactly <v>. Minted for SOURCE_BRIDGE_SECRET,
 *     which a hosted source cannot run without and which nothing else reads.
 *
 * A field keyed by a SIBLING's presence (#554):
 *   - `requiredWhenPartnerPresent: { when: { <seam>: '<driver>' }, partner: '<VAR>' }`
 *     — tier becomes 'required' when the seam condition holds AND <VAR> is
 *     present. Minted for the S3 key pair, which is both or neither: neither
 *     hands the client to the AWS SDK's default chain, so no key is required on
 *     its own, but one without the other is refused by the driver, naming the
 *     missing one, and this promotion makes preflight name it too. The seam
 *     condition keeps a stray key on a Vercel Blob instance (which never reads
 *     it) from failing the run. A group (ENV_GROUPS) cannot express this: a
 *     partial group warns and never fails, and its wording tells the operator
 *     to complete the set, where here leaving both unset is equally valid.
 *
 * CONSTRAINT: all seven fields must leave the default profile untouched. With
 * no selector set (or every selector set to its default), no customized
 * variable and no alternative set complete, the resolved spec is identical to
 * the declared one, so the report is byte-identical to the
 * pre-driver-awareness output — measured again for the new field. That is why the
 * S3_* knobs stay listed under the Vercel Blob profile rather than being
 * suppressed as not-applicable — the suppression only runs in the direction
 * that the frozen default output does not cover. The same holds for the
 * GitHub pair: the demotion fires only when the OIDC triple is complete, which
 * the frozen default output does not cover either.
 */
/**
 * The generic-OIDC provider set. A complete triple is a full substitute for a
 * GitHub OAuth app, which is what the GitHub pair's `requiredUnlessAllPresent`
 * condition below is asserting. Named once so the two sides cannot drift.
 */
export const OIDC_PROVIDER_SET = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'];

/**
 * The model endpoint the built-in catalog describes — the app's coded default
 * for MODEL_API_BASE_URL, and the one value of it that leaves the built-in
 * model list admissible.
 *
 * A DUPLICATED LITERAL, declared as one. `DEFAULT_BASE_URL` in
 * `src/lib/model-client.ts` is the original; this script is `.mjs` and cannot
 * import TypeScript, the same limitation that already forces a second copy of
 * the two-name precedence rule. The hazard is real — a preflight comparing
 * against a stale default would promote the catalog rows for an instance the
 * app considers default, or fail to promote them for one it does not — so the
 * test asserts this constant against that file's source rather than trusting
 * the two to be kept in step by hand.
 */
export const BUILT_IN_MODEL_BASE_URL = 'https://openrouter.ai/api/v1';

export const ENV_SPEC = [
  // --- Core query path (every demo query depends on these) ---
  // The model endpoint is a WIRE DIALECT, not merely a base URL — see
  // src/lib/model-client.ts. MODEL_API_KIND is the `model` seam above; the
  // three rows under it are what that seam makes load-bearing.
  //
  // MODEL_API_KEY is the canonical name; OPENROUTER_API_KEY is its prior-era
  // spelling and is still read by the app (expand half — nothing flips in this
  // phase). Same two-name mechanism as the publisher set below.
  { name: 'MODEL_API_KEY', priorEraName: 'OPENROUTER_API_KEY', tier: 'required', purpose: 'LLM access — every query (no fallback)' },
  // Selector, not a setting: unset declares the OpenAI-compatible dialect.
  { name: 'MODEL_API_KIND', tier: 'optional', purpose: "Model wire dialect — 'openai-compatible' (default) or 'azure-openai' (deployment-name routing, api-key header, api-version query)", hasFallback: true },
  // Under the default dialect this is an override with a coded fallback.
  // Under `azure-openai` it is the RESOURCE ENDPOINT and there is no fallback
  // to borrow — the built-in default names a different service in a different
  // dialect — so the seam promotes it, and the promotion drops the fallback
  // claim (see resolveSpec).
  { name: 'MODEL_API_BASE_URL', tier: 'optional', purpose: 'Chat-completions endpoint — any OpenAI-compatible endpoint (default: OpenRouter); the resource endpoint when MODEL_API_KIND=azure-openai', hasFallback: true, requiredWhen: { model: 'azure-openai' } },
  // No coded default is possible: an api-version gates which request and
  // response fields the endpoint honors, so a guessed one silently changes
  // what comes back. Inert under the default dialect.
  { name: 'MODEL_API_VERSION', tier: 'optional', purpose: 'Azure OpenAI api-version query parameter (required when MODEL_API_KIND=azure-openai; ignored otherwise)', requiredWhen: { model: 'azure-openai' } },
  // Derived from MODEL_API_KIND unless declared: 'bearer' under the default
  // dialect, 'api-key' under azure-openai. 'entra' is RESERVED in the enum
  // with no code behind it — setting it is a typed refusal, not a fallback.
  { name: 'MODEL_API_AUTH', tier: 'optional', purpose: "Model auth mode — 'bearer' or 'api-key'; derived from MODEL_API_KIND when unset ('entra' is reserved, not implemented)", hasFallback: true },
  // The model catalog — the models this instance offers, and the identity each
  // one asserts in a signed record. Two delivery forms carrying ONE schema:
  // MODEL_CATALOG holds the JSON document itself (a hosting platform's
  // environment, or an `op run` injection), MODEL_CATALOG_PATH names a file
  // holding the same document (a container that mounts configuration). Either
  // satisfies the need and setting BOTH is refused by the app, which is why
  // each row lists the other as its alternative rather than both promoting.
  //
  // ADR-0024 §C — ON THE EVIDENCE PATH, so absent-or-error off the built-in
  // endpoint: an entry's `model` is the identity that lands under the signature
  // in cost.model, environment.modelVersion and the PROV model agent (§C.1),
  // and its `endpointModel` selects which deployment actually answers, an input
  // to those same bytes (§C.3). The coded built-in list is admissible under the
  // OpenRouter default alone, where the slug called IS the slug recorded, so it
  // asserts nothing (§B). `hasFallback` is therefore true only in the default
  // profile, and the promotion below drops it exactly as it does for
  // MODEL_API_BASE_URL.
  //
  // TWO promotions, ORed, because the app's rule has two halves and the seam
  // expresses only one (website#30 P6 F2): `azure-openai` promotes, and so does
  // an endpoint that is not the built-in default under EITHER dialect. Without
  // the second, `openai-compatible` + a custom MODEL_API_BASE_URL + no catalog
  // PASSED here and was refused by the app at the first request.
  { name: 'MODEL_CATALOG', tier: 'optional', purpose: 'Model catalog as a JSON document — required unless this instance uses the built-in OpenRouter endpoint (MODEL_CATALOG_PATH is the file-delivered alternative; setting both is refused)', hasFallback: true, requiredWhen: { model: 'azure-openai' }, requiredWhenCustomized: { MODEL_API_BASE_URL: BUILT_IN_MODEL_BASE_URL }, requiredUnlessAllPresent: ['MODEL_CATALOG_PATH'] },
  { name: 'MODEL_CATALOG_PATH', tier: 'optional', purpose: 'Path to a file holding the model catalog — the container-friendly delivery of MODEL_CATALOG, same schema; setting both is refused', hasFallback: true, requiredWhen: { model: 'azure-openai' }, requiredWhenCustomized: { MODEL_API_BASE_URL: BUILT_IN_MODEL_BASE_URL }, requiredUnlessAllPresent: ['MODEL_CATALOG'] },
  // No coded fallback (#258 C4): the fallback used to point at the reference
  // deployment's hosted endpoint, silently routing an unconfigured instance's
  // queries through infrastructure it does not operate. Absent, every data
  // query refuses with a typed error naming this variable.
  { name: 'SOCRATA_MCP_URL', tier: 'required', purpose: 'Socrata MCP endpoint (the primary data source) — every data query refuses without it (no fallback)' },
  // The hosted Socrata server's trusted-client key (socrata-mcp-server#110):
  // sent as `X-Trusted-Client-Key` on every request to SOCRATA_MCP_URL, so the
  // instance is outside that server's per-caller request limits. Optional:
  // unset, no header is sent and nothing else changes; a server that sets no
  // key of its own ignores the header. Never logged or recorded.
  { name: 'SOCRATA_TRUSTED_CLIENT_KEY', tier: 'optional', purpose: "Sent to the Socrata MCP server as X-Trusted-Client-Key, exempting this instance from that server's per-caller request limits; must equal the server's TRUSTED_CLIENT_KEY. Unset, no header is sent" },
  // The portal an unqualified question goes to (#407). No coded fallback, for
  // the reason SOCRATA_MCP_URL has none: the literal it replaced named one
  // deployment's city at nine sites, so every instance answered an unqualified
  // question against that city and recorded it — on the root span of a trace a
  // publish carries into a signed package, and on the cover of a notebook a
  // reader downloads. Absent, a run simply carries no default: the model names
  // its own portal per call and every surface reports what the call carried.
  // Read at both times because the root layout resolves it, and prerendered
  // pages bake what the layout resolved.
  // Required when SITE_PORTAL_LOCKED is on (#436): a locked instance with no
  // portal refuses every query, so its fallback no longer covers it.
  { name: 'SITE_DEFAULT_PORTAL', readBy: 'build-and-runtime', tier: 'recommended', purpose: 'Portal a query defaults to when the reader picks none, e.g. the open-data host this instance is built around — absent, runs carry no default portal and every surface omits rather than naming one; required when SITE_PORTAL_LOCKED is on', hasFallback: true, requiredWhenFlagOn: 'SITE_PORTAL_LOCKED' },
  // The one-portal switch (#436). Off by default. Read at both times for the
  // reason SITE_DEFAULT_PORTAL is: the root layout resolves it for the query
  // form (which drops its portal picker and cross-portal examples when on),
  // and prerendered pages bake what the layout resolved. The routes and the
  // loop read it at request time and enforce it whatever a page rendered.
  { name: 'SITE_PORTAL_LOCKED', readBy: 'build-and-runtime', tier: 'optional', purpose: "Serve ONE Socrata portal: '1'/'true' makes SITE_DEFAULT_PORTAL the only Socrata portal the query routes and the model's socrata__get_data/socrata__fetch calls (or get_data/fetch, the bare names) use; a request or call naming another is refused. Data Commons and Boston OpenContext stay outside it. A lock to a Socrata portal other than New York City's removes NYC City Record (a pack fixed to New York City's portal) from what the site offers, lists and finds. Off by default", hasFallback: true },
  // The output-format menu item (OF2, website #810; the seat's S8). Off by
  // default. Read at both times for the reason SITE_PORTAL_LOCKED is: the root
  // layout resolves it for the query form's menu, and prerendered pages bake
  // what the layout resolved. The two query routes read it at request time
  // and refuse a format whatever a page rendered.
  { name: 'SITE_CITED_VALUES', readBy: 'build-and-runtime', tier: 'optional', purpose: "Cited values: 'on' offers the AI a step in which it names where each figure it reports stands in the data a source returned, and the site writes those values into the answer and lists them in the record; 'off' or unset, nothing is offered and every request and record is as before. Also read by the root layout for the citation block's name, so the prerendered home page follows the value the build saw. Off by default", hasFallback: true },
  { name: 'SITE_OUTPUT_FORMAT', readBy: 'build-and-runtime', tier: 'optional', purpose: "Offer readers a choice of output format: 'on' shows \"Output format\" in the menu beside the question box, and a question may name a format this instance offers; 'off' or unset, the menu shows no such item and a question naming a format is refused. Auto is the only choice offered so far. Off by default", hasFallback: true },
  // The answer view's layout (LAYOUT-WEB W4 P1). No coded fallback is needed:
  // absent, every surface renders the built-in `answer-first`. Read at both
  // times for the reason SITE_DEFAULT_PORTAL is: the root layout resolves it
  // for every answer view, and the prerendered home page bakes what the layout
  // resolved, so a malformed value fails `next build`; request-time pages read
  // the running server's and refuse under a malformed one. The two document
  // forms are one setting, so setting both is refused, as is setting the URL
  // beside either. The URL form (W4 P2) names a published layout node: it is
  // read once per server process and verified, and a node that fails is
  // refused with the verifier's status. The `docs/deploy.md` row has the detail.
  { name: 'ANSWER_LAYOUT', readBy: 'build-and-runtime', tier: 'optional', purpose: "The answer view's default layout as a JSON document, the seven content/layout/v1 payload fields (spec 8.14.1) — absent, the built-in answer-first; malformed, the build fails and every page refuses; setting it and ANSWER_LAYOUT_PATH both is refused", hasFallback: true },
  { name: 'ANSWER_LAYOUT_PATH', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Path to a file holding the same layout document — the file-delivered form of ANSWER_LAYOUT; the file must be readable where next build runs as well as by the server', hasFallback: true },
  { name: 'ANSWER_LAYOUT_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: "The URL of a published layout node document — read once per server process and verified; a node that fails is refused with the verifier's status, never replaced by the built-in (the docs/deploy.md row has the detail)", hasFallback: true },
  // How a question's sources reach the model (#644 W1, D9): a closed set, as
  // NYC_CHARTER_HOSTING's is. The running app treats a value outside it as
  // unset (`all-sources`) and logs one line naming the variable; the
  // preflight refuses it, naming both values (`src/lib/mcp/routing-mode.ts`).
  { name: 'SOURCE_ROUTING', tier: 'optional', purpose: "How a question's data sources reach the model: 'all-sources' (the default) sends every offered source's guidance and tools on the first request; 'in-loop' sends a directory and the tool load_source, with find_source beside it when a first step narrowed the list, and a source's guidance and tools after the model loads it. Any other value is refused", allowedValues: ['all-sources', 'in-loop'], hasFallback: true },

  // --- Record publish + verify (the demo centerpiece: publish → badge) ---
  { name: 'DATABASE_URL', tier: 'required', purpose: 'Record DB — publish + dashboard + detail page' },
  // Selector, not a setting: unset declares the managed serverless driver.
  // DATABASE_URL is load-bearing under BOTH drivers (neon() and pg.Pool both
  // read it), so the db seam has no tier flips — only the selector itself.
  // web#194 #5: the hazard was in a code comment, where the operator who needs
  // it cannot see it. It now renders in the report.
  { name: 'DB_DRIVER', tier: 'optional', purpose: "DB driver — 'neon-http' (default) or 'node-postgres' (any Postgres over TCP). Unset silently selects the managed serverless driver: a plain Postgres host is never reached", hasFallback: true },
  // Vercel Blob credential: not read at all off that driver (src/lib/storage/index.ts
  // dynamic-imports only the selected driver), so demanding it under s3 would
  // fail an instance that is not on Vercel.
  { name: 'BLOB_READ_WRITE_TOKEN', tier: 'required', purpose: 'Record package storage (Vercel Blob)', onlyWhen: { blob: 'vercel-blob' } },
  { name: 'BLOB_DRIVER', tier: 'optional', purpose: "Blob storage driver — 'vercel-blob' (default) or 's3' (any S3-compatible endpoint)", hasFallback: true },
  // S3-compatible storage (read only when BLOB_DRIVER=s3; see src/lib/storage/s3.ts).
  // S3_BUCKET is a hard throw in resolveS3ConfigFromEnv. The key pair is both
  // or neither (#554): neither hands the client to the AWS SDK's default chain
  // (role access), so neither key is required on its own; one without the
  // other is a hard throw naming the missing one, which
  // `requiredWhenPartnerPresent` mirrors. The rest resolve to coded defaults.
  { name: 'S3_ENDPOINT', tier: 'optional', purpose: 'S3-compatible endpoint URL (BLOB_DRIVER=s3; omit for AWS S3 proper)', hasFallback: true },
  { name: 'S3_REGION', tier: 'optional', purpose: 'S3 region (BLOB_DRIVER=s3; default us-east-1)', hasFallback: true },
  { name: 'S3_BUCKET', tier: 'optional', purpose: 'S3 bucket for record-package blobs (required when BLOB_DRIVER=s3)', requiredWhen: { blob: 's3' } },
  { name: 'S3_ACCESS_KEY_ID', tier: 'optional', purpose: 'S3 access key (BLOB_DRIVER=s3) — set with S3_SECRET_ACCESS_KEY, or leave both unset for the AWS SDK default chain', requiredWhenPartnerPresent: { when: { blob: 's3' }, partner: 'S3_SECRET_ACCESS_KEY' } },
  { name: 'S3_SECRET_ACCESS_KEY', tier: 'optional', purpose: 'S3 secret key (BLOB_DRIVER=s3) — set with S3_ACCESS_KEY_ID, or leave both unset for the AWS SDK default chain', requiredWhenPartnerPresent: { when: { blob: 's3' }, partner: 'S3_ACCESS_KEY_ID' } },
  { name: 'S3_FORCE_PATH_STYLE', tier: 'optional', purpose: 'Path-style S3 addressing (default: on when S3_ENDPOINT is set — MinIO)', hasFallback: true },
  { name: 'S3_PUBLIC_BASE_URL', tier: 'optional', purpose: 'Public object URL base (default: endpoint/bucket path-style)', hasFallback: true },
  // --- Notebook executor (S3b P4 driver seam; executed-notebook pipeline) ---
  // Every row below that only notebook execution reads carries
  // `notWhen: { executor: 'none' }` (#547): an instance that runs no notebooks
  // is not asked about them. The four sandbox-only rows are already dropped
  // under every driver but vercel-sandbox by their `onlyWhen`.
  // readBy build-and-runtime since #547: the root layout reads it to tell the
  // query form whether notebooks run, and the home page is prerendered, so its
  // form follows the value `next build` saw.
  { name: 'EXECUTOR_DRIVER', readBy: 'build-and-runtime', tier: 'optional', purpose: "Notebook executor driver — 'vercel-sandbox' (default), 'container' (host container runtime), 'lambda' (an AWS Lambda function built from docker/executor/Dockerfile's lambda target) or 'none' (this instance runs no notebooks: the query form shows notebook mode unavailable and /api/query-notebook answers 501)", hasFallback: true },
  // The lambda driver's two settings (#530 P2, ruling D6), read by
  // resolveLambdaSettings (src/lib/sandbox/lambda.ts) and by nothing under the
  // other drivers, whose dynamic import never loads that module. Like the S3_*
  // rows, no onlyWhen: the default profile suppresses nothing (the suite pins
  // that), and a non-default driver's variables are promoted by requiredWhen.
  // The function has no default: an instance that selects the driver and names
  // no function cannot run a notebook. The region falls back to the AWS SDK's
  // own chain (AWS_REGION, which ECS sets), read by the SDK and so not a row
  // here; with neither, the first run refuses and names both.
  { name: 'EXECUTOR_LAMBDA_FUNCTION', tier: 'optional', purpose: 'The notebook function, by name or ARN, optionally with :qualifier (required when EXECUTOR_DRIVER=lambda)', requiredWhen: { executor: 'lambda' } , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_LAMBDA_REGION', tier: 'optional', purpose: "The function's region (EXECUTOR_DRIVER=lambda only; unset: the AWS SDK's own region, AWS_REGION, which ECS sets; with neither, the first notebook run refuses)", hasFallback: true , notWhen: { executor: 'none' } },
  // Relevant under the container driver, inert under the sandbox driver, and
  // fallback-backed under both (container.ts:47 → DEFAULT_CONTAINER_IMAGE), so
  // it carries no condition: it is never a miss and never a nag either way.
  { name: 'EXECUTOR_CONTAINER_IMAGE', tier: 'optional', purpose: 'Executor image tag (EXECUTOR_DRIVER=container only; default civic-notebook-executor:0.2.0)', hasFallback: true , notWhen: { executor: 'none' } },
  // The session cap and the per-cell limit (#530, ruling D7), read by
  // resolveExecutorTimeouts (src/lib/sandbox/execute.ts) under every driver.
  // Fallback-backed (180 and 120, the constants they replaced), so no tier
  // promotion and no condition. A malformed value, or a cap not above the
  // per-cell limit, refuses at the first execution rather than being corrected.
  { name: 'EXECUTOR_SESSION_TIMEOUT_S', tier: 'optional', purpose: 'Notebook session cap in whole seconds, every executor driver: start, staging, every cell and read-back (default 180; must be greater than EXECUTOR_CELL_TIMEOUT_S; at most 86400)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CELL_TIMEOUT_S', tier: 'optional', purpose: 'Per-cell limit in whole seconds, every executor driver: nbconvert ExecutePreprocessor.timeout (default 120)', hasFallback: true , notWhen: { executor: 'none' } },
  // The container executor's settings (#530, ruling D7), read by
  // resolveContainerSettings (src/lib/sandbox/container.ts). Like
  // EXECUTOR_CONTAINER_IMAGE above, each is inert under the other drivers and
  // fallback-backed under this one (unset leaves the argv as it was), so no
  // condition: never a miss and never a nag. A value not of its shape refuses
  // the session before any CLI call.
  { name: 'EXECUTOR_CONTAINER_CLI', tier: 'optional', purpose: 'Container CLI the executor spawns (EXECUTOR_DRIVER=container only; a name on PATH or a path, e.g. podman; default docker)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_MEMORY', tier: 'optional', purpose: 'Memory limit for each notebook container, as docker run --memory (EXECUTOR_DRIVER=container only; e.g. 2g; unset: no limit)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_CPUS', tier: 'optional', purpose: 'CPU limit for each notebook container, as docker run --cpus (EXECUTOR_DRIVER=container only; e.g. 1.5; unset: no limit)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_PIDS_LIMIT', tier: 'optional', purpose: 'Process limit for each notebook container, as docker run --pids-limit (EXECUTOR_DRIVER=container only; unset: the runtime default)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_NETWORK', tier: 'optional', purpose: 'Network each notebook container joins, as docker run --network (EXECUTOR_DRIVER=container only; unset: the runtime default network)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_USER', tier: 'optional', purpose: 'User each notebook container runs as, as docker run --user (EXECUTOR_DRIVER=container only; unset: the image user, uid 10001; set, the matplotlib cache moves to a writable copy under /tmp)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_RUNTIME', tier: 'optional', purpose: 'OCI runtime for each notebook container, as docker run --runtime (EXECUTOR_DRIVER=container only; e.g. runsc; unset: the runtime default)', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'EXECUTOR_CONTAINER_HARDENED', tier: 'optional', purpose: 'Set to 1 or true to start each notebook container with --cap-drop ALL and --security-opt no-new-privileges (EXECUTOR_DRIVER=container only; unset: off)', hasFallback: true , notWhen: { executor: 'none' } },
  // Passed into every executed notebook's env by buildNotebookEnv
  // (src/lib/sandbox/execute.ts), under the vercel-sandbox and container
  // drivers — read by the generated notebook's own helper functions
  // (fetch_socrata.py, fetch_data_commons.py), not by the app itself. Under
  // EXECUTOR_DRIVER=lambda they are set on the FUNCTION instead and never sent
  // (#530, ruling D5), so the app's copy is dropped from every invoke. Both
  // degrade gracefully (throttled / anonymous access) rather than
  // hard-failing, so no tier promotion and no onlyWhen condition.
  { name: 'SOCRATA_APP_TOKEN', tier: 'optional', purpose: 'Socrata app token for executed notebooks (fetch_socrata.py) — raises the anonymous per-IP rate limit; throttled but functional without it. Under EXECUTOR_DRIVER=lambda, set it on the function instead: the app never sends it', hasFallback: true , notWhen: { executor: 'none' } },
  { name: 'DC_API_KEY', tier: 'optional', purpose: 'Data Commons API key for executed notebooks (fetch_data_commons.py) — distinct from DATA_COMMONS_API_KEY (the chat-flow MCP key); anonymous access works for moderate volumes without it. Under EXECUTOR_DRIVER=lambda, set it on the function instead: the app never sends it', hasFallback: true , notWhen: { executor: 'none' } },
  // Sandbox-only: the container driver boots a local image and reads none of
  // these four (vercel-sandbox.ts:89-96 is behind the driver's dynamic import).
  { name: 'SANDBOX_SNAPSHOT_ID', tier: 'recommended', purpose: 'Prebuilt sandbox snapshot — absent, the vercel-sandbox driver falls back to a slow fresh boot + pip install', hasFallback: true, onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'VERCEL_TOKEN', tier: 'optional', purpose: 'Vercel Sandbox auth for off-platform runs (on-deploy auth is OIDC-automatic)', onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'VERCEL_TEAM_ID', tier: 'optional', purpose: 'Vercel Sandbox auth for off-platform runs (with VERCEL_TOKEN + VERCEL_PROJECT_ID)', onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'VERCEL_PROJECT_ID', tier: 'optional', purpose: 'Vercel Sandbox auth for off-platform runs (with VERCEL_TOKEN + VERCEL_TEAM_ID)', onlyWhen: { executor: 'vercel-sandbox' } },

  // The signing pair. NEITHER has a coded fallback: signing.ts has no default
  // key id, because a substituted kid would label this instance's signature
  // with another deployment's registry entry (misattribution + an
  // unverifiable record). Both halves are hard requirements of a signing instance, and
  // the SIGNING_PAIR group below adds the all-or-nothing semantics on top.
  { name: 'PUBLISHER_SIGNING_KEY', priorEraName: 'EVIDENCE_SIGNING_KEY', tier: 'required', purpose: 'Ed25519 private key — signs record packages' },
  { name: 'PUBLISHER_KEY_ID', priorEraName: 'EVIDENCE_KEY_ID', tier: 'required', purpose: 'Active signing key id (kid) — must match the trust registry; no coded default' },

  // The seal-only switch (#552). Off by default. Read at run time only: its
  // readers are the two publish routes, the signing-status route the publish
  // dialog asks, and the dashboard page (force-dynamic) — nothing prerendered
  // reads it, so it is not a build arg (unlike SITE_PORTAL_LOCKED, which the
  // root layout resolves).
  { name: 'SITE_SEAL_ONLY', tier: 'optional', purpose: "Seal records only: '1'/'true' turns the public state off — both publish routes refuse a request for it (an absent visibility included) and the dialog and dashboard show it unavailable; records already public stay public. Off by default", hasFallback: true },

  // --- Rate limiting (#516 P1). The per-day counter is stored under a key
  //     derived from this secret and the date (src/lib/rate-limit.ts), so no
  //     stored key carries a reader's address or account id. Required under
  //     every profile, with no fallback (#516 G0-1): absent or empty, every
  //     rate-limited route refuses by name before anything is counted or any
  //     model is called. A secret of its own, not NEXTAUTH_SECRET reused. ---
  { name: 'RATE_LIMIT_SECRET', tier: 'required', purpose: 'Rate-limit key derivation — each stored counter key is an HMAC of the reader under a day key derived from this secret and the date; no fallback: absent or empty, every query and the allowance read refuse by name. Set it from a pipe, never on a command line' },

  // --- Sign-in path (the rate-limit headroom option; OAuth) ---
  { name: 'NEXTAUTH_SECRET', tier: 'required', purpose: 'NextAuth session encryption' },
  // The sign-in library's second name for the same secret, read when
  // NEXTAUTH_SECRET is unset, by the library and by src/lib/server-session.ts,
  // which asks whether any secret is set. It does not satisfy the requirement
  // above: NEXTAUTH_SECRET is the name this application documents.
  { name: 'AUTH_SECRET', tier: 'optional', purpose: "The sign-in library's other name for NEXTAUTH_SECRET, read only when that one is unset — set NEXTAUTH_SECRET instead", hasFallback: true },
  // web#194 #1, ruled (sprint #30 G0 D9): STAYS `required`, and declares no
  // `hasFallback`. Three app-side reads do derive an origin when this is unset
  // — api-auth.ts from the request host, device-flow.ts from the request
  // origin then localhost, evidence/verify.ts from getEvidenceSiteOrigin() —
  // but those are REQUEST-DERIVED VALUES, not configuration: they answer "what
  // host is this request on", which is not the same question as "what origin
  // did the OAuth app register". NextAuth itself is a fourth consumer and
  // infers only from VERCEL_URL, i.e. not at all off that platform. Declaring
  // a fallback here would pass a self-hosted instance whose sign-in callbacks
  // are broken, which is the worse failure.
  { name: 'NEXTAUTH_URL', tier: 'required', purpose: 'OAuth callback base URL (must match the deploy origin) — no fallback: the app-side origins are request-derived, not configuration, and none covers the OAuth callback' },
  // The GitHub pair now GATES its provider (auth-providers.ts): with either
  // half absent the button is not rendered at all, rather than rendered
  // broken. That is what makes an honest retier possible — the pair is
  // required unless the OIDC triple is complete, because an instance needs at
  // least one working sign-in provider and OIDC is a full substitute.
  { name: 'GITHUB_CLIENT_ID', tier: 'required', purpose: 'GitHub sign-in — the pair gates the provider (required unless the OIDC triple is complete)', requiredUnlessAllPresent: OIDC_PROVIDER_SET },
  { name: 'GITHUB_CLIENT_SECRET', tier: 'required', purpose: 'GitHub sign-in — the pair gates the provider (required unless the OIDC triple is complete)', requiredUnlessAllPresent: OIDC_PROVIDER_SET },
  // Generic OIDC sign-in (optional — active only when ISSUER + CLIENT_ID +
  // CLIENT_SECRET are all present; unset, sign-in is GitHub only).
  { name: 'OIDC_ISSUER', tier: 'optional', purpose: 'Generic OIDC sign-in — issuer URL (discovery-based)' },
  { name: 'OIDC_CLIENT_ID', tier: 'optional', purpose: 'Generic OIDC sign-in — client id' },
  { name: 'OIDC_CLIENT_SECRET', tier: 'optional', purpose: 'Generic OIDC sign-in — client secret' },
  { name: 'OIDC_PROVIDER_NAME', tier: 'optional', purpose: 'OIDC sign-in button label (default "SSO")', hasFallback: true },
  // Sign-in gate (app front door). Unset/empty = open sign-in, i.e. exactly
  // the behavior before the gate existed — so it is a pure override with a
  // coded default, never load-bearing for an instance that does not want it.
  { name: 'SIGN_IN_ALLOWLIST', tier: 'optional', purpose: 'Allowlist of provider-account keys permitted to sign in (unset/empty = open)', hasFallback: true },

  // --- Host topology (app front door P3; src/lib/host-routing.ts). All four
  //     are optional with coded defaults, so none may ever fail or nag a run.
  //     What the CODED DEFAULT IS changed in #259 P3: an instance that sets
  //     none of them now serves the app surface only — the marketing routes
  //     404 and `/` hops to `/ask` — because the marketing face is the
  //     reference deployment's own website rather than part of what an
  //     instance ships. SERVE_MARKETING is the flagship "unset is correct"
  //     variable of this set: instances leave it alone, and the reference
  //     deployment sets it so its own site and its preview URLs keep serving
  //     both route groups. ---
  { name: 'APP_HOST', tier: 'optional', purpose: 'Split-host: host serving the gated app surface (unset = no host named)', hasFallback: true },
  { name: 'MARKETING_HOST', tier: 'optional', purpose: 'Split-host: host serving the marketing site — withholds the app-private routes there (unset = no host named)', hasFallback: true },
  { name: 'APP_ONLY', tier: 'optional', purpose: 'App-only instance: every host serves the gated surface even when a marketing host is named (unset = off; the default is already app-only)', hasFallback: true },
  { name: 'SERVE_MARKETING', tier: 'optional', purpose: 'Serve the marketing site on hosts matching neither APP_HOST nor MARKETING_HOST — previews, aliases, a single-host site (unset = app surface only, the portable default)', hasFallback: true },

  // --- Indexing posture (#258 E1, owner ruling G0-3; src/lib/site-indexing.ts).
  //     A pure opt-in, same shape as the host-topology set above: the coded
  //     default is the standard web default (indexable, no robots.txt
  //     disallow, no noindex metadata), so an instance that has never heard
  //     of this variable is indexable, not silently blocked. ---
  // readBy build-and-runtime: the root layout's <head> metadata bakes this
  // at `next build` for statically prerendered pages (same caveat as the
  // SITE_BRAND_* set below); the robots.txt route itself forces per-request
  // evaluation (src/app/robots.ts `dynamic = 'force-dynamic'`) and needs it
  // only at run time.
  { name: 'SITE_NOINDEX', readBy: 'build-and-runtime', tier: 'optional', purpose: "Block crawler indexing site-wide — robots.txt disallows every path and page metadata carries noindex/nofollow (unset/empty = indexable, the standard web default)", hasFallback: true },

  // --- Site password (#550; src/lib/site-gate.ts, applied in src/proxy.ts). For
  //     an instance shown before it is open to everyone. Read per request, so
  //     none is a build argument. Leave the lines out rather than blank: a
  //     name that is present and blank closes the site. ---
  { name: 'SITE_GATE_USERNAME', tier: 'optional', purpose: "Site password: the username the whole site asks for, set together with SITE_GATE_PASSWORD. No ':' and no space at either end. If either is present and not usable, blank included, every request is refused (neither set: no password asked)" },
  { name: 'SITE_GATE_PASSWORD', tier: 'optional', purpose: 'Site password: the password beside SITE_GATE_USERNAME. No space or line break at either end. Serve the site over HTTPS: the browser sends both with every request' },
  { name: 'SITE_ASK_SIGNED_OUT', tier: 'optional', purpose: "'on' shows a signed-out reader the question form on /ask, only while the site password is in force; alone it does nothing (unset or 'off': the sign-in panel)", allowedValues: ['on', 'off'], anyCase: true, hasFallback: true },
  { name: 'SITE_HIDE_COMPARISON', tier: 'optional', purpose: "'on' takes the comparison answer off /ask, with or without the site password (unset or 'off': offered)", allowedValues: ['on', 'off'], anyCase: true, hasFallback: true },

  // --- Rate limiting (durable counter; without it, falls back to per-instance memory) ---
  // hasFallback, not a hard miss: rate-limit.ts:53-63 tests both vars and takes
  // an in-process memory store when either is absent — the instance runs, the
  // counter just stops being durable across instances and deploys. Absence is a
  // soft note so a single-node instance with no managed KV can pass preflight.
  { name: 'KV_REST_API_URL', tier: 'required', purpose: 'Durable rate-limit counter (Upstash/Vercel KV); needed by the consent pause, which does not hold without it', hasFallback: true },
  { name: 'KV_REST_API_TOKEN', tier: 'required', purpose: 'Durable rate-limit counter (Upstash/Vercel KV); needed by the consent pause, which does not hold without it', hasFallback: true },

  // --- Secondary MCP sources (not on the storyboard-3 critical path) ---
  { name: 'DATA_COMMONS_MCP_URL', tier: 'recommended', purpose: 'Data Commons MCP endpoint', hasFallback: true },
  { name: 'DATA_COMMONS_API_KEY', tier: 'recommended', purpose: 'Data Commons auth — DC tool calls fail without it' },
  // Opt-in, with no coded default (sprint 238, ruling D2): unset, the source
  // is absent from every run — no tools, no guidance, no record entry, no
  // request. Optional rather than recommended: absence is a configuration,
  // not a degraded feature, so it is not nagged about.
  { name: 'BOSTON_OPENCONTEXT_MCP_URL', tier: 'optional', purpose: "Boston OpenContext MCP endpoint — opt-in: unset, the source is not offered to a run (no tools, no guidance, no record entry). No default: the public endpoint refuses requests that carry no bearer token, and this app sends none" },
  // The hosted CKAN server (router 0.12.0, CKAN-2-WEB P1): opt-in, like Boston
  // OpenContext. Set, it offers the CKAN source, whose calls each name the CKAN
  // portal they read; unset, it is not offered. No default.
  { name: 'CKAN_MCP_URL', tier: 'optional', purpose: "Hosted CKAN MCP server endpoint — opt-in: set, the CKAN source is offered, its seven tools each naming a CKAN portal in server_url; unset, it is not offered to a run (no tools, no guidance, no record entry). No default" },
  // The hosted CKAN server's trusted-client key, as SOCRATA_TRUSTED_CLIENT_KEY
  // is the Socrata server's: sent as `X-Trusted-Client-Key` on every request to
  // CKAN_MCP_URL and to no other server, so the instance is outside that
  // server's per-caller request limits. Optional: unset, no header is sent and
  // nothing else changes; a server that sets no key of its own ignores the
  // header. Never logged or recorded.
  { name: 'CKAN_TRUSTED_CLIENT_KEY', tier: 'optional', purpose: "Sent to the hosted CKAN MCP server as X-Trusted-Client-Key, exempting this instance from that server's per-caller request limits; must equal the server's TRUSTED_CLIENT_KEY. Unset, no header is sent" },
  // A source the instance RUNS rather than calls at an address (#617 P3,
  // ruling D7): NYC Charter, Laws and Rules, a publisher-bundled stdio server,
  // in a Vercel Sandbox this instance creates (src/lib/mcp/hosting/). Opt-in,
  // like Boston: unset, it is absent from every run. Scoped to the
  // vercel-sandbox profile with the off-platform auth triple above: the host
  // authenticates to the sandbox API exactly as the executor does, and a
  // profile that does not deliver that auth cannot run a hosted source.
  { name: 'NYC_CHARTER_HOSTING', tier: 'optional', purpose: "NYC Charter, Laws and Rules — opt-in: 'sandbox' runs the pinned package in a Vercel Sandbox this instance creates and offers its tools; unset, the source is not offered (no tools, no guidance, no request). Any other value is refused", allowedValues: ['sandbox'], onlyWhen: { executor: 'vercel-sandbox' } },
  // Two more of the publisher's servers, each a source the instance runs
  // the same way, each offered by its own switch (router 0.6.0, R8 W3; a
  // third, NYC City Record's, was retired by router 0.8.0, under which City
  // Record is a pack over the Socrata server).
  { name: 'NYC_CHECKBOOK_HOSTING', tier: 'optional', purpose: "NYC Checkbook — opt-in: 'sandbox' runs the pinned package in a Vercel Sandbox this instance creates, allowed to reach its one upstream host only, and offers its tools; unset, the source is not offered (no tools, no guidance, no request). Any other value is refused", allowedValues: ['sandbox'], onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'NYS_LEGISLATION_HOSTING', tier: 'optional', purpose: "NYS Open Legislation — opt-in: 'sandbox' runs the pinned package in a Vercel Sandbox this instance creates, allowed to reach its one upstream host only, and offers its tools; unset, the source is not offered (no tools, no guidance, no request). Any other value is refused", allowedValues: ['sandbox'], onlyWhen: { executor: 'vercel-sandbox' } },
  // State legislation's server sends a key in every request URL it makes to
  // its upstream (router 0.6.0 `keyIn: 'query'`). Read for presence only; the
  // value goes into that source's sandbox at creation, beside the token.
  { name: 'NYS_LEGISLATION_API_KEY', tier: 'optional', purpose: "NYS Open Legislation's API key — required when NYS_LEGISLATION_HOSTING is sandbox; with the switch set and the key unset the source is not configured. It goes into that source's sandbox at creation and its server sends it in the request URL of every call; set it from a pipe, never on a command line. Changing it means deleting that source's sandbox", requiredWhenValue: { NYS_LEGISLATION_HOSTING: 'sandbox' }, onlyWhen: { executor: 'vercel-sandbox' } },
  // The U.S. Census server (npstorey/civic-ai-tools#379): a source the
  // inventory file names and the router's code list does not, run the same way
  // and keyed the same way (`keyIn: 'query'`). Its declared outbound list has
  // three hosts.
  { name: 'CENSUS_HOSTING', tier: 'optional', purpose: "U.S. Census — opt-in: 'sandbox' runs the pinned package in a Vercel Sandbox this instance creates, allowed to reach its three upstream hosts only, and offers its tools; unset, the source is not offered (no tools, no guidance, no request). Any other value is refused", allowedValues: ['sandbox'], onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'CENSUS_API_KEY', tier: 'optional', purpose: "The U.S. Census server's API key — required when CENSUS_HOSTING is sandbox; with the switch set and the key unset the source is not configured. It goes into that source's sandbox at creation and its server sends it in the request URL of the data calls it makes; set it from a pipe, never on a command line. Changing it means deleting that source's sandbox", requiredWhenValue: { CENSUS_HOSTING: 'sandbox' }, onlyWhen: { executor: 'vercel-sandbox' } },
  { name: 'SOURCE_BRIDGE_SECRET', tier: 'optional', purpose: "Instance secret each hosted source's bridge token derives from (HMAC-SHA256 of the sandbox name) — required when any hosted source's switch (NYC_CHARTER_HOSTING, NYC_CHECKBOOK_HOSTING, NYS_LEGISLATION_HOSTING, CENSUS_HOSTING) is sandbox; set it from a pipe, never on a command line. Rotating it means deleting each hosted source's sandbox", requiredWhenValue: { NYC_CHARTER_HOSTING: 'sandbox', NYC_CHECKBOOK_HOSTING: 'sandbox', NYS_LEGISLATION_HOSTING: 'sandbox', CENSUS_HOSTING: 'sandbox' }, onlyWhen: { executor: 'vercel-sandbox' } },
  // Two readers (R6 W5, then W3 #632 criterion 14): a hosted source's sandbox
  // name, and the usage table's `environment` column, which every instance
  // with a database writes. So it is not scoped to the sandbox executor.
  // VERCEL_TARGET_ENV comes first for both (#717): on a custom environment
  // the platform sets VERCEL_ENV to preview and the environment's own name
  // there; on production and previews it sets both to the same value.
  { name: 'VERCEL_ENV', tier: 'optional', purpose: "Set by the hosting platform (production, preview or development; preview on every custom environment) — read for two things, when VERCEL_TARGET_ENV is unset or not a name: a hosted source's sandbox name, per environment, so two environments holding different bridge secrets never share one; and the usage table's environment column, on every instance with a database. Unset off the platform, both say local", hasFallback: true },
  { name: 'VERCEL_TARGET_ENV', tier: 'optional', purpose: "Set by the hosting platform (production, preview, development, or a custom environment's own name, such as staging) — read before VERCEL_ENV for the same two things, so a custom environment's sandboxes and usage rows carry its own name rather than preview. A value that is not one to sixteen lowercase letters is passed over for VERCEL_ENV. Unset off the platform", hasFallback: true },

  // --- Instance identity (ADR-0020: config-not-code; #258: REQUIRED for
  //     signing, never defaulted; see docs/instance-setup.md and
  //     src/lib/site-config.ts). The five identity variables below have NO
  //     coded fallback: signed output names the publisher's origin, signer,
  //     and platform agent, and with the signing pair set but any of these
  //     absent every seal/publish attempt is refused
  //     (`instance_identity_missing`). They travel with the signing pair —
  //     the "Record signing" group below carries the relationship. The
  //     remaining five are per-item overrides that DERIVE from the origin
  //     (host, registry URLs, agent URL) or the host (agent id).
  //     `localDefault` is the value docker-compose.yml supplies for a signer
  //     variable the operator leaves out. The app refuses to sign under it
  //     (LOCAL_DEFAULT_SIGNER in src/lib/site-config.ts), so a run that finds
  //     it fails here. Compared, never echoed. ---
  { name: 'PUBLISHER_SITE_ORIGIN', priorEraName: 'EVIDENCE_SITE_ORIGIN', tier: 'required', purpose: 'Instance origin — required to sign; registry URLs, platform-agent URL, notebook/bundle attribution links derive from it' },
  { name: 'PUBLISHER_SIGNER_BINDING_TIER', priorEraName: 'EVIDENCE_SIGNER_BINDING_TIER', tier: 'required', purpose: 'Envelope signer claim: bindingTier — required to sign; must match the registry entry (check #14)' },
  { name: 'PUBLISHER_SIGNER_IDENTIFIER', priorEraName: 'EVIDENCE_SIGNER_IDENTIFIER', tier: 'required', localDefault: 'platform:local-instance', purpose: 'Envelope signer claim: identifier — required to sign; must match the registry entry (check #14)' },
  { name: 'PUBLISHER_SIGNER_DISPLAY_NAME', priorEraName: 'EVIDENCE_SIGNER_DISPLAY_NAME', tier: 'required', localDefault: 'Local Instance', purpose: 'Envelope signer claim: displayName — required to sign; must match the registry entry (check #14)' },
  { name: 'PUBLISHER_PLATFORM_AGENT_TITLE', priorEraName: 'EVIDENCE_PLATFORM_AGENT_TITLE', tier: 'required', purpose: 'PROV platform-agent title + notebook attribution display name — required to sign' },
  { name: 'PUBLISHER_PUBLICATION_HOST', priorEraName: 'EVIDENCE_PUBLICATION_HOST', tier: 'optional', purpose: 'Host label override on publishes-attestations, datHere environment.host, notebook/skill-text host mentions (derives from the origin)', hasFallback: true },
  { name: 'PUBLISHER_TRUST_REGISTRY_CANONICAL_URL', priorEraName: 'EVIDENCE_TRUST_REGISTRY_CANONICAL_URL', tier: 'optional', purpose: 'Sidecar trustRegistryUrl override (defaults to origin + well-known path)', hasFallback: true },
  { name: 'PUBLISHER_TRUST_REGISTRY_LEGACY_URL', priorEraName: 'EVIDENCE_TRUST_REGISTRY_LEGACY_URL', tier: 'optional', purpose: 'Sidecar trustRegistryUrlLegacy override (empty string omits it; defaults to origin + legacy path)', hasFallback: true },
  { name: 'PUBLISHER_PLATFORM_AGENT_ID', priorEraName: 'EVIDENCE_PLATFORM_AGENT_ID', tier: 'optional', purpose: 'PROV platform-agent id inside the signed provenance graph (derives from the publication host)', hasFallback: true },
  { name: 'PUBLISHER_PLATFORM_AGENT_URL', priorEraName: 'EVIDENCE_PLATFORM_AGENT_URL', tier: 'optional', purpose: 'PROV platform-agent URL (defaults to PUBLISHER_SITE_ORIGIN)', hasFallback: true },

  // --- Signing-service addresses (#445). The two external services the
  //     signing leg contacts: an RFC 3161 timestamp authority and a
  //     transparency log. Optional with a coded fallback, and the fallback is
  //     the whole point — unset, each request goes to exactly the address it
  //     went to before these variables existed (src/lib/evidence/signing.ts,
  //     guarded byte-for-byte by signing-addresses.test.ts). Set them when an
  //     egress allowlist cannot reach the defaults, or when this deployment
  //     runs its own. Neither is secret, and neither reaches signed bytes:
  //     both services are handed a hash that is already computed and their
  //     answers are stored beside the package.
  //
  //     NO `priorEraName`. These names are new in #445, so there is nothing to
  //     accept a prior-era spelling FOR, and they are deliberately outside the
  //     `PUBLISHER_*` family: that prefix is the Appendix J identity census of
  //     thirteen, pinned name-for-name against this list in both directions by
  //     src/lib/publisher-env.test.ts. A fourteenth `PUBLISHER_*` row here
  //     fails that pin (measured), and passing it would mean inventing an
  //     `EVIDENCE_*` twin. An external service endpoint is not this
  //     publisher's identity; these follow SOCRATA_MCP_URL and
  //     MODEL_API_BASE_URL instead. ---
  { name: 'TIMESTAMP_AUTHORITY_URL', tier: 'optional', purpose: 'RFC 3161 timestamp authority endpoint for signed records (default: https://freetsa.org/tsr; a failed or unreachable authority degrades to an untimestamped record, never a failed publish)', hasFallback: true },
  { name: 'TRANSPARENCY_LOG_URL', tier: 'optional', purpose: 'Transparency-log entries endpoint for signed records (default: https://rekor.sigstore.dev/api/v1/log/entries; a failed or unreachable log degrades to a record with no log entry, never a failed publish)', hasFallback: true },

  // --- Egress proxy (#468). The conventional three, read once at server
  //     start by src/lib/outbound-proxy.ts, which installs the one global
  //     fetch dispatcher. The calls that bring their own transport are routed
  //     from the same three at their own seams: the sign-in provider's calls
  //     (node:https, src/lib/signin-proxy.ts, #483), the vercel-sandbox
  //     executor's API calls (src/lib/sandbox/vercel-sandbox.ts, #492), and,
  //     under EXECUTOR_DRIVER=container, the notebook's own requests inside
  //     the executor container (src/lib/sandbox/container.ts, #494). The
  //     database under DB_DRIVER=node-postgres is outside them; docs/deploy.md
  //     has the table.
  //     ALL THREE UNSET IS THE REFERENCE CONFIGURATION: no
  //     dispatcher is installed at all and every request leaves by the path
  //     and to the host it did before these variables existed.
  //
  //     LOWER-CASE SPELLINGS ARE READ TOO and are deliberately not listed.
  //     `http_proxy`/`https_proxy`/`no_proxy` win over the upper-case names
  //     when both are set, mirroring undici and curl, but the upper-case name
  //     is the one an operator writes and the one a deployment delivers, so
  //     listing both would double this file's report for one setting. A
  //     lower-case name is not UPPER_SNAKE, so the derived env guard does not
  //     see it either.
  //
  //     NO_PROXY IS ADDITIVE, NOT A REPLACEMENT: loopback (localhost,
  //     127.0.0.1, [::1]) is always exempt, so a signing stub or an MCP server
  //     running beside the app stays direct whatever an operator sets. An
  //     in-network service reached by NAME (`minio`, `postgres`) is not
  //     loopback and belongs in this variable — see docs/deploy.md. ---
  { name: 'HTTP_PROXY', tier: 'optional', purpose: 'Egress proxy for http:// destinations: the app\'s fetch calls, the sign-in provider, the vercel-sandbox executor API, and under EXECUTOR_DRIVER=container the notebook\'s own requests (passed into the executor container; an address with a user or password is refused there); not the node-postgres database — see docs/deploy.md (unset: direct, exactly as before #468; loopback is always exempt)', hasFallback: true },
  { name: 'HTTPS_PROXY', tier: 'optional', purpose: 'Egress proxy for https:// destinations, on the same paths as HTTP_PROXY, including the notebook\'s own requests under EXECUTOR_DRIVER=container — see docs/deploy.md (unset: falls back to HTTP_PROXY, then direct; the executor container is given the same fallback)', hasFallback: true },
  { name: 'NO_PROXY', tier: 'optional', purpose: 'Comma-separated destinations that bypass the proxy — added to the always-exempt loopback set, not a replacement for it; name in-network services here (e.g. minio, postgres, an in-network KV store)', hasFallback: true },

  // --- Instance branding (#217: chrome-only theming seam; src/lib/brand-config.ts).
  //     All optional. Unset names nobody (#259): the name, tagline and
  //     attribution each render nothing rather than the reference
  //     deployment's, so none of them has a coded fallback — each getter
  //     returns null when unset. Only the accent keeps one, the stylesheet
  //     default: a palette is not an identity claim. Chrome only — nothing
  //     here is emitted inside signed output (that is the PUBLISHER_* identity
  //     set above), so these can never invalidate a package or a registry
  //     cross-check. ---
  { name: 'SITE_BRAND_NAME', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Instance display name — header wordmark, page titles, citation labels (unset: no name — titles drop their brand suffix, citations name no publisher, the wordmark reads "Home")' },
  { name: 'SITE_BRAND_ACCENT', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Accent color (#rgb/#rrggbb) — overrides the accent tokens site-wide; unset or invalid = stylesheet default', hasFallback: true },
  { name: 'SITE_BRAND_TAGLINE', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Footer tagline line and the default page description (unset: neither renders)' },
  { name: 'SITE_BRAND_ATTRIBUTION', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Footer attribution line, plain text — who runs this deployment (unset: no attribution line)' },
  // Where this deployment's source lives, and who funds it (#259 P4). Each is a
  // factual claim about THIS deployment, so none has a coded default: unset,
  // the footer's repo link and the sponsor line render nothing. The prefix is
  // the one exception — generic wording with a coded default
  // (DEFAULT_SPONSOR_PREFIX), and it renders only beside a configured name.
  // Read at both times, like the rest of this set: the root layout's footer
  // renders all four (and /about renders the sponsor line), and those pages
  // prerender — measured #434 P1: a build with a marker value in each of the
  // four baked all four markers into the HTML of eight static routes.
  // src/lib/brand-config.ts (repo URL) and src/lib/site-config.ts (sponsor).
  { name: 'SITE_BRAND_REPO_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Footer "GitHub" link — the repository this instance sends its readers to (unset: no repo link)' },
  // The repository that holds the site's code, where that is not the footer's
  // (npstorey/civic-ai-tools#273). The privacy page's links to the code and to
  // its dated change log read it (getCodeRepoUrl, src/lib/brand-config.ts).
  { name: 'SITE_CODE_REPO_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: 'The repository that holds this site\'s code — the privacy page\'s links to the code and to its change log (unset: SITE_BRAND_REPO_URL is used; with neither, no link)' },
  // The consent surfaces (#632 W3). The deployment guide's public address
  // (D10 = A): the consent card, the Sources panel, the dashboard's Sources
  // tab, `/api/flows` and the privacy page link it; unset, each says this site
  // names no guide. The operator's statement about the model endpoint (D3 =
  // A): a fork fills in its own, and only an operator whose endpoint account
  // is set to send questions only to providers that do not train on them sets
  // it. Read by the server (`src/lib/flows/statement.ts`).
  { name: 'SITE_DEPLOYMENT_GUIDE_URL', tier: 'optional', purpose: "The deployment guide's public address, linked from the consent card, the Sources panel, the dashboard's Sources tab, /api/flows and the privacy page (unset: each says this site names no guide)" },
  { name: 'SITE_OPERATOR_STATES_NO_TRAINING', tier: 'optional', purpose: "'1' or 'true' states, as this operator's own statement, that the model endpoint is set to send questions only to providers that do not train on them; the consent card and the privacy page then say so, in those words, and that the site cannot read the setting. A fork fills in its own: set it only if your endpoint account is set that way (unset: nothing is said)", allowedValues: ['1', 'true'] },
  { name: 'SITE_SPONSOR_NAME', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Sponsor acknowledgment in the footer and on /about, "{prefix} {name}." (unset: no sponsor line)' },
  { name: 'SITE_SPONSOR_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Where the sponsor\'s name links (unset: the name renders unlinked; inert without SITE_SPONSOR_NAME)' },
  { name: 'SITE_SPONSOR_PREFIX', readBy: 'build-and-runtime', tier: 'optional', purpose: 'Wording in front of the sponsor\'s name (default "Fiscally sponsored by"; inert without SITE_SPONSOR_NAME)', hasFallback: true },

  // --- Instance content sources (#241: src/lib/site-config.ts). All
  //     optional, and unset means one thing: this instance has no content
  //     source of its own. /directory then serves the shared community index
  //     with attribution; /roadmap renders as unpublished and drops out of
  //     the nav rather than showing another project's plans. ---
  { name: 'DIRECTORY_DATA_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: '/directory data source — MCP-server JSON (unset: the community index, shown with attribution)', hasFallback: true },
  { name: 'ROADMAP_RAW_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: '/roadmap data source — raw Markdown (unset: /roadmap says no roadmap is published and leaves the nav)', hasFallback: true },
  { name: 'ROADMAP_GITHUB_URL', readBy: 'build-and-runtime', tier: 'optional', purpose: '/roadmap "view source" link and byline label (unset: derived from ROADMAP_RAW_URL)', hasFallback: true },

  // --- Optional / feature / ops ---
  // civic-ai-tools#155 P1b: PUBLISHER_TRUST_REGISTRY_URL (prior era:
  // EVIDENCE_TRUST_REGISTRY_URL) was retired here — it fed an on-disk read
  // and HTTP-fetch fallback in src/lib/evidence/verify.ts's loadTrustRegistry
  // that P1 measured as dead code on every real call path (the build-time
  // embedded registry import always resolves first). The owner ruled to
  // retire rather than repair; the variable is no longer read anywhere.
  // WRITTEN, NEVER READ — the fourteenth variable of the settlement's shipped
  // Group A (now the thirteenth entry in this inventory, following
  // civic-ai-tools#155 P1b's retirement of PUBLISHER_TRUST_REGISTRY_URL
  // above), and the one this inventory used to miss precisely because the inventory
  // was derived from `process.env.*` reads. scripts/generate-signing-key.ts
  // emits it beside the private key so an operator has the public half to
  // publish in their trust registry; no app code loads it. Listed as
  // `external-tool` so it is enumerated for completeness without a deployment
  // ever being asked to deliver it to the container.
  { name: 'PUBLISHER_PUBLIC_KEY', priorEraName: 'EVIDENCE_PUBLIC_KEY', readBy: 'external-tool', tier: 'optional', purpose: 'Public half of the signing keypair — written by scripts/generate-signing-key.ts for the trust-registry entry; never read by the app' },
  { name: 'CIVICAITOOLS_SESSION_TOKEN', readBy: 'external-tool', tier: 'optional', purpose: 'publish-record skill (Claude Code) auth' },
  // web#194 #2: retiered from `optional`. The one scheduled job this repo
  // declares (vercel.json, `0 4 * * *` → src/app/api/cron/blob-gc/route.ts)
  // fails closed on an absent secret, so without it the sweep 401s on every
  // invocation, forever, with no operator-visible signal. The purpose text
  // also named a "portal refresh" endpoint that does not exist — blob-gc is
  // the only cron route in the tree.
  { name: 'CRON_SECRET', tier: 'recommended', purpose: 'Cron endpoint auth (orphan-blob GC, the only scheduled job) — absent, every run 401s and abandoned uploads accumulate' },
  // Page analytics (#516 P2): two variables, both read at build by the root
  // layout through src/lib/analytics.tsx. Neither set: no tag. An unknown
  // service fails the run by name (`allowedValues`, the value never printed);
  // half of the pair is the "Page analytics" group below. The prior-era single
  // variable is no longer read (S4 W4 A2), so it has no row.
  { name: 'NEXT_PUBLIC_ANALYTICS_SERVICE', readBy: 'build', tier: 'optional', purpose: "Page analytics service: 'google-analytics' or 'plausible'; unset, no tag. Any other value is refused", allowedValues: ['google-analytics', 'plausible'] },
  { name: 'NEXT_PUBLIC_ANALYTICS_ID', readBy: 'build', tier: 'optional', purpose: "Page analytics id for that service: the GA4 measurement id, or the Plausible site's script key (pa-…); unset, no tag" },
  // S4 W2c (npstorey/civic-ai-tools#335; the public dashboard link): read at run time by the privacy page, which is
  // rendered per request, so it needs no build argument. It links only while analytics is configured (the two build
  // variables above); set alone, it renders nothing. An address that is not absolute `https:` is ignored.
  { name: 'ANALYTICS_DASHBOARD_URL', tier: 'optional', purpose: "Address of the analytics service's public dashboard for this site (absolute https:); with analytics configured, the privacy page links it. Unset, no link" },
  // S4 W4-B (K7-S = A, G0-3 as ruled): civicaitools.org's own analytics history, read at run time by the privacy page
  // only (never by the flows statement), as SITE_OPERATOR_STATES_NO_TRAINING is read.
  { name: 'SITE_OPERATOR_STATES_ANALYTICS_HISTORY', tier: 'optional', purpose: "'1' or 'true' states civicaitools.org's own analytics history on the privacy page, as its operator's statement: Google Analytics from March 2026 to October 2026, Plausible since, and that Google Analytics still holds the data it collected. It shows only while the analytics service is Plausible. A copy of the site leaves it unset (unset: nothing is said)", allowedValues: ['1', 'true'] },

  // --- Tuning knobs with coded defaults (previously unenumerated; the app
  //     reads them but runs on built-in defaults when absent) ---
  { name: 'ANONYMOUS_RATE_LIMIT', tier: 'optional', purpose: 'Anonymous per-day query limit (default 10)', hasFallback: true },
  { name: 'AUTHENTICATED_RATE_LIMIT', tier: 'optional', purpose: 'Authenticated per-day query limit (default 25)', hasFallback: true },
  // Applies only on a gated instance (SIGN_IN_ALLOWLIST populated), and its
  // coded fallback is the authenticated limit itself — so unset it is not
  // merely defaulted, it is identical to the authenticated tier.
  { name: 'APP_TIER_RATE_LIMIT', tier: 'optional', purpose: 'Per-day query limit for signed-in users of a gated instance (default: AUTHENTICATED_RATE_LIMIT)', hasFallback: true },
  { name: 'TOKEN_LIMIT_PER_REQUEST', tier: 'optional', purpose: 'Streaming token budget per request (coded default)', hasFallback: true },
  { name: 'MAX_TOOL_RESULT_CHARS', tier: 'optional', purpose: 'Tool-result truncation budget (coded default)', hasFallback: true },
  { name: 'NEXT_PUBLIC_CAPTURE_TRACES', readBy: 'build', tier: 'optional', purpose: 'Dev-only BPMN trace capture toggle', hasFallback: true },
  // NEXT_PUBLIC_SOCRATA_MCP_URL is gone (#258 C5): client surfaces now read
  // the server-resolved SOCRATA_MCP_URL via McpRoutingProvider, so there is
  // no second name for the same routing decision to drift from the first.

  // --- scripts/-only (not read by the app; enumerated for completeness) ---
  { name: 'EVAL_MODELS', readBy: 'external-tool', tier: 'optional', purpose: 'Model-eval harness roster (scripts/eval-models.mjs only)', hasFallback: true },
  { name: 'EVAL_QUERIES', readBy: 'external-tool', tier: 'optional', purpose: 'Model-eval harness query set (scripts/eval-models.mjs only)', hasFallback: true },
];

/**
 * All-or-nothing variable groups (#195). Each names a set the code consumes
 * only as a complete set: with any member absent the whole set is ignored, so
 * a partially set group means the operator configured something that is not
 * in effect. For most groups that is entirely silent at run time and
 * preflight is the only place it can surface. The signing pair is the one
 * exception — it refuses loudly at run time — and is listed anyway, because
 * preflight is where the operator learns the RELATIONSHIP before a deploy
 * rather than from a refused publish afterwards. Detection is presence-only,
 * same test as everywhere else; no value is ever read or echoed.
 *
 * Fields:
 *   - members: the variable names (each must also be declared in ENV_SPEC —
 *     the test suite pins that).
 *   - feature: what stays off while the group is partial (rendered in the
 *     warning).
 *   - onlyWhen: same semantics as the ENV_SPEC field — the group is checked
 *     only when the resolved drivers match, so a profile that never reads the
 *     members is never warned about them.
 *   - note: extra caution rendered under the warning.
 */
export const ENV_GROUPS = [
  {
    name: 'Vercel Sandbox off-platform auth',
    members: ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'],
    // resolveSandboxAuthParams (src/lib/sandbox/vercel-sandbox.ts:88-96)
    // returns null unless all three are present, so a two-of-three set
    // silently downgrades to no sandbox auth — off-platform, that means
    // notebook execution cannot start.
    feature: 'off-platform sandbox auth — notebook execution fails off-deploy',
    onlyWhen: { executor: 'vercel-sandbox' },
  },
  {
    name: 'Generic OIDC sign-in',
    members: OIDC_PROVIDER_SET,
    // src/lib/auth-providers.ts activates the provider only on the full
    // triple; with any member absent the provider never appears — no error,
    // no log.
    feature: 'the OIDC provider is not offered on the sign-in screen',
    note: 'OIDC_ISSUER is identity-bearing, not just configuration: it is embedded in every OIDC user\'s stored account key, so changing or unsetting it later re-keys those users into fresh accounts.',
  },
  {
    name: 'GitHub sign-in',
    members: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    // src/lib/auth-providers.ts renders the provider only when both halves
    // are present. When the OIDC triple is complete the pair is individually
    // optional (requiredUnlessAllPresent above), so a half-set pair is
    // otherwise fully silent.
    feature: 'the GitHub provider is not offered on the sign-in screen',
  },
  {
    name: 'Record signing',
    members: [
      'PUBLISHER_SIGNING_KEY',
      'PUBLISHER_KEY_ID',
      'PUBLISHER_SITE_ORIGIN',
      'PUBLISHER_SIGNER_BINDING_TIER',
      'PUBLISHER_SIGNER_IDENTIFIER',
      'PUBLISHER_SIGNER_DISPLAY_NAME',
      'PUBLISHER_PLATFORM_AGENT_TITLE',
    ],
    // src/lib/evidence/unsigned-tier.ts: `isSigningConfigured` requires BOTH
    // custody halves (key + declared kid), and as of #258 the seal/commit
    // gate additionally requires the instance-identity set
    // (INSTANCE_IDENTITY_REQUIRED_VARS in src/lib/site-config.ts) — signed
    // output names the publisher's origin, signer, and platform agent, and
    // none of those has a coded default anymore. Key + kid + identity set
    // travel together: any member absent means every seal/publish attempt
    // is refused. Unlike the other groups this one is not silent at run
    // time — the gate refuses (`signing_key_id_missing` /
    // `instance_identity_missing`) and the banner shows — but preflight is
    // where the operator sees the RELATIONSHIP before a deploy.
    feature: 'record seal/publish stays gated off — the instance cannot sign',
    note: 'Key, key id, and the instance-identity set travel together: a key without a declared kid refuses rather than emit a kid it never declared, and a signing pair without PUBLISHER_SITE_ORIGIN, the PUBLISHER_SIGNER_* triple, and PUBLISHER_PLATFORM_AGENT_TITLE refuses rather than sign under an identity this instance never configured (docs/instance-setup.md). Each of those also answers to its prior-era EVIDENCE_* spelling.',
  },
  {
    name: 'Durable rate limiting',
    members: ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    // src/lib/rate-limit.ts requires both; with either absent the counter
    // silently falls back to per-process memory (resets on restart, not
    // shared across instances).
    feature: 'the rate-limit counter falls back to per-process memory',
  },
  {
    name: 'Page analytics',
    members: ['NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID'],
    // src/lib/analytics.tsx renders a tag only for the complete pair. Half of
    // it renders nothing.
    feature: 'no analytics tag renders',
  },
];

/**
 * Query-surface reachability (website#337). Bring-up can PASS every check
 * above and a reader still has no reachable way to run a query: `/explore`
 * is withheld by routing, `/ask` (and the executed-notebook path behind it)
 * by a session, and every query by the three variables the query routes
 * refuse without — three independent gates, each individually documented,
 * nowhere named together. This says so.
 *
 * Each description below is quoted VERBATIM (backticks aside — Markdown
 * formatting, not wording) in docs/deploy.md's "Usable, not just built"
 * table, and `scripts/preflight-env.test.mjs` reads that file and asserts
 * the two cannot drift apart.
 *
 * Informational tier: `evaluateEnv` never lets this block affect `ok`. A
 * locally-usable instance is a stronger claim than a runnable one, and this
 * script's PASS/FAIL has always answered the weaker question.
 */
export const QUERY_SURFACE_DESCRIPTIONS = {
  explore: '/explore — reachable on an unnamed host only if SERVE_MARKETING is set (unset: 404)',
  root: '/ — reachable on an unnamed host only if SERVE_MARKETING is set (unset: redirects to /ask)',
  ask: '/ask and the executed-notebook path — reachable only with a sign-in provider configured (none: the sign-in panel with no provider)',
  query: 'any query — reachable only with MODEL_API_KEY, RATE_LIMIT_SECRET and SOCRATA_MCP_URL set (any one unset: a 503 that names it)',
};

/**
 * Same parse `src/lib/host-routing.ts`'s `parseBooleanFlag` uses. Duplicated
 * rather than imported for the same reason every two-name rule in this file
 * is duplicated: this script is `.mjs` and cannot import TypeScript. Presence
 * alone is the wrong test here — `SERVE_MARKETING=0` is present but false,
 * and a presence-only check would call `/explore` reachable when it is not.
 */
function parseBooleanFlag(raw) {
  if (typeof raw !== 'string') return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true';
}

/**
 * Resolve the three gates against the same rows `evaluateEnv` already
 * computed, plus the one variable (`SERVE_MARKETING`) whose VALUE, not just
 * presence, decides the outcome. `rows` is keyed by `canonicalName` so this
 * reads correctly however the operator spelled `MODEL_API_KEY` (see
 * `resolveEnvName`).
 *
 * @param {Record<string, string | undefined>} env
 * @param {ReturnType<typeof evaluateEnv>['rows']} rows
 */
export function evaluateQuerySurfaces(env, rows) {
  const present = (name) => rows.find((r) => r.canonicalName === name)?.present === true;
  const serveMarketing = parseBooleanFlag(env.SERVE_MARKETING);
  const signInProvider =
    (present('GITHUB_CLIENT_ID') && present('GITHUB_CLIENT_SECRET')) ||
    (present('OIDC_ISSUER') && present('OIDC_CLIENT_ID') && present('OIDC_CLIENT_SECRET'));
  const query = ['MODEL_API_KEY', 'RATE_LIMIT_SECRET', 'SOCRATA_MCP_URL'].every(present);
  return [
    { key: 'explore', reachable: serveMarketing, description: QUERY_SURFACE_DESCRIPTIONS.explore },
    { key: 'root', reachable: serveMarketing, description: QUERY_SURFACE_DESCRIPTIONS.root },
    { key: 'ask', reachable: signInProvider, description: QUERY_SURFACE_DESCRIPTIONS.ask },
    { key: 'query', reachable: query, description: QUERY_SURFACE_DESCRIPTIONS.query },
  ];
}

/** The hosted sources' switches, each with the credential only its own source needs. */
const HOSTED_SOURCE_SWITCHES = {
  NYC_CHARTER_HOSTING: [],
  NYC_CHECKBOOK_HOSTING: [],
  NYS_LEGISLATION_HOSTING: ['NYS_LEGISLATION_API_KEY'],
  CENSUS_HOSTING: ['CENSUS_API_KEY'],
};
const SANDBOX_SIGN_IN = ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'];

/**
 * A hosted source that is switched on without the credentials it needs (#892).
 *
 * The switches' own rows are scoped to the `vercel-sandbox` executor, so under
 * the container executor, which the compose stack selects, a switch set to
 * `sandbox` used to be dropped from the report and the run passed. The app does
 * not scope them so: `src/lib/mcp/hosting/` reads the switch whatever the
 * executor is, and signs in to the sandbox API with all three VERCEL_ names or,
 * without them, with the platform's own token.
 *
 * So the switch is read in every profile, and its missing secret or source key
 * fails the run in every profile. A missing sign-in does not:
 *
 * - Under `container` it is an error. That executor starts Docker containers, so
 *   the instance is not on the managed platform and nothing supplies a token at
 *   run time. Only VERCEL_OIDC_TOKEN or all three VERCEL_ names count as signed
 *   in. The platform's environment name, VERCEL_ENV or VERCEL_TARGET_ENV, does
 *   not: an operator can set it anywhere.
 * - Under every other executor it is `signInUnseen`, a note. Those instances can
 *   run on the managed platform, which supplies the token at run time, and an
 *   operator's shell does not hold it. An environment name counts there as a
 *   sign that the run is on the platform, and silences the note.
 *
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, string>} drivers
 */
function evaluateHostedSources(env, drivers) {
  const absent = (name) => !isPresent(env[name]);
  const on = Object.keys(HOSTED_SOURCE_SWITCHES).filter((name) => valueIs({ [name]: 'sandbox' }, env));
  const signInRequired = drivers.executor === 'container';
  const platformSignIn = signInRequired ? ['VERCEL_OIDC_TOKEN'] : ['VERCEL_OIDC_TOKEN', 'VERCEL_ENV', 'VERCEL_TARGET_ENV'];
  const signInMissing = platformSignIn.every(absent) ? SANDBOX_SIGN_IN.filter(absent) : [];
  const errors = on
    .map((name) => ({
      switch: name,
      missing: ['SOURCE_BRIDGE_SECRET', ...HOSTED_SOURCE_SWITCHES[name]].filter(absent).concat(signInRequired ? signInMissing : []),
    }))
    .filter((entry) => entry.missing.length > 0);
  return { errors, signInUnseen: on.length > 0 && !signInRequired && signInMissing.length > 0 };
}

/** The app's rule for each site password setting, in the operator's words (`src/lib/site-gate.ts`). */
const SITE_GATE_RULES = {
  SITE_GATE_USERNAME: "must be set, not blank, with no ':' and no space or line break at either end",
  SITE_GATE_PASSWORD: 'must be set, not blank, with no space or line break at either end',
};

/**
 * The site password's two settings, read as `readSiteGate` in
 * `src/lib/site-gate.ts` reads them (#550): neither present, even blank, is
 * off; otherwise both must be usable. Returns names only.
 * `scripts/preflight-env-site-gate.test.mjs` holds the two readers equal.
 *
 * @param {Record<string, string | undefined>} env
 */
function evaluateSiteGate(env) {
  const username = env.SITE_GATE_USERNAME;
  const password = env.SITE_GATE_PASSWORD;
  const usable = (raw) => typeof raw === 'string' && raw !== '' && raw.trim() === raw;
  const present = username !== undefined || password !== undefined;
  const unusable = [];
  if (present && !(usable(username) && !username.includes(':'))) unusable.push('SITE_GATE_USERNAME');
  if (present && !usable(password)) unusable.push('SITE_GATE_PASSWORD');
  const askSignedOut = (env.SITE_ASK_SIGNED_OUT ?? '').trim().toLowerCase() === 'on';
  return { unusable, askSignedOutWithoutGate: askSignedOut && !(present && unusable.length === 0) };
}

const TIER_ORDER = ['required', 'recommended', 'optional'];

/**
 * Resolve the instance profile from the driver selectors.
 *
 * An absent or empty selector takes the seam's coded default, matching
 * `env.X_DRIVER || '<default>'` in the app. A value outside the seam's closed
 * set is what the app throws on at first use, so it is an error here too —
 * recorded by seam NAME only; the offending value is never echoed.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ drivers: Record<string, string>, errors: string[], isDefault: boolean }}
 */
export function resolveDrivers(env) {
  const drivers = {};
  const errors = [];
  for (const [seam, def] of Object.entries(DRIVER_SEAMS)) {
    const raw = env[def.env];
    const chosen = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : def.default;
    if (def.values.includes(chosen)) {
      drivers[seam] = chosen;
    } else {
      // Unknown selector: fall back to the seam's default for resolution so
      // the rest of the table still renders, and fail the run below.
      drivers[seam] = def.default;
      errors.push(def.env);
    }
  }
  const isDefault = Object.entries(DRIVER_SEAMS).every(([seam, def]) => drivers[seam] === def.default);
  return { drivers, errors, isDefault };
}

/** True when every seam named in a condition matches the resolved driver. */
function conditionMet(condition, drivers) {
  return Object.entries(condition).every(([seam, driver]) => drivers[seam] === driver);
}

/**
 * True when any variable named in a `requiredWhenCustomized` condition is set
 * to something other than the coded default declared beside it.
 *
 * NOT TRIMMED, and not `isPresent`-based, on purpose — this mirrors the app's
 * own read (`env.X || '<default>'`) exactly. Empty string falls back to the
 * default there and so it does here; every other string, whitespace included,
 * is a custom value there and so it is here. A preflight that resolved this
 * differently from the app would pass a configuration the app then refuses,
 * which is the whole failure this condition exists to close.
 *
 * The value is compared and discarded: only the boolean leaves this function.
 */
function customizedFromDefault(condition, env) {
  return Object.entries(condition).some(([name, codedDefault]) => {
    const raw = env[name];
    if (typeof raw !== 'string' || raw === '') return false;
    return raw !== codedDefault;
  });
}

/**
 * A switch as the app reads it: `parseBooleanFlag` in `src/lib/host-routing.ts`
 * — `1`/`true`, any case, trimmed, is on; anything else, unset included, is
 * off. A duplicated rule, as `BUILT_IN_MODEL_BASE_URL` is a duplicated literal
 * (this script is `.mjs` and cannot import TypeScript), and held to the app's
 * by `scripts/portal-lock-config.test.mjs`. Only the boolean leaves.
 */
/**
 * True when any variable named in a `requiredWhenValue` condition holds the
 * value beside it, trimmed (the app's reader trims). The value is compared and
 * discarded: only the boolean leaves this function.
 */
function valueIs(condition, env) {
  return Object.entries(condition).some(([name, value]) => typeof env[name] === 'string' && env[name].trim() === value);
}

export function flagOn(raw) {
  if (typeof raw !== 'string') return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true';
}

/**
 * THE presence test — non-empty after trim. Every check in this script
 * (tiers, alternatives, groups) uses this one boolean; no value is read
 * beyond it.
 */
function isPresent(raw) {
  return typeof raw === 'string' && raw.trim().length > 0;
}

/** True when every named variable is present in `env`. Presence only. */
function allPresent(names, env) {
  return names.every((name) => isPresent(env[name]));
}

/** ENV_SPEC indexed by canonical name, so a group member resolves to its
 *  entry (and therefore to its two-name rule) rather than to a bare lookup. */
function specIndex(spec) {
  const byName = new Map();
  for (const s of spec) byName.set(s.name, s);
  return byName;
}

/**
 * Resolve ONE spec entry against `env`, honoring the two accepted names.
 *
 * Mirrors `src/lib/publisher-env.ts` deliberately and exactly: the canonical
 * name wins whenever it is DEFINED — empty string included — and only an
 * entirely unset canonical name falls through to the prior-era spelling. A
 * preflight that resolved differently from the app's own reader would pass a
 * configuration the app then refuses, which is worse than no preflight.
 *
 * Returns the name that ANSWERED (the canonical one when neither did), the raw
 * value for the presence test, and whether the prior-era name supplied it.
 * Nothing is echoed: the raw value is consumed by `isPresent` alone.
 *
 * @param {{ name: string, priorEraName?: string }} entry
 * @param {Record<string, string | undefined>} env
 */
export function resolveEnvName(entry, env) {
  const canonical = env[entry.name];
  if (typeof canonical === 'string') {
    return { name: entry.name, raw: canonical, viaPriorEra: false };
  }
  if (typeof entry.priorEraName === 'string') {
    const priorEra = env[entry.priorEraName];
    if (typeof priorEra === 'string') {
      return { name: entry.priorEraName, raw: priorEra, viaPriorEra: true };
    }
  }
  return { name: entry.name, raw: undefined, viaPriorEra: false };
}

/**
 * Detect partially set all-or-nothing groups (#195). A group whose
 * `onlyWhen` condition the resolved drivers do not meet is skipped entirely
 * (its members are not read by that profile). A group with zero members
 * present is deliberately not configured; a complete group is in effect;
 * anything in between is the silent-failure case this check exists for.
 *
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, string>} drivers
 * @param {typeof ENV_GROUPS} [groups]
 * @returns {{ name: string, feature: string, note?: string, total: number, present: string[], missing: string[] }[]}
 */
export function evaluateGroups(env, drivers, groups = ENV_GROUPS, spec = ENV_SPEC) {
  const byName = specIndex(spec);
  // A member counts as present under EITHER of its accepted names; a member
  // that is MISSING is named canonically, because the warning tells an
  // operator what to set and the prior-era spelling is the one being retired.
  const memberPresent = (name) =>
    isPresent(resolveEnvName(byName.get(name) ?? { name }, env).raw);
  const partial = [];
  for (const g of groups) {
    if (g.onlyWhen && !conditionMet(g.onlyWhen, drivers)) continue;
    const present = g.members.filter(memberPresent);
    if (present.length === 0 || present.length === g.members.length) continue;
    partial.push({
      name: g.name,
      feature: g.feature,
      note: g.note,
      total: g.members.length,
      present,
      missing: g.members.filter((name) => !memberPresent(name)),
    });
  }
  return partial;
}

/**
 * Resolve the declared spec against an instance profile: drop entries the
 * profile will never read, promote entries the profile makes load-bearing, and
 * demote entries whose need another present variable set already satisfies.
 *
 * With every selector at its default and no alternative set complete this is
 * the identity transform on ENV_SPEC (see the CONSTRAINT note on ENV_SPEC),
 * which is what keeps the default profile's report byte-identical. `env`
 * therefore defaults to `{}`: a caller that passes only drivers gets exactly
 * the driver-aware behavior it got before alternatives existed.
 *
 * @param {Record<string, string>} drivers
 * @param {typeof ENV_SPEC} [spec]
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ applicable: typeof ENV_SPEC, notApplicable: typeof ENV_SPEC }}
 */
export function resolveSpec(drivers, spec = ENV_SPEC, env = {}) {
  const applicable = [];
  const notApplicable = [];
  for (const s of spec) {
    if ((s.onlyWhen && !conditionMet(s.onlyWhen, drivers)) || (s.notWhen && conditionMet(s.notWhen, drivers))) {
      notApplicable.push(s);
      continue;
    }
    // An alternative set already covers this variable's need — checked BEFORE
    // promotion (see the both-fields note on ENV_SPEC). Demote rather than
    // suppress, so the option stays visible without being nagged about.
    const satisfiedByAlternative =
      s.requiredUnlessAllPresent && allPresent(s.requiredUnlessAllPresent, env);
    if (satisfiedByAlternative) {
      applicable.push({ ...s, tier: 'optional' });
      continue;
    }
    const promoted =
      (s.requiredWhen && conditionMet(s.requiredWhen, drivers)) ||
      (s.requiredWhenCustomized && customizedFromDefault(s.requiredWhenCustomized, env)) ||
      (s.requiredWhenFlagOn && flagOn(env[s.requiredWhenFlagOn])) ||
      (s.requiredWhenValue && valueIs(s.requiredWhenValue, env)) ||
      (s.requiredWhenPartnerPresent &&
        conditionMet(s.requiredWhenPartnerPresent.when, drivers) &&
        isPresent(env[s.requiredWhenPartnerPresent.partner]));
    if (promoted) {
      // The promotion also drops any `hasFallback` claim. A driver that makes
      // a variable load-bearing is by definition a driver the coded fallback
      // does not cover — MODEL_API_BASE_URL's fallback is an OpenAI-compatible
      // gateway, which is the wrong service in the wrong dialect for
      // MODEL_API_KIND=azure-openai. Left in place, the row would land in the
      // soft `requiredOnFallback` bucket and the run would PASS a
      // configuration the app refuses at the first request. No pre-existing
      // row carries both fields, so this is inert for every profile that
      // shipped before the model seam.
      const promotedEntry = { ...s, tier: 'required' };
      delete promotedEntry.hasFallback;
      applicable.push(promotedEntry);
      continue;
    }
    applicable.push(s);
  }
  return { applicable, notApplicable };
}

/**
 * Pure presence evaluation. Reads only whether each value is a non-empty
 * string (the driver selectors excepted — see resolveDrivers); returns no
 * values. `ok` is true iff every required var resolved for this profile is
 * present and every selector is recognized.
 *
 * @param {Record<string, string | undefined>} env
 * @param {typeof ENV_SPEC} [spec]
 */
export function evaluateEnv(env, spec = ENV_SPEC) {
  const { drivers, errors: driverErrors, isDefault } = resolveDrivers(env);
  const { applicable, notApplicable } = resolveSpec(drivers, spec, env);

  const rows = applicable.map((s) => {
    const resolved = resolveEnvName(s, env);
    return {
      // The name that ANSWERED — so an instance still on the prior-era
      // spelling sees the variable it actually set, not one it did not.
      name: resolved.name,
      // The name to set from here on; drives the deprecation notice below.
      canonicalName: s.name,
      viaPriorEra: resolved.viaPriorEra,
      tier: s.tier,
      purpose: s.purpose,
      hasFallback: Boolean(s.hasFallback),
      present: isPresent(resolved.raw),
    };
  });

  // A required var with a coded fallback (`hasFallback`) is NOT a hard miss when
  // absent — the app substitutes a built-in default or a degraded in-process
  // path (e.g. rate-limit.ts falls back to a per-process counter without the
  // KV pair). It is surfaced separately so the fallback's continued
  // acceptability can be confirmed, without failing the run.
  const missingRequired = rows.filter((r) => r.tier === 'required' && !r.present && !r.hasFallback);
  const requiredOnFallback = rows.filter((r) => r.tier === 'required' && !r.present && r.hasFallback);
  // web#194 #6: `hasFallback` excludes a recommended row from the degraded-
  // feature nag for the same reason it softens a required one — the code
  // substitutes a built-in default, so the feature is not degraded, it is
  // running on the coded value. Without the filter the report named
  // DATA_COMMONS_MCP_URL and BOSTON_OPENCONTEXT_MCP_URL as degraded features
  // when both had working defaults. (BOSTON_OPENCONTEXT_MCP_URL has since lost
  // its default and become an optional, opt-in source — sprint 238, D2.)
  const missingRecommended = rows.filter((r) => r.tier === 'recommended' && !r.present && !r.hasFallback);
  const partialGroups = evaluateGroups(env, drivers, ENV_GROUPS, spec);
  // Variables supplied under a prior-era name. Warn-only and never a failure:
  // both spellings work, and the expand half of the settlement exists exactly
  // so that an instance mid-rename is a working instance.
  const deprecatedNames = rows.filter((r) => r.viaPriorEra);
  // website#337: informational only, like partialGroups above — never read
  // by `ok` below, because "locally usable" is a stronger claim than
  // "runnable" and this script's PASS/FAIL has only ever answered the latter.
  const querySurfaces = evaluateQuerySurfaces(env, rows);
  // A present variable outside its `allowedValues` (#617 P3): the app treats
  // any value but the allowed one as off, so an operator who wrote `on` or
  // `true` would get no source and no word why. Named, never echoed.
  const valueErrors = applicable
    .filter((s) => s.allowedValues && isPresent(env[s.name]) && !s.allowedValues.includes(s.anyCase ? env[s.name].trim().toLowerCase() : env[s.name].trim()))
    .map((s) => ({ name: s.name, allowed: [...s.allowedValues] }));
  const siteGate = evaluateSiteGate(env);
  const hosted = evaluateHostedSources(env, drivers);
  // A signer variable still at the compose file's local default, by the name
  // that answered. Trimmed, as the app compares it.
  const localDefaultErrors = applicable
    .filter((s) => s.localDefault)
    .map((s) => ({ resolved: resolveEnvName(s, env), localDefault: s.localDefault }))
    .filter(({ resolved, localDefault }) => typeof resolved.raw === 'string' && resolved.raw.trim() === localDefault)
    .map(({ resolved }) => resolved.name);

  return {
    rows,
    missingRequired,
    requiredOnFallback,
    missingRecommended,
    // All-or-nothing groups only partially set (#195). Warn-only by design:
    // a partial group never flips `ok` — each member's own tier already
    // governs pass/fail, and the group adds the set semantics on top.
    partialGroups,
    querySurfaces,
    deprecatedNames,
    // Profile context. `notApplicable` is deliberately NOT rendered as rows:
    // an instance must not be told about variables its profile never reads.
    profile: { drivers, isDefault },
    notApplicable: notApplicable.map((s) => s.name),
    driverErrors,
    valueErrors,
    localDefaultErrors,
    siteGateErrors: siteGate.unusable,
    askSignedOutWithoutGate: siteGate.askSignedOutWithoutGate,
    hostedSourceErrors: hosted.errors,
    hostedSignInUnseen: hosted.signInUnseen,
    ok: missingRequired.length === 0 && driverErrors.length === 0 && valueErrors.length === 0 && localDefaultErrors.length === 0 && siteGate.unusable.length === 0 && hosted.errors.length === 0,
  };
}

/** Status token for a row. Pure; no values involved. */
function statusToken(row) {
  if (row.present) return 'PASS   ';
  // A coded fallback applies whether the var is required or optional: an absent
  // var with a hardcoded default is running on that default, not missing.
  if (row.hasFallback) return 'fallbk ';
  if (row.tier === 'required') return 'MISSING';
  return 'absent ';
}

/** Render the table as a string (so it is testable / not coupled to stdout). */
export function renderReport(result) {
  const lines = [];
  lines.push('');
  lines.push('  civic-ai-tools-website — environment preflight');
  lines.push('  (presence only; no values are read or shown)');
  lines.push('');

  // Profile banner, printed ONLY for a non-default profile so the default
  // instance's report stays byte-identical. Values shown are matched literals
  // from DRIVER_SEAMS, never raw environment input.
  if (result.profile && !result.profile.isDefault) {
    const pairs = Object.keys(DRIVER_SEAMS).map((seam) => `${seam}=${result.profile.drivers[seam]}`);
    lines.push(`  PROFILE: ${pairs.join('  ')}`);
    if (result.notApplicable && result.notApplicable.length > 0) {
      lines.push(`  (${result.notApplicable.length} variable(s) not applicable to this profile — omitted)`);
    }
    lines.push('');
  }

  const nameWidth = Math.max(...result.rows.map((r) => r.name.length));

  for (const tier of TIER_ORDER) {
    const tierRows = result.rows.filter((r) => r.tier === tier);
    if (tierRows.length === 0) continue;
    lines.push(`  ${tier.toUpperCase()}`);
    for (const r of tierRows) {
      lines.push(`    [${statusToken(r)}] ${r.name.padEnd(nameWidth)}  ${r.purpose}`);
    }
    lines.push('');
  }

  if (result.ok) {
    lines.push('  RESULT: PASS — all required variables present.');
  } else if (result.missingRequired.length > 0) {
    lines.push(`  RESULT: FAIL — ${result.missingRequired.length} required variable(s) missing:`);
    for (const r of result.missingRequired) lines.push(`            - ${r.name}`);
  } else if (result.driverErrors && result.driverErrors.length > 0) {
    lines.push('  RESULT: FAIL — unrecognized driver selection.');
  } else if (result.valueErrors && result.valueErrors.length > 0) {
    lines.push('  RESULT: FAIL — a variable is set to a value it does not take.');
  } else if (result.localDefaultErrors && result.localDefaultErrors.length > 0) {
    lines.push("  RESULT: FAIL — the signer identity is still the compose file's local default.");
  } else if (result.siteGateErrors && result.siteGateErrors.length > 0) {
    lines.push('  RESULT: FAIL — the site password is not usable as set, so the site refuses every request.');
  } else {
    lines.push('  RESULT: FAIL — a hosted source is on without the credentials it needs.');
  }
  // A switch set outside its closed set (#617 P3). Named with the set, never
  // echoed.
  if (result.valueErrors && result.valueErrors.length > 0) {
    lines.push(`  ERROR: ${result.valueErrors.length} variable(s) set to an unrecognized value:`);
    for (const { name, allowed } of result.valueErrors) {
      lines.push(`            - ${name} (expected unset, or one of: ${allowed.join(', ')})`);
    }
  }
  // The signing identity must be set. Names only.
  if (result.localDefaultErrors && result.localDefaultErrors.length > 0) {
    lines.push(`  ERROR: ${result.localDefaultErrors.length} signer variable(s) still at the compose file's local default, which the app does not sign under. Set your own:`);
    for (const name of result.localDefaultErrors) lines.push(`            - ${name}`);
  }
  // The site password asked for and not usable (#550). Names and the rule only.
  if (result.siteGateErrors && result.siteGateErrors.length > 0) {
    lines.push(`  ERROR: ${result.siteGateErrors.length} site password setting(s) not usable. Until fixed, or both lines are removed, only the open paths answer:`);
    for (const name of result.siteGateErrors) lines.push(`            - ${name}: ${SITE_GATE_RULES[name]}`);
  }
  if (result.askSignedOutWithoutGate) {
    lines.push('  WARN: SITE_ASK_SIGNED_OUT is on and does nothing: it takes effect only while both site password settings are usable.');
  }
  // A hosted source switched on without its credentials (#892). Names only.
  if (result.hostedSourceErrors && result.hostedSourceErrors.length > 0) {
    lines.push(`  ERROR: ${result.hostedSourceErrors.length} hosted source(s) on without the credentials each needs:`);
    for (const { switch: name, missing } of result.hostedSourceErrors) lines.push(`            - ${name}: missing ${missing.join(', ')}`);
  }
  if (result.hostedSignInUnseen) {
    lines.push('  NOTE: a hosted source is on, and no sandbox sign-in is visible here. The managed');
    lines.push(`        platform supplies one at run time; anywhere else, set ${SANDBOX_SIGN_IN.join(', ')}.`);
  }
  // Selector set to a value outside its closed set: the app throws on it at
  // first use, so preflight must not pass. Named, never echoed.
  if (result.driverErrors && result.driverErrors.length > 0) {
    lines.push(`  ERROR: ${result.driverErrors.length} driver selector(s) set to an unrecognized value:`);
    for (const name of result.driverErrors) {
      const seam = Object.values(DRIVER_SEAMS).find((d) => d.env === name);
      lines.push(`            - ${name} (expected one of: ${seam.values.join(', ')})`);
    }
  }
  // Partially set all-or-nothing groups (#195): louder than a NOTE because
  // the operator configured something that is silently not in effect, but
  // never a failure — the members' own tiers govern pass/fail. Only names
  // are printed, never values.
  if (result.partialGroups && result.partialGroups.length > 0) {
    lines.push(`  WARN: ${result.partialGroups.length} all-or-nothing variable group(s) partially set — a partial group leaves its feature silently off:`);
    for (const g of result.partialGroups) {
      lines.push(`            - ${g.name}: ${g.present.length} of ${g.total} present; off until all ${g.total} are set. Missing: ${g.missing.join(', ')}`);
      lines.push(`              (while partial: ${g.feature})`);
      if (g.note) lines.push(`              Note: ${g.note}`);
    }
  }
  // Prior-era variable names still in use (civic-ai-tools#160 P3). A NOTE,
  // not a WARN and never a failure: the value reached the app, the instance
  // works, and the rename is the operator's to schedule. It is reported at all
  // because the alternative — silence — leaves an operator to discover the new
  // names from a release note, and because this list is exactly the work a
  // rename will require.
  //
  // TWO RENAMES SHARE THIS MECHANISM AND THEIR LIFETIMES DIFFER (website#30
  // P6 F8), so the copy below states each rather than one promise covering
  // both. The publisher-identity set has a documented removal at a future
  // major version (docs/instance-setup.md §4, docs/key-rotation.md); the model
  // credential's prior-era name has no removal scheduled anywhere in this
  // repo — `src/lib/model-client.ts` says only that it keeps working, and a
  // preflight that announced a removal date the project has not set would be
  // telling operators to schedule work nobody has committed to. Not the same
  // as calling it permanent, which is equally unsupported: the wire-field
  // rename beside it (`openRouterApiKey` → `modelApiKey`,
  // `src/lib/caller-model-key.ts`) IS classed alias-permanent, and that
  // classification is about the request body, not about this variable.
  if (result.deprecatedNames && result.deprecatedNames.length > 0) {
    lines.push(
      `  NOTE: ${result.deprecatedNames.length} variable(s) supplied under a prior-era name.`,
    );
    lines.push('        Both spellings work today. The publisher-identity renames are the');
    lines.push('        2026-08-19 vocabulary settlement, whose prior-era spellings are');
    lines.push('        removed at a future major version (docs/instance-setup.md §4).');
    lines.push('        MODEL_API_KEY is a SEPARATE rename (civic-ai-tools-website#30)');
    lines.push('        reusing the same mechanism: OPENROUTER_API_KEY is still read and');
    lines.push('        no removal is scheduled for it. Rename either way at your pace:');
    for (const r of result.deprecatedNames) {
      lines.push(`            - ${r.name} → rename to ${r.canonicalName}`);
    }
  }
  if (result.requiredOnFallback && result.requiredOnFallback.length > 0) {
    lines.push(`  NOTE: ${result.requiredOnFallback.length} required variable(s) absent but running on a built-in fallback (confirm the default is still correct):`);
    for (const r of result.requiredOnFallback) lines.push(`            - ${r.name}`);
  }
  if (result.missingRecommended.length > 0) {
    lines.push(`  NOTE: ${result.missingRecommended.length} recommended variable(s) absent (feature(s) will degrade):`);
    for (const r of result.missingRecommended) lines.push(`            - ${r.name}`);
  }
  // website#337: printed unconditionally, PASS or FAIL — a passing run is
  // "runnable", not "a person can reach a query surface", and this is the
  // only place that says which of the two an instance currently is.
  if (result.querySurfaces && result.querySurfaces.length > 0) {
    lines.push('');
    lines.push('  QUERY SURFACES (informational — never affects PASS/FAIL above)');
    for (const s of result.querySurfaces) {
      const tag = s.reachable ? 'reachable' : 'blocked  ';
      lines.push(`    [${tag}] ${s.description}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/** Entry point when run directly (not when imported by the test). */
function main() {
  const result = evaluateEnv(process.env);
  process.stdout.write(renderReport(result));
  process.exitCode = result.ok ? 0 : 1;
}

// Run main() only when invoked as a script, not when imported.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
