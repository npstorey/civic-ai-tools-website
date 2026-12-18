import { NextRequest, NextResponse } from 'next/server';
import { errorLogFacts } from '@/lib/streaming';
import { createModelClient, classifyModelError } from '@/lib/model-client';
import {
  CALLER_MODEL_KEY_REJECTED_MESSAGE,
  callerModelKeyFailure,
  resolveCallerModelKey,
} from '@/lib/caller-model-key';
import { modelIdentityForDeclared } from '@/lib/model-resolver';
import { runToolLoop } from '@/lib/model-loop/run-tool-loop';
import { recordRoutingConfiguration, replayLoopOptionsForPackage, replayOfferedSet } from '@/lib/model-loop/replay-loop';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/db';
import { evidenceRecords } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getPackage } from '@/lib/storage';
import { canReadRecord } from '@/lib/evidence/sealed-access';
import { getMissingMcpRoutingError } from '@/lib/mcp/registry';
import { inventoryUnavailableError } from '@/lib/mcp/inventory';
import { consentInForce } from '@/lib/sources/consent-gate';
import type { EvidencePackage } from '@/lib/evidence/packager';
import { citedValuesSettingOn } from '@/lib/cited-values/setting';
import { createCiteStep } from '@/lib/cited-values/step';

/**
 * POST /api/evidence/[slug]/replay
 *
 * Runs one full MCP-enabled analysis replay using a model API key the caller
 * supplies — the key for whatever chat-completions endpoint THIS instance is
 * configured to call, not any particular vendor's. Never stored.
 * Used by the consistency test flow — the client calls this N times and aggregates results.
 *
 * Body: { modelApiKey: string }
 *   `openRouterApiKey` is the prior-era name for that field and is accepted
 *   indefinitely (website#30 G0 D7) — see `src/lib/caller-model-key.ts`.
 * Returns: { toolCalls, output, tokenUsage, durationMs, offeredSet }
 *   `offeredSet` (#632 D8 = A) is unsigned: `{ from, sources, lacking }`, the
 *   sources this replay was offered, read off the record by the same function
 *   the loop options are narrowed with (`replayOfferedSet`).
 * Refuses 403 `{ error, code: 'consent_required', flowsVersion, reask }` when
 *   the replayer has no consent in force (R6 W2, C6).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const body = await request.json();
  const callerKey = resolveCallerModelKey(body);
  if (!callerKey.ok) {
    return NextResponse.json({ error: callerKey.error }, { status: 400 });
  }

  // A replay runs live MCP tool calls, so it needs a configured MCP endpoint
  // exactly like the query routes (#258 C4): SOCRATA_MCP_URL has no coded
  // fallback, and an unconfigured instance refuses rather than replaying
  // through another deployment's infrastructure. An inventory file that failed
  // its check refuses the same way (S6 B1).
  const mcpRoutingError = getMissingMcpRoutingError() ?? inventoryUnavailableError();
  if (mcpRoutingError) {
    console.error('[replay]', mcpRoutingError.message);
    return NextResponse.json(
      { error: mcpRoutingError.message, code: mcpRoutingError.code },
      { status: 503 },
    );
  }

  // The replayer's own consent (R6 W2, #632 C6; design §1.6): a replay
  // dispatches live tool calls and sends the record's question to the model
  // endpoint, so it is gated as the query routes are, on the replayer's row
  // or cookie (D12). None in force: the typed `consent_required`, 403. In
  // force, the replayer's selection narrows the record's offered set and the
  // loop alike (W1's `replayerSelection`).
  // ENFORCED since W3 (`CONSENT_GATE_ENFORCED`, `src/lib/sources/consent-enforced.ts`):
  // a consent in force with no source On is refused here too, with the
  // typed `no_sources_on`, before the model or any source is called.
  const consent = await consentInForce(request, session);
  if (!consent.ok) {
    return NextResponse.json(consent.payload, { status: 403 });
  }

  // Fetch evidence record
  const records = await db
    .select()
    .from(evidenceRecords)
    .where(eq(evidenceRecords.slug, slug))
    .limit(1);
  if (records.length === 0) {
    return NextResponse.json({ error: 'Analysis not found' }, { status: 404 });
  }
  const record = records[0];

  // Sealed records are creator-only on this content-bearing surface
  // (civic-ai-tools#71).
  if (!(await canReadRecord(request, record))) {
    return NextResponse.json({ error: 'Analysis not found' }, { status: 404 });
  }

  // Fetch evidence package
  if (!record.basePackageStorageKey) {
    return NextResponse.json({ error: 'No analysis package available' }, { status: 400 });
  }
  const pkg = (await getPackage(record.basePackageStorageKey)) as EvidencePackage | null;
  if (!pkg) {
    return NextResponse.json({ error: 'Analysis package not found in storage' }, { status: 404 });
  }

  // Require full prompt text for replay
  if (!pkg.prompt.text) {
    return NextResponse.json(
      { error: 'Cannot replay: prompt text not available (hash-only visibility)' },
      { status: 400 },
    );
  }

  const prompt = pkg.prompt.text;
  // website#30 P3, the split read in reverse. `pkg.cost.model` is a DECLARED
  // identity — under a catalog where the two strings differ it is not a string
  // any endpoint answers to, so replaying it verbatim would fail the request.
  // Mapped back to the wire string this instance reaches that model with, and
  // that entry's request settings (#548); carried through unchanged, with no
  // settings, when no entry declares it, which is what a record naming a model
  // this instance no longer offers has always done.
  const model = modelIdentityForDeclared(pkg.cost.model);

  // Create a model client with the user's API key
  const openrouter = createModelClient({ apiKey: callerKey.apiKey });

  try {
    // The shared tool-calling loop (#345). Replay carried its own copy until
    // P3: the same loop, with its own exit condition, its own truncation and
    // its own error-to-model path — and each of those was a filed defect
    // (#338, #347, #331) that had already been fixed on the other copy.
    // Everything the loop is GIVEN lives in `replay-loop.ts`; nothing about
    // how it runs is decided here.
    //
    // Nor, since #432, is anything about WHAT it runs against.
    // `replayLoopOptionsForPackage` reads the record's package and returns the
    // options: the portal the replayed calls address — `replayPortalForPackage`
    // off the record, or none — and the system prompt composed for it. This
    // handler supplies only the three things a route knows and the package does
    // not (the client built from the caller's key, the endpoint model with its
    // settings, the prompt text) and passes the result on untouched. There is
    // deliberately no portal parameter to pass: the derivation used to be
    // called from here and its result coalesced against a literal, which is
    // how a replay came to run against a domain its record never mentioned,
    // inside the arguments a signed consistency attestation is computed over.
    // Naming a portal in this file's CODE — as opposed to this comment — fails
    // `replay-loop.test.ts`'s delegation guard.
    const result = await runToolLoop(await replayLoopOptionsForPackage({
      pkg,
      client: openrouter,
      endpointModel: model.endpointModel,
      requestSettings: model.requestSettings,
      prompt,
      replayerSelection: consent.selection,
      // CV2 (website #837): with `SITE_CITED_VALUES` on where the replay runs, read per request, the replay offers the
      // citing step and its output is written; off, none, and every byte is the base's.
      ...(citedValuesSettingOn() ? { citeStep: createCiteStep() } : {}),
    }));

    // The consistency-test payload, unchanged in shape. `toolCalls` entries
    // now additionally carry `operationType`, `reason`, `resultSummary`,
    // `duration_ms` and — for a call that failed — `failed`/`failureKind`
    // (#338). The arguments the client keys a run on are byte-identical to
    // what it read before; what decides them is stated in `replay-loop.ts`.
    //
    // `offeredSet` (#632 D8 = A) is the one addition, and it is unsigned: the
    // client shows `lacking` beside the runs and builds no signed run from it.
    // It is the same decision the options above were narrowed by, read off the
    // same package by the same pure function; a replay makes no record.
    return NextResponse.json({
      toolCalls: result.toolCalls,
      output: result.content,
      tokenUsage: result.usage,
      durationMs: result.durationMs,
      offeredSet: replayOfferedSet(pkg, undefined, consent.selection),
      // The routing configuration the record states (S3-B W2, B6): unsigned
      // and shown, never applied; the replay lists its whole set and offers
      // no search. Absent for a record that states none.
      ...(recordRoutingConfiguration(pkg) ? { routingConfiguration: recordRoutingConfiguration(pkg) } : {}),
    });
  } catch (error) {
    console.error('[replay] Error:', errorLogFacts(error));
    // Structural first (website#30 P4): an SDK `APIError` carries a status, so
    // an upstream refusal is classified by shape rather than guessed from
    // wording — which also separates the model service's 429 from this app's
    // own per-day limiter, and returns copy scoped to the CALLER's key rather
    // than to a server environment variable that is not at fault here. The
    // text probe below is kept as a fallback for error shapes that carry only a
    // message; it is deliberately narrower than the classifier, not a
    // replacement for it.
    const typed = callerModelKeyFailure(classifyModelError(error));
    if (typed) {
      return NextResponse.json({ error: typed.error, code: typed.code }, { status: typed.status });
    }
    const message = error instanceof Error ? error.message : 'Replay failed';
    if (message.includes('401') || message.includes('Unauthorized') || message.includes('invalid')) {
      return NextResponse.json(
        { error: CALLER_MODEL_KEY_REJECTED_MESSAGE, code: 'model_auth_rejected' },
        { status: 401 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
