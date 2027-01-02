/**
 * Notebook-executor driver seam (S3b P4).
 *
 * Everything `executeNotebook` asks of an execution runtime goes through this
 * interface: create a session (with a wall-clock cap), run commands in it,
 * stage files, read the executed notebook back, and tear the runtime down.
 * The surface mirrors what the pipeline actually used of `@vercel/sandbox`
 * (Sandbox.create / runCommand / writeFiles / readFileToBuffer / stop) so the
 * default driver is a relocation, not a redesign.
 *
 * Drivers sit BELOW notebook orchestration: they receive and return opaque
 * bytes and command results. The executed-notebook bytes feed evidence
 * packages, so a driver must not transform notebook content — differences
 * between runtimes are limited to what the runtimes inherently differ in
 * (instance ids, durations, python patch version, per-cell execution
 * timestamps); `scripts/executor-parity.mjs` documents and enforces that
 * list.
 *
 * Driver selection lives in `./execute.ts` (EXECUTOR_DRIVER env var,
 * mirroring the DB_DRIVER / BLOB_DRIVER patterns in `src/lib/db/index.ts`
 * and `src/lib/storage/index.ts`). Its fourth value, `none` (#547), selects
 * no driver: the instance runs no notebooks.
 */

/**
 * Notebook tooling installed alongside the pinned scientific stack in every
 * executor runtime — the container image (docker/executor/Dockerfile), the
 * sandbox snapshot (scripts/build-sandbox-snapshot.ts) and the fresh-sandbox
 * pip fallback (./execute.ts). ONE TABLE FOR BOTH EXECUTORS: every consumer
 * derives its `name==version` specs from here, and
 * `src/lib/sandbox/executor-pins.test.ts` asserts VERSION equality (not
 * names) against the image.
 *
 * PINNED, because an executed notebook's bytes come out of `nbformat` and
 * `nbconvert` and go into a signed package: two builds of an executor on
 * different days carrying different versions can sign different bytes for
 * the same inputs. A pin is what makes "the same notebook" mean the same
 * thing across builds (#450).
 *
 * The versions are the ones the reference deployment's current sandbox
 * snapshot holds, read by the operator before this table was written (Wave
 * N12 / card C7; no snapshot is rebuilt to match it). Transitive versions
 * observed in that same snapshot, recorded for the next reader and NOT
 * installed as pins here: jupyter-core 5.9.1, jupyter-client 8.8.0,
 * nbclient 0.10.4, traitlets 5.15.0, pip 26.0.1, python 3.13.1.
 */
export const EXECUTOR_TOOLING_PACKAGES = {
  jupyter: '1.1.1',
  ipykernel: '7.2.0',
  nbformat: '5.10.4',
  nbconvert: '7.17.1',
} as const;

/**
 * Major version of `@vercel/sandbox` this repository is written against, and
 * a FLOOR the installed dependency may not drift from —
 * `src/lib/sandbox/executor-pins.test.ts` reads the installed package's own
 * version and fails when its major is not this one.
 *
 * NOT to be raised here as a bookkeeping edit. Raised from 1 to 3 on
 * 2026-10-16 (#491, sprint #617 P1), with the move measured on 3.5.1 first:
 * - 3.x has no `sandboxId`, so `./vercel-sandbox.ts` stamps the sandbox's
 *   `name` into the execution extension's `sandboxId` field: still a string,
 *   its value an `sbx_…` id on 1.x and, on 3.x, the name the executor sets,
 *   `nbexec-` plus 32 lowercase hex digits (3.x's own generated names are
 *   English words, which would reach signed records);
 * - 3.x makes a sandbox persistent unless told otherwise, so every executor
 *   creation passes `persistent: false`;
 * - the `runtime` option is deprecated in 3.x, and `runtime: 'python3.13'`
 *   booted Python 3.13.1 on 3.5.1 both as the no-snapshot fallback creates it
 *   and as the snapshot-build script does;
 * - the parity fixture run through this driver on 1.10.2 and on 3.5.1 gave
 *   the same executed notebook once `scripts/executor-parity.mjs`'s masked
 *   fields were masked (`compare` exit 0); the execution extension built
 *   from each run differed only in `sandboxId` and `executionDuration_ms`,
 *   with `executedAt` (the route's clock, not the executor's) held fixed.
 *
 * Raised from 3 to 5 with the move measured first (#907): on 2027-01-01 this
 * repository's own code ran the same checks on 3.9.1 and then on 5.4.1, and
 * every check passed on both.
 * - The parity notebook ran through this driver from the snapshot then in use
 *   and, with none, from the `python3.13` runtime on 3.9.1 and from
 *   `SANDBOX_PYTHON_IMAGE` below on 5.4.1. Each way the two versions gave the
 *   same executed notebook, `executor-parity.mjs`'s fields masked, on Python
 *   3.13.1 with every pinned library at its pin.
 * - A hosted source's sandbox was created, answered, was extended, stopped,
 *   and was resumed by the next call.
 * - 5.0.0 removed the `runtime` option: `SANDBOX_PYTHON_IMAGE` replaces it.
 * - From 4.0.0 the API is `https://api.vercel.com`, no longer
 *   `https://vercel.com/api`, and Node 22.19.0 is the minimum.
 * The next major is its own issue with its own measurement.
 */
export const SANDBOX_SDK_MAJOR = 5;

/**
 * The image a fresh executor sandbox boots, and the one the snapshot is built
 * from: Python 3.13.1 on Amazon Linux 2023, the system the `python3.13`
 * runtime booted before 5.0.0 removed the `runtime` option. Measured on
 * 2027-01-01: that runtime under 3.9.1 and this image under 5.4.1 both booted
 * Python 3.13.1 on Amazon Linux 2023.12.20261217. The pinned
 * libraries are chosen for CPython 3.13 and the certificate paths
 * (`./vercel-sandbox.ts`) are Amazon Linux's, so neither the `python:3.14`
 * image (Ubuntu) nor the platform's default image fits.
 */
export const SANDBOX_PYTHON_IMAGE = 'vercel/sandbox/python:al-3.13.1';

/**
 * The AWS Lambda runtime interface client the `lambda` target of
 * docker/executor/Dockerfile installs (#530, ruling D4), pinned like the rest:
 * `./container.test.ts` holds the Dockerfile's pins to the union of this table
 * and the two above, and `./executor-pins.test.ts` holds this one to the
 * lambda stage alone. It is the function's runtime, not the notebook's: the
 * notebook runs in a subprocess the handler starts, and the executed bytes
 * come out of the pinned nbconvert.
 */
export const EXECUTOR_LAMBDA_RUNTIME_PACKAGES = {
  awslambdaric: '4.0.4',
} as const;

/**
 * `name==version` pip specs for the tooling table, in table order. Every
 * executor install path calls this rather than spelling the versions again.
 */
export function executorToolingPipSpecs(): string[] {
  return Object.entries(EXECUTOR_TOOLING_PACKAGES).map(([name, version]) => `${name}==${version}`);
}

/**
 * The keys a notebook's data steps read from their environment: the Socrata
 * app token (`fetch_socrata.py`) and the Data Commons key
 * (`fetch_data_commons.py`), in that order.
 */
export const NOTEBOOK_KEY_VARIABLES = ['SOCRATA_APP_TOKEN', 'DC_API_KEY'] as const;
export type NotebookKeyVariable = (typeof NOTEBOOK_KEY_VARIABLES)[number];

/**
 * What one notebook's run reads, as `synthesizeNotebook` states it from the
 * cells it rendered (#807). Two rules follow from it:
 *   - a notebook's sandbox reaches only the hosts its run's data steps read
 *     (`hosts`; none at all when it has no data step);
 *   - a notebook's environment holds a source's key only when its run reads
 *     that source (`credentials`).
 * `hosts` is lower-cased, unique and sorted; `credentials` is unique and
 * sorted. An executor given no reach treats it as empty: no host, no key.
 */
export interface NotebookReach {
  hosts: string[];
  credentials: NotebookKeyVariable[];
}

/**
 * Whether `host` is a plain domain name: lower-case letters, digits and
 * hyphens in two or more labels, the last starting with a letter. A host a
 * network allowlist can be given as is: no wildcard, no IP literal, no port,
 * no single label.
 */
export function isPlainHostName(host: string): boolean {
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
}

/** A single command to run inside an executor session. */
export interface ExecutorCommand {
  cmd: string;
  args: string[];
  /**
   * Env for this command. The driver merges its own runtime-specific base
   * env on top (e.g. the vercel-sandbox driver's CA-bundle TLS paths);
   * caller-provided keys win on collision.
   */
  env?: Record<string, string>;
  /** AbortSignal for the caller's wrapping timeout. */
  signal?: AbortSignal;
}

/** Result of a completed executor command (mirrors @vercel/sandbox's shape). */
export interface ExecutorCommandResult {
  exitCode: number;
  stdout(): Promise<string>;
  stderr(): Promise<string>;
}

/**
 * A booted execution runtime: a Vercel Sandbox microVM or a local container.
 * Sessions are single-use — one notebook execution, then `stop()`.
 */
export interface ExecutorSession {
  /**
   * Runtime instance id (the Vercel sandbox's name, a container id, or a
   * Lambda request id). Carried through into
   * `ExecutionResult.sandboxId` and from there into the execution-metadata
   * stamp.
   */
  readonly id: string;
  /**
   * Whether the pinned scientific stack + notebook tooling are already
   * present when the session boots. True for snapshot-booted sandboxes and
   * for the prebuilt container image; false for a fresh sandbox, where the
   * orchestrator pip-installs the stack inline.
   */
  readonly stackPreinstalled: boolean;
  runCommand(command: ExecutorCommand): Promise<ExecutorCommandResult>;
  writeFiles(
    files: ReadonlyArray<{ path: string; content: string }>,
    opts?: { signal?: AbortSignal },
  ): Promise<void>;
  /** Read a file from the session filesystem; null when it does not exist. */
  readFileToBuffer(path: string): Promise<Buffer | null>;
  /** Tear the runtime down. Idempotent-enough: callers swallow errors. */
  stop(): Promise<void>;
}

export interface CreateSessionOptions {
  /**
   * Wall-clock cap for the whole session (ms). The driver kills the runtime
   * on overrun, which surfaces as a failed in-flight command.
   */
  timeoutMs: number;
  /** Env visible to the executed notebook (the keys its run reads + caller extras). */
  env: Record<string, string>;
  /**
   * vercel-sandbox driver only: snapshot to boot from. Ignored by the
   * container driver, whose prebuilt image is the equivalent concept.
   */
  snapshotId?: string;
  /**
   * vercel-sandbox driver only: the hosts the notebook's data steps read
   * (`NotebookReach.hosts`), the only hosts its sandbox may reach once the
   * notebook is staged. Absent or empty is none: the sandbox is denied all
   * outbound access. The container's network is the operator's
   * (`EXECUTOR_CONTAINER_NETWORK`).
   */
  hosts?: readonly string[];
}

/** A driver whose runtime lives across calls: create, exec, read, stop. */
export interface SessionExecutorDriver {
  readonly name: string;
  createSession(opts: CreateSessionOptions): Promise<ExecutorSession>;
}

/**
 * One notebook, as a one-shot driver runs it (#530, ruling D1). Every field is
 * built by `executeNotebook`, which builds the same values for the session
 * path, so the argv an executed notebook comes out of is one argv whichever
 * driver runs it. A one-shot driver stages `files`, runs `command`, reads
 * `readBack`, runs `versionProbe`, and returns what they produced; it composes
 * no command of its own.
 */
export interface NotebookRun {
  /** Files to stage before the command, as `ExecutorSession.writeFiles` takes them. */
  files: ReadonlyArray<{ path: string; content: string }>;
  /** The nbconvert command, with the notebook's environment. */
  command: { cmd: string; args: string[]; env: Record<string, string> };
  /**
   * The function-held keys this run reads (`NotebookReach.credentials`): the
   * only ones the runtime adds to the notebook's environment from its own.
   */
  heldVariables: NotebookKeyVariable[];
  /** The file the command writes: the executed notebook. */
  readBack: string;
  /** The Python-version probe, run after the command. */
  versionProbe: { cmd: string; args: string[] };
  /** Wall-clock cap for the whole run (ms), as `CreateSessionOptions.timeoutMs`. */
  timeoutMs: number;
  signal?: AbortSignal;
}

/** What a one-shot run produced. `executeNotebook` interprets it as it does a session's results. */
export interface NotebookRunResult {
  /** The runtime instance id: for the lambda driver, the invocation's request id. */
  id: string;
  /** The command's exit code. */
  exitCode: number;
  /** The command's stderr; read only when `exitCode` is not 0. */
  stderr: string;
  /** The bytes at `readBack`, or null when the command wrote none. */
  executed: Buffer | null;
  /** The probe's trimmed stdout, or null when the probe failed. */
  pythonVersion: string | null;
}

/** A driver that takes a whole notebook per call: the remote shape, ADR-0023 §D. */
export interface OneShotExecutorDriver {
  readonly name: string;
  runNotebook(run: NotebookRun): Promise<NotebookRunResult>;
}

export type NotebookExecutorDriver = SessionExecutorDriver | OneShotExecutorDriver;

/**
 * The marker on a notebook's OWN failure: nbconvert ran the notebook and a
 * cell failed. Set by `nbconvertFailed` in `./execute.ts` and nowhere else, so
 * a setup failure (pip install, the container run, write or kill, the Lambda
 * wall-clock cap), which also carries `stderr`, never has it.
 *
 * `path` is how the notebook ran. On the session path (`vercel-sandbox`,
 * `container`) the app put the notebook's credentials into its environment
 * itself, so it holds the values it must remove before the reader sees the
 * traceback. On the one-shot path (`lambda`) the function adds them from its
 * own environment (`./lambda.ts`, `FUNCTION_HELD_VARIABLES`), and the app
 * cannot remove values it does not hold (#516, G0-9).
 */
export interface NotebookFailure {
  path: 'session' | 'one-shot';
}

export class NotebookExecutionError extends Error {
  readonly stderr?: string;
  readonly exitCode?: number;
  /** Present only on a notebook's own failure; see `NotebookFailure`. */
  readonly notebookFailure?: NotebookFailure;
  constructor(
    message: string,
    opts: { stderr?: string; exitCode?: number; cause?: unknown; notebookFailure?: NotebookFailure } = {},
  ) {
    super(message);
    this.name = 'NotebookExecutionError';
    this.stderr = opts.stderr;
    this.exitCode = opts.exitCode;
    if (opts.notebookFailure) this.notebookFailure = opts.notebookFailure;
    if (opts.cause) (this as { cause?: unknown }).cause = opts.cause;
  }
}

/**
 * Refused before the executor starts anything (#530, ruling D7): an executor
 * setting whose value is not of its shape, or a session cap not above the
 * per-cell limit. Also `EXECUTOR_DRIVER=none` (#547), when execution is
 * reached on an instance that runs no notebooks. A `NotebookExecutionError`, so the notebook route logs its
 * class and exit code and shows the reader the correlation-id copy, as it does
 * for `ContainerProxyUserinfoError`. The message names the variable and the
 * shape it expects, never the value: a value is corrected, not clamped, and
 * the operator who set it knows what it was.
 */
export class ExecutorSettingError extends NotebookExecutionError {
  /** The variable whose value was refused. */
  readonly variable: string;
  constructor(variable: string, message: string) {
    super(message);
    this.name = 'ExecutorSettingError';
    this.variable = variable;
  }
}
