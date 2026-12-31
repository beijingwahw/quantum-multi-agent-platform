import { createHash } from 'node:crypto';
/** Canonical fixed experiment identity shared by observed evidence and query placement. */
export function groverQueryPlanDigest(
  contextId: string,
  programDigest: string,
  depths: ReadonlyArray<{ readonly depth: number; readonly shots: number }>,
) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        programDigest,
        depths: depths
          .map((d) => ({ depth: d.depth, shots: d.shots }))
          .sort((a, b) => a.depth - b.depth),
      }),
    )
    .digest('hex');
}
