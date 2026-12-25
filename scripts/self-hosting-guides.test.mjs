// The instrument behind .github/workflows/self-hosting-guides.yml (#892), held
// to what it promises: it runs the guides' blocks, all of them, and it fails
// when it cannot.
//
// BLIND SPOTS. Nothing here starts a container, a database or the app: those
// jobs run in the workflow only, and a green run of this file is no evidence
// that a guide works. The workflow is read as text, not as YAML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ENV_SPEC } from './preflight-env.mjs';
import {
  CONNECTOR_STARTING,
  GUIDES,
  JOB_BLOCKS,
  QUERY_VARIABLES,
  REPO_ROOT,
  STAND_IN_ANSWER,
  askFirstQueries,
  cloneFromCheckout,
  createReport,
  directoryAfter,
  extractBlock,
  fillPlaceholders,
  markersIn,
  migratedTables,
  migrationsUpTo,
  readGuides,
  settingsFrom,
  splitCommands,
  startStandInEndpoint,
  visibleText,
} from './self-hosting-guides.mjs';

const guide = (text, file = 'guide.md') => [{ file, text }];
const marked = (name, body, language = 'bash') =>
  `<!-- guide-check: ${name} -->\n\`\`\`${language}\n${body}\n\`\`\`\n`;

// --- extraction --------------------------------------------------------------

test('a marked block is taken as the guide writes it', () => {
  const text = `Prose.\n\n${marked('one', '# a comment\necho one')}\n${marked('two', 'echo two')}`;
  assert.equal(extractBlock(guide(text), 'one'), '# a comment\necho one');
  assert.equal(extractBlock(guide(text), 'two'), 'echo two');
});

test('a block inside a list loses the list indentation and nothing else', () => {
  const text = '- Step:\n\n  <!-- guide-check: listed -->\n  ```bash\n  run \\\n    --flag\n  ```\n';
  assert.equal(extractBlock(guide(text), 'listed'), 'run \\\n  --flag');
});

test('a missing marker fails', () => {
  assert.throws(() => extractBlock(guide(marked('one', 'echo one')), 'two'), /no guide holds the marker "guide-check: two"/);
});

test('a marker that appears twice fails, in one guide or in two', () => {
  const block = marked('one', 'echo one');
  assert.throws(() => extractBlock(guide(block + block), 'one'), /appears 2 times: guide\.md:1, guide\.md:5/);
  assert.throws(() => extractBlock([...guide(block, 'a.md'), ...guide(block, 'b.md')], 'one'), /appears 2 times: a\.md:1, b\.md:1/);
});

test('an empty block fails, and so does one that holds comments only', () => {
  assert.throws(() => extractBlock(guide(marked('one', '')), 'one'), /the block is empty/);
  assert.throws(() => extractBlock(guide(marked('one', '# only a comment\n')), 'one'), /the block is empty/);
  assert.throws(() => extractBlock(guide(marked('one', '  ', 'json')), 'one'), /the block is empty/);
});

test('a marker with no fence under it, or an unclosed fence, fails', () => {
  assert.throws(() => extractBlock(guide('<!-- guide-check: one -->\n\n```bash\necho one\n```\n'), 'one'), /not a code fence/);
  assert.throws(() => extractBlock(guide('<!-- guide-check: one -->\n```bash\necho one\n'), 'one'), /never closed/);
});

test('the guides hold exactly the markers the jobs run, each once', () => {
  const inGuides = readGuides().flatMap(({ text }) => markersIn(text)).sort();
  const inJobs = [...new Set(Object.values(JOB_BLOCKS).flat())].sort();
  assert.deepEqual(inGuides, inJobs, 'a marker no job runs is a block nobody checks; a name no guide holds fails its job');
  for (const name of inJobs) assert.ok(extractBlock(readGuides(), name).trim() !== '');
});

test('a block that stores a consent shows the statement first, and asks last with the consent it stored', () => {
  const names = [...new Set(Object.values(JOB_BLOCKS).flat())];
  const consenting = names.filter((name) => extractBlock(readGuides(), name).includes('/api/sources/consent')).sort();
  assert.deepEqual(consenting, ['agree-and-ask', 'first-query']);
  for (const name of consenting) {
    const commands = splitCommands(extractBlock(readGuides(), name));
    const at = (part) => commands.findIndex((command) => command.includes(part));
    const [shown, stored, asked] = [at('/api/flows'), at('/api/sources/consent'), at('/api/compare')];
    assert.ok(shown >= 0 && shown < stored && stored < asked, `${name}: ${[shown, stored, asked]}`);
    assert.match(commands[stored], /-c consent\.cookies/, name);
    assert.match(commands[asked], /-b consent\.cookies/, name);
  }
  assert.match(extractBlock(readGuides(), 'first-query-stream'), /-b consent\.cookies/);
});

test('the address the guide gives the app for its own connector is the one its check reads', () => {
  const settings = settingsFrom(extractBlock(readGuides(), 'connector-settings'), { SITE_DEFAULT_PORTAL: 'data.example.org' });
  const connector = new URL(settings.SOCRATA_MCP_URL);
  assert.equal(connector.pathname, '/mcp');
  assert.ok(extractBlock(readGuides(), 'connector-reach').includes(`${connector.origin}/healthz`));
  assert.match(extractBlock(readGuides(), 'connector'), new RegExp(`--name ${connector.hostname}\\b`));
});

test('the network the guide starts the connector on is the one its clone\'s compose stack makes', () => {
  const project = directoryAfter(extractBlock(readGuides(), 'bring-up'), '/').slice(1);
  assert.match(extractBlock(readGuides(), 'connector'), new RegExp(`--network ${project}_default\\b`));
});

test('the guide tells the reader what the connector\'s check prints while the connector is starting', () => {
  const deploy = readGuides().find(({ file }) => file === 'docs/deploy.md').text;
  const lines = deploy.split('\n');
  const marker = lines.findIndex((line) => markersIn(line)[0] === 'connector-reach');
  const before = lines.slice(marker - 12, marker).join(' ');
  assert.match(before, /takes a few seconds/);
  assert.ok(before.includes(`\`${CONNECTOR_STARTING}\``), before);
});

test('the compose guide\'s own questions run against the compose stack', () => {
  assert.ok(JOB_BLOCKS['bring-up'].includes('agree-and-ask'));
});

test('the storage rehearsal\'s recipe names the images the compose file pins', () => {
  const pins = (file) => [...new Set(readFileSync(join(REPO_ROOT, file), 'utf8').match(/pgsty\/\S+:RELEASE\S+@sha256:[0-9a-f]{64}/g) ?? [])].sort();
  const compose = pins('docker-compose.yml');
  assert.equal(compose.length, 2);
  assert.deepEqual(pins('scripts/rehearse-storage-s3.mjs'), compose);
  assert.doesNotMatch(readFileSync(join(REPO_ROOT, 'scripts/rehearse-storage-s3.mjs'), 'utf8'), /\bminio\/(minio|mc)\b/);
});

// --- placeholders and settings ------------------------------------------------

test('a placeholder is filled, and one with no value fails', () => {
  assert.equal(fillPlaceholders('ask "<an id>"', { 'an id': 'analysis' }), 'ask "analysis"');
  assert.throws(() => fillPlaceholders('ask "<another>"', { 'an id': 'analysis' }), /<another> has no value/);
});

test('settings come from the guide, placeholders from the run', () => {
  const block = '# comment\nA=<your a>\n\nB=http://localhost:3000';
  assert.deepEqual(settingsFrom(block, { A: 'x' }), { A: 'x', B: 'http://localhost:3000' });
  assert.throws(() => settingsFrom(block, {}), /setting A is a placeholder with no value/);
  assert.throws(() => settingsFrom('not a setting', {}), /not a NAME=value line/);
});

// The compose file writes these values into an address as they stand. Measured on
// pg-connection-string 2.14.1: a password with a "/" throws or gives another
// host, and about half of the values `openssl rand -base64 32` makes hold one.
// The bring-up job always fills this placeholder with hex, so it cannot see this.
test('a value the compose file writes into an address is generated as hex in the guide\'s first environment file', () => {
  const compose = readFileSync(join(REPO_ROOT, 'docker-compose.yml'), 'utf8').replace(/^\s*#.*$/gm, '');
  const inAddresses = new Set([...compose.matchAll(/\w+:\/\/\S*\$\{\S*/g)].flatMap(([address]) => [...address.matchAll(/\$\{(\w+)/g)].map(([, name]) => name)));
  assert.ok(inAddresses.has('POSTGRES_PASSWORD'), [...inAddresses].join(', '));
  const generated = extractBlock(readGuides(), 'first-environment-file').split('\n')
    .map((line) => /^(\w+)=(<generated.*>)$/.exec(line))
    .filter((line) => line && inAddresses.has(line[1]))
    .map(([, name, placeholder]) => [name, placeholder]);
  assert.deepEqual(generated, [['POSTGRES_PASSWORD', '<generated: openssl rand -hex 32>']]);
});

test('the variables the first-query job supplies are the preflight\'s own names', () => {
  for (const name of QUERY_VARIABLES) assert.equal(ENV_SPEC.find((row) => row.name === name)?.tier, 'required', name);
});

// --- splitting into commands ----------------------------------------------------

test('a block splits where a reader would paste it', () => {
  const block = [
    '# first', 'echo one', '',
    'curl -s http://127.0.0.1 \\', "  -H 'A: b' \\", "  -d '{", "  \"a\": 1 }'",
    'x=$(echo "two")',
  ].join('\n');
  assert.deepEqual(splitCommands(block), [
    'echo one',
    "curl -s http://127.0.0.1 \\\n  -H 'A: b' \\\n  -d '{\n  \"a\": 1 }'",
    'x=$(echo "two")',
  ]);
});

test('a block bash cannot parse, or one with a here-document, fails', () => {
  assert.throws(() => splitCommands("echo 'never closed"), /cannot parse/);
  assert.throws(() => splitCommands('cat <<EOF\nx\nEOF'), /here-document/);
});

// --- the clone ------------------------------------------------------------------

test('the guide\'s clone command is answered from this checkout, at its commit', () => {
  const work = mkdtempSync(join(tmpdir(), 'guides-clone-'));
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const source = join(work, 'source');
  execFileSync('git', ['init', '--quiet', '--initial-branch=work', source]);
  writeFileSync(join(source, 'a.txt'), 'a');
  git(source, 'add', 'a.txt');
  git(source, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'one');
  // As actions/checkout leaves a pull request: a detached commit, on no branch.
  git(source, 'checkout', '--quiet', '--detach');
  git(source, 'branch', '--quiet', '-D', 'work');

  const clones = extractBlock(readGuides(), 'bring-up').split('\n').filter((line) => line.startsWith('git clone '));
  assert.equal(clones.length, 1);
  execFileSync('bash', ['-c', clones[0]], { cwd: work, env: cloneFromCheckout(process.env, source), stdio: 'ignore' });
  assert.equal(git(directoryAfter(extractBlock(readGuides(), 'bring-up'), work), 'rev-parse', 'HEAD'), git(source, 'rev-parse', 'HEAD'));
});

// --- reading a page, and the report --------------------------------------------

test('page text leaves out scripts, so a sentence only a script carries is not on the page', () => {
  assert.equal(visibleText('<p>Shown\n here</p><script>"hidden"</script>'), 'Shown here');
});

test('a report passes only with every check green, and never with none', () => {
  const outcome = (...results) => {
    const report = createReport();
    results.forEach((ok, i) => report.check(`check ${i}`, ok));
    return report.finish();
  };
  assert.equal(outcome(true, true), 0);
  assert.equal(outcome(true, false, true), 1);
  assert.equal(outcome(), 1);
});

// --- the stand-in endpoint ------------------------------------------------------

test('the stand-in answers its fixed sentence, streamed or not, and asks for no tool', async () => {
  const standIn = await startStandInEndpoint();
  try {
    const ask = (stream) => fetch(`${standIn.baseUrl}/chat/completions`, {
      method: 'POST',
      body: JSON.stringify({ model: 'm', stream, messages: [] }),
    });
    const whole = await (await ask(false)).json();
    assert.equal(whole.choices[0].message.content, STAND_IN_ANSWER);
    assert.equal(whole.choices[0].message.tool_calls, undefined);
    const streamed = await (await ask(true)).text();
    assert.ok(streamed.includes(STAND_IN_ANSWER));
    assert.ok(streamed.endsWith('data: [DONE]\n\n'));
    assert.equal(standIn.requests.length, 2);
  } finally {
    standIn.close();
  }
});

test('the stand-in refuses the key when told to, as an endpoint does', async () => {
  const standIn = await startStandInEndpoint();
  try {
    standIn.refuseTheKey();
    const refused = await fetch(`${standIn.baseUrl}/chat/completions`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) });
    assert.equal(refused.status, 401);
    assert.equal((await refused.text()).includes(STAND_IN_ANSWER), false);
  } finally {
    standIn.close();
  }
});

test('the stand-in listens on the address it is given, and on this machine\'s own when given none', async () => {
  for (const [given, host] of [[undefined, '127.0.0.1'], ['localhost', 'localhost']]) {
    const standIn = await startStandInEndpoint(given);
    try {
      assert.equal(new URL(standIn.baseUrl).hostname, host);
      const answered = await fetch(`${standIn.baseUrl}/chat/completions`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) });
      assert.equal(answered.status, 200);
    } finally {
      standIn.close();
    }
  }
});

/** A made-up app: the four routes `agree-and-ask` and its check use. `ask` answers a question. */
async function startApp(ask) {
  const statement = JSON.stringify({ sources: ['socrata'] });
  const hash = createHash('sha256').update(statement).digest('hex');
  const server = createServer(async (request, response) => {
    const body = await new Response(Readable.toWeb(request)).text();
    const agreed = request.headers.cookie?.includes('agreed=yes');
    const answers = {
      'GET /api/models': () => JSON.stringify({ models: [{ id: 'analysis' }] }),
      'GET /api/flows': () => statement,
      'PUT /api/sources/consent': () => {
        const inForce = JSON.parse(body).flowsVersion === hash;
        if (inForce) response.setHeader('Set-Cookie', 'agreed=yes; Path=/; HttpOnly');
        return JSON.stringify({ inForce });
      },
      'POST /api/compare': () => (agreed ? ask() : JSON.stringify({ code: 'consent_required' })),
    };
    const answer = answers[`${request.method} ${request.url}`];
    if (!answer) response.writeHead(404).end();
    else response.end(await answer());
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { app: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('asking on the compose stack passes only when the question reaches the stand-in with the connector\'s tools and its sentence comes back', async () => {
  const outcome = async (ask) => {
    const standIn = await startStandInEndpoint();
    const { app, close } = await startApp(() => ask(standIn));
    const report = createReport();
    try {
      const cwd = mkdtempSync(join(tmpdir(), 'guides-ask-'));
      await askFirstQueries(report, { cwd, env: process.env, standIn, app, settings: [], blocks: ['agree-and-ask'] });
    } finally {
      close();
      standIn.close();
    }
    return report.checks.filter((check) => !check.ok).map((check) => check.name);
  };
  const askStandIn = (tools) => async (standIn) =>
    (await fetch(`${standIn.baseUrl}/chat/completions`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [], tools }) })).text();

  const sentence = '/api/compare returns the stand-in\'s sentence';
  const tools = '/api/compare sent the connector\'s tools to the stand-in';
  assert.deepEqual(await outcome(askStandIn([{ function: { name: 'get_data' } }])), []);
  assert.deepEqual(await outcome(askStandIn([])), [tools]);
  assert.deepEqual(await outcome(async () => STAND_IN_ANSWER), [tools]);
  assert.deepEqual(await outcome(async () => 'fetch failed'), [sentence, tools]);
});

// --- the partial migration folder ------------------------------------------------

test('a migration folder that stops at 0013 holds the repository\'s files up to it', () => {
  const directory = join(mkdtempSync(join(tmpdir(), 'guides-migrations-')), 'drizzle');
  const entries = migrationsUpTo('0013', directory);
  assert.equal(entries.length, 14);
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();
  assert.deepEqual(files, entries.map((entry) => `${entry.tag}.sql`).sort());
  for (const file of files) {
    assert.deepEqual(readFileSync(join(directory, file)), readFileSync(join(REPO_ROOT, 'drizzle', file)));
  }
  assert.throws(() => migrationsUpTo('9999', directory), /no migration is numbered 9999/);
});

test('the tables a migrated database must hold are read from the migrations, comments left out', () => {
  const tables = migratedTables();
  assert.equal(new Set(tables).size, tables.length);
  for (const table of ['users', 'evidence_records', 'attestation_packages', 'attestation_nodes', 'api_tokens', 'device_codes']) {
    assert.ok(tables.includes(table), table);
  }
});

// --- the workflow ------------------------------------------------------------------

const workflow = readFileSync(join(REPO_ROOT, '.github/workflows/self-hosting-guides.yml'), 'utf8');
const workflowCode = workflow.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');

test('the workflow runs every job the script has', () => {
  const run = [...workflowCode.matchAll(/scripts\/self-hosting-guides\.mjs ([a-z-]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(run, Object.keys(JOB_BLOCKS).sort());
});

test('the workflow pins every action by commit, names its tag, and holds no credential', () => {
  const uses = [...workflowCode.matchAll(/uses:\s*(.+)$/gm)].map((m) => m[1]);
  assert.ok(uses.length > 0);
  for (const action of uses) assert.match(action, /^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  assert.match(workflowCode, /^permissions:\n {2}contents: read\n\n/m);
  assert.equal([...workflowCode.matchAll(/permissions:/g)].length, 1);
  assert.doesNotMatch(workflowCode, /secrets\./);
  assert.doesNotMatch(workflowCode, /pull_request_target/);
});

test('a change to a guide, a migration, the script or the workflow starts the workflow', () => {
  for (const path of [...GUIDES, 'docker-compose.yml', 'Dockerfile', 'docker/executor/Dockerfile', 'drizzle/**', 'scripts/preflight-env.mjs',
    'scripts/self-hosting-guides.mjs', 'scripts/self-hosting-guides.test.mjs', '.github/workflows/self-hosting-guides.yml']) {
    assert.ok(workflowCode.includes(`      - '${path}'\n`), `${path} is not in the paths filter`);
  }
});
