import { runLocalVerificationPhase } from './complete-local-phase-runner.mjs';
import { spawnSync } from 'node:child_process';
import { reconstructCompleteLocalEvidenceManifest } from './complete-local-evidence-manifest.mjs';
import { mkdir, mkdtemp, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildCompleteLocalVerificationPlan,
  verificationEnvironment,
} from './complete-local-verification-plan.mjs';
import {
  RESUME_JOURNAL_KIND,
  localEvidenceExists,
  atomicLocalEvidenceJson,
  createLocalResumeJournal,
  readLocalResumeJournal,
  appendLocalPhaseReceipt,
  claimLocalResumeOwner,
  assertLocalResumeOwner,
  preserveInterruptedLocalLog,
} from './complete-local-resume-journal.mjs';
import {
  captureLocalExecutionIdentity,
  assertMatchingLocalExecutionIdentity,
} from './local-execution-identity.mjs';
const [concurrencyText, outputArg, ...extra] = process.argv.slice(2);
const resume = extra.includes('--resume'),
  limitArgs = extra.filter((x) => x.startsWith('--max-phases=')),
  unknown = extra.filter((x) => x !== '--resume' && !x.startsWith('--max-phases='));
const limit = limitArgs.length ? Number(limitArgs[0].slice('--max-phases='.length)) : Infinity;
if (
  unknown.length ||
  extra.filter((x) => x === '--resume').length > 1 ||
  limitArgs.length > 1 ||
  (limitArgs.length && (!Number.isSafeInteger(limit) || limit < 1 || limit > 7)) ||
  (resume && !outputArg)
)
  throw new Error(
    'Usage: npm run verify:complete-local -- [concurrency 1..4] [evidence directory] [--resume] [--max-phases=1..7]',
  );
const concurrency = concurrencyText === undefined ? 2 : Number(concurrencyText),
  plan = buildCompleteLocalVerificationPlan(concurrency),
  root = outputArg ? resolve(outputArg) : await mkdtemp(join(tmpdir(), 'qma-complete-local-'));
if (outputArg && !resume) await mkdir(root, { recursive: false });
const npmCli = process.env.npm_execpath;
if (!npmCli)
  throw new Error('Run complete local verification through npm to resolve the current npm CLI');
const logPath = (id) => join(root, id + '.log'),
  command = (phase) =>
    phase.kind === 'npm'
      ? [npmCli, ...phase.args]
      : phase.kind === 'evidence'
        ? [
            npmCli,
            'run',
            'verify:test-run-evidence',
            '--',
            phase.evidenceKind,
            logPath(phase.sourceId),
          ]
        : phase.args;
const git = (args) =>
  spawnSync('git', args, { cwd: process.cwd(), encoding: 'utf8', timeout: 10000 });
const readSourceIdentity = () => {
  const revision = git(['rev-parse', 'HEAD']),
    tracked = git(['status', '--porcelain', '--untracked-files=no']);
  return revision.status === 0 &&
    tracked.status === 0 &&
    /^[a-f0-9]{40,64}$/.test(revision.stdout.trim())
    ? { kind: 'git', commit: revision.stdout.trim(), trackedClean: tracked.stdout.trim() === '' }
    : { kind: 'unavailable', commit: null, trackedClean: null };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  sourceIdentity = readSourceIdentity(),
  executionIdentity = await captureLocalExecutionIdentity(process.cwd()),
  planIdentity = {
    scope: 'declared local package verification, not remote CI matrix',
    concurrency,
    plan,
    sourceIdentity,
    executionIdentity,
    resumeJournal: RESUME_JOURNAL_KIND,
    ...(sourceIdentity.kind === 'git' && sourceIdentity.trackedClean
      ? { coverageLaneResume: 'coverage-lane-resume-journal-v2' }
      : {}),
  };
let journal;
if (resume) {
  if (
    (await localEvidenceExists(root, 'summary.json')) ||
    (await localEvidenceExists(root, 'manifest.json'))
  )
    throw new RangeError('Terminal local evidence cannot be resumed');
  journal = await readLocalResumeJournal(root, planIdentity, sourceIdentity, { resume: true });
} else {
  await writeFile(join(root, 'plan.json'), JSON.stringify(planIdentity, null, 2), { flag: 'wx' });
  journal = await createLocalResumeJournal(root, planIdentity);
}
const owner = await claimLocalResumeOwner(root),
  results = journal.receipts.map((x) => x.result),
  initial = results.length;
const progress = () =>
  atomicLocalEvidenceJson(root, 'progress.json', {
    results,
    remaining: plan.slice(results.length).map((x) => x.id),
  });
await progress();
console.log(
  JSON.stringify({
    kind: 'complete-local-plan',
    evidenceDirectory: root,
    phases: plan.map((x) => x.id),
    resumedCompletedPhases: initial,
  }),
);
for (const phase of plan.slice(initial)) {
  if (results.length - initial >= limit) break;
  await assertLocalResumeOwner(root, owner);
  assertMatchingLocalExecutionIdentity(
    executionIdentity,
    await captureLocalExecutionIdentity(process.cwd()),
  );
  const sourceBefore = readSourceIdentity();
  if (!same(sourceIdentity, sourceBefore))
    throw new RangeError('Local verification source changed before phase');
  const canonical = phase.id + '.log',
    attempt = canonical + '.attempt-' + randomUUID();
  // Canonical log from a previously interrupted uncommitted phase is
  // preserved. A fresh attempt writes a unique file, never overwrites.
  await preserveInterruptedLocalLog(root, canonical);
  const explicitPhaseEnv =
    phase.id === 'coverage' && sourceIdentity.kind === 'git' && sourceIdentity.trackedClean
      ? {
          ...phase.env,
          QMA_COVERAGE_LANE_CHECKPOINT_DIR: join(root, 'coverage-lane-checkpoint'),
          QMA_COVERAGE_EXPECTED_COMMIT: sourceIdentity.commit,
        }
      : phase.env;
  const result = {
    ...(await runLocalVerificationPhase({
      id: phase.id,
      args: command(phase),
      cwd: process.cwd(),
      env: verificationEnvironment(process.env, explicitPhaseEnv),
      timeoutMs: phase.timeoutMs,
      logPath: join(root, attempt),
    })),
    logFile: canonical,
  };
  await assertLocalResumeOwner(root, owner);
  assertMatchingLocalExecutionIdentity(
    executionIdentity,
    await captureLocalExecutionIdentity(process.cwd()),
  );
  const sourceAfter = readSourceIdentity();
  if (!same(sourceIdentity, sourceAfter))
    throw new RangeError('Local verification source changed during phase');
  await rename(join(root, attempt), join(root, canonical));
  journal = await appendLocalPhaseReceipt(
    root,
    planIdentity,
    journal,
    result,
    sourceBefore,
    sourceAfter,
  );
  results.push(result);
  await progress();
  console.log(JSON.stringify({ kind: 'complete-local-phase', ...result }));
  if (result.status !== 'passed') break;
}
const sourceIdentityAfter = readSourceIdentity(),
  sourceIdentityStable = same(sourceIdentity, sourceIdentityAfter),
  allPhasesPassed = results.length === plan.length && results.every((x) => x.status === 'passed'),
  complete = allPhasesPassed && sourceIdentityStable;
if (
  results.length < plan.length &&
  results.every((x) => x.status === 'passed') &&
  sourceIdentityStable
) {
  // A paused checkpoint is NOT complete evidence. No summary or
  // manifest is produced and no exact publish guard may accept it.
  console.log(
    JSON.stringify({
      kind: 'complete-local-paused',
      status: 'checkpoint-only-not-complete',
      completed: results.length,
      total: plan.length,
      evidenceDirectory: root,
    }),
  );
} else {
  await assertLocalResumeOwner(root, owner);
  const summary = {
    kind: 'complete-local-summary',
    status: !sourceIdentityStable
      ? 'source-identity-changed'
      : complete
        ? 'complete-success'
        : 'failed-or-incomplete',
    sourceIdentityAfter,
    sourceIdentityStable,
    completed: results.length,
    total: plan.length,
    results,
    scope: planIdentity.scope,
  };
  await writeFile(join(root, 'summary.json'), JSON.stringify(summary, null, 2), { flag: 'wx' });
  const manifest = await reconstructCompleteLocalEvidenceManifest(root);
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  console.log(JSON.stringify(summary));
  if (!complete) process.exitCode = 1;
}
