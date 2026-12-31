import { createHash, randomUUID } from 'node:crypto';
import { lstat, open, rename, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';

export const RESUME_JOURNAL_KIND = 'complete-local-resume-journal-v1';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const cleanGit = (x) =>
  x?.kind === 'git' && /^[a-f0-9]{40,64}$/.test(x.commit) && x.trackedClean === true;
const isMissing = (e) => e?.code === 'ENOENT';
export async function localEvidenceExists(root, name) {
  try {
    await lstat(join(root, name));
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}
async function boundedBytes(root, name, maxBytes) {
  // Only names chosen by canonical plan/runner, never paths from a receipt.
  const path = join(root, name),
    before = await lstat(path);
  if (!before.isFile() || before.size > maxBytes)
    throw new RangeError('Invalid bounded resume evidence ' + name);
  const handle = await open(
    path,
    constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0)),
  );
  try {
    const during = await handle.stat();
    const equal = (a, b) =>
      a.isFile() &&
      b.isFile() &&
      a.dev === b.dev &&
      a.ino === b.ino &&
      a.size === b.size &&
      a.mtimeMs === b.mtimeMs &&
      a.ctimeMs === b.ctimeMs;
    if (!equal(before, during)) throw new RangeError('Resume evidence changed before read ' + name);
    const bytes = await handle.readFile();
    const after = await handle.stat(),
      named = await lstat(path);
    if (
      bytes.length !== before.size ||
      bytes.length > maxBytes ||
      !equal(before, after) ||
      !equal(before, named)
    )
      throw new RangeError('Resume evidence changed during read ' + name);
    return bytes;
  } finally {
    await handle.close();
  }
}
export async function hashLocalPhaseLog(root, name) {
  const bytes = await boundedBytes(root, name, 128000000);
  return { file: name, bytes: bytes.length, sha256: hash(bytes) };
}
const readJson = async (root, name) =>
  JSON.parse((await boundedBytes(root, name, 1000000)).toString('utf8'));
/** Atomic replacement within this evidence directory; an interrupted write
 * leaves either the prior complete receipt or the new complete receipt. */
export async function atomicLocalEvidenceJson(root, name, value) {
  const tmp = join(root, name + '.' + randomUUID() + '.tmp');
  await writeFile(tmp, JSON.stringify(value, null, 2), { flag: 'wx' });
  await rename(tmp, join(root, name));
}
export async function createLocalResumeJournal(root, plan) {
  const bytes = await boundedBytes(root, 'plan.json', 1000000);
  if (!same(JSON.parse(bytes.toString('utf8')), plan))
    throw new RangeError('Resume plan bytes differ');
  const journal = {
    kind: RESUME_JOURNAL_KIND,
    planSha256: hash(bytes),
    sourceIdentity: plan.sourceIdentity,
    receipts: [],
  };
  await atomicLocalEvidenceJson(root, 'checkpoint.json', journal);
  return journal;
}
/** Verify immutable completed phase receipts, exact canonical order,
 * log bytes and stable source identity. A recorded failure is terminal:
 * no resume may rerun it or turn it into a successful phase. */
export async function readLocalResumeJournal(root, plan, currentSource, { resume = false } = {}) {
  const bytes = await boundedBytes(root, 'plan.json', 1000000),
    journal = await readJson(root, 'checkpoint.json');
  if (
    !same(JSON.parse(bytes.toString('utf8')), plan) ||
    journal.kind !== RESUME_JOURNAL_KIND ||
    journal.planSha256 !== hash(bytes) ||
    !same(journal.sourceIdentity, plan.sourceIdentity) ||
    !Array.isArray(journal.receipts) ||
    journal.receipts.length > plan.plan.length ||
    !same(currentSource, plan.sourceIdentity) ||
    (resume && !cleanGit(currentSource))
  )
    throw new RangeError('Resume journal source identity or canonical plan differs');
  let failure = false;
  for (const [i, receipt] of journal.receipts.entries()) {
    const phase = plan.plan[i],
      result = receipt.result,
      passed =
        result?.code === 0 &&
        result.signal === null &&
        !result.timedOut &&
        result.spawnError === null;
    if (
      failure ||
      !result ||
      result.id !== phase.id ||
      result.logFile !== phase.id + '.log' ||
      typeof result.timedOut !== 'boolean' ||
      !(result.code === null || Number.isSafeInteger(result.code)) ||
      !(result.signal === null || typeof result.signal === 'string') ||
      !(result.spawnError === null || typeof result.spawnError === 'string') ||
      !Number.isSafeInteger(result.durationMs) ||
      result.durationMs < 0 ||
      result.status !== (passed ? 'passed' : 'failed') ||
      !same(receipt.sourceIdentityBefore, currentSource) ||
      !same(receipt.sourceIdentityAfter, currentSource) ||
      !same(receipt.log, await hashLocalPhaseLog(root, phase.id + '.log'))
    )
      throw new RangeError('Invalid or altered completed local phase receipt ' + phase.id);
    failure = !passed;
  }
  if (resume && failure)
    throw new RangeError('Recorded local phase failure is terminal; resume cannot retry it');
  return journal;
}
export async function appendLocalPhaseReceipt(
  root,
  plan,
  journal,
  result,
  sourceBefore,
  sourceAfter,
) {
  if (!same(sourceBefore, plan.sourceIdentity) || !same(sourceAfter, plan.sourceIdentity))
    throw new RangeError('Local source identity changed before or after phase');
  const current = await readLocalResumeJournal(root, plan, sourceBefore);
  if (!same(current, journal)) throw new RangeError('Local resume journal changed while phase ran');
  const next = plan.plan[journal.receipts.length];
  if (!next || result.id !== next.id || result.logFile !== next.id + '.log')
    throw new RangeError('Local phase receipt order differs');
  const nextJournal = {
    ...journal,
    receipts: [
      ...journal.receipts,
      {
        result,
        sourceIdentityBefore: sourceBefore,
        sourceIdentityAfter: sourceAfter,
        log: await hashLocalPhaseLog(root, result.logFile),
      },
    ],
  };
  await atomicLocalEvidenceJson(root, 'checkpoint.json', nextJournal);
  return await readLocalResumeJournal(root, plan, sourceAfter);
}
/** Unique owner inhibits a previous interrupted runner from starting or
 * committing another phase after an explicit resume. This is a local
 * accidental-concurrency guard, not a distributed locking service. */
export async function claimLocalResumeOwner(root) {
  const token = randomUUID();
  await atomicLocalEvidenceJson(root, 'owner.json', { token });
  return token;
}
export async function assertLocalResumeOwner(root, token) {
  const owner = await readJson(root, 'owner.json');
  if (owner.token !== token) throw new RangeError('Local verification invocation is superseded');
}
/** Uncommitted phase log is never counted. Preserve it before re-running. */
export async function preserveInterruptedLocalLog(root, canonical) {
  if (await localEvidenceExists(root, canonical))
    await rename(join(root, canonical), join(root, canonical + '.interrupted-' + randomUUID()));
}
