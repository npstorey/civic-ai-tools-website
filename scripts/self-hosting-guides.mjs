// Runs the self-hosting guides' own commands (#892). The instrument behind
// `.github/workflows/self-hosting-guides.yml`, which says what it is for.
//
//   node scripts/self-hosting-guides.mjs bring-up       (SOCRATA_CONNECTOR_DIR)
//   node scripts/self-hosting-guides.mjs object-store
//   node scripts/self-hosting-guides.mjs first-query    (SOCRATA_CONNECTOR_DIR)
//   node scripts/self-hosting-guides.mjs migrations empty|0013   (DATABASE_URL)
//
// THE COMMANDS ARE READ OUT OF THE GUIDES, NEVER COPIED HERE. A block this
// script runs carries an HTML comment on the line above its fence:
//
//   <!-- guide-check: bring-up -->
//
// and `readGuideBlock` takes the block by that name, from whichever guide holds
// it. A name that no guide holds, a name two blocks carry, and a block with no
// command in it are each an error, so an edit that drops a marker fails the run
// instead of shrinking it.
//
// WHAT THIS SCRIPT ADDS to a guide's own commands, and nothing else:
//   - `git clone` of the published repository is answered from this checkout
//     (git's `url.<base>.insteadOf`), so a pull request is tested on its own
//     tree. A check compares the clone's commit with this checkout's. The clone
//     of the Socrata connector is answered from SOCRATA_CONNECTOR_DIR, a
//     checkout at the commit the workflow pins.
//   - Placeholder values (`<your model API key>`) are filled with values made
//     up for the run. One with no value here is an error, not a guess.
//   - The model endpoint is a STAND-IN: a small server in this process that
//     answers every request with one fixed sentence, or refuses the key when a
//     check needs that. A pass says the commands work. It says nothing about an
//     answer. On the compose stack it listens on the host's address on the
//     stack's network, and the settings file names it: MODEL_API_BASE_URL and
//     MODEL_CATALOG, the settings any other endpoint takes.
//   - Teardown removes this run's containers and volumes and no others. The
//     object-store job has a compose project name of its own. The bring-up job
//     needs the name the guide's commands use, so it stops at the start if that
//     project, or a container with the connector's name, is already there.
//
// Every check runs, and is reported, even after one has failed. The run exits
// 1 if any failed, 2 if it was started wrongly.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export const GUIDES = ['README.md', 'docs/deploy.md', 'docs/instance-setup.md'];

/** Every block a job runs. The test holds this and the guides' markers equal. */
export const JOB_BLOCKS = {
  'bring-up': [
    'bring-up', 'verify-bring-up', 'health-probe', 'query-without-key',
    'first-environment-file', 'own-settings', 'connector', 'connector-settings', 'connector-reach',
    'catalog-example', 'agree-and-ask',
  ],
  'object-store': ['rehearse-store'],
  'first-query': [
    'quick-start', 'quick-start-settings', 'catalog-example', 'first-query', 'first-query-stream', 'agree-and-ask',
  ],
  migrations: ['migrate-direct', 'migrate-from-0013'],
};

const APP = 'http://127.0.0.1:3000';

// ---------------------------------------------------------------------------
// Reading a block out of a guide

const MARKER = /^\s*<!--\s*guide-check:\s*(\S+)\s*-->\s*$/;
const FENCE_OPEN = /^(\s*)(`{3,})(\S*)\s*$/;
const SHELLS = new Set(['bash', 'sh']);

/** The marker names in one guide's text, in order. */
export function markersIn(text) {
  return text.split('\n').flatMap((line) => MARKER.exec(line)?.[1] ?? []);
}

/** The fenced block under a marker line, its list indentation removed. */
function blockAt(lines, markerIndex, where) {
  const open = FENCE_OPEN.exec(lines[markerIndex + 1] ?? '');
  if (!open) throw new Error(`${where}: the line after the marker is not a code fence`);
  const [, indent, fence, language] = open;
  const body = [];
  for (let i = markerIndex + 2; i < lines.length; i += 1) {
    if (lines[i].trim() === fence) {
      const isEmpty = SHELLS.has(language)
        ? body.every((line) => line.trim() === '' || line.trim().startsWith('#'))
        : body.every((line) => line.trim() === '');
      if (isEmpty) throw new Error(`${where}: the block is empty`);
      return body.join('\n');
    }
    body.push(lines[i].startsWith(indent) ? lines[i].slice(indent.length) : lines[i]);
  }
  throw new Error(`${where}: the code fence is never closed`);
}

/** The one block marked `name` in `guides`, a list of `{ file, text }`. */
export function extractBlock(guides, name) {
  const found = [];
  for (const { file, text } of guides) {
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      if (MARKER.exec(line)?.[1] === name) found.push({ file, lines, index });
    });
  }
  if (found.length === 0) {
    throw new Error(`no guide holds the marker "guide-check: ${name}" (${guides.map((g) => g.file).join(', ')})`);
  }
  if (found.length > 1) {
    const at = found.map((f) => `${f.file}:${f.index + 1}`).join(', ');
    throw new Error(`the marker "guide-check: ${name}" appears ${found.length} times: ${at}`);
  }
  const [{ file, lines, index }] = found;
  return blockAt(lines, index, `${file}:${index + 1} (${name})`);
}

export function readGuides(root = REPO_ROOT) {
  return GUIDES.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
}

function readGuideBlock(name) {
  return extractBlock(readGuides(), name);
}

// ---------------------------------------------------------------------------
// Placeholders and settings

const PLACEHOLDER = /<[^<>\n]+>/g;

/** `text` with each `<placeholder>` replaced; one with no value is an error. */
export function fillPlaceholders(text, values) {
  return text.replace(PLACEHOLDER, (placeholder) => {
    const value = values[placeholder.slice(1, -1)];
    if (value === undefined) throw new Error(`the guide's placeholder ${placeholder} has no value in this script`);
    return value;
  });
}

/**
 * The `NAME=value` lines of a settings block. A value the guide leaves as a
 * placeholder comes from `values`, by the variable's name.
 */
export function settingsFrom(block, values) {
  const settings = {};
  for (const line of block.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at < 1) throw new Error(`not a NAME=value line in the guide's settings: ${line}`);
    const name = line.slice(0, at).trim();
    const written = line.slice(at + 1).trim();
    if (!/^<.*>$/.test(written)) settings[name] = written;
    else if (values[name] !== undefined) settings[name] = values[name];
    else throw new Error(`the guide's setting ${name} is a placeholder with no value in this script`);
  }
  return settings;
}

const throwaway = () => randomBytes(18).toString('hex');

// ---------------------------------------------------------------------------
// Splitting a block into the commands a reader pastes one at a time

/**
 * The block's commands, each with the comments above it dropped. A command ends
 * where bash can parse what has been read so far, so a quoted string or a
 * continued line that spans lines stays one command. A here-document is refused:
 * bash accepts one that has not ended yet, and this would cut it in two.
 */
export function splitCommands(block) {
  const commands = [];
  let pending = [];
  for (const line of block.split('\n')) {
    if (pending.length === 0 && (line.trim() === '' || line.trim().startsWith('#'))) continue;
    if (/<<-?\s*['"\w]/.test(line)) throw new Error(`a here-document cannot be split into commands: ${line}`);
    pending.push(line);
    if (line.endsWith('\\')) continue;
    const text = pending.join('\n');
    if (spawnSync('bash', ['-n', '-c', text], { stdio: 'ignore' }).status !== 0) continue;
    commands.push(text);
    pending = [];
  }
  if (pending.length > 0) throw new Error(`bash cannot parse the end of this block:\n${pending.join('\n')}`);
  return commands;
}

// ---------------------------------------------------------------------------
// Running

function show(title, text) {
  console.log(`\n--- ${title}`);
  console.log(text.split('\n').map((line) => `    ${line}`).join('\n'));
}

/** Run one command line in bash to its end; its output is shown and returned. */
function run(command, { cwd, env, timeoutMs = 10 * 60_000 }) {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-c', command], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; process.stdout.write(chunk); });
    child.stderr.on('data', (chunk) => { stderr += chunk; process.stderr.write(chunk); });
    const timer = setTimeout(() => { stop(child, 'SIGKILL'); }, timeoutMs);
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: null, stdout, stderr: `${stderr}${error.message}` }); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      console.log(`\n    exit: ${code ?? signal}`);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Start a command that keeps running (a server, `docker compose up`). */
function start(command, { cwd, env }) {
  const child = spawn('bash', ['-e', '-c', command], { cwd, env, detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
  child.on('error', (error) => console.error(error.message));
  return child;
}

const hasExited = (child) => child.exitCode !== null || child.signalCode !== null;

/** Signal the process group this script started, and only that one. */
function stop(child, signal = 'SIGTERM') {
  if (hasExited(child) || child.pid === undefined) return;
  try { process.kill(-child.pid, signal); } catch { /* the group has already gone */ }
}

async function stopAndWait(child) {
  stop(child);
  for (let i = 0; i < 60 && !hasExited(child); i += 1) await sleep(500);
  stop(child, 'SIGKILL');
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function get(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    return { status: response.status, url: response.url, body: await response.text() };
  } catch (error) {
    return { status: 0, url, body: `no answer: ${error.cause?.code ?? error.name}` };
  }
}

/** Wait for `ready()`; false when the time is up or the started program ended. */
async function waitFor(ready, { child, timeoutMs }) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await ready()) return true;
    if (child && hasExited(child)) return false;
    await sleep(2000);
  }
  return false;
}

const isHealthy = async () => (await get(`${APP}/api/health`)).status === 200;

// ---------------------------------------------------------------------------
// The report

export function createReport() {
  const checks = [];
  return {
    checks,
    check(name, ok, detail = '') {
      checks.push({ name, ok: Boolean(ok), detail });
      console.log(`\n${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`);
      return Boolean(ok);
    },
    /** Print every check again, and answer the exit code. */
    finish() {
      const failed = checks.filter((c) => !c.ok);
      console.log('\n=== CHECKS');
      for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok || !c.detail ? '' : `\n      ${c.detail}`}`);
      const passed = checks.length > 0 && failed.length === 0;
      console.log(`RESULT: ${passed ? 'PASS' : 'FAIL'} — ${checks.length - failed.length}/${checks.length} checks`);
      return passed ? 0 : 1;
    },
  };
}

const oneLine = (text, length = 300) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length)}…` : flat;
};

/** What a reader can see of a page: its markup and its scripts removed. */
export function visibleText(html) {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// A clone made by the guide's own `git clone`

const PUBLISHED = 'https://github.com/npstorey/civic-ai-tools-website.git';
const PUBLISHED_CONNECTOR = 'https://github.com/npstorey/socrata-mcp-server.git';

/**
 * Settings that make git answer the published address from this checkout, and
 * the connector's from `connectorDirectory` when one is given.
 */
export function cloneFromCheckout(env, root = REPO_ROOT, connectorDirectory = undefined) {
  const answered = [[PUBLISHED, root], ...(connectorDirectory ? [[PUBLISHED_CONNECTOR, connectorDirectory]] : [])];
  const settings = { ...env, GIT_CONFIG_COUNT: String(answered.length) };
  answered.forEach(([address, directory], i) => {
    settings[`GIT_CONFIG_KEY_${i}`] = `url.${pathToFileURL(directory).href.replace(/\/$/, '')}.insteadOf`;
    settings[`GIT_CONFIG_VALUE_${i}`] = address;
  });
  return settings;
}

/** The directory of the Socrata connector's checkout, which the workflow names. */
function connectorCheckout() {
  const directory = process.env.SOCRATA_CONNECTOR_DIR;
  if (!directory) throw new UsageError('SOCRATA_CONNECTOR_DIR is not set: the Socrata connector\'s checkout');
  return directory;
}

/** The directory a block's `cd` leaves the reader in. */
export function directoryAfter(block, cwd) {
  const cd = /^cd (\S+)$/m.exec(block);
  if (!cd) throw new Error('the block has no `cd <directory>` line to follow');
  return join(cwd, cd[1]);
}

const commitOf = (dir) =>
  spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() ?? '';

function checkClone(report, dir) {
  const cloned = commitOf(dir);
  report.check(
    'the clone is the commit under test',
    cloned !== '' && cloned === commitOf(REPO_ROOT),
    `clone at ${cloned || '(no commit)'}, this checkout at ${commitOf(REPO_ROOT)}`,
  );
}

const workDirectory = () => mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'self-hosting-guides-'));

// ---------------------------------------------------------------------------
// Job 1: bring-up with no key

const SIGN_IN_PANEL =
  'This instance has no sign-in provider configured, so there is no way to sign in here yet.';

/** The file the guide's compose commands name, which the guide asks the reader to keep outside the checkout. This script
 *  writes its own in its work directory, beside the clone and not in it. */
const SETTINGS_FILE = '/path/to/your.env';

/** `command` with the guide's settings-file path replaced; one without it is an error. */
export function withSettingsFile(command, file) {
  if (!command.includes(SETTINGS_FILE)) throw new Error(`the guide's command does not name ${SETTINGS_FILE}: ${command}`);
  return command.replaceAll(SETTINGS_FILE, file);
}

/** The connector's container, by the host name in the address the guide gives the app. */
const connectorHost = () => {
  const settings = settingsFrom(readGuideBlock('connector-settings'), { SITE_DEFAULT_PORTAL: 'unread' });
  return new URL(settings.SOCRATA_MCP_URL).hostname;
};

/** What a stack of this name, or a connector, has already left on this machine. */
function alreadyThere(project, connector) {
  const list = (...args) => {
    const listed = spawnSync('docker', args, { encoding: 'utf8' });
    if (listed.status !== 0) throw new Error(`docker ${args.join(' ')} failed: ${listed.stderr ?? listed.error?.message}`);
    return listed.stdout.split('\n').filter(Boolean);
  };
  const label = `label=com.docker.compose.project=${project}`;
  return [
    ...list('ps', '--all', '--filter', label, '--format', '{{.Names}}'),
    ...list('volume', 'ls', '--filter', label, '--format', '{{.Name}}'),
    ...list('ps', '--all', '--filter', `name=^/?${connector}$`, '--format', '{{.Names}}'),
  ];
}

async function bringUp(report) {
  const work = workDirectory();
  const env = cloneFromCheckout(process.env, REPO_ROOT, connectorCheckout());
  // The guide's network name is the one compose derives from the directory.
  delete env.COMPOSE_PROJECT_NAME;
  const block = readGuideBlock('bring-up');
  const clone = directoryAfter(block, work);
  const connector = connectorHost();
  const found = alreadyThere(basename(clone), connector);
  if (!report.check('no stack or connector of these names is there before the bring-up', found.length === 0, found.join(', '))) return;
  if (!report.check('nothing answers on port 3000 before the bring-up', !(await isHealthy()))) return;

  show('the guide\'s bring-up', block);
  const stack = start(block, { cwd: work, env });
  try {
    const healthy = await waitFor(isHealthy, { child: stack, timeoutMs: 40 * 60_000 });
    checkClone(report, clone);
    if (!report.check(
      'the bring-up commands bring the app to health',
      healthy,
      hasExited(stack) ? `the commands ended with exit ${stack.exitCode ?? stack.signalCode}` : 'no 200 in 40 minutes',
    )) {
      await run('docker compose ps --all', { cwd: clone, env });
      await run('docker compose logs --tail 60', { cwd: clone, env });
      return;
    }

    for (const path of ['/', '/ask', '/api/health']) {
      const page = await get(`${APP}${path}`);
      report.check(`${path} answers 200`, page.status === 200, `${page.status} at ${page.url}`);
      if (path === '/ask') {
        const text = visibleText(page.body);
        report.check('/ask shows the sign-in panel', text.includes(SIGN_IN_PANEL), oneLine(text));
      }
    }

    const verify = readGuideBlock('verify-bring-up');
    show('the guide\'s check of the bring-up', verify);
    const verified = await run(verify, { cwd: clone, env });
    report.check(
      'signing status is what the guide prints',
      verified.stdout.includes('{"signingConfigured":false,"sealOnly":false}'),
      oneLine(verified.stdout),
    );
    report.check(
      'the visibility type has the four labels the guide names',
      ['published', 'committed', 'sealed', 'public'].every((label) => new RegExp(`\\b${label}\\b`).test(verified.stdout)),
      oneLine(`${verified.stdout} ${verified.stderr}`),
    );

    const probe = readGuideBlock('health-probe');
    show('the guide\'s health probe', probe);
    const probed = await run(probe, { cwd: clone, env });
    report.check('the health probe prints 200', probed.stdout.trim() === '200', oneLine(probed.stdout));

    const query = readGuideBlock('query-without-key');
    show('the guide\'s query, sent with no key configured', query);
    const asked = await run(query, { cwd: clone, env });
    report.check(
      'with no key, the query answers model_not_configured',
      asked.stdout.includes('"code":"model_not_configured"'),
      oneLine(asked.stdout),
    );

    await bringUpWithSettings(report, { work, clone, env, connector });
  } finally {
    show('teardown', 'this run\'s compose project and its connector only');
    await stopAndWait(stack);
    await run(`docker rm --force ${connector}`, { cwd: work, env });
    await run('docker compose down --volumes', { cwd: clone, env });
  }
}

/**
 * What the guide's reach check prints while the connector is still starting. The
 * guide says so beside that check: "The connector takes a few seconds to start".
 */
export const CONNECTOR_STARTING = 'TypeError: fetch failed';

/** The compose project outlives this command, so its state is what is waited on. */
const healthyAgain = () => waitFor(isHealthy, { timeoutMs: 5 * 60_000 });

/**
 * The guide's next steps in the same stack: its own environment file, its own
 * Socrata connector, then its commands that agree and ask. Every value is made
 * up. The one question that gets past the reader's agreement goes to the
 * stand-in endpoint, so nothing is sent to a model.
 */
async function bringUpWithSettings(report, { work, clone, env, connector }) {
  const portal = 'data.example.invalid';
  const file = join(work, 'instance-settings.txt');
  const save = (settings) => writeFileSync(file, Object.entries(settings).map(([name, value]) => `${name}=${value}\n`).join(''));
  const first = settingsFrom(readGuideBlock('first-environment-file'), {
    MODEL_API_KEY: throwaway(),
    SOCRATA_MCP_URL: 'http://unused.example.invalid/mcp',
    RATE_LIMIT_SECRET: throwaway(),
    POSTGRES_PASSWORD: throwaway(),
    S3_ACCESS_KEY_ID: throwaway(),
    S3_SECRET_ACCESS_KEY: throwaway(),
    NEXTAUTH_SECRET: throwaway(),
    GITHUB_CLIENT_ID: throwaway(),
    GITHUB_CLIENT_SECRET: throwaway(),
  });
  save(first);

  const own = readGuideBlock('own-settings');
  show('the guide\'s first environment file, filled with made-up values, and its commands', own);
  const started = await run(withSettingsFile(own, file), { cwd: clone, env });
  if (!report.check(
    'the stack comes back up with the guide\'s environment file',
    started.code === 0 && await healthyAgain(),
    `exit ${started.code}`,
  )) {
    await run('docker compose ps --all', { cwd: clone, env });
    await run('docker compose logs --tail 60', { cwd: clone, env });
    return;
  }

  const providers = await get(`${APP}/api/auth/providers`);
  report.check('the sign-in provider in the file is offered', providers.status === 200 && providers.body.includes('"github"'), oneLine(`${providers.status} ${providers.body}`));
  const ask = visibleText((await get(`${APP}/ask`)).body);
  report.check('/ask no longer says there is no way to sign in', ask !== '' && !ask.includes(SIGN_IN_PANEL), oneLine(ask));
  // The three settings a query needs are read before the reader's agreement is.
  const query = readGuideBlock('query-without-key');
  show('the guide\'s query again, sent with no agreement', query);
  const asked = await run(query, { cwd: clone, env });
  report.check('with the file\'s settings, the query stops at the reader\'s agreement', asked.stdout.includes('"code":"consent_required"'), oneLine(asked.stdout));

  const connectorBlock = readGuideBlock('connector');
  show('the guide\'s own connector', connectorBlock);
  const built = await run(`set -e\n${fillPlaceholders(connectorBlock, { 'your portal host': portal })}`, { cwd: clone, env });
  if (!report.check('the connector\'s commands exit 0', built.code === 0, oneLine(built.stderr))) return;

  const [reach, apply, ...rest] = splitCommands(readGuideBlock('connector-reach'));
  if (rest.length > 0 || !apply) throw new Error('the guide\'s connector-reach block is not the two commands this script expects');
  show('the guide\'s check that the app\'s container reaches the connector', reach);
  let reached = '';
  // This runs at once after `docker run`, sooner than a person would type it, so
  // it does what the guide tells the reader to: "The connector takes a few seconds
  // to start. Until then the check fails … run it again." Any other failure ends it.
  await waitFor(async () => {
    const tried = await run(reach, { cwd: clone, env });
    reached = tried.stdout.trim();
    if (reached === '200' || !`${tried.stdout}${tried.stderr}`.includes(CONNECTOR_STARTING)) return true;
    console.log(`\n    EXPECTED, as the guide says: "${CONNECTOR_STARTING}" while the connector starts. Running the check again.`);
    return false;
  }, { timeoutMs: 60_000 });
  report.check('the app\'s container reaches the connector at the guide\'s address', reached === '200', oneLine(reached));

  // Not a guide command: the host's address as a container on the stack's network sees it.
  const network = `${basename(clone)}_default`;
  const gateway = await run(`docker inspect --format '{{(index .NetworkSettings.Networks "${network}").Gateway}}' ${connector}`, { cwd: clone, env });
  const host = gateway.stdout.trim();
  if (!report.check('the stack\'s network gives the host an address', /^\d+(\.\d+){3}$/.test(host), oneLine(gateway.stdout + gateway.stderr))) return;
  const standIn = await startStandInEndpoint(host);
  try {
    save({
      ...first,
      ...settingsFrom(readGuideBlock('connector-settings'), { SITE_DEFAULT_PORTAL: portal }),
      MODEL_API_BASE_URL: standIn.baseUrl,
      MODEL_CATALOG: `'${catalogOnOneLine()}'`,
    });
    show('the guide\'s restart with the connector\'s settings', apply);
    const applied = await run(withSettingsFile(apply, file), { cwd: clone, env, timeoutMs: 20 * 60_000 });
    if (!report.check('the stack comes back up with the connector\'s settings', applied.code === 0 && await healthyAgain(), `exit ${applied.code}`)) return;
    // Not a guide command: the address in the running container's own environment.
    const address = await run('docker compose exec app printenv SOCRATA_MCP_URL', { cwd: clone, env });
    report.check('the running app holds the connector\'s address', address.stdout.includes(`//${connector}:`), oneLine(address.stdout));

    await askFirstQueries(report, { cwd: clone, env, standIn, blocks: ['agree-and-ask'] });
  } finally {
    standIn.close();
  }
}

// ---------------------------------------------------------------------------
// Job 2: the object store

/** The compose service that creates the bucket; its store starts with it. */
const STORE_INIT_SERVICE = 'minio-init';

async function objectStore(report) {
  const keys = { S3_ACCESS_KEY_ID: throwaway(), S3_SECRET_ACCESS_KEY: throwaway() };
  const compose = { ...process.env, ...keys, COMPOSE_PROJECT_NAME: `guides-${randomBytes(4).toString('hex')}` };
  try {
    const init = `docker compose run --rm ${STORE_INIT_SERVICE}`;
    show('the stack\'s store and its bucket, without the app (not a guide command)', init);
    const started = await run(init, { cwd: REPO_ROOT, env: compose, timeoutMs: 15 * 60_000 });
    if (!report.check('the stack\'s object store starts and has its bucket', started.code === 0, oneLine(started.stderr))) return;

    const block = readGuideBlock('rehearse-store');
    show('the guide\'s storage rehearsal', block);
    const rehearsed = await run(block, {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        ...keys,
        BLOB_DRIVER: 's3',
        S3_ENDPOINT: 'http://127.0.0.1:9000',
        S3_BUCKET: 'evidence',
        S3_PUBLIC_BASE_URL: 'http://127.0.0.1:9000/evidence',
      },
    });
    report.check(
      'the rehearsal passes all four legs',
      rehearsed.code === 0 && rehearsed.stdout.includes('RESULT: PASS — 4/4 legs'),
      `exit ${rehearsed.code}`,
    );
  } finally {
    show('teardown', 'this run\'s compose project only');
    await run('docker compose down --volumes', { cwd: REPO_ROOT, env: compose });
  }
}

// ---------------------------------------------------------------------------
// Job 3: the first query, plumbing only

export const STAND_IN_ANSWER = 'This sentence comes from a stand-in endpoint. No AI wrote it.';

/**
 * The stand-in model endpoint: OpenAI-compatible chat completions, streamed or
 * not, that answer every request with `STAND_IN_ANSWER` and never ask for a
 * tool. So no run it answers calls a data portal. After `refuseTheKey()` it
 * answers 401 instead, as an endpoint does to a key it does not know. It listens
 * on `host` only: a container cannot reach the default.
 */
export async function startStandInEndpoint(host = '127.0.0.1') {
  const requests = [];
  let refusing = false;
  const server = createServer((request, response) => {
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => {
      if (request.method !== 'POST' || !request.url.endsWith('/chat/completions')) {
        response.writeHead(404).end();
        return;
      }
      const body = JSON.parse(text);
      requests.push(body);
      if (refusing) {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'User not found.' } }));
        return;
      }
      const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
      const about = { id: 'stand-in', created: 0, model: body.model };
      if (!body.stream) {
        const message = { role: 'assistant', content: STAND_IN_ANSWER };
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          ...about, object: 'chat.completion', usage, choices: [{ index: 0, message, finish_reason: 'stop' }],
        }));
        return;
      }
      const chunk = (choices, extra = {}) =>
        response.write(`data: ${JSON.stringify({ ...about, object: 'chat.completion.chunk', choices, ...extra })}\n\n`);
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      chunk([{ index: 0, delta: { role: 'assistant', content: STAND_IN_ANSWER }, finish_reason: null }]);
      chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
      chunk([], { usage });
      response.end('data: [DONE]\n\n');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  return {
    requests,
    baseUrl: `http://${host}:${server.address().port}/v1`,
    refuseTheKey: () => { refusing = true; },
    close: () => { server.closeAllConnections(); server.close(); },
  };
}

/** The variables a query is refused without; the README's settings must name each. */
export const QUERY_VARIABLES = ['MODEL_API_KEY', 'RATE_LIMIT_SECRET', 'SOCRATA_MCP_URL'];

/** A tool only the Socrata connector supplies, by the name the model is shown. */
const isConnectorTool = (tool) => /(^|__)get_data$/.test(tool?.function?.name ?? '');

/** The guide's example model catalog, as one line for a settings file. */
const catalogOnOneLine = () => JSON.stringify(JSON.parse(readGuideBlock('catalog-example')));

/**
 * The guides' first-query `blocks` against a running app. Commands share one
 * shell directory, so a cookie jar one command writes is there for the next. The
 * block named by `refusedIn` runs with the stand-in refusing the key, which the
 * guide describes. `settings` names what a preflight in the blocks must see.
 */
export async function askFirstQueries(report, { cwd, env, standIn, app = APP, settings = [], blocks, refusedIn }) {
  const models = await get(`${app}/api/models`);
  let modelId = '';
  try { modelId = JSON.parse(models.body).models[0].id; } catch { /* reported by the check below */ }
  report.check('/api/models offers a model', modelId !== '', oneLine(`${models.status} ${models.body}`));
  const placeholders = { 'an id from step 2': modelId, 'an id from /api/models': modelId };

  for (const name of blocks) {
    const refused = name === refusedIn;
    if (refused) standIn.refuseTheKey();
    for (const written of splitCommands(readGuideBlock(name))) {
      const before = standIn.requests.length;
      // Read below with its placeholders filled: one of them names /api/models.
      const command = fillPlaceholders(written, placeholders);
      show(`the guide's ${name}`, written);
      const ran = await run(command.replaceAll(APP, app), { cwd, env, timeoutMs: 5 * 60_000 });
      const sent = standIn.requests.slice(before);

      if (written.includes('preflight-env.mjs')) {
        const missing = settings.filter((setting) => new RegExp(`\\[MISSING\\] ${setting}\\b`).test(ran.stdout));
        report.check(
          'the preflight sees the settings the guide had the reader write',
          ran.stdout.includes('RESULT:') && missing.length === 0,
          missing.length > 0 ? `reported missing: ${missing.join(', ')}` : oneLine(ran.stdout + ran.stderr),
        );
      } else if (/\/api\/models\b/.test(command)) {
        report.check('the catalog command lists the same id', ran.stdout.includes(`"id":"${modelId}"`), oneLine(ran.stdout));
      } else if (/\/api\/flows\b/.test(command)) {
        let statement;
        try { statement = JSON.parse(ran.stdout); } catch { /* reported by the check below */ }
        report.check(`${name}: the statement is shown`, statement !== undefined && ran.stdout.includes('"socrata"'), oneLine(ran.stdout));
      } else if (/\/api\/sources\/consent\b/.test(command)) {
        report.check(`${name}: the agreement is stored`, ran.stdout.includes('"inForce":true'), oneLine(ran.stdout));
      } else if (refused && /\/api\/compare\b/.test(command)) {
        report.check(
          'with a key the endpoint refuses, the query answers model_auth_rejected',
          ran.stdout.includes('"code":"model_auth_rejected"') && !ran.stdout.includes('User not found') && sent.length > 0,
          oneLine(ran.stdout),
        );
      } else if (/\/api\/compare(-stream)?\b/.test(command)) {
        const route = /\/api\/compare-stream\b/.test(command) ? '/api/compare-stream' : '/api/compare';
        report.check(`${route} returns the stand-in's sentence`, ran.stdout.includes(STAND_IN_ANSWER), oneLine(ran.stdout));
        report.check(
          `${route} sent the connector's tools to the stand-in`,
          sent.some((body) => body.tools?.some(isConnectorTool)),
          `${sent.length} request(s) reached the stand-in`,
        );
      } else {
        report.check(`exits 0: ${oneLine(written, 80)}`, ran.code === 0, oneLine(ran.stderr));
      }
    }
  }
}

/** What the README's settings block and this script put in the settings file. */
export function firstQuerySettings(standIn, socrataUrl) {
  const values = { MODEL_API_KEY: throwaway(), RATE_LIMIT_SECRET: throwaway(), SOCRATA_MCP_URL: socrataUrl };
  const written = settingsFrom(readGuideBlock('quick-start-settings'), values);
  return {
    /** The variables the guide itself told the reader to set. */
    named: Object.keys(written),
    all: {
      ...values,
      ...written,
      MODEL_API_BASE_URL: standIn.baseUrl,
      MODEL_CATALOG: catalogOnOneLine(),
    },
  };
}

async function firstQuery(report) {
  const connectorDirectory = connectorCheckout();
  const work = workDirectory();
  const env = cloneFromCheckout(process.env);
  const block = readGuideBlock('quick-start');
  const clone = directoryAfter(block, work);
  const standIn = await startStandInEndpoint();
  const connector = start('npm start', { cwd: connectorDirectory, env: { ...process.env, PORT: '8000' } });
  let server;
  try {
    const connected = await waitFor(async () => (await get('http://127.0.0.1:8000/healthz')).status === 200, { child: connector, timeoutMs: 60_000 });
    if (!report.check('the Socrata connector starts', connected)) return;
    if (!report.check('nothing answers on port 3000 before the quick start', !(await isHealthy()))) return;

    show('the README\'s quick start', block);
    server = start(block, { cwd: work, env });
    const healthy = await waitFor(isHealthy, { child: server, timeoutMs: 10 * 60_000 });
    checkClone(report, clone);
    if (!report.check('the quick start brings the app to health', healthy)) return;
    const home = await get(`${APP}/`);
    report.check('/ answers 200 with nothing configured', home.status === 200, `${home.status} at ${home.url}`);

    const settings = firstQuerySettings(standIn, 'http://127.0.0.1:8000/mcp');
    const unnamed = QUERY_VARIABLES.filter((name) => !settings.named.includes(name));
    report.check(
      'the README\'s settings name every variable a query needs',
      unnamed.length === 0,
      `not named, and supplied by this script so the rest can be read: ${unnamed.join(', ')}`,
    );
    // The one file the README names. The dev server reads it again on a change.
    writeFileSync(
      join(clone, '.env.local'),
      Object.entries(settings.all).map(([name, value]) => `${name}='${value}'\n`).join(''),
    );
    const firstId = JSON.parse(settings.all.MODEL_CATALOG)[0].id;
    const loaded = await waitFor(async () => (await get(`${APP}/api/models`)).body.includes(`"id":"${firstId}"`), { child: server, timeoutMs: 60_000 });
    if (!report.check('the running server loads the settings file', loaded)) return;

    await askFirstQueries(report, {
      cwd: clone, env, standIn, settings: settings.named,
      blocks: ['first-query', 'first-query-stream', 'agree-and-ask'], refusedIn: 'agree-and-ask',
    });
  } finally {
    if (server) await stopAndWait(server);
    await stopAndWait(connector);
    standIn.close();
  }
}

// ---------------------------------------------------------------------------
// Job 4: migrations

const JOURNAL = 'drizzle/meta/_journal.json';
const journalEntries = (root = REPO_ROOT) => JSON.parse(readFileSync(join(root, JOURNAL), 'utf8')).entries;

/** A copy of `drizzle/` that ends with the migration numbered `last`. */
export function migrationsUpTo(last, directory, root = REPO_ROOT) {
  const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'));
  const end = journal.entries.findIndex((entry) => entry.tag.startsWith(`${last}_`));
  if (end < 0) throw new Error(`no migration is numbered ${last}`);
  const entries = journal.entries.slice(0, end + 1);
  mkdirSync(join(directory, 'meta'), { recursive: true });
  for (const { tag } of entries) copyFileSync(join(root, 'drizzle', `${tag}.sql`), join(directory, `${tag}.sql`));
  writeFileSync(join(directory, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }));
  return entries;
}

/** The tables the migration files create, read from the files. */
export function migratedTables(root = REPO_ROOT) {
  return journalEntries(root).flatMap(({ tag }) => {
    const sql = readFileSync(join(root, 'drizzle', `${tag}.sql`), 'utf8').replace(/^\s*--.*$/gm, '');
    return [...sql.matchAll(/\bCREATE TABLE (?:IF NOT EXISTS )?"(\w+)"/g)].map((match) => match[1]);
  });
}

async function withClient(connectionString, work) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

/** The schema as the database holds it. */
const readSchema = (connectionString) => withClient(connectionString, async (client) => {
  const rows = async (sql) => (await client.query(sql)).rows;
  const [{ version }] = await rows('select current_setting(\'server_version\') as version');
  const [{ journal }] = await rows('select to_regclass(\'drizzle.__drizzle_migrations\') is not null as journal');
  const tables = await rows('select table_name from information_schema.tables where table_schema = \'public\' order by 1');
  const labels = await rows(
    'select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = \'visibility\' order by e.enumsortorder',
  );
  const [column] = await rows(
    'select column_default from information_schema.columns where table_schema = \'public\' and table_name = \'evidence_records\' and column_name = \'visibility\'',
  );
  return {
    version,
    applied: journal ? (await rows('select count(*)::int as n from drizzle.__drizzle_migrations'))[0].n : 0,
    tables: tables.map((row) => row.table_name),
    labels: labels.map((row) => row.enumlabel),
    visibilityDefault: column?.column_default ?? null,
  };
});

const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Made-up records in a database that stops at 0013, one under each old label. */
const OLD_RECORDS = { 'made-up-published': 'published', 'made-up-committed': 'committed' };

/** What each old label is named after 0015. */
const RENAMED = { published: 'public', committed: 'sealed' };

const insertOldRecords = (connectionString) => withClient(connectionString, async (client) => {
  const { rows: [creator] } = await client.query(
    'insert into users (github_id, display_name, github_profile_url) values ($1, $1, $1) returning id', ['made-up'],
  );
  for (const [slug, visibility] of Object.entries(OLD_RECORDS)) {
    await client.query(
      'insert into evidence_records (slug, creator_id, title, summary, model, prompt_hash, visibility) values ($1, $2, $1, $1, $1, $1, $3)',
      [slug, creator.id, visibility],
    );
  }
});

/** Every record's label, by its slug. */
const readLabels = (connectionString) => withClient(connectionString, async (client) => {
  const { rows } = await client.query('select slug, visibility::text as label from evidence_records order by slug desc');
  return Object.fromEntries(rows.map((row) => [row.slug, row.label]));
});

async function migrations(report, from) {
  if (!process.env.DATABASE_URL) throw new UsageError('DATABASE_URL is not set: an empty, throwaway database');
  if (from !== 'empty' && from !== '0013') throw new UsageError('say which database to start from: empty or 0013');
  const read = () => readSchema(process.env.DATABASE_URL);
  const env = { ...process.env };

  const empty = await read();
  console.log(`PostgreSQL ${empty.version}`);
  if (!report.check('the database starts empty', empty.tables.length === 0 && empty.applied === 0, empty.tables.join(', '))) return;

  if (from !== 'empty') {
    const work = workDirectory();
    const entries = migrationsUpTo(from, join(work, 'drizzle'));
    // drizzle-kit resolves the folder from its own working directory, this checkout.
    writeFileSync(
      join(work, 'config.ts'),
      `export default { dialect: 'postgresql', out: ${JSON.stringify(relative(REPO_ROOT, join(work, 'drizzle')))}, dbCredentials: { url: process.env.DATABASE_URL! } };\n`,
    );
    const command = `npx drizzle-kit migrate --config=${relative(REPO_ROOT, join(work, 'config.ts'))}`;
    show(`a database that stops at ${from} (not a guide command)`, command);
    await run(command, { cwd: REPO_ROOT, env });
    const partial = await read();
    if (!report.check(
      `the database stops at ${from}`,
      partial.applied === entries.length && sameSet(partial.labels, ['published', 'committed']),
      JSON.stringify(partial),
    )) return;
    await insertOldRecords(process.env.DATABASE_URL);
  }

  const before = await read();
  const block = readGuideBlock('migrate-direct');
  show('the guide\'s direct path', block);
  let migrated = await run(block, { cwd: REPO_ROOT, env });

  // Two starting points the guide says this command refuses, changing nothing.
  const major = Number.parseInt(empty.version, 10);
  if (major < 17 || from === '0013') {
    const unchanged = await read();
    show('read back from the database', JSON.stringify(unchanged, null, 2));
    report.check('the migration command alone exits non-zero, as the guide says', migrated.code !== null && migrated.code !== 0, `exit ${migrated.code}`);
    report.check('and it changes nothing', JSON.stringify(unchanged) === JSON.stringify(before), JSON.stringify(unchanged));
    if (major < 17) return;

    const steps = readGuideBlock('migrate-from-0013');
    show('the guide\'s steps for a database that stops at 0013', steps);
    migrated = await run(`set -e\n${steps}`, { cwd: REPO_ROOT, env });
  }
  report.check('the migration command exits 0', migrated.code === 0, `exit ${migrated.code}`);

  // The exit code above is not the evidence; what the database holds is.
  const after = await read();
  show('read back from the database', JSON.stringify(after, null, 2));
  if (from === '0013') {
    const labels = await readLabels(process.env.DATABASE_URL);
    const expected = Object.fromEntries(Object.entries(OLD_RECORDS).map(([slug, label]) => [slug, RENAMED[label]]));
    report.check(
      'what the database held is all there, under the new labels',
      JSON.stringify(labels) === JSON.stringify(expected),
      JSON.stringify(labels),
    );
  }
  const all = journalEntries().length;
  report.check(`all ${all} migrations are in the database's journal`, after.applied === all, `${after.applied} applied`);
  report.check(
    'the visibility type has its four labels',
    sameSet(after.labels, ['published', 'committed', 'sealed', 'public']),
    after.labels.join(', '),
  );
  report.check(
    'evidence_records.visibility defaults to public',
    after.visibilityDefault === '\'public\'::visibility',
    String(after.visibilityDefault),
  );
  const absent = migratedTables().filter((table) => !after.tables.includes(table));
  report.check('every table the migrations create exists', absent.length === 0, `absent: ${absent.join(', ')}`);
}

// ---------------------------------------------------------------------------

class UsageError extends Error {}

const JOBS = { 'bring-up': bringUp, 'object-store': objectStore, 'first-query': firstQuery, migrations };

async function main([job, ...rest]) {
  if (!Object.hasOwn(JOBS, job ?? '')) throw new UsageError(`usage: self-hosting-guides.mjs ${Object.keys(JOBS).join('|')}`);
  const report = createReport();
  // Every block the job will need is read first, so a lost marker fails in seconds.
  for (const name of JOB_BLOCKS[job]) readGuideBlock(name);
  await JOBS[job](report, ...rest);
  return report.finish();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof UsageError ? error.message : error);
      process.exit(error instanceof UsageError ? 2 : 1);
    },
  );
}
