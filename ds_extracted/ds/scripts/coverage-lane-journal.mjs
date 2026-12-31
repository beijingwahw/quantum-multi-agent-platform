import { createHash, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { mkdir, lstat, open, readdir, readFile } from 'node:fs/promises';
import { constants, openSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { summarizeCoverageRun } from './coverage-run-evidence.mjs';
import {
  atomicLocalEvidenceJson,
  localEvidenceExists,
  claimLocalResumeOwner,
  assertLocalResumeOwner,
} from './complete-local-resume-journal.mjs';
import {
  captureLocalExecutionIdentity,
  assertMatchingLocalExecutionIdentity,
  assertFrozenCoverageInputs,
} from './local-execution-identity.mjs';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  kind = 'coverage-lane-resume-journal-v2';
const tokenName = (name) => /^lane-[0-9a-f-]{36}$/.test(name);
const rawName = (name) => /^coverage-[A-Za-z0-9_.-]+\.json$/.test(name) && name.length <= 256;
const fileSame = (a, b) =>
  a.isFile() &&
  b.isFile() &&
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.mtimeMs === b.mtimeMs &&
  a.ctimeMs === b.ctimeMs;
const sameSource = (root, expected) => {
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 10000 }),
    head = git(['rev-parse', 'HEAD']),
    status = git(['status', '--porcelain', '--untracked-files=no']);
  if (
    !/^[a-f0-9]{40,64}$/.test(expected) ||
    head.status !== 0 ||
    status.status !== 0 ||
    head.stdout.trim() !== expected ||
    status.stdout.trim() !== ''
  )
    throw new RangeError('Coverage lane checkpoint requires original clean expected commit');
};
/** Bounded byte identity without following symlinks or buffering whole
 * native V8 artifacts in memory. */
export async function hashCoverageLaneFile(directory, name, maxBytes = 128000000) {
  const path = join(directory, name),
    before = await lstat(path);
  if (!before.isFile() || before.size > maxBytes)
    throw new RangeError('Invalid bounded coverage lane file ' + name);
  const h = await open(
    path,
    constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0)),
  );
  try {
    if (!fileSame(before, await h.stat()))
      throw new RangeError('Coverage lane file changed before read');
    const hash = createHash('sha256'),
      buffer = Buffer.alloc(65536);
    let size = 0;
    for (;;) {
      const { bytesRead } = await h.read(
        buffer,
        0,
        Math.min(buffer.length, maxBytes - size + 1),
        null,
      );
      if (!bytesRead) break;
      size += bytesRead;
      if (size > maxBytes) throw new RangeError('Coverage lane file exceeded byte cap');
      hash.update(buffer.subarray(0, bytesRead));
    }
    if (
      size !== before.size ||
      !fileSame(before, await h.stat()) ||
      !fileSame(before, await lstat(path))
    )
      throw new RangeError('Coverage lane file changed during read');
    return { name, bytes: size, sha256: hash.digest('hex') };
  } finally {
    await h.close();
  }
}
async function rawList(directory) {
  const names = (await readdir(directory))
    .filter((name) => /^coverage-.*\.json$/.test(name))
    .sort();
  if (names.some((name) => !rawName(name)))
    throw new RangeError('Unexpected native coverage artifact filename');
  if (names.length > 100000)
    throw new RangeError('Coverage lane raw report population exceeds bound');
  const rows = [];
  let total = 0;
  for (const name of names) {
    const row = await hashCoverageLaneFile(directory, name);
    total += row.bytes;
    if (total > 16000000000) throw new RangeError('Coverage lane raw bytes exceed bound');
    rows.push(row);
  }
  return rows;
}
async function readJournal(root) {
  const path = join(root, 'coverage-checkpoint.json'),
    m = await lstat(path);
  if (!m.isFile() || m.size > 16000000) throw new RangeError('Invalid coverage checkpoint bytes');
  const bytes = await readFile(path);
  if (bytes.length !== m.size || bytes.length > 16000000 || !fileSame(m, await lstat(path)))
    throw new RangeError('Coverage checkpoint changed while reading');
  return JSON.parse(bytes.toString('utf8'));
}
/** Verify exact original plan, source, every completed lane log and
 * every native artifact. No artifact from an uncommitted lane or other
 * logical attempt can appear in the collection directory list. */
export async function verifyCoverageLaneJournal({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
}) {
  sameSource(root, expectedCommit);
  assertFrozenCoverageInputs(root, manifest);
  const journal = await readJournal(checkpointRoot);
  assertMatchingLocalExecutionIdentity(
    journal.executionIdentity,
    await captureLocalExecutionIdentity(root),
  );
  if (
    journal.kind !== kind ||
    journal.expectedCommit !== expectedCommit ||
    !same(journal.manifest, manifest) ||
    !Array.isArray(journal.receipts) ||
    journal.receipts.length > manifest.timing.length + 2 * manifest.lanes.length + 1
  )
    throw new RangeError('Coverage lane checkpoint plan or source differs');
  const events = journal.receipts.map((x) => x.event),
    summary = summarizeCoverageRun(manifest, events, null),
    directories = new Set();
  for (const item of journal.receipts) {
    const e = item.event;
    if (e.kind === 'coverage-artifact-retry') {
      if (item.directory !== null || item.log !== null || item.raw !== null)
        throw new RangeError('Coverage retry receipt cannot include raw artifacts');
      continue;
    }
    if (
      !tokenName(item.directory) ||
      directories.has(item.directory) ||
      typeof e.spawnError !== 'boolean' ||
      !(e.signal === null || typeof e.signal === 'string') ||
      !(e.code === null || Number.isInteger(e.code))
    )
      throw new RangeError('Invalid coverage lane receipt identity');
    directories.add(item.directory);
    const directory = join(checkpointRoot, item.directory),
      metadata = await lstat(directory);
    if (!metadata.isDirectory() || metadata.isSymbolicLink())
      throw new RangeError('Coverage lane receipt directory invalid');
    if (!same(item.log, await hashCoverageLaneFile(directory, 'output.log')))
      throw new RangeError('Coverage lane log altered');
    if (e.kind === 'coverage-timing-result') {
      if (item.raw !== null)
        throw new RangeError('Uninstrumented timing receipt contains raw artifacts');
    } else {
      const native = join(directory, 'raw'),
        rawMetadata = await lstat(native);
      if (
        !rawMetadata.isDirectory() ||
        rawMetadata.isSymbolicLink() ||
        !same(item.raw, await rawList(native))
      )
        throw new RangeError('Coverage lane raw artifacts altered');
    }
  }
  if (journal.final !== null) summarizeCoverageRun(manifest, events, journal.final);
  return { journal, events, summary };
}
export async function initializeCoverageLaneJournal({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
}) {
  sameSource(root, expectedCommit);
  assertFrozenCoverageInputs(root, manifest);
  const executionIdentity = await captureLocalExecutionIdentity(root);
  await mkdir(checkpointRoot, { recursive: true });
  if (!(await localEvidenceExists(checkpointRoot, 'coverage-checkpoint.json')))
    await atomicLocalEvidenceJson(checkpointRoot, 'coverage-checkpoint.json', {
      kind,
      expectedCommit,
      manifest,
      executionIdentity,
      receipts: [],
      final: null,
    });
  return verifyCoverageLaneJournal({ root, checkpointRoot, expectedCommit, manifest });
}
/** One completed child lane receipt. A new isolated raw directory is
 * used on every invocation; a killed child's directory never enters
 * the journal. Recorded failing lanes retain their original outcomes. */
export async function runCoverageLaneReceipt({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
  args,
  event,
  env,
  owner,
}) {
  sameSource(root, expectedCommit);
  assertFrozenCoverageInputs(root, manifest);
  assertMatchingLocalExecutionIdentity(
    (await readJournal(checkpointRoot)).executionIdentity,
    await captureLocalExecutionIdentity(root, env),
  );
  await assertLocalResumeOwner(checkpointRoot, owner);
  const directory = 'lane-' + randomUUID(),
    path = join(checkpointRoot, directory);
  await mkdir(path);
  const instrumented = event.kind === 'coverage-lane-result',
    raw = join(path, 'raw');
  if (instrumented) await mkdir(raw);
  const childEnv = { ...env };
  delete childEnv.QMA_COVERAGE_LANE_CHECKPOINT_DIR;
  delete childEnv.QMA_COVERAGE_EXPECTED_COMMIT;
  delete childEnv.NODE_TEST_CONTEXT;
  if (instrumented) childEnv.NODE_V8_COVERAGE = resolve(raw);
  else delete childEnv.NODE_V8_COVERAGE;
  const fd = openSync(join(path, 'output.log'), 'wx');
  let result;
  try {
    result = spawnSync(process.execPath, args, {
      cwd: root,
      env: childEnv,
      stdio: ['ignore', fd, fd],
    });
  } finally {
    closeSync(fd);
  }
  await assertLocalResumeOwner(checkpointRoot, owner);
  sameSource(root, expectedCommit);
  return {
    event: {
      ...event,
      code: result.status,
      signal: result.signal,
      spawnError: !!result.error,
      planDigest: manifest.planDigest,
    },
    directory,
    log: await hashCoverageLaneFile(path, 'output.log'),
    raw: instrumented ? await rawList(raw) : null,
  };
}
export async function appendCoverageLaneReceipt({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
  journal,
  receipt,
  owner,
}) {
  await assertLocalResumeOwner(checkpointRoot, owner);
  sameSource(root, expectedCommit);
  assertFrozenCoverageInputs(root, manifest);
  const current = await readJournal(checkpointRoot);
  assertMatchingLocalExecutionIdentity(
    current.executionIdentity,
    await captureLocalExecutionIdentity(root),
  );
  if (!same(current, journal) || journal.final !== null)
    throw new RangeError('Coverage lane receipt history changed or terminal');
  const next = { ...journal, receipts: [...journal.receipts, receipt] };
  summarizeCoverageRun(
    manifest,
    next.receipts.map((x) => x.event),
    null,
  );
  await atomicLocalEvidenceJson(checkpointRoot, 'coverage-checkpoint.json', next);
  return next;
}
export async function finalizeCoverageLaneJournal({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
  journal,
  final,
  owner,
}) {
  await assertLocalResumeOwner(checkpointRoot, owner);
  sameSource(root, expectedCommit);
  assertFrozenCoverageInputs(root, manifest);
  const current = await readJournal(checkpointRoot);
  assertMatchingLocalExecutionIdentity(
    current.executionIdentity,
    await captureLocalExecutionIdentity(root),
  );
  if (!same(current, journal) || (journal.final !== null && !same(journal.final, final)))
    throw new RangeError('Coverage lane final result changed or terminal mismatch');
  summarizeCoverageRun(
    manifest,
    journal.receipts.map((x) => x.event),
    final,
  );
  const next = { ...journal, final };
  await atomicLocalEvidenceJson(checkpointRoot, 'coverage-checkpoint.json', next);
  return next;
}
export function coverageLaneRawDirectories(checkpointRoot, journal, attempt) {
  return journal.receipts
    .filter(
      (x) =>
        x.event.kind === 'coverage-lane-result' &&
        x.event.attempt === attempt &&
        x.event.code === 0 &&
        x.event.signal === null &&
        !x.event.spawnError,
    )
    .map((x) => join(checkpointRoot, x.directory, 'raw'));
}
export { claimLocalResumeOwner };
