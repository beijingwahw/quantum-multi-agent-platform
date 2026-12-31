import { makeCoverageRunManifest, summarizeCoverageRun } from './coverage-run-evidence.mjs';
/** Reconstruct plan-bound coverage evidence from the ordinary raw log.
 * A truncated run remains incomplete, including when every observed
 * process passed but collection and coverage gate evidence is absent.
 * Logs are consistency-checked, not authenticated. */
export function replayCoverageRunEvidence(raw) {
  if (typeof raw !== 'string' || raw.length > 50000000)
    throw new Error('Invalid coverage log evidence size');
  let manifest = null,
    final = null;
  const events = [];
  const invalid = (reason) => ({ status: 'invalid-evidence', reason, summary: null });
  for (const line of raw.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate.startsWith('{')) continue;
    let row;
    try {
      row = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!row || typeof row !== 'object' || typeof row.kind !== 'string') continue;
    if (row.kind === 'coverage-run-manifest') {
      if (
        manifest ||
        final ||
        events.length ||
        !Array.isArray(row.timing) ||
        !Array.isArray(row.lanes) ||
        row.lanes.some((l) => !Array.isArray(l.files))
      )
        return invalid('duplicate or malformed coverage manifest');
      try {
        const expected = makeCoverageRunManifest(
          {
            uninstrumentedTimingFiles: row.timing,
            instrumentedFiles: row.lanes.flatMap((l) => l.files),
            instrumentedLanes: row.lanes,
            skipPattern: row.skipPattern,
          },
          row.ci,
        );
        const { kind, ...declared } = row;
        if (
          kind !== 'coverage-run-manifest' ||
          JSON.stringify(expected) !== JSON.stringify(declared)
        )
          return invalid('coverage manifest digest or population differs');
        manifest = expected;
      } catch (e) {
        return invalid(e.message);
      }
    } else if (
      ['coverage-timing-result', 'coverage-lane-result', 'coverage-artifact-retry'].includes(
        row.kind,
      )
    ) {
      if (!manifest || final) return invalid('unbound or late coverage event');
      events.push(row);
    } else if (row.kind === 'coverage-run-summary') {
      if (!manifest || final) return invalid('unbound or duplicate coverage summary');
      const { kind, ...summary } = row;
      if (kind !== 'coverage-run-summary') return invalid('malformed coverage summary');
      final = summary;
    }
  }
  if (!manifest) return invalid('missing coverage run manifest');
  try {
    if (!final)
      return {
        status: 'incomplete-evidence',
        summary: summarizeCoverageRun(manifest, events, null),
      };
    const computed = summarizeCoverageRun(manifest, events, {
      attempts: final.instrumentedAttempt,
      coveragePublished: final.coveragePublished,
      coverageGateFailures: final.coverageGateFailures,
    });
    if (JSON.stringify(computed) !== JSON.stringify(final))
      return invalid('final coverage summary does not match complete event census');
    return {
      status:
        computed.status === 'complete-success'
          ? 'verified-complete-success'
          : 'verified-complete-failure',
      summary: computed,
    };
  } catch (e) {
    return invalid(e.message);
  }
}
