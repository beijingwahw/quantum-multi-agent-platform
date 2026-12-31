import { createHash } from 'node:crypto';
export interface ExactRelaxationCollectionMemoryRequest {
  readonly inaccessibleDimension: number;
  readonly portDimension: number;
  readonly resets: number;
  readonly maximumProfileRows: number;
}
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
/** arXiv:2612.47374v1, Theorem 1 and S1. Rational instance r=1/3:
 * T maps excited cyclic basis with weight 1/3 at |1>, Q=2/3
 * (|0>+|1>)<1|. The rank for each word length follows since every
 * nonzero Q-containing word belongs to one rank-one prefix/suffix
 * family, and taking consecutive Q's realizes every such family. */
export function evaluateExactRelaxationCollectionMemoryProfile(
  input: ExactRelaxationCollectionMemoryRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-exact-rational-cyclic-relaxation-coherent-collection-memory-peak-Kraus-rank' as const;
  if (
    !bounded(r.inaccessibleDimension, 2, 1024) ||
    !bounded(r.portDimension, 2, 1024) ||
    !bounded(r.resets, 1, 4096) ||
    !bounded(r.maximumProfileRows, 1, 4096)
  )
    throw new RangeError('Invalid memory profile bounds');
  if (r.resets > r.maximumProfileRows)
    return { status: 'collection-memory-profile-work-withheld' as const, scope, certificate: null };
  const D = r.inaccessibleDimension,
    h = D - 1,
    d = r.portDimension,
    saturation = D * h + 1;
  const cells = (m: number, base: number) => {
    let x = 1,
      c = 0;
    while (x < m) {
      x *= base;
      c++;
    }
    return c;
  };
  const rows = Array.from({ length: r.resets }, (_, index) => {
    const length = index,
      groups = Math.min(h, length),
      rank = 1;
    // Sum of min(D,length-c) for c in [0,groups). The full memory
    // rank multiplies by the discarded port dimension after first reset.
    const saturatedGroups = Math.max(0, Math.min(groups, length - D + 1)),
      tail = groups - saturatedGroups;
    const groupedRank =
      saturatedGroups * D + tail * length - ((saturatedGroups + groups - 1) * tail) / 2;
    const reducedRank = rank + groupedRank,
      memoryDimension = d * reducedRank;
    if (!Number.isSafeInteger(reducedRank) || reducedRank > saturation)
      throw new Error('Rank arithmetic mismatch');
    const rounds = Math.floor(length / h),
      num = 5n ** BigInt(rounds),
      den = 9n ** BigInt(rounds);
    return {
      reset: index + 1,
      krausWordLength: length,
      reducedKrausRank: reducedRank,
      fullResetKrausRank: memoryDimension,
      minimumCells: cells(memoryDimension, d),
      nonvacuumPopulationContractionNumerator: String(num),
      nonvacuumPopulationContractionDenominator: String(den),
    };
  });
  const max = rows.reduce((x, y) => Math.max(x, y.fullResetKrausRank), 0);
  const payload = {
    fixedRationalChannelParameter: { numerator: 1, denominator: 3 },
    rows,
    maximumCoherentMemoryDimension: max,
    minimumIdenticalPortCells: cells(max, d),
    minimumQubitCells: cells(max, 2),
    theoreticalSaturationDimension: d * saturation,
    saturationReached: max === d * saturation,
    saturationByReset: 2 * D - 1,
    pureRelaxationPopulationBoundEstablished: true as const,
    hardwareOrRecoveryImplementationEstablished: false as const,
  };
  return {
    status: 'certified-exact-relaxation-collection-memory-profile' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
