import type { NextConfig } from "next";
// Explicit .ts extensions: this module is also loaded by the plain-Node test
// runner (`src/lib/security-headers.test.ts`), which does not resolve
// extensionless imports.
import { MAX_BLOB_SIZE_BYTES } from "./src/lib/body-size-cap.ts";
import { securityHeaderRoutes } from "./src/lib/security-headers.ts";

/**
 * Standalone output is opt-in via `BUILD_STANDALONE=1` (see `npm run
 * build:standalone`). Unset — every existing build path, including the
 * hosted one — is byte-for-byte the build this repo has always produced;
 * set, `next build` additionally emits `.next/standalone/server.js` with a
 * traced `node_modules`, which is what the container image runs.
 *
 * Standalone tracing is also where runtime-read non-JS assets can silently
 * go missing (see `outputFileTracingIncludes` below), so a standalone build
 * is only trustworthy together with `npm run check:standalone`.
 */
const standalone = process.env.BUILD_STANDALONE === '1';

const nextConfig: NextConfig = {
  ...(standalone ? { output: 'standalone' as const } : {}),
  // `next dev` writes a block of agent rules on every start unless this is
  // `false`: through 16.3 into the root CLAUDE.md, which is this repository's
  // own, tracked and reviewed; from 16.4 into a root AGENTS.md it creates.
  // Either is an uncommitted change on every dev run.
  agentRules: false,
  // Next 16.4 defaults `experimental.agentUpgrade` to 'security': once an
  // advisory exists against the installed Next, the first upgrade reminder
  // stops a `next build` or `next dev` that a coding agent runs, with
  // instructions to report the upgrade (Next's own agentUpgrade doc). Builds
  // here run in agent worktrees mid-phase, so `false` turns the reminder off
  // and an advisory never stops a phase with no code change. Advisories are
  // watched instead: this repository's Dependabot alerts and security updates
  // (on since 2026-10-27, beside the weekly version updates in
  // `.github/dependabot.yml`) and the dependency census. An upgrade is then a
  // change of its own, not a stop in the middle of another.
  //
  // `proxyClientMaxBodySize`: Next copies the body of every request the proxy
  // sees, keeps the first 10 MB unless told otherwise, and drops the rest with
  // a console warning; the route reads a short body. The proxy sees the API
  // (`src/proxy.ts`), so the limit is what the app accepts for one upload.
  experimental: {
    agentUpgrade: false,
    proxyClientMaxBodySize: MAX_BLOB_SIZE_BYTES,
  },
  // The site enforces its Content-Security-Policy, and sends a
  // Referrer-Policy, on every path (`src/lib/security-headers.ts`). The
  // analytics part is read here, at build, as the analytics tag is.
  async headers() {
    return securityHeaderRoutes({
      NEXT_PUBLIC_ANALYTICS_SERVICE: process.env.NEXT_PUBLIC_ANALYTICS_SERVICE,
      NEXT_PUBLIC_ANALYTICS_ID: process.env.NEXT_PUBLIC_ANALYTICS_ID,
    });
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'avatars.githubusercontent.com',
        pathname: '/**',
      },
    ],
  },
  // ADR-0005 §3: Python helper sources live at
  // src/lib/notebook-author/helpers/*.py and are read at runtime by the
  // notebook-author module to embed inline in cell-3 of executed notebooks.
  // Next.js automatic file tracing does not always pick up non-JS files, so
  // we tell it explicitly to bundle them with the executed-notebook route.
  //
  // KEY FORMAT — this is easy to get wrong and fails silently. Next matches
  // each key with `picomatch(key, { contains: true })` against the NORMALIZED
  // ROUTE (`normalizeAppPath('app/api/query-notebook/route')` →
  // '/app/api/query-notebook'), not against a source path. A key written as a
  // file path ('src/app/api/query-notebook/route') therefore matches nothing,
  // the include is dropped, and the build still succeeds — which is exactly
  // the trapdoor `scripts/check-standalone-assets.mjs` exists to catch.
  outputFileTracingIncludes: {
    '/api/query-notebook': [
      './src/lib/notebook-author/helpers/*.py',
    ],
  },

  // Standalone tracing errs toward copying the project directory, so the
  // runtime image ends up carrying the REPOSITORY rather than the
  // application (#179). These excludes trim it back to what serves traffic.
  //
  // Scoped to standalone on purpose: excludes rewrite the per-route
  // .nft.json traces, which the hosted (Vercel) builder also consumes to
  // assemble its functions. Leaving them off unless BUILD_STANDALONE=1 keeps
  // the promise made at the top of this file — with the flag unset, the
  // hosted build is the build this repo has always produced.
  //
  // Excludes are applied AFTER includes are merged, so nothing here may
  // match the helper .py files above. Every pattern below is extension- or
  // directory-scoped away from them.
  ...(standalone
    ? {
        outputFileTracingExcludes: {
          // '**' matches every route: these are not per-route concerns.
          '**': [
            // Documentation and process material.
            'docs/**',
            'sprints/**',
            '*.md',
            // Build/dev tooling. The server runs none of it; keeping it out
            // is also what stops a built image from being a place to run
            // repository scripts.
            'scripts/**',
            'drizzle/**',
            'drizzle.config.ts',
            'eslint.config.mjs',
            'postcss.config.mjs',
            'tsconfig.json',
            'package-lock.json',
            '*.tsbuildinfo',
            // Container / CI definitions describe how to build and deploy
            // the image; the image itself has no use for them.
            'Dockerfile',
            'docker-compose.yml',
            'docker/**',
            '.github/**',
            // Untracked local scratch (gitignored). Nothing guarantees a
            // build host is clean, and an operator's scratch directory must
            // never become part of a published image.
            'temp/**',
            // TypeScript/React/CSS sources are compiled into
            // .next/server chunks; nothing loads them from disk at runtime.
            // (Tracing lists them because driver seams use dynamic imports
            // written with explicit .ts specifiers — e.g.
            // `await import('./s3.ts')` in src/lib/storage/index.ts — but
            // the compiled chunk is what actually runs.)
            'src/**/*.ts',
            'src/**/*.tsx',
            'src/**/*.css',
            // Font sources are emitted into .next/static at build time and
            // served from there.
            'src/fonts/**',
            // Talk decks are read only by generateStaticParams at build
            // time; the route is force-static with dynamicParams = false, so
            // the standalone server never touches _decks/.
            'src/app/**/_decks/**',
          ],
        },
      }
    : {}),
};

export default nextConfig;
