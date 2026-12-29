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
