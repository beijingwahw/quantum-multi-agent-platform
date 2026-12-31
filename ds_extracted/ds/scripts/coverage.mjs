import { mkdir, readdir, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  readProjectCoverage,
  checkProjectCoverage,
  writeProjectCoverage,
} from './coverage-report.mjs';
import { buildCoverageTestPlan, assertPortableTestCommand } from './full-test-lanes.mjs';
import { captureNativeCoverage, runCoverageTestLanes } from './coverage-capture.mjs';
import { makeCoverageRunManifest, summarizeCoverageRun } from './coverage-run-evidence.mjs';
import { runResumableCoverage } from './coverage-resumable-run.mjs';

const options = process.argv.slice(2);
if (options.some((option) => option !== '--ci') || options.length > 1) {
  throw new Error('Expected no arguments or --ci');
}

const root = fileURLToPath(new URL('..', import.meta.url));
const reportsDirectory = resolve(root, 'coverage');
const rawDirectory = resolve(reportsDirectory, 'tmp');
await mkdir(reportsDirectory, { recursive: true });
await rm(rawDirectory, { recursive: true, force: true });
await mkdir(rawDirectory, { recursive: true });
await rm(resolve(reportsDirectory, 'coverage-summary.json'), { force: true });

async function listTestFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listTestFiles(file)));
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) files.push(file);
  }
  return files.sort();
}

// CI's per-file shards already run wall-clock assertions uninstrumented.
// Coverage runs the benchmark harness, X1 and market timing suites in explicitly
// uninstrumented isolated processes with unchanged empirical thresholds.
// Instrumented parallel execution distorts real wall-clock assertions; pure
// correctness and deterministic synthetic-clock tests remain instrumented.
const files = await listTestFiles(resolve(root, 'tests'));
const plan = buildCoverageTestPlan(
  files.map((file) => relative(root, file)),
  options.includes('--ci'),
);
const manifest = makeCoverageRunManifest(plan, options.includes('--ci'));
const evidence = [];
console.log(JSON.stringify({ kind: 'coverage-run-manifest', ...manifest }));
const checkpointRoot = process.env.QMA_COVERAGE_LANE_CHECKPOINT_DIR,
  expectedCommit = process.env.QMA_COVERAGE_EXPECTED_COMMIT;
if (checkpointRoot !== undefined || expectedCommit !== undefined) {
  if (!checkpointRoot || !expectedCommit || !options.includes('--ci'))
    throw new RangeError(
      'Coverage lane resume requires explicit CI context and expected clean commit',
    );
  process.exitCode = await runResumableCoverage({
    root,
    checkpointRoot: resolve(checkpointRoot),
    expectedCommit,
    manifest,
    plan,
    reportsDirectory,
  });
} else {
  function record(event) {
    const row = { ...event, planDigest: manifest.planDigest };
    evidence.push(row);
    console.log(JSON.stringify(row));
  }
  function finish(final) {
    console.log(
      JSON.stringify({
        kind: 'coverage-run-summary',
        ...summarizeCoverageRun(manifest, evidence, final),
      }),
    );
  }
  const timingEnv = { ...process.env };
  delete timingEnv.NODE_V8_COVERAGE;
  for (const file of plan.uninstrumentedTimingFiles) {
    const timingArgs = ['--import', 'tsx', '--test', file];
    assertPortableTestCommand(process.execPath, timingArgs);
    const timing = spawnSync(process.execPath, timingArgs, {
      cwd: root,
      stdio: 'inherit',
      env: timingEnv,
    });
    record({
      kind: 'coverage-timing-result',
      file: file.replaceAll('\\', '/'),
      code: timing.status,
      signal: timing.signal,
      spawnError: !!timing.error,
    });
    if (timing.error) throw timing.error;
    if (timing.status !== 0) process.exitCode = timing.status ?? 1;
  }
  const args = ['--import', 'tsx', '--test', `--test-skip-pattern=${plan.skipPattern}`];

  const attemptDirectory = (attempt) => resolve(rawDirectory, `attempt-${attempt}`);
  const captured = await captureNativeCoverage({
    // Distinct directories prevent a late writer from the previous test
    // process contaminating the new complete coverage population.
    resetRaw: async (attempt) => {
      await mkdir(attemptDirectory(attempt), { recursive: false });
    },
    runTests: (attempt) =>
      runCoverageTestLanes(plan.instrumentedLanes, (lane) => {
        console.log(`Native coverage lane: ${lane.name}`);
        const laneArgs = [...args, ...lane.files];
        assertPortableTestCommand(process.execPath, laneArgs);
        const result = spawnSync(process.execPath, laneArgs, {
          cwd: root,
          stdio: 'inherit',
          env: { ...process.env, NODE_V8_COVERAGE: attemptDirectory(attempt) },
        });
        record({
          kind: 'coverage-lane-result',
          name: lane.name,
          attempt,
          code: result.status,
          signal: result.signal,
          spawnError: !!result.error,
        });
        return result;
      }),
    readCoverage: (attempt) =>
      readProjectCoverage(root, attemptDirectory(attempt), plan.instrumentedFiles),
    onRetry: (error, attempt) => {
      record({ kind: 'coverage-artifact-retry', attempt });
      console.error(
        `Native coverage collection attempt ${attempt} failed: ${error.message}; rerunning the full instrumented test population once`,
      );
    },
  });
  if (captured.status !== 0) {
    finish({ attempts: captured.attempts, coveragePublished: false, coverageGateFailures: [] });
    process.exitCode = captured.status;
    throw new Error(
      'Native coverage instrumented tests failed; no collection retry or report published',
    );
  }
  const coverage = captured.coverage;
  if (captured.attempts > 1)
    console.log(`Complete native coverage captured on fresh attempt ${captured.attempts}`);
  console.log(
    `Verified native coverage population: ${plan.instrumentedFiles.length} planned test files`,
  );
  writeProjectCoverage(coverage, reportsDirectory);
  const failures = checkProjectCoverage(coverage);
  for (const failure of failures) console.error(`Coverage gate failed: ${failure}`);
  if (failures.length > 0) process.exitCode = 1;
  finish({ attempts: captured.attempts, coveragePublished: true, coverageGateFailures: failures });
}
