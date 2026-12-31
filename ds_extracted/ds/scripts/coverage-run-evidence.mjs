import { createHash } from 'node:crypto';
const normalize = (s) => s.replaceAll('\\', '/');
const hash = (ci, timing, lanes, skip) =>
  createHash('sha256')
    .update(JSON.stringify(['coverage-run-manifest-v1', ci, timing, lanes, skip]))
    .digest('hex');
/** Coverage manifest captures the actual portable lane population and
 * instrumented skip regex before any timing or coverage process begins. */
export function makeCoverageRunManifest(plan, ci) {
  const timing = plan.uninstrumentedTimingFiles.map(normalize),
    lanes = plan.instrumentedLanes.map((l) => ({ name: l.name, files: l.files.map(normalize) })),
    files = lanes.flatMap((l) => l.files),
    instrumented = plan.instrumentedFiles.map(normalize);
  if (
    typeof ci !== 'boolean' ||
    !timing.length ||
    new Set(timing).size !== timing.length ||
    !lanes.length ||
    lanes.some((l) => !l.name || !l.files.length) ||
    new Set(lanes.map((l) => l.name)).size !== lanes.length ||
    new Set(files).size !== files.length ||
    JSON.stringify([...files].sort()) !== JSON.stringify([...instrumented].sort()) ||
    typeof plan.skipPattern !== 'string'
  )
    throw new Error('Invalid complete coverage manifest');
  return {
    schema: 'coverage-run-manifest-v1',
    ci,
    timing,
    lanes,
    skipPattern: plan.skipPattern,
    planDigest: hash(ci, timing, lanes, plan.skipPattern),
  };
}
/** Count timing records, per-attempt instrumented lane outcomes, and
 * explicit artifact-only retry records. A failed test is never retried
 * by this evidence contract; no attempts may be partially merged. */
export function summarizeCoverageRun(manifest, events, final) {
  if (
    manifest.schema !== 'coverage-run-manifest-v1' ||
    manifest.planDigest !== hash(manifest.ci, manifest.timing, manifest.lanes, manifest.skipPattern)
  )
    throw new Error('Coverage manifest digest mismatch');
  let timingCursor = 0,
    laneCursor = 0,
    attempt = 1,
    timingFailed = false,
    laneFailed = false,
    artifactRetryCount = 0;
  for (const e of events) {
    if (e.planDigest !== manifest.planDigest)
      throw new Error('Coverage event plan digest mismatch');
    if (e.kind === 'coverage-timing-result') {
      if (
        timingCursor >= manifest.timing.length ||
        laneCursor !== 0 ||
        attempt !== 1 ||
        e.file !== manifest.timing[timingCursor++] ||
        !(e.code === null || Number.isInteger(e.code))
      )
        throw new Error('Unexpected coverage timing result');
      if (e.code !== 0 || e.signal !== null || e.spawnError) timingFailed = true;
    } else if (e.kind === 'coverage-lane-result') {
      if (
        timingCursor !== manifest.timing.length ||
        laneFailed ||
        e.attempt !== attempt ||
        e.name !== manifest.lanes[laneCursor]?.name ||
        !(e.code === null || Number.isInteger(e.code))
      )
        throw new Error('Unexpected instrumented coverage lane record');
      laneCursor++;
      if (e.code !== 0 || e.signal !== null || e.spawnError) laneFailed = true;
    } else if (e.kind === 'coverage-artifact-retry') {
      if (
        laneFailed ||
        laneCursor !== manifest.lanes.length ||
        e.attempt !== attempt ||
        attempt !== 1
      )
        throw new Error('Retry would merge or repeat failing coverage lane');
      artifactRetryCount++;
      attempt++;
      laneCursor = 0;
    } else throw new Error('Unknown coverage evidence event');
  }
  const base = {
    planDigest: manifest.planDigest,
    timingCompleted: timingCursor,
    timingTotal: manifest.timing.length,
    instrumentedAttempt: attempt,
    lanesCompleted: laneCursor,
    lanesTotal: manifest.lanes.length,
    timingFailed,
    laneFailed,
    artifactRetryCount,
  };
  if (final === null)
    return { ...base, status: 'incomplete', coveragePublished: false, coverageGateFailures: null };
  if (
    final.attempts !== attempt ||
    timingCursor !== manifest.timing.length ||
    typeof final.coveragePublished !== 'boolean' ||
    !Array.isArray(final.coverageGateFailures) ||
    final.coverageGateFailures.some((x) => typeof x !== 'string')
  )
    throw new Error('Invalid final coverage evidence');
  if (laneFailed) {
    if (final.coveragePublished || final.coverageGateFailures.length)
      throw new Error('Failing instrumented lane cannot publish coverage');
  } else if (laneCursor !== manifest.lanes.length || !final.coveragePublished)
    throw new Error('Incomplete instrumented coverage cannot finish as successful');
  return {
    ...base,
    status:
      timingFailed || laneFailed || final.coverageGateFailures.length
        ? 'complete-failure'
        : 'complete-success',
    coveragePublished: final.coveragePublished,
    coverageGateFailures: final.coverageGateFailures,
  };
}
