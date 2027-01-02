# Civic AI Tools Website

The reference implementation of a record-publishing platform for AI-assisted
analysis of civic open data. Ask a plain-language question about public data;
the app answers it against live sources through
[Model Context Protocol (MCP)](https://modelcontextprotocol.io) servers, can
re-run the analysis as an executed notebook, and packages the result as a
**signed record package** anyone can verify independently.

Side-by-side comparison of a model answering with and without live data access
is one of the surfaces this app offers — the thing it publishes is the record.

> **Integrating?** Start at [`docs/api/records-publish.md`](docs/api/records-publish.md) — the record-publish contract, including the "Repositories & layers" orientation and the integration-contract section.

> **Running your own instance?** [`docs/deploy.md`](docs/deploy.md) is the guide, from `git clone` to a configured instance.

**Reference deployment:** [civicaitools.org](https://civicaitools.org)

## What's in it

| Surface | What it does |
| --- | --- |
| Home | Ask a question; see the answer with and without live data access, side by side. |
| Explore | The same query as an animated BPMN process diagram — live, or replayed from recorded traces. |
| Directory | A browsable inventory of MCP servers for civic data and the open-data portals they cover. |
| Records | The published registry, and a detail page per analysis carrying its signature, timestamp, and provenance. |
| Learn / About / Project / Roadmap | Educational and project prose. |
| Dashboard | A signed-in publisher's own records and API tokens. |

An analysis becomes a published record in two states: **`sealed`** — signed, timestamped,
transparency-logged, unlisted — and **`public`**, which adds the publication
attestation and served content. An instance with no signing key configured runs
in the **unsigned tier**: analyses run and packages can be produced and
inspected, but neither state is reachable and the app says so on every page.
That is the intended first-run state, not a failure; signing is a deliberate
later step ([`docs/instance-setup.md`](docs/instance-setup.md)).

Built with Next.js (App Router) and React in TypeScript, with Postgres via
Drizzle, Ed25519 signing backed by an RFC 3161 timestamp and a public
transparency log, and three swappable driver seams — database, blob storage, and notebook executor —
so the same code runs on a managed platform or on your own hardware
([`docs/deploy.md`](docs/deploy.md#the-three-driver-decisions)).

## Quick start (local development)

Node.js ≥ 22.19 (`.nvmrc` pins 24, the major the hosted production runtime uses).

<!-- guide-check: quick-start -->
```bash
git clone https://github.com/npstorey/civic-ai-tools-website.git
cd civic-ai-tools-website
npm install
npm run dev
```

Open <http://localhost:3000>. A checkout with **nothing configured** starts and
serves every page — initialization is lazy throughout — so the first run works
before any setup. What it cannot do yet is answer questions — queries fail
immediately with an error naming the variable to set.

npm 10, which comes with Node 22, rewrites `package-lock.json` on `npm install`
(it drops the `libc` fields). `npm ci` installs the same packages and leaves the
file alone.

Configuration goes in `.env.local`, which the dev server loads automatically
(never commit it). A query needs three variables, and none has a fallback:

<!-- guide-check: quick-start-settings -->
```bash
MODEL_API_KEY=<your model API key>
RATE_LIMIT_SECRET=<generated: openssl rand -base64 32>
SOCRATA_MCP_URL=<your Socrata MCP endpoint>
```

`SOCRATA_MCP_URL` is the address of a Socrata MCP server, ending in `/mcp`; you
can [run your own](https://github.com/npstorey/socrata-mcp-server). The first
question also needs the person asking to agree to where it goes. With these three
variables, do both from the command line:
[the first-query check](docs/instance-setup.md#53-the-first-query-check) has the
commands. No page can send a question yet; what one needs is in
[Usable, not just built](docs/deploy.md#usable-not-just-built), and the site then
asks for the agreement itself.

`MODEL_API_BASE_URL` points the app at any endpoint, and `MODEL_API_KIND` says
which wire dialect it speaks — OpenAI-compatible by default, or deployment-routed.
The key stays in `MODEL_API_KEY` either way. A key under that variable's
prior-era name, `OPENROUTER_API_KEY`, is still read, but only when the file has no
`MODEL_API_KEY` line: an empty `MODEL_API_KEY=` counts as set and wins, so delete
that line if you use the old name. Pointing an instance at your own endpoint also
means declaring its model list — see
[`docs/instance-setup.md`](docs/instance-setup.md#5-point-the-instance-at-a-model-endpoint).
Publishing records
additionally needs a database, object storage, sign-in, and a signing key —
don't guess that set. The executable authority is the preflight, which checks
the **presence** of every variable the app reads — printing no value, ever —
and tiers each one against your instance's drivers:

```bash
node --env-file=.env.local scripts/preflight-env.mjs
```

Without `--env-file` it checks the shell's own environment, and does not see that
file. (The compose stack takes an environment file of its own; see the reference
below.) A fresh checkout **fails** the preflight by design: the FAIL list is the
remaining go-to-production to-do list, not a broken install. The tier-by-tier
reference is
[`docs/deploy.md`](docs/deploy.md#environment-reference-tier-by-tier).

Other useful scripts: `npm test` (unit tests), `npm run lint`, `npm run build`.
`npm test` needs Node 24. On Node 22 three tests fail, all three of code that runs
in a browser; on Node 24 they pass.

## Self-hosting

**You are deploying the application.** The marketing pages at
civicaitools.org — home, `/about`, `/explore`, `/learn`, `/project`,
`/roadmap`, `/directory`, and the talk decks under `/talks` — are the reference
project's own website; they are not part of an instance. An instance that
configures nothing serves the app surface and withholds them: the files stay in
your checkout, so it stays cleanly `git pull`-able, and they simply do not
serve. The same rule governs the shared chrome — brand name, tagline,
attribution, source-repo link, sponsor acknowledgment are all instance
configuration with no default, so an unconfigured instance renders none of them
rather than this project's
([`docs/deploy.md`](docs/deploy.md#branding-and-theming-chrome-only)).

The repository ships a [`docker-compose.yml`](docker-compose.yml) that wires the
whole self-hosted profile — app, Postgres, S3-compatible object storage with
bucket init, a one-shot migration runner, and a scheduler sidecar:

```bash
docker compose --profile build-only build executor-image   # once
docker compose up --build
```

That brings up an unsigned-tier instance, with no key material at all, on
`http://localhost:3000` — loopback-bound deliberately. Read [`docs/deploy.md`](docs/deploy.md) before going further:
it covers the driver decisions, the environment tier by tier, sign-in with your
own OAuth application, migrations, object storage, the scheduler, and a
**security note about the executor's socket mount** that anyone exposing this
stack to a network needs to have read.

## Integrating

External clients — CLIs, CI jobs, publish skills — talk to the same publish
endpoint the website's own UI uses. The contract, the OAuth 2.0 device flow for
bearer tokens, the request schema, and a worked example are in
[`docs/api/records-publish.md`](docs/api/records-publish.md); the read-only
proof sidecar that lets a third party verify a package without trusting this
host is in
[`docs/api/records-commitment.md`](docs/api/records-commitment.md).

The canonical route segments are `/api/records/*` and `/records/*` as of the
2026-08-19 vocabulary settlement; the prior-era `/api/evidence/*` and
`/evidence/*` segments are **permanent aliases**, so an integration written
against them keeps working with no change. Both API documents were renamed in
the same pass and their old filenames remain as permanent stubs.

## Documentation

| Document | What it covers |
| --- | --- |
| [`docs/deploy.md`](docs/deploy.md) | Self-hosted deployment end to end: bring-up, driver seams, environment reference, sign-in, migrations, storage, scheduler, managed-platform notes. |
| [`docs/instance-setup.md`](docs/instance-setup.md) | Instance identity and signing — keygen, trust registry, identity variables. The go-to-production step. Also the model-endpoint wiring checklist for an instance calling its own endpoint. |
| [`docs/key-rotation.md`](docs/key-rotation.md) | Signing-key rotation runbook, preventive and incident-response — host/tool-agnostic. |
| [`docs/reference-operator/key-rotation.md`](docs/reference-operator/key-rotation.md) | The same runbook's reference-deployment-specific mechanics (registry-edit PR flow, Vercel dashboard, 1Password). |
| [`docs/api/records-publish.md`](docs/api/records-publish.md) | The publish API contract and integrator entry point. |
| [`docs/api/records-commitment.md`](docs/api/records-commitment.md) | The public proof sidecar served for each published package. |
| [`docs/design-principles.md`](docs/design-principles.md) | UX and data-model principles for AI-output and provenance surfaces. |
| [`civic-ai-tools/docs/architecture/`](https://github.com/npstorey/civic-ai-tools/tree/main/docs/architecture) | Canonical architecture in the hub repo: ADRs, spec drafts, and the open-questions registry. |

## Related

- [civic-ai-tools](https://github.com/npstorey/civic-ai-tools) — the hub repo: architecture decisions, spec drafts, MCP server configs, and the local starter project
- [socrata-mcp-server](https://github.com/npstorey/socrata-mcp-server) — the MCP server for Socrata open data portals
- [typedstandards](https://github.com/npstorey/typedstandards) — the standard's home and [typedstandards.org](https://typedstandards.org). This app consumes four of its npm packages: `@typedstandards/verify-core` 0.19.x, `@typedstandards/produce-core` 0.11.x, `@typedstandards/civic-typed-harness` 0.18.x and `@typedstandards/civic-typed-router` 0.15.x (the ranges in `package.json`)
- [Model Context Protocol](https://modelcontextprotocol.io) — official MCP documentation

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

## Disclaimer

This is a personal project and is not affiliated with, endorsed by, or
representative of any employer.

## License

MIT — see [LICENSE](LICENSE).
