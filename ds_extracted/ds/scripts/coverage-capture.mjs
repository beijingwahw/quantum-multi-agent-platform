import { NativeCoverageArtifactError } from './coverage-report.mjs';

/** Retry only an unsuccessful collection of otherwise successful tests.
 * The entire identical instrumented plan is rerun in a fresh directory;
 * partial artifacts are never merged across attempts. Failed assertions,
 * enforcement thresholds and conversion/remapping errors are not retried. */
export async function captureNativeCoverage({
  resetRaw,
  runTests,
  readCoverage,
  onRetry,
  maxAttempts = 2,
}) {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 2)
    throw new Error('Invalid native coverage capture attempt limit');
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await resetRaw(attempt);
    const run = await runTests(attempt);
    if (run.error) throw run.error;
    if (run.status !== 0) {
      // Do not rerun a failing test lane, even if its artifacts are malformed.
      return { status: run.status ?? 1, coverage: null, attempts: attempt };
    }
    try {
      return { status: 0, coverage: await readCoverage(attempt), attempts: attempt };
    } catch (error) {
      if (!(error instanceof NativeCoverageArtifactError) || attempt === maxAttempts) throw error;
      onRetry?.(error, attempt);
    }
  }
  throw new Error('Unreachable native coverage capture state');
}

/** Execute every instrumented lane in deterministic order inside one raw
 * attempt. A failing or unspawnable lane withholds the entire attempt. */
export function runCoverageTestLanes(lanes, run) {
  if (!Array.isArray(lanes) || lanes.length === 0 || lanes.some((lane) => !lane.files?.length))
    throw new Error('Invalid empty native coverage lane');
  const files = lanes.flatMap((lane) => lane.files);
  if (new Set(files.map((file) => file.replaceAll('\\', '/'))).size !== files.length)
    throw new Error('Duplicate native coverage test file');
  for (const lane of lanes) {
    const result = run(lane);
    if (result.error || result.status !== 0) return result;
  }
  return { status: 0 };
}
