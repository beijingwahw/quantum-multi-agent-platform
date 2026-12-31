import { runLocalVerificationPhase } from './complete-local-phase-runner.mjs';
import { spawnSync } from 'node:child_process';
import { reconstructCompleteLocalEvidenceManifest } from './complete-local-evidence-manifest.mjs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildCompleteLocalVerificationPlan,
  verificationEnvironment,
} from './complete-local-verification-plan.mjs';
const [concurrencyText, outputArg, ...extra] = process.argv.slice(2);
if (extra.length)
  throw new Error(
    'Usage: npm run verify:complete-local -- [concurrency 1..4] [new evidence directory]',
  );
const concurrency = concurrencyText === undefined ? 2 : Number(concurrencyText),
  plan = buildCompleteLocalVerificationPlan(concurrency),
  root = outputArg ? resolve(outputArg) : await mkdtemp(join(tmpdir(), 'qma-complete-local-'));
if (outputArg) await mkdir(root, { recursive: false });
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
const sourceIdentity = readSourceIdentity();
await writeFile(
  join(root, 'plan.json'),
  JSON.stringify(
    {
      scope: 'declared local package verification, not remote CI matrix',
      concurrency,
      plan,
      sourceIdentity,
    },
    null,
    2,
  ),
);
const results = [];
console.log(
  JSON.stringify({
    kind: 'complete-local-plan',
    evidenceDirectory: root,
    phases: plan.map((x) => x.id),
  }),
);
for (const phase of plan) {
  const result = {
    ...(await runLocalVerificationPhase({
      id: phase.id,
      args: command(phase),
      cwd: process.cwd(),
      env: verificationEnvironment(process.env, phase.env),
      timeoutMs: phase.timeoutMs,
      logPath: logPath(phase.id),
    })),
    logFile: phase.id + '.log',
  };
  results.push(result);
  console.log(JSON.stringify({ kind: 'complete-local-phase', ...result }));
  await writeFile(
    join(root, 'progress.json'),
    JSON.stringify({ results, remaining: plan.slice(results.length).map((x) => x.id) }, null, 2),
  );
  if (result.status !== 'passed') break;
}
const sourceIdentityAfter = readSourceIdentity(),
  sourceIdentityStable = JSON.stringify(sourceIdentity) === JSON.stringify(sourceIdentityAfter),
  allPhasesPassed = results.length === plan.length && results.every((x) => x.status === 'passed'),
  complete = allPhasesPassed && sourceIdentityStable,
  summary = {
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
    scope: 'declared local package verification, not remote CI matrix',
  };
await writeFile(join(root, 'summary.json'), JSON.stringify(summary, null, 2));
const manifest = await reconstructCompleteLocalEvidenceManifest(root);
await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
console.log(JSON.stringify(summary));
if (!complete) process.exitCode = 1;
