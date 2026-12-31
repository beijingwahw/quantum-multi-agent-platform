import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  certifyComplexDephasingCyclePacking,
  type ComplexDephasingCyclePackingRequest,
} from './complex-dephasing-cycle-packing.js';
import { verifyComplexDephasingCyclePacking } from './complex-dephasing-cycle-packing-replay.js';
export interface ComplexDephasingCompleteCyclePackingRequest extends Omit<
  ComplexDephasingCyclePackingRequest,
  'candidateCycles'
> {
  readonly maximumSimpleCycles: number;
  readonly maximumTraversalWork: number;
}
/** Enumerate every undirected simple nonzero-magnitude graph cycle exactly
 * once (minimum vertex anchor and canonical orientation), then optimize
 * edge-disjoint penalty packing over the complete bounded cycle menu. */
export function certifyComplexDephasingCompleteCyclePacking(
  input: ComplexDephasingCompleteCyclePackingRequest,
) {
  const r = structuredClone(input),
    n = r.weightedCorrelation.length,
    scope = 'exact-complete-small-dephasing-graph-cycle-packing' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 2, 16) ||
    (n & (n - 1)) !== 0 ||
    r.weightedCorrelation.some((row) => row.length !== n) ||
    !safe(r.maximumSimpleCycles, 1, 20) ||
    !safe(r.maximumTraversalWork, 1, 10000000) ||
    !safe(r.maximumPackingWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded complete cycle census');
  const A = boundedComplexRational(r.maxIntegerBits);
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      neighbors = B.map((row, i) =>
        row.flatMap((x, j) => (i !== j && (x.re.n !== 0n || x.im.n !== 0n) ? [j] : [])),
      ),
      cycles: number[][] = [];
    let work = 0;
    function visit(anchor: number, path: number[], used: number): boolean {
      const tail = path[path.length - 1]!;
      for (const next of neighbors[tail]!) {
        if (++work > r.maximumTraversalWork) return false;
        if (next === anchor) {
          if (path.length >= 3 && path[1]! < tail) {
            if (cycles.length === r.maximumSimpleCycles) return false;
            cycles.push([...path]);
          }
        } else if (next > anchor && (used & (1 << next)) === 0) {
          if (!visit(anchor, [...path, next], used | (1 << next))) return false;
        }
      }
      return true;
    }
    for (let root = 0; root < n; root++) {
      if (!visit(root, [root], 1 << root))
        return {
          status: 'complete-dephasing-cycle-census-withheld' as const,
          scope,
          certificate: null,
        };
    }
    // Sort canonically for a deterministic proof independent of traversal order.
    cycles.sort((a, b) => {
      for (let j = 0; j < Math.min(a.length, b.length); j++) {
        if (a[j] !== b[j]) return a[j]! - b[j]!;
      }
      return a.length - b.length;
    });
    const req = {
        weightedCorrelation: r.weightedCorrelation,
        maxIntegerBits: r.maxIntegerBits,
        candidateCycles: cycles,
        maximumPackingWork: r.maximumPackingWork,
      },
      proof = certifyComplexDephasingCyclePacking(req),
      replay = verifyComplexDephasingCyclePacking(req, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'complete-dephasing-cycle-packing-proof-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: 'certified-optimal-complete-dephasing-cycle-packing' as const,
      scope,
      certificate: {
        cycles,
        packingProof: proof,
        independentPackingReplay: replay,
        selectedCandidateIndices: replay.certificate.selectedCandidateIndices,
        maximumCyclePenalty: replay.certificate.maximumDeclaredCyclePenalty,
        cycleRefinedUpperBound: replay.certificate.cycleRefinedUpperBound,
        completeGraphCycleOptimalityEstablished: true as const,
        exactRecoveryOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complete-dephasing-cycle-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
