import {
  summarizeShardRun,
  type ShardRunManifest,
  type ShardRunRecord,
  type ShardFailureKind,
} from './shard-run-evidence.js';
/** Replay wrapper-emitted evidence lines in an ordinary raw log. A
 * canceled run with incomplete records or no final summary remains
 * incomplete even when all records observed so far passed. This is
 * an evidence consistency check, not authentication of untrusted logs. */
export function replayShardRunEvidence(raw: string) {
  if (raw.length > 50000000) throw new RangeError('Shard log evidence size cap exceeded');
  const invalid = (reason: string) => ({
    status: 'invalid-evidence' as const,
    reason,
    summary: null,
  });
  let manifest: ShardRunManifest | null = null,
    final: Record<string, unknown> | null = null;
  const records: ShardRunRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate.startsWith('{')) continue;
    let data: unknown;
    try {
      data = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (typeof data !== 'object' || data === null || !('kind' in data)) continue;
    if (data.kind === 'shard-run-manifest') {
      if (
        manifest ||
        final ||
        records.length ||
        !('schema' in data) ||
        data.schema !== 'shard-run-manifest-v1' ||
        !('files' in data) ||
        !Array.isArray(data.files) ||
        !('nameFilter' in data) ||
        (data.nameFilter !== null && typeof data.nameFilter !== 'string') ||
        !('concurrency' in data) ||
        typeof data.concurrency !== 'number' ||
        !('planDigest' in data) ||
        typeof data.planDigest !== 'string'
      )
        return invalid('duplicate or malformed run manifest');
      const files = [];
      for (const entry of data.files as unknown[]) {
        if (
          typeof entry !== 'object' ||
          entry === null ||
          !('file' in entry) ||
          typeof entry.file !== 'string' ||
          !('timeoutMs' in entry) ||
          typeof entry.timeoutMs !== 'number'
        )
          return invalid('malformed planned file');
        files.push({ file: entry.file, timeoutMs: entry.timeoutMs });
      }
      manifest = {
        schema: data.schema,
        files,
        nameFilter: data.nameFilter,
        concurrency: data.concurrency,
        planDigest: data.planDigest,
      };
    } else if (data.kind === 'shard-run-record') {
      if (
        !manifest ||
        final ||
        !('planDigest' in data) ||
        data.planDigest !== manifest.planDigest ||
        !('file' in data) ||
        typeof data.file !== 'string' ||
        !('failureKind' in data) ||
        typeof data.failureKind !== 'string' ||
        ![
          'passed',
          'timeout',
          'test-failure',
          'signal',
          'selection-evidence-missing',
          'spawn-error',
        ].includes(data.failureKind) ||
        !('matchedPassed' in data) ||
        (data.matchedPassed !== null && typeof data.matchedPassed !== 'number')
      )
        return invalid('malformed or unbound completion record');
      records.push({
        file: data.file,
        failureKind: data.failureKind as ShardFailureKind,
        matchedPassed: data.matchedPassed,
      });
    } else if (data.kind === 'shard-run-summary') {
      if (!manifest || final) return invalid('missing manifest or duplicate final summary');
      final = { ...data };
      delete final.kind;
    }
  }
  if (!manifest) return invalid('missing run manifest');
  let summary;
  try {
    summary = summarizeShardRun(manifest, records);
  } catch (e) {
    if (e instanceof Error) return invalid(e.message);
    throw e;
  }
  if (final === null)
    return { status: 'incomplete-evidence' as const, reason: 'final-summary-missing', summary };
  if (JSON.stringify(summary) !== JSON.stringify(final) || summary.status === 'incomplete')
    return invalid('final summary is inconsistent with original plan and records');
  return {
    status:
      summary.status === 'complete-success'
        ? ('verified-complete-success' as const)
        : ('verified-complete-failure' as const),
    summary,
  };
}
