import { createReadStream } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { assertPortableTestCommand } from './full-test-lanes.mjs';
import {
  NativeCoverageArtifactError,
  readProjectCoverage,
  checkProjectCoverage,
  writeProjectCoverage,
} from './coverage-report.mjs';
import { summarizeCoverageRun } from './coverage-run-evidence.mjs';
import {
  initializeCoverageLaneJournal,
  runCoverageLaneReceipt,
  appendCoverageLaneReceipt,
  finalizeCoverageLaneJournal,
  coverageLaneRawDirectories,
  claimLocalResumeOwner,
  verifyCoverageLaneJournal,
} from './coverage-lane-journal.mjs';
async function emitReceipt(root, item) {
  if (item.directory !== null) {
    for await (const chunk of createReadStream(join(root, item.directory, 'output.log')))
      if (!process.stdout.write(chunk)) await once(process.stdout, 'drain');
  }
  if (item.directory !== null) process.stdout.write('\n');
  console.log(JSON.stringify(item.event));
}
/** Optional phase-resume path used only by complete local verification.
 * Each successful instrumented lane owns separate hashed raw files.
 * Logical collection attempts are unchanged; no failed lane is retried. */
export async function runResumableCoverage({
  root,
  checkpointRoot,
  expectedCommit,
  manifest,
  plan,
  reportsDirectory,
}) {
  const context = { root, checkpointRoot, expectedCommit, manifest },
    initial = await initializeCoverageLaneJournal(context),
    owner = await claimLocalResumeOwner(checkpointRoot);
  let journal = initial.journal;
  for (const item of journal.receipts) await emitReceipt(checkpointRoot, item);
  const evidence = () => journal.receipts.map((x) => x.event),
    current = () => summarizeCoverageRun(manifest, evidence(), null);
  const finalize = async (final) => {
    journal = await finalizeCoverageLaneJournal({ ...context, journal, final, owner });
    console.log(
      JSON.stringify({
        kind: 'coverage-run-summary',
        ...summarizeCoverageRun(manifest, evidence(), final),
      }),
    );
    return summarizeCoverageRun(manifest, evidence(), final).status === 'complete-success' ? 0 : 1;
  };
  const record = async (receipt) => {
    journal = await appendCoverageLaneReceipt({ ...context, journal, receipt, owner });
    await emitReceipt(checkpointRoot, receipt);
  };
  const execute = async (args, event) => {
    assertPortableTestCommand(process.execPath, args);
    const receipt = await runCoverageLaneReceipt({
      ...context,
      args,
      event,
      env: { ...process.env },
      owner,
    });
    await record(receipt);
    return receipt.event;
  };
  const collect = async (attempt) => {
    const verified = await verifyCoverageLaneJournal(context);
    if (JSON.stringify(verified.journal) !== JSON.stringify(journal))
      throw new RangeError('Coverage checkpoint changed before collection');
    const directories = coverageLaneRawDirectories(checkpointRoot, journal, attempt);
    if (directories.length !== plan.instrumentedLanes.length)
      throw new RangeError('Coverage completed lane raw population differs');
    return readProjectCoverage(root, directories, plan.instrumentedFiles);
  };
  if (journal.final !== null) {
    if (journal.final.coveragePublished) {
      const coverage = await collect(journal.final.attempts),
        failures = checkProjectCoverage(coverage);
      if (JSON.stringify(failures) !== JSON.stringify(journal.final.coverageGateFailures))
        throw new RangeError('Recorded coverage threshold result changed');
      writeProjectCoverage(coverage, reportsDirectory);
    }
    return finalize(journal.final);
  }
  for (let i = current().timingCompleted; i < plan.uninstrumentedTimingFiles.length; i++) {
    const file = plan.uninstrumentedTimingFiles[i],
      event = await execute(['--import', 'tsx', '--test', file], {
        kind: 'coverage-timing-result',
        file: file.replaceAll('\\', '/'),
      });
    if (event.spawnError) throw new Error('Uninstrumented timing child could not spawn');
  }
  for (;;) {
    const progress = current(),
      attempt = progress.instrumentedAttempt;
    if (progress.laneFailed)
      return finalize({ attempts: attempt, coveragePublished: false, coverageGateFailures: [] });
    for (let i = progress.lanesCompleted; i < plan.instrumentedLanes.length; i++) {
      const lane = plan.instrumentedLanes[i];
      console.log('Native coverage lane: ' + lane.name);
      const event = await execute(
        ['--import', 'tsx', '--test', '--test-skip-pattern=' + plan.skipPattern, ...lane.files],
        { kind: 'coverage-lane-result', name: lane.name, attempt },
      );
      if (event.code !== 0 || event.signal !== null || event.spawnError)
        return finalize({ attempts: attempt, coveragePublished: false, coverageGateFailures: [] });
    }
    let coverage;
    try {
      coverage = await collect(attempt);
    } catch (error) {
      if (!(error instanceof NativeCoverageArtifactError) || attempt !== 1) throw error;
      await record({
        event: { kind: 'coverage-artifact-retry', attempt, planDigest: manifest.planDigest },
        directory: null,
        log: null,
        raw: null,
      });
      console.error(
        'Native coverage collection attempt ' +
          attempt +
          ' failed: ' +
          error.message +
          '; rerunning full instrumented population once in a fresh logical attempt',
      );
      continue;
    }
    if (attempt > 1) console.log('Complete native coverage captured on fresh attempt ' + attempt);
    console.log(
      'Verified native coverage population: ' +
        plan.instrumentedFiles.length +
        ' planned test files',
    );
    writeProjectCoverage(coverage, reportsDirectory);
    const failures = checkProjectCoverage(coverage);
    for (const failure of failures) console.error('Coverage gate failed: ' + failure);
    return finalize({ attempts: attempt, coveragePublished: true, coverageGateFailures: failures });
  }
}
