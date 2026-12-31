import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { buildCompleteLocalVerificationPlan } from './complete-local-verification-plan.mjs';
import { RESUME_JOURNAL_KIND, readLocalResumeJournal } from './complete-local-resume-journal.mjs';
import { validLocalExecutionIdentity } from './local-execution-identity.mjs';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const validSource = (x) =>
  x !== null &&
  typeof x === 'object' &&
  ((x.kind === 'git' &&
    /^[a-f0-9]{40,64}$/.test(x.commit) &&
    typeof x.trackedClean === 'boolean') ||
    (x.kind === 'unavailable' && x.commit === null && x.trackedClean === null));
async function readBounded(root, filename, limit, retain = true) {
  const path = join(root, filename),
    before = await lstat(path);
  const sameFile = (a, b) =>
    a.isFile() &&
    b.isFile() &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs;
  if (!before.isFile() || before.size > limit)
    throw new RangeError('Invalid bounded local evidence file: ' + filename);
  const flags =
    constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0));
  const handle = await open(path, flags);
  try {
    const started = await handle.stat();
    if (!sameFile(before, started))
      throw new RangeError('Local evidence file changed before read: ' + filename);
    const chunks = [],
      hash = createHash('sha256'),
      buffer = Buffer.alloc(65536);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(buffer.length, limit - length + 1),
        null,
      );
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > limit)
        throw new RangeError('Local evidence file exceeded read budget: ' + filename);
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      if (retain) chunks.push(Buffer.from(chunk));
    }
    const after = await handle.stat(),
      named = await lstat(path);
    if (length !== before.size || !sameFile(before, after) || !sameFile(before, named))
      throw new RangeError('Local evidence file changed during read: ' + filename);
    return {
      bytes: retain ? Buffer.concat(chunks, length) : null,
      entry: { file: filename, bytes: length, sha256: hash.digest('hex') },
    };
  } finally {
    await handle.close();
  }
}
const parse = (x) => JSON.parse(x.bytes.toString('utf8'));
/** Reconstruct an integrity manifest from a fully written local-run directory.
 * This detects accidental modification or stale substituted evidence; it is
 * not a signature, remote CI attestation, or proof that the producer's source
 * identity claim is authentic without an independently expected commit. */
export async function reconstructCompleteLocalEvidenceManifest(root, expectedCommit) {
  const planFile = await readBounded(root, 'plan.json', 1000000),
    summaryFile = await readBounded(root, 'summary.json', 1000000),
    progressFile = await readBounded(root, 'progress.json', 1000000);
  const plan = parse(planFile),
    summary = parse(summaryFile),
    progress = parse(progressFile);
  const canonical = buildCompleteLocalVerificationPlan(plan.concurrency);
  if (
    plan.scope !== 'declared local package verification, not remote CI matrix' ||
    !same(plan.plan, canonical) ||
    (plan.executionIdentity !== undefined &&
      !validLocalExecutionIdentity(plan.executionIdentity)) ||
    !validSource(plan.sourceIdentity) ||
    !validSource(summary.sourceIdentityAfter) ||
    summary.sourceIdentityStable !== same(plan.sourceIdentity, summary.sourceIdentityAfter)
  )
    throw new RangeError('Local evidence plan differs from canonical scope');
  if (
    expectedCommit !== undefined &&
    (plan.sourceIdentity.kind !== 'git' ||
      plan.sourceIdentity.commit !== expectedCommit ||
      !plan.sourceIdentity.trackedClean ||
      !summary.sourceIdentityStable)
  )
    throw new RangeError('Local evidence source identity disagrees with expected clean commit');
  const results = summary.results;
  if (
    !Array.isArray(results) ||
    results.length < 1 ||
    results.length > canonical.length ||
    summary.kind !== 'complete-local-summary' ||
    summary.scope !== plan.scope ||
    summary.completed !== results.length ||
    summary.total !== canonical.length ||
    !same(progress.results, results) ||
    !same(
      progress.remaining,
      canonical.slice(results.length).map((x) => x.id),
    )
  )
    throw new RangeError('Local evidence summary or progress population differs');
  const entries = [planFile.entry, summaryFile.entry, progressFile.entry];
  let failure = false;
  for (const [index, r] of results.entries()) {
    const phase = canonical[index];
    if (
      failure ||
      r.id !== phase.id ||
      r.logFile !== phase.id + '.log' ||
      typeof r.timedOut !== 'boolean' ||
      !Number.isSafeInteger(r.durationMs) ||
      r.durationMs < 0 ||
      !(r.code === null || Number.isSafeInteger(r.code)) ||
      !(r.signal === null || typeof r.signal === 'string') ||
      !(r.spawnError === null || typeof r.spawnError === 'string')
    )
      throw new RangeError('Invalid local evidence phase order or outcome');
    const passed = r.code === 0 && r.signal === null && !r.timedOut && r.spawnError === null;
    if (r.status !== (passed ? 'passed' : 'failed'))
      throw new RangeError('Local evidence phase status contradicts outcome');
    failure = !passed;
    entries.push((await readBounded(root, phase.id + '.log', 128000000, false)).entry);
  }
  if (plan.resumeJournal !== undefined) {
    if (plan.resumeJournal !== RESUME_JOURNAL_KIND)
      throw new RangeError('Unknown complete local resume journal schema');
    const checkpoint = await readLocalResumeJournal(root, plan, plan.sourceIdentity);
    if (
      !same(
        checkpoint.receipts.map((r) => r.result),
        results,
      )
    )
      throw new RangeError('Local evidence resume journal and terminal outcomes differ');
    entries.push((await readBounded(root, 'checkpoint.json', 1000000, false)).entry);
  }
  if (plan.coverageLaneResume !== undefined) {
    if (plan.coverageLaneResume !== 'coverage-lane-resume-journal-v2')
      throw new RangeError('Unknown coverage lane resume journal schema');
    if (results.some((r) => r.id === 'coverage' && r.status === 'passed'))
      entries.push(
        (
          await readBounded(
            root,
            'coverage-lane-checkpoint/coverage-checkpoint.json',
            16000000,
            false,
          )
        ).entry,
      );
  }
  const complete = results.length === canonical.length && !failure;
  if (
    summary.status !==
      (!summary.sourceIdentityStable
        ? 'source-identity-changed'
        : complete
          ? 'complete-success'
          : 'failed-or-incomplete') ||
    (!complete && !failure)
  )
    throw new RangeError('Local evidence terminal status differs');
  return {
    kind: 'complete-local-integrity-manifest-v1',
    status: summary.status,
    sourceIdentity: plan.sourceIdentity,
    sourceIdentityAfter: summary.sourceIdentityAfter,
    sourceIdentityStable: summary.sourceIdentityStable,
    ...(plan.executionIdentity === undefined ? {} : { executionIdentity: plan.executionIdentity }),
    concurrency: plan.concurrency,
    completed: results.length,
    total: canonical.length,
    files: entries,
    scope: 'local evidence byte integrity, not signed or remote CI attestation',
  };
}
export async function verifyCompleteLocalEvidenceManifest(root, expectedCommit) {
  const actual = await reconstructCompleteLocalEvidenceManifest(root, expectedCommit);
  const declared = parse(await readBounded(root, 'manifest.json', 1000000));
  if (!same(actual, declared))
    throw new RangeError('Local evidence manifest does not match current bytes');
  return actual;
}
