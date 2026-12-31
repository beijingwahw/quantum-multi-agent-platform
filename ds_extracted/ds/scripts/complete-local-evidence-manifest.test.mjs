import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCompleteLocalVerificationPlan } from './complete-local-verification-plan.mjs';
import {
  reconstructCompleteLocalEvidenceManifest,
  verifyCompleteLocalEvidenceManifest,
} from './complete-local-evidence-manifest.mjs';
const scope = 'declared local package verification, not remote CI matrix',
  commit = 'a'.repeat(40);
test('complete and failure evidence binds exact plan, ordered outcomes, log bytes and expected source identity', async () => {
  const root = await mkdtemp(join(tmpdir(), 'complete-local-manifest-'));
  const json = (file, value) => writeFile(join(root, file), JSON.stringify(value));
  const plan = buildCompleteLocalVerificationPlan(2);
  try {
    await json('plan.json', {
      scope,
      concurrency: 2,
      plan,
      sourceIdentity: { kind: 'git', commit, trackedClean: true },
    });
    const results = plan.map((p) => ({
      id: p.id,
      code: 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      durationMs: 1,
      status: 'passed',
      logFile: p.id + '.log',
    }));
    for (const row of results) await writeFile(join(root, row.logFile), row.id + ' passed');
    const summary = {
      sourceIdentityAfter: { kind: 'git', commit, trackedClean: true },
      sourceIdentityStable: true,
      kind: 'complete-local-summary',
      status: 'complete-success',
      completed: results.length,
      total: plan.length,
      results,
      scope,
    };
    await json('summary.json', summary);
    await json('progress.json', { results, remaining: [] });
    const manifest = await reconstructCompleteLocalEvidenceManifest(root, commit);
    await json('manifest.json', manifest);
    assert.equal(
      (await verifyCompleteLocalEvidenceManifest(root, commit)).status,
      'complete-success',
    );
    await assert.rejects(
      () => verifyCompleteLocalEvidenceManifest(root, 'b'.repeat(40)),
      /source identity/,
    );
    await writeFile(join(root, 'static.log'), 'tampered');
    await assert.rejects(() => verifyCompleteLocalEvidenceManifest(root, commit), /current bytes/);
    await json('summary.json', {
      ...summary,
      status: 'source-identity-changed',
      sourceIdentityAfter: { kind: 'git', commit: 'b'.repeat(40), trackedClean: true },
      sourceIdentityStable: false,
    });
    assert.equal(
      (await reconstructCompleteLocalEvidenceManifest(root)).status,
      'source-identity-changed',
    );
    await assert.rejects(
      () => reconstructCompleteLocalEvidenceManifest(root, commit),
      /source identity/,
    );
    const alias = join(root, 'static-alias.log');
    await writeFile(alias, 'alternate');
    await rm(join(root, 'static.log'));
    let symlinkCreated = false;
    try {
      await symlink(alias, join(root, 'static.log'), 'file');
      symlinkCreated = true;
    } catch (error) {
      if (!['EPERM', 'ENOTSUP', 'EACCES'].includes(error.code)) throw error;
    }
    if (symlinkCreated) {
      await assert.rejects(
        () => reconstructCompleteLocalEvidenceManifest(root),
        /Invalid bounded local evidence file/,
      );
      await rm(join(root, 'static.log'));
    }
    await writeFile(join(root, 'static.log'), 'restored');
    const failed = [{ ...results[0], code: 1, status: 'failed' }];
    await json('summary.json', {
      ...summary,
      status: 'failed-or-incomplete',
      completed: 1,
      results: failed,
    });
    await json('progress.json', { results: failed, remaining: plan.slice(1).map((p) => p.id) });
    const f = await reconstructCompleteLocalEvidenceManifest(root, commit);
    assert.equal(f.status, 'failed-or-incomplete');
    await json('manifest.json', f);
    assert.equal((await verifyCompleteLocalEvidenceManifest(root)).completed, 1);
    await json('summary.json', {
      ...summary,
      status: 'complete-success',
      completed: 1,
      results: failed,
    });
    await assert.rejects(() => reconstructCompleteLocalEvidenceManifest(root), /terminal status/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
