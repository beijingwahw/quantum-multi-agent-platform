import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeCoverageRunManifest } from './coverage-run-evidence.mjs';
import {
  initializeCoverageLaneJournal,
  verifyCoverageLaneJournal,
  runCoverageLaneReceipt,
  appendCoverageLaneReceipt,
  coverageLaneRawDirectories,
  claimLocalResumeOwner,
} from './coverage-lane-journal.mjs';
const git = (cwd, args) => {
  const x = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(x.status, 0, x.stderr);
  return x.stdout.trim();
};
async function fixture() {
  const all = await mkdtemp(join(tmpdir(), 'coverage-lane-journal-')),
    root = join(all, 'repo'),
    checkpointRoot = join(all, 'evidence');
  await mkdir(root);
  git(root, ['init', '-q']);
  await writeFile(join(root, 'source.txt'), 'same source');
  await mkdir(join(root, 'tests'));
  for (const name of ['timing.test.ts', 'a.test.ts', 'b.test.ts'])
    await writeFile(join(root, 'tests', name), '// fixture source\n');
  git(root, ['add', 'source.txt', 'tests']);
  git(root, [
    '-c',
    'user.name=Coverage fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'source',
  ]);
  const expectedCommit = git(root, ['rev-parse', 'HEAD']),
    manifest = makeCoverageRunManifest(
      {
        uninstrumentedTimingFiles: ['tests/timing.test.ts'],
        instrumentedFiles: ['tests/a.test.ts', 'tests/b.test.ts'],
        instrumentedLanes: [
          { name: 'a', files: ['tests/a.test.ts'] },
          { name: 'b', files: ['tests/b.test.ts'] },
        ],
        skipPattern: 'timing',
      },
      true,
    );
  return { all, root, checkpointRoot, expectedCommit, manifest };
}
async function append(context, journal, owner, event, code = 0) {
  const receipt = await runCoverageLaneReceipt({
    ...context,
    event,
    args: ['-e', 'console.log("fixture lane"); process.exitCode=' + code],
    env: { ...process.env },
    owner,
  });
  return appendCoverageLaneReceipt({ ...context, journal, receipt, owner });
}
test('coverage lane resume accepts only completed source-bound intact logs and raw artifacts', async () => {
  const { all, ...context } = await fixture();
  try {
    let { journal } = await initializeCoverageLaneJournal(context);
    const owner = await claimLocalResumeOwner(context.checkpointRoot);
    journal = await append(context, journal, owner, {
      kind: 'coverage-timing-result',
      file: 'tests/timing.test.ts',
    });
    await append(context, journal, owner, {
      kind: 'coverage-lane-result',
      name: 'a',
      attempt: 1,
    });
    const resumed = await initializeCoverageLaneJournal(context);
    assert.equal(resumed.summary.timingCompleted, 1);
    assert.equal(resumed.summary.lanesCompleted, 1);
    const dirs = coverageLaneRawDirectories(context.checkpointRoot, resumed.journal, 1);
    assert.equal(dirs.length, 1);
    assert.ok(resumed.journal.receipts[1].raw.length > 0);
    const abandoned = join(context.checkpointRoot, 'lane-00000000-0000-0000-0000-000000000000');
    await mkdir(abandoned);
    await writeFile(join(abandoned, 'output.log'), 'unfinished');
    assert.deepEqual(
      coverageLaneRawDirectories(
        context.checkpointRoot,
        (await verifyCoverageLaneJournal(context)).journal,
        1,
      ),
      dirs,
    );
    await assert.rejects(
      () => verifyCoverageLaneJournal({ ...context, expectedCommit: 'b'.repeat(40) }),
      /expected commit/,
    );
    await writeFile(join(dirs[0], resumed.journal.receipts[1].raw[0].name), 'tampered');
    await assert.rejects(() => verifyCoverageLaneJournal(context), /raw artifacts altered/);
  } finally {
    await rm(all, { recursive: true, force: true });
  }
});
test('logical artifact retry retains complete original attempt and never mixes raw lane directories', async () => {
  const { all, ...context } = await fixture();
  try {
    let { journal } = await initializeCoverageLaneJournal(context);
    const owner = await claimLocalResumeOwner(context.checkpointRoot);
    journal = await append(context, journal, owner, {
      kind: 'coverage-timing-result',
      file: 'tests/timing.test.ts',
    });
    journal = await append(context, journal, owner, {
      kind: 'coverage-lane-result',
      name: 'a',
      attempt: 1,
    });
    journal = await append(context, journal, owner, {
      kind: 'coverage-lane-result',
      name: 'b',
      attempt: 1,
    });
    const first = coverageLaneRawDirectories(context.checkpointRoot, journal, 1);
    journal = await appendCoverageLaneReceipt({
      ...context,
      journal,
      owner,
      receipt: {
        event: {
          kind: 'coverage-artifact-retry',
          attempt: 1,
          planDigest: context.manifest.planDigest,
        },
        directory: null,
        log: null,
        raw: null,
      },
    });
    assert.deepEqual(coverageLaneRawDirectories(context.checkpointRoot, journal, 2), []);
    journal = await append(context, journal, owner, {
      kind: 'coverage-lane-result',
      name: 'a',
      attempt: 2,
    });
    const second = coverageLaneRawDirectories(context.checkpointRoot, journal, 2);
    assert.equal(second.length, 1);
    assert.ok(!first.includes(second[0]));
    const verified = await verifyCoverageLaneJournal(context);
    assert.equal(verified.summary.artifactRetryCount, 1);
    assert.equal(verified.summary.lanesCompleted, 1);
  } finally {
    await rm(all, { recursive: true, force: true });
  }
});
test('recorded failing instrumented lane prohibits artifact retry or further lane append', async () => {
  const { all, ...context } = await fixture();
  try {
    let { journal } = await initializeCoverageLaneJournal(context);
    const owner = await claimLocalResumeOwner(context.checkpointRoot);
    journal = await append(context, journal, owner, {
      kind: 'coverage-timing-result',
      file: 'tests/timing.test.ts',
    });
    journal = await append(
      context,
      journal,
      owner,
      { kind: 'coverage-lane-result', name: 'a', attempt: 1 },
      1,
    );
    await assert.rejects(
      () =>
        appendCoverageLaneReceipt({
          ...context,
          journal,
          owner,
          receipt: {
            event: {
              kind: 'coverage-artifact-retry',
              attempt: 1,
              planDigest: context.manifest.planDigest,
            },
            directory: null,
            log: null,
            raw: null,
          },
        }),
      /Retry would merge or repeat failing/,
    );
    assert.equal((await verifyCoverageLaneJournal(context)).summary.laneFailed, true);
  } finally {
    await rm(all, { recursive: true, force: true });
  }
});

test('actual resumed native coverage run reuses first complete lane and completes same original manifest', async () => {
  const { all, ...context0 } = await fixture();
  try {
    const { symlink } = await import('node:fs/promises');
    const { resolve } = await import('node:path');
    const { runResumableCoverage } = await import('./coverage-resumable-run.mjs');
    const root = context0.root;
    await mkdir(join(root, 'src'));
    await mkdir(join(root, 'tests'), { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(
      join(root, 'src', 'choose.ts'),
      'export function choose(x:boolean) {\n if (x) return 1;\n return 2;\n}\n',
    );
    await writeFile(
      join(root, 'tests', 'a.test.ts'),
      "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {choose} from '../src/choose.js'; test('a',()=>assert.equal(choose(true),1));\n",
    );
    await writeFile(
      join(root, 'tests', 'b.test.ts'),
      "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {choose} from '../src/choose.js'; test('b',()=>assert.equal(choose(false),2));\n",
    );
    await writeFile(
      join(root, 'tests', 'timing.test.ts'),
      "import {test} from 'node:test'; test('timing',()=>{});\n",
    );
    await symlink(
      resolve('node_modules'),
      join(root, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    git(root, ['add', 'package.json', 'src', 'tests']);
    git(root, [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'tests',
    ]);
    const expectedCommit = git(root, ['rev-parse', 'HEAD']),
      context = { ...context0, expectedCommit };
    let { journal } = await initializeCoverageLaneJournal(context);
    const owner = await claimLocalResumeOwner(context.checkpointRoot);
    for (const [event, file] of [
      [{ kind: 'coverage-timing-result', file: 'tests/timing.test.ts' }, 'tests/timing.test.ts'],
      [{ kind: 'coverage-lane-result', name: 'a', attempt: 1 }, 'tests/a.test.ts'],
    ]) {
      const receipt = await runCoverageLaneReceipt({
        ...context,
        event,
        args: ['--import', 'tsx', '--test', file],
        env: { ...process.env },
        owner,
      });
      assert.equal(receipt.event.code, 0);
      journal = await appendCoverageLaneReceipt({ ...context, journal, receipt, owner });
    }
    const firstDir = journal.receipts[1].directory,
      plan = {
        uninstrumentedTimingFiles: ['tests/timing.test.ts'],
        instrumentedFiles: ['tests/a.test.ts', 'tests/b.test.ts'],
        instrumentedLanes: [
          { name: 'a', files: ['tests/a.test.ts'] },
          { name: 'b', files: ['tests/b.test.ts'] },
        ],
        skipPattern: 'timing',
      },
      reportsDirectory = join(root, 'coverage');
    await mkdir(reportsDirectory);
    assert.equal(await runResumableCoverage({ ...context, plan, reportsDirectory }), 0);
    const final = await verifyCoverageLaneJournal(context);
    assert.equal(final.journal.receipts.length, 3);
    assert.equal(final.journal.receipts[1].directory, firstDir);
    assert.ok(final.journal.final.coveragePublished);
    assert.deepEqual(final.journal.final.coverageGateFailures, []);
  } finally {
    await rm(all, { recursive: true, force: true });
  }
});

test('same-name tracked test mutation, ignored/untracked test and altered Node/V8 identity cannot reuse receipts', async () => {
  const { all, ...context } = await fixture();
  try {
    const { journal } = await initializeCoverageLaneJournal(context);
    const owner = await claimLocalResumeOwner(context.checkpointRoot);
    await append(context, journal, owner, {
      kind: 'coverage-timing-result',
      file: 'tests/timing.test.ts',
    });
    const path = join(context.root, 'tests', 'a.test.ts');
    await writeFile(path, '// new content under same planned name\n');
    await assert.rejects(() => verifyCoverageLaneJournal(context), /expected commit/);
    git(context.root, ['checkout', '--', 'tests/a.test.ts']);
    // Current source is clean, yet an untracked path can otherwise enter discovery.
    await writeFile(join(context.root, 'tests', 'other.test.ts'), '// untracked\n');
    await assert.rejects(() => verifyCoverageLaneJournal(context), /Untracked non-output files/);
    await rm(join(context.root, 'tests', 'other.test.ts'));
    const checkpoint = join(context.checkpointRoot, 'coverage-checkpoint.json');
    const good = (await verifyCoverageLaneJournal(context)).journal;
    await writeFile(
      checkpoint,
      JSON.stringify({
        ...good,
        executionIdentity: { ...good.executionIdentity, node: '0.0.0', v8: '0.0.0' },
      }),
    );
    await assert.rejects(
      () => verifyCoverageLaneJournal(context),
      /Local execution identity differs/,
    );
    await writeFile(checkpoint, JSON.stringify(good));
    const old = process.env.TZ;
    try {
      process.env.TZ = old === 'UTC' ? 'Pacific/Honolulu' : 'UTC';
      await assert.rejects(
        () => verifyCoverageLaneJournal(context),
        /Local execution identity differs/,
      );
    } finally {
      if (old === undefined) delete process.env.TZ;
      else process.env.TZ = old;
    }
    assert.equal((await verifyCoverageLaneJournal(context)).summary.timingCompleted, 1);
  } finally {
    await rm(all, { recursive: true, force: true });
  }
});
