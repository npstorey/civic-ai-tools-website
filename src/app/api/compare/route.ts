import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { queryWithoutMcp } from '@/lib/openrouter';
import { runToolLoop } from '@/lib/model-loop/run-tool-loop';
import { compareLoopOptions, compareCompletionResult } from '@/lib/model-loop/compare-loop';
import { composeSystemPrompt, withPortalLockGuidance } from '@/lib/mcp/socrata-skill';
import { consentInForce, picksRefusalPayload } from '@/lib/sources/consent-gate';
import { pickedRunOf, picksFromBody } from '@/lib/sources/picks';
import { createInLoopRouting, directorySet, entersInLoop, sourceRoutingMode } from '@/lib/mcp/routing-mode';
import { inLoopListing } from '@/lib/mcp/source-selection';
import { consumeRateLimit, getMissingRateLimitSecretError, isRateLimited } from '@/lib/rate-limit';
import { getGenAiSystem, getMissingModelCredentialError, getModelClient, classifyModelError, ModelConfigurationError } from '@/lib/model-client';
import { packOfDispatchTarget, whereItWentFromCalls } from '@/lib/flows/where-it-went';
import { resolveModelIdentity, ModelNotOfferedError } from '@/lib/model-resolver';
import type { ModelIdentity } from '@/lib/model-catalog';
import { errorLogFacts, streamErrorPayload } from '@/lib/streaming';
import { dispatchTargetOf, getMissingMcpRoutingError, readMcpEnvFromProcess, routedSourceId } from '@/lib/mcp/registry';
import { inventoryUnavailableError } from '@/lib/mcp/inventory';
import { toolSourcesSelection } from '@/lib/mcp/tools';
import { resolveRunPortal } from '@/lib/site-config';
import { PORTAL_LOCK_NOT_CONFIGURED_MESSAGE } from '@/lib/portal-lock';
import { headers } from 'next/headers';
import { startUsageCount, type UsageOutcome } from '@/lib/usage/count';
import { citedValuesSettingOn } from '@/lib/cited-values/setting';
import { createCiteStep, withCitedValuesGuidance } from '@/lib/cited-values/step';

interface CompareRequest {
  query: string;
  model: string;
  portal?: string;
  /** "Only the ones I pick" (S3-B W1): the reader's picks; absent, an Auto question (`picksFromBody`). */
  picks?: unknown;
}

export async function POST(request: NextRequest) {
  // Set once the run starts (R6 W5): the `try` below also covers the body
  // parse and the refusals, which are not counted.
  let endUsage: ((outcome: UsageOutcome) => void) | null = null;
  try {
    const body: CompareRequest = await request.json();
    const { query, model: modelId, portal: rawPortal } = body;
    const requestPicks = picksFromBody(body);
    // The caller's portal, else this instance's configured default, else NONE
    // (#407) — the same resolution as the streaming route beside it. An empty
    // string on the wire means "no portal" (the form's "All portals" entry),
    // so it collapses to undefined rather than to one deployment's city.
    // Under SITE_PORTAL_LOCKED the configured portal is the ONLY one (#436).
    const portalResolution = resolveRunPortal(rawPortal);

    if (!query || !modelId) {
      return NextResponse.json(
        { error: 'Query and model are required' },
        { status: 400 }
      );
    }

    // The one-portal switch (#436) — same refusals, same place, as the
    // streaming route: before the rate limiter and the skill fetch. A foreign
    // portal is the caller's 400, naming both portals (D1); a lock with no
    // portal configured is the operator's 503, logged by variable name, with
    // the generic copy in the body.
    if (!portalResolution.ok) {
      const { refusal: portalRefusal } = portalResolution;
      if (portalRefusal.reason === 'foreign_portal') {
        return NextResponse.json({ error: portalRefusal.message }, { status: 400 });
      }
      console.error('[compare]', PORTAL_LOCK_NOT_CONFIGURED_MESSAGE);
      const { message, code } = streamErrorPayload('generic');
      return NextResponse.json({ error: message, code }, { status: 503 });
    }
    const { portal, lockedPortal } = portalResolution;

    // Fail fast when the instance has no model credential (#178) — same shared
    // guard as the streaming route, before rate limiting or any upstream call.
    const credentialError = getMissingModelCredentialError();
    if (credentialError) {
      console.error('[compare]', credentialError.message);
      return NextResponse.json(
        { error: credentialError.message, code: credentialError.code },
        { status: 503 }
      );
    }

    // The stored counter key is derived from RATE_LIMIT_SECRET (#516 P1), and
    // there is no default to derive it from. Refused here, beside the model
    // credential and for the same two reasons: the operator is told the
    // variable, and no reader's allowance is spent on a request that cannot be
    // counted.
    const rateLimitSecretError = getMissingRateLimitSecretError();
    if (rateLimitSecretError) {
      console.error('[compare]', rateLimitSecretError.message);
      return NextResponse.json(
        { error: rateLimitSecretError.message, code: rateLimitSecretError.code },
        { status: 503 }
      );
    }

    // Fail fast when no MCP endpoint is configured for the primary data
    // source (#258 C4) — same guard as the streaming route: SOCRATA_MCP_URL
    // has no coded fallback, so an unconfigured instance refuses rather than
    // routing the query through another deployment's infrastructure. An
    // inventory file that failed its check refuses the same way (S6 B1).
    const mcpRoutingError = getMissingMcpRoutingError() ?? inventoryUnavailableError();
    if (mcpRoutingError) {
      console.error('[compare]', mcpRoutingError.message);
      return NextResponse.json(
        { error: mcpRoutingError.message, code: mcpRoutingError.code },
        { status: 503 }
      );
    }

    // website#30 P3 split the wire string from the recorded identity; P6 F1
    // made the resolution STRICT and moved it here, above everything that
    // costs anything. An id this instance does not offer is refused before the
    // skill fetch, before rate limiting and before any model call — the same
    // refusal, shape and reader copy the notebook route already raises (400
    // for a caller's bad id, 503 for an operator's unreadable catalog).
    //
    // This route records no identity of its own, but it is one of a pair with
    // /api/compare-stream, which does; a caller-supplied id that this route
    // accepted and its twin signed would be the same defect with an extra
    // step. The UI reaches neither refusal — `QueryForm` offers only ids from
    // /api/models, and `/explore` reads the same list since #314; both were
    // checked rather than assumed, because /explore's hardcoded id was
    // precisely what tolerant resolution had been hiding.
    let model: ModelIdentity;
    try {
      model = resolveModelIdentity(modelId);
    } catch (error) {
      if (error instanceof ModelNotOfferedError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      if (error instanceof ModelConfigurationError) {
        console.error('[compare]', error.message);
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: 503 }
        );
      }
      throw error;
    }

    // Get session and identifier for rate limiting
    const session = await getServerSession(authOptions);
    const headersList = await headers();
    const forwardedFor = headersList.get('x-forwarded-for');
    const ip = forwardedFor?.split(',')[0] || 'unknown';
    const identifier = session?.user?.id || ip;
    const isAuthenticated = !!session?.user?.id;

    // The consent in force (R6 W2, #632 D3, D12; design §4.4): nothing is
    // sent anywhere before it, the model endpoint included. Read after the
    // configuration refusals above and the session (whose `dbId` chooses the
    // row over the cookie), and before the rate limiter reads or spends
    // anything. None in force, or the re-ask rule says re-ask: the typed
    // `consent_required`, 403, carrying the flows version to show.
    // This route writes no trace, so the selection is all it takes from the
    // consent: no flows statement attribute (G0 finding 3).
    // ENFORCED since W3 (`CONSENT_GATE_ENFORCED`, `src/lib/sources/consent-enforced.ts`):
    // a consent in force with no source On is refused here too, with the
    // typed `no_sources_on`, before the model or any source is called.
    const consent = await consentInForce(request, session);
    if (!consent.ok) {
      return NextResponse.json(consent.payload, { status: 403 });
    }
    // S3-B W1 (G0-2 = A; the ORCH's A6): the reader's picks narrow the run. This route holds no pause, so an Ask-first
    // pick is declined at its load, and a question with no surviving pick On is refused, 403, before the limiter.
    const picked = requestPicks.kind === 'picked' ? pickedRunOf(requestPicks.ids, readMcpEnvFromProcess(), consent, false) : null;
    if (picked && !picked.usable) {
      return NextResponse.json(picksRefusalPayload(consent.statement), { status: 403 });
    }

    // THIS APP's own per-day request budget — never the model endpoint's.
    // It answers HTTP 429 and classifies as `rate_limit`; an endpoint's 429 is
    // `model_rate_limited` and is handled in the catch below (website#30 G0 D6).
    // It counts a request before it checks it (`consumeRateLimit`).
    const rateLimitInfo = await consumeRateLimit(identifier, isAuthenticated);
    if (isRateLimited(rateLimitInfo)) {
      return NextResponse.json(
        {
          error: 'Rate limit exceeded',
          rateLimit: rateLimitInfo,
        },
        { status: 429 }
      );
    }

    // System prompt for the MCP-enabled query - uses skill module
    // Under the lock one section is appended (#436, D7); unlocked, unchanged.
    // The configuration is read once for the prompt and the tools, and the
    // selection is the reader's, configured ∩ On, from the consent store
    // (R6 W2, D3 = A). This route writes no trace, so it records nothing of
    // the composition but the prompt.
    const configured = readMcpEnvFromProcess();
    const selection = picked ? picked.selection : consent.selection;
    const recordReasons = picked ? picked.recordReasons : consent.recordReasons;
    // The mode (#644 W1, C2): in loop, the first request carries the
    // directory and `load_source` only. This route writes no trace and holds
    // no stream, so a load of an Ask-first source is declined with no hold.
    const routingMode = sourceRoutingMode();
    // CV2 (website #837): with `SITE_CITED_VALUES` on, read per request, the run carries the citing step; off, none, and
    // every byte is the base's. This route writes no trace, so the list reaches no record from here.
    const citeStep = citedValuesSettingOn() ? createCiteStep() : undefined;
    // A picked run lists the surviving picks, whole, under `reader-picked` (S3-B W1, B9).
    const directory = routingMode === 'in-loop'
      ? directorySet(configured, consent).filter((entry) => !picked || picked.survivors.includes(entry.sourceId))
      : [];
    const inLoop = entersInLoop(routingMode, directory)
      // An Auto run over more than 25 sources on a model with a selector lists what that model selects (S6 B2,
      // `./source-selection`); this route writes no trace, so the call has no span here.
      ? await createInLoopRouting({ portal, lockedPortal, configured, ...await inLoopListing({ picked: Boolean(picked), model, question: query, directory }), selection, citeStep })
      : undefined;
    // In loop, no source's guidance is composed for the first request; the
    // offered reasons the usage count reads are the session's, as composed (C4).
    const composition = inLoop
      ? { prompt: inLoop.firstSystemPrompt, sourcesOffered: inLoop.sourcesOffered }
      : await composeSystemPrompt({ portal, configured, selection });
    // CV2: the citing step's guidance follows every other section (in loop, the routing adds it).
    const systemPromptWithMcp = inLoop ? inLoop.firstSystemPrompt : withCitedValuesGuidance(withPortalLockGuidance(composition.prompt, lockedPortal, configured, selection), citeStep);

    // System prompt for the non-MCP query (to make it fair)
    const systemPromptWithoutMcp = `You are a helpful assistant.
When answering questions about civic data, government statistics, or local information,
do your best to provide helpful information based on your training data.
Be honest if you don't have access to current or real-time data.`;

    // Run both queries in parallel. The MCP side runs on the shared
    // tool-calling loop (#345 P4): this route carried its own copy — the
    // original one, with the pre-#334 exit condition, raw error text fed to
    // the model, no truncation and `{name, args}`-only records (#344, #349) —
    // until the loop became one implementation. Everything the loop is GIVEN,
    // this caller's own caps included, lives in `compareLoopOptions`; nothing
    // about how it runs is decided here.
    //
    // The run starts here. Its usage count is registered with `after()` now and
    // written once the response is built (`src/lib/usage/count.ts`). The calls
    // it counts as used are the ones the loop reported answered (`onEvent`,
    // the core's own report, beside the factory's options): a call that
    // answers after the no-MCP half has already failed is not among them,
    // because the row is written when the error response is built.
    const usageCalls: Array<{ name: string; failed?: boolean }> = [];
    const usage = startUsageCount();
    // F-T1 (S6 B3): a run dispatches only to the sources its tools offer. All-sources, the source and the pack of each
    // call are read over the sources of the tools the factory offers, as its transport is; in loop, over the routing's.
    // Set once the factory below has built the tools; no call is made before that.
    let dispatchSelection: readonly string[] | undefined = inLoop ? selection : [];
    endUsage = (outcome) => usage.end({
      surface: 'compare',
      session,
      model,
      outcome,
      sourcesOffered: composition.sourcesOffered,
      toolCalls: usageCalls,
      resolveSource: (name) => routedSourceId(name, configured, dispatchSelection),
    });
    const loopOptions = compareLoopOptions({
      client: getModelClient(),
      endpointModel: model.endpointModel,
      requestSettings: model.requestSettings,
      prompt: query,
      systemPrompt: systemPromptWithMcp,
      inLoop,
      ...(citeStep ? { citeStep } : {}),
      portal,
      lockedPortal,
      configured,
      selection,
    });
    if (!inLoop) dispatchSelection = toolSourcesSelection(loopOptions.tools);
    const [withoutMcpResult, withMcpResult] = await Promise.all([
      queryWithoutMcp(query, model, systemPromptWithoutMcp),
      runToolLoop({
        ...loopOptions,
        onEvent: (event) => {
          if (event.type === 'tool_complete') usageCalls.push(event.call);
        },
      }),
    ]);

    // Same four fields, same order, as before the migration. `tools_called[]`
    // entries now additionally carry `operationType`, `reason`,
    // `resultSummary`, `duration_ms` and — for a call that failed —
    // `failed`/`failureKind`, and `tokens_used` is the run's cumulative total
    // rather than its last call's. Both are documented in
    // `docs/project-plan.md`.
    //
    // R6 W4 (§6): `withMcp.flows`, where the question went. This route writes
    // no trace, so it is read from the run's calls, each call's source by the
    // resolver the run's calls are routed by, and the reasons the record would
    // state (`recordReasons`: the router's `not-selected` as the reader's own
    // state, except on a picked run, where an allowed source the reader did not
    // pick stays `not-selected`; S3-B W1, B8).
    const flows = whereItWentFromCalls({
      toolCalls: withMcpResult.toolCalls,
      resolveSource: inLoop ? inLoop.resolveToolSource : (name) => routedSourceId(name, configured, dispatchSelection),
      // F8 (CKAN-1 P3): a call's pack from the same dispatch decision the loop core made for it.
      resolvePack: (name) => packOfDispatchTarget(inLoop ? inLoop.dispatchTarget(name) : dispatchTargetOf(name, configured, dispatchSelection)),
      sourcesOffered: recordReasons(composition.sourcesOffered),
      statement: consent.statement,
      model: model.declared,
      service: getGenAiSystem(),
      // S4 W2b fix round 1: this route holds no pause, so an Ask-first load here was not asked about.
      noPause: true,
    });
    // CV3a (website #837; Q7): after `flows`, the values the site wrote into the answer, the citing step's list; absent
    // when nothing is cited, and with the setting off (no step), so the body is the base's.
    const cited = citeStep ? citeStep.citedValues() : [];
    const response = NextResponse.json({
      withoutMcp: withoutMcpResult,
      withMcp: { ...compareCompletionResult(withMcpResult), flows, ...(cited.length > 0 ? { cited_values: cited } : {}) },
    });
    endUsage('complete');
    return response;
  } catch (error) {
    const response = compareErrorResponse(error);
    // Only a run that started is counted; the refusals above returned before it.
    endUsage?.('error');
    return response;
  }
}

/** The response for a failure the `try` above caught. */
function compareErrorResponse(error: unknown): Response {
  console.error('Compare API error:', errorLogFacts(error));
  // Distinguish an upstream auth rejection (configured but refused key)
  // from other failures so the operator gets a typed, actionable response.
  const code = classifyModelError(error);
  if (code) {
    // website#30 P4: `model_rate_limited` joins the two credential codes here,
    // so an upstream rate limit is no longer reported as an unclassified 500.
    //
    // What the body says depends on whose message it is. A
    // `ModelConfigurationError` is THIS app's own typed, operator-actionable
    // text and names the variable to fix — it stays, verbatim. Anything else
    // classified here came from the endpoint, so the body carries the calm
    // reader-facing copy instead: the same #154 rule the streaming path
    // follows, applied to this JSON path, which is what keeps upstream status
    // codes and server names out of an API response.
    const message =
      error instanceof ModelConfigurationError
        ? error.message
        : streamErrorPayload(code).message;
    return NextResponse.json(
      { error: message, code },
      { status: code === 'model_not_configured' ? 503 : 502 }
    );
  }
  return NextResponse.json(
    { error: error instanceof Error ? error.message : 'Internal server error' },
    { status: 500 }
  );
}
