import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
import {
  certifyCssCleaningSequence,
  type CssCleaningSequenceRequest,
} from './css-cleaning-sequence.js';
import { verifyCssCleaningSequence } from './css-cleaning-sequence-replay.js';
export interface CssMaximalCleaningRegionSearchRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly edges: CssCleaningSequenceRequest['edges'];
  readonly spread: number;
  readonly maxLevel: number;
  readonly maxTransitions: number;
  readonly maximumRegionMasks: number;
  readonly maximumExhaustiveOperations: number;
}
/** Enumerate every finite correctable region, retain maximal regions by
 * one-site extension, then search only this antichain. Downward
 * correctability and monotone graph dilation show this is sufficient
 * for shortest sequence existence within the complete finite family. */
export function certifyCssMaximalCleaningRegionSearch(
  input: CssMaximalCleaningRegionSearchRequest,
) {
  const r = structuredClone(input),
    n = r.qubits,
    scope = 'complete-finite-CSS-maximal-cleaning-region-search' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.xChecks.length > 256 ||
    r.zChecks.length > 256 ||
    !safe(r.maximumRegionMasks, 1, 4096) ||
    !safe(r.spread, 0, n - 1) ||
    !safe(r.maxLevel, 1, 8) ||
    !safe(r.maxTransitions, 1, 10000) ||
    !safe(r.maximumExhaustiveOperations, 1, 50000000)
  )
    throw new RangeError('Invalid bounded maximal CSS region search');
  if (n > 12 || 2 ** n > r.maximumRegionMasks)
    return { status: 'CSS-maximal-region-mask-cap-withheld' as const, scope, certificate: null };
  const X = r.xChecks.map((x) => parseBinaryRow(x, n, 'X check')),
    Z = r.zChecks.map((x) => parseBinaryRow(x, n, 'Z check'));
  if (X.some((x) => Z.some((z) => oddParity(x & z))))
    throw new RangeError('Noncommuting CSS checks');
  const rx = gf2Rank(X),
    rz = gf2Rank(Z),
    k = n - rx - rz,
    F = (1 << n) - 1,
    full = BigInt(F);
  if (k < 1) throw new RangeError('CSS code must encode at least one qubit');
  const indices = (mask: number) =>
    Array.from({ length: n }, (_, i) => i).filter((i) => Boolean(mask & (1 << i)));
  const correctable = Array.from({ length: F + 1 }, (_, i) => {
    const mask = BigInt(i),
      outside = full ^ mask,
      size = indices(i).length,
      lx = size - gf2Rank(Z.map((z) => z & mask)) - rx + gf2Rank(X.map((x) => x & outside)),
      lz = size - gf2Rank(X.map((x) => x & mask)) - rz + gf2Rank(Z.map((z) => z & outside));
    return lx === 0 && lz === 0;
  });
  const maximal = correctable.flatMap((yes, mask) =>
    yes && indices(F ^ mask).every((i) => !correctable[mask | (1 << i)]) ? [mask] : [],
  );
  if (maximal.length > 24)
    return {
      status: 'CSS-maximal-region-antichain-cap-withheld' as const,
      scope,
      certificate: null,
    };
  // Keep exact complete antichain proof separate from transition-budget search.
  const regions = maximal.map((mask) => ({
      id: String(mask).padStart(4, '0'),
      qubits: indices(mask),
    })),
    model = {
      qubits: n,
      xChecks: r.xChecks,
      zChecks: r.zChecks,
      edges: r.edges,
      cleanableRegions: regions,
      spread: r.spread,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
    },
    cleaning = certifyCssCleaningSequence(model),
    replay = verifyCssCleaningSequence(
      { model, maximumExhaustiveOperations: r.maximumExhaustiveOperations },
      cleaning,
    );
  if (!replay.certificate)
    return {
      status: 'CSS-maximal-region-cleaning-replay-withheld' as const,
      scope,
      certificate: null,
    };
  return {
    status: 'certified-CSS-maximal-cleaning-region-search' as const,
    scope,
    certificate: {
      completeRegionMaskCount: F + 1,
      correctableRegionCount: correctable.filter(Boolean).length,
      maximalRegions: regions,
      cleaningProof: cleaning,
      independentCleaningReplay: replay,
      minimumSufficientLevelWithinCompleteRegionFamily: replay.certificate.level,
      searchCompleted: cleaning.status !== 'budget-exhausted',
      hardwareExecuted: false as const,
    },
  };
}
