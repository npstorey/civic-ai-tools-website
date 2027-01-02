// Unit tests for the vercel-sandbox driver's pure auth-params helper
// (S3b P4 fix-on-top).
//
// Why this exists: the driver reads the
// VERCEL_TOKEN/VERCEL_TEAM_ID/VERCEL_PROJECT_ID triple and passes it as
// explicit Sandbox.create({ token, teamId, projectId }) parameters, and the
// SDK's resolver THROWS on a partial triple of parameters (returning to the
// OIDC path only when all three are absent). So the resolution rule is
// all-three-or-none, and that rule is what these tests pin.
//
// No network, no SDK calls: the helper is pure and takes its env as an
// argument. Fixture values below are obviously-fake placeholders — no
// real-looking credentials.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Sandbox } from '@vercel/sandbox';
import { createVercelSandboxDriver, resolveSandboxAuthParams } from './vercel-sandbox.ts';

// Guard-safe fixture values: obviously fake, structurally unlike real
// credentials, and never logged by the code under test.
const FIXTURE_ENV = {
  VERCEL_TOKEN: 'fixture-token-value-not-real',
  VERCEL_TEAM_ID: 'fixture-team-id',
  VERCEL_PROJECT_ID: 'fixture-project-id',
};

test('all three present → params returned verbatim (passed to Sandbox.create)', () => {
  const params = resolveSandboxAuthParams(FIXTURE_ENV);
  assert.deepEqual(params, {
    token: 'fixture-token-value-not-real',
    teamId: 'fixture-team-id',
    projectId: 'fixture-project-id',
  });
});

test('none present → null, so the on-platform OIDC path is untouched', () => {
  // This is the demo/production case: no auth keys are passed to the SDK.
  assert.equal(resolveSandboxAuthParams({}), null);
});

test('any one missing → null (never a partial triple, which the SDK rejects)', () => {
  for (const omitted of ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID']) {
    const env: Record<string, string | undefined> = { ...FIXTURE_ENV };
    delete env[omitted];
    assert.equal(
      resolveSandboxAuthParams(env),
      null,
      `omitting ${omitted} must yield null, not a partial triple`,
    );
  }
});

test('empty and whitespace-only values count as absent', () => {
  assert.equal(resolveSandboxAuthParams({ ...FIXTURE_ENV, VERCEL_TOKEN: '' }), null);
  assert.equal(resolveSandboxAuthParams({ ...FIXTURE_ENV, VERCEL_TEAM_ID: '   ' }), null);
});

test('surrounding whitespace is trimmed off the resolved values', () => {
  const params = resolveSandboxAuthParams({
    VERCEL_TOKEN: '  fixture-token-value-not-real  ',
    VERCEL_TEAM_ID: '\tfixture-team-id\n',
    VERCEL_PROJECT_ID: ' fixture-project-id ',
  });
  assert.deepEqual(params, {
    token: 'fixture-token-value-not-real',
    teamId: 'fixture-team-id',
    projectId: 'fixture-project-id',
  });
});

test('the returned object has exactly the SDK credential keys (no extras, no undefineds)', () => {
  const params = resolveSandboxAuthParams(FIXTURE_ENV);
  assert.notEqual(params, null);
  assert.deepEqual(Object.keys(params!).sort(), ['projectId', 'teamId', 'token']);
  for (const value of Object.values(params!)) {
    assert.equal(typeof value, 'string');
  }
});

// --- the creation parameters the driver hands the SDK (#491, sprint #617 P1) --
//
// Driven through the real driver with `Sandbox.create` replaced by a recorder
// that answers with a stand-in sandbox, so no request is made. Every executor
// creation is one-use: from 3.x `@vercel/sandbox` makes a sandbox persistent unless
// told otherwise, and a persistent sandbox is snapshotted when it stops — a
// visitor's notebook files would be kept, and the snapshot storage would grow
// with every run. The four shapes are every branch `createSandbox` takes:
// snapshot or no snapshot, auth triple or none.

// The stand-in answers with the name it was asked for, as the API does, and
// keeps a 1.x-style `sandboxId` beside it so reading the wrong field shows.
const STAND_IN = { sandboxId: 'sbx_fixture_prior_id' };
const AUTH_KEYS = ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'] as const;

async function recordCreate(
  snapshotId: string | undefined,
  withAuth: boolean,
): Promise<{ params: Record<string, unknown>; sessionId: string }> {
  const recorded: Record<string, unknown>[] = [];
  const realCreate = Sandbox.create;
  const saved = Object.fromEntries(AUTH_KEYS.map((k) => [k, process.env[k]]));
  for (const k of AUTH_KEYS) delete process.env[k];
  if (withAuth) Object.assign(process.env, FIXTURE_ENV);
  Sandbox.create = (async (params: Record<string, unknown>) => {
    recorded.push(params);
    return { ...STAND_IN, name: params.name };
  }) as unknown as typeof Sandbox.create;
  try {
    const session = await createVercelSandboxDriver().createSession({
      timeoutMs: 60_000,
      env: {},
      ...(snapshotId ? { snapshotId } : {}),
    });
    assert.equal(recorded.length, 1, 'one session makes exactly one Sandbox.create call');
    return { params: recorded[0]!, sessionId: session.id };
  } finally {
    Sandbox.create = realCreate;
    for (const k of AUTH_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

for (const snapshotId of ['snap_fixture', undefined]) {
  for (const withAuth of [false, true]) {
    const shape = `${snapshotId ? 'from a snapshot' : 'with no snapshot'}, ${withAuth ? 'with' : 'without'} the auth triple`;
    test(`every executor sandbox is created one-use (persistent: false) — ${shape}`, async () => {
      const { params } = await recordCreate(snapshotId, withAuth);
      // The branch really was the one named: the control that makes this a
      // drive of four shapes rather than one shape four times.
      assert.equal('source' in params, Boolean(snapshotId));
      assert.equal('token' in params, withAuth);
      assert.equal(
        params.persistent,
        false,
        `Sandbox.create received persistent=${String(params.persistent)}; the SDK keeps a sandbox's ` +
          'filesystem across sessions unless persistent is false',
      );
    });
  }
}

// 5.0.0 removed `runtime`, and the library drops a key it does not know: a
// create that still passed one would boot the platform's default image, another
// system with another Python, and say nothing (#907).
test('a fresh executor sandbox names its image, and no creation passes a runtime', async () => {
  for (const withAuth of [false, true]) {
    const fresh = await recordCreate(undefined, withAuth);
    assert.equal(fresh.params.image, 'vercel/sandbox/python:al-3.13.1');
    assert.equal('runtime' in fresh.params, false, 'Sandbox.create received a runtime, which 5.x ignores');
    const fromSnapshot = await recordCreate('snap_fixture', withAuth);
    assert.equal('image' in fromSnapshot.params, false, 'a snapshot carries its own system; the create named an image too');
    assert.equal('runtime' in fromSnapshot.params, false);
  }
});

// The snapshot script runs when it is loaded, so it is run as a process of its
// own, with the library replaced by a recorder: nothing is created, no request
// is made, and the script's own create call is what is read.
test('the snapshot script builds from the image a fresh executor sandbox boots', async () => {
  const recorder = `export const Sandbox = { create: async (params) => {
    console.log('CREATED ' + JSON.stringify(params));
    const done = { exitCode: 0, stdout: async () => '{}', stderr: async () => '' };
    return { name: params.name, runCommand: async () => done, stop: async () => {}, snapshot: async () => ({ snapshotId: 'snap_fixture' }) };
  } };`;
  const hooks = `import { registerHooks } from 'node:module';
    registerHooks({ resolve: (specifier, context, next) => specifier === '@vercel/sandbox'
      ? { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(recorder)}`)}, format: 'module', shortCircuit: true }
      : next(specifier, context) });`;
  const run = spawnSync(
    process.execPath,
    [
      '--experimental-strip-types',
      '--import',
      `data:text/javascript,${encodeURIComponent(hooks)}`,
      fileURLToPath(new URL('../../../scripts/build-sandbox-snapshot.ts', import.meta.url)),
    ],
    { encoding: 'utf8', timeout: 60_000 },
  );
  assert.equal(run.status, 0, run.stderr);
  const created = run.stdout.split('\n').filter((line) => line.startsWith('CREATED '));
  assert.equal(created.length, 1, `the script made ${created.length} create calls`);
  const params = JSON.parse(created[0]!.slice('CREATED '.length)) as Record<string, unknown>;
  const fresh = await recordCreate(undefined, false);
  assert.equal(params.image, fresh.params.image, 'the snapshot and a fresh sandbox would hold different systems');
  assert.equal('runtime' in params, false, 'Sandbox.create received a runtime, which 5.x ignores');
  assert.equal(params.persistent, false);
});

test("the session id is the sandbox's name, the SDK's instance identifier from 3.x", async () => {
  const { params, sessionId } = await recordCreate('snap_fixture', false);
  assert.equal(
    sessionId,
    params.name,
    `the session id is ${sessionId}; the SDK has had no sandboxId since 3.x, so the id a record carries is the name`,
  );
});

// --- the name the executor gives every sandbox (#617 P1, the seat's ruling) ---
//
// The SDK names a sandbox itself when no name is given (random English words, on
// 3.5.1), and the name is what a signed record carries in `sandboxId`. The executor names each
// sandbox itself: a fixed prefix, then 128 random bits as 32 lowercase hex
// digits. The API allows `^[a-zA-Z0-9_-]+$`, at most 128 characters, and keeps
// a stopped sandbox's name taken until it is deleted (measured 2026-10-16), so
// a repeat would be a refused create, never a reused sandbox. The prefix keeps
// executor sandboxes apart from any other sandbox in the project.
const EXECUTOR_NAME_SHAPE = /^nbexec-[0-9a-f]{32}$/;

for (const snapshotId of ['snap_fixture', undefined]) {
  for (const withAuth of [false, true]) {
    const shape = `${snapshotId ? 'from a snapshot' : 'with no snapshot'}, ${withAuth ? 'with' : 'without'} the auth triple`;
    test(`every executor sandbox is created under an executor name, prefix plus 128 random bits — ${shape}`, async () => {
      const first = await recordCreate(snapshotId, withAuth);
      const second = await recordCreate(snapshotId, withAuth);
      assert.equal('source' in first.params, Boolean(snapshotId));
      assert.equal('token' in first.params, withAuth);
      for (const { params } of [first, second]) {
        assert.match(
          String(params.name),
          EXECUTOR_NAME_SHAPE,
          `Sandbox.create received name=${String(params.name)}; without one, the SDK generates a ` +
            'name of its own, and that name is stamped into the signed record',
        );
      }
      assert.notEqual(first.params.name, second.params.name, 'two creations received the same name');
    });
  }
}
