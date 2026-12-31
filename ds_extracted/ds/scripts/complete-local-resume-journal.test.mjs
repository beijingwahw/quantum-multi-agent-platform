import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCompleteLocalVerificationPlan } from './complete-local-verification-plan.mjs';
import {
  RESUME_JOURNAL_KIND,
  createLocalResumeJournal,
  readLocalResumeJournal,
  appendLocalPhaseReceipt,
  claimLocalResumeOwner,
  assertLocalResumeOwner,
  preserveInterruptedLocalLog,
  atomicLocalEvidenceJson,
} from './complete-local-resume-journal.mjs';
import {
  reconstructCompleteLocalEvidenceManifest,
  verifyCompleteLocalEvidenceManifest,
} from './complete-local-evidence-manifest.mjs';
const source = { kind: 'git', commit: 'a'.repeat(40), trackedClean: true },
  scope = 'declared local package verification, not remote CI matrix',
  plan = {
    scope,
    concurrency: 2,
    plan: buildCompleteLocalVerificationPlan(2),
    sourceIdentity: source,
    resumeJournal: RESUME_JOURNAL_KIND,
  };
const outcome = (phase, code = 0) => ({
  id: phase.id,
  code,
  signal: null,
  timedOut: false,
  spawnError: null,
  durationMs: 1,
  status: code === 0 ? 'passed' : 'failed',
  logFile: phase.id + '.log',
});
const init = async (root) => {
  await writeFile(join(root, 'plan.json'), JSON.stringify(plan), { flag: 'wx' });
  return createLocalResumeJournal(root, plan);
};
test('resume accepts only same clean commit, completed ordered receipts and matching log bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qma-resume-receipts-'));
  try {
    let journal = await init(root);
    const row = outcome(plan.plan[0]);
    await writeFile(join(root, row.logFile), 'verified static evidence');
    journal = await appendLocalPhaseReceipt(root, plan, journal, row, source, source);
    const resumed = await readLocalResumeJournal(root, plan, source, { resume: true });
    assert.deepEqual(
      resumed.receipts.map((x) => x.result),
      [row],
    );
    assert.equal((await readdir(root)).includes('summary.json'), false);
    assert.equal((await readdir(root)).includes('manifest.json'), false);
    await assert.rejects(
      () =>
        readLocalResumeJournal(root, plan, { ...source, commit: 'b'.repeat(40) }, { resume: true }),
      /source identity/,
    );
    await assert.rejects(
      () =>
        readLocalResumeJournal(root, plan, { ...source, trackedClean: false }, { resume: true }),
      /source identity/,
    );
    await assert.rejects(
      () => appendLocalPhaseReceipt(root, plan, journal, outcome(plan.plan[2]), source, source),
      /order/,
    );
    const old = await claimLocalResumeOwner(root),
      next = await claimLocalResumeOwner(root);
    await assert.rejects(() => assertLocalResumeOwner(root, old), /superseded/);
    await assertLocalResumeOwner(root, next);
    await writeFile(join(root, 'dist-smoke.log'), 'unfinished');
    await preserveInterruptedLocalLog(root, 'dist-smoke.log');
    assert.ok((await readdir(root)).some((x) => x.startsWith('dist-smoke.log.interrupted-')));
    assert.equal((await readdir(root)).includes('dist-smoke.log'), false);
    assert.equal(
      (await readLocalResumeJournal(root, plan, source, { resume: true })).receipts.length,
      1,
    );
    await writeFile(join(root, row.logFile), 'tampered');
    await assert.rejects(
      () => readLocalResumeJournal(root, plan, source, { resume: true }),
      /altered/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('recorded failed phase cannot be retried by resume', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qma-resume-failure-'));
  try {
    const journal = await init(root),
      row = outcome(plan.plan[0], 1);
    await writeFile(join(root, row.logFile), 'failure');
    const updated = await appendLocalPhaseReceipt(root, plan, journal, row, source, source);
    assert.equal(updated.receipts[0].result.status, 'failed');
    await assert.rejects(
      () => readLocalResumeJournal(root, plan, source, { resume: true }),
      /terminal/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('new complete manifest binds checkpoint bytes and refuses truncated or altered journal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qma-resume-manifest-'));
  try {
    let journal = await init(root);
    const results = [];
    for (const phase of plan.plan) {
      const row = outcome(phase);
      await writeFile(join(root, row.logFile), phase.id + ' output');
      journal = await appendLocalPhaseReceipt(root, plan, journal, row, source, source);
      results.push(row);
    }
    await atomicLocalEvidenceJson(root, 'summary.json', {
      kind: 'complete-local-summary',
      status: 'complete-success',
      sourceIdentityAfter: source,
      sourceIdentityStable: true,
      completed: results.length,
      total: results.length,
      results,
      scope,
    });
    await atomicLocalEvidenceJson(root, 'progress.json', { results, remaining: [] });
    const manifest = await reconstructCompleteLocalEvidenceManifest(root, source.commit);
    assert.ok(manifest.files.some((x) => x.file === 'checkpoint.json'));
    await atomicLocalEvidenceJson(root, 'manifest.json', manifest);
    assert.equal(
      (await verifyCompleteLocalEvidenceManifest(root, source.commit)).status,
      'complete-success',
    );
    const original = await readFile(join(root, 'checkpoint.json'), 'utf8');
    await atomicLocalEvidenceJson(root, 'checkpoint.json', {
      ...journal,
      receipts: journal.receipts.slice(0, -1),
    });
    await assert.rejects(
      () => verifyCompleteLocalEvidenceManifest(root, source.commit),
      /journal and terminal outcomes/,
    );
    await writeFile(join(root, 'checkpoint.json'), original + '\n');
    await assert.rejects(
      () => verifyCompleteLocalEvidenceManifest(root, source.commit),
      /current bytes/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
