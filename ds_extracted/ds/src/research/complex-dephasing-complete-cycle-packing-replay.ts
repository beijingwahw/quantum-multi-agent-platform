import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyComplexDephasingCyclePacking } from './complex-dephasing-cycle-packing-replay.js';
import type {
  ComplexDephasingCompleteCyclePackingRequest,
  certifyComplexDephasingCompleteCyclePacking,
} from './complex-dephasing-complete-cycle-packing.js';
export type ComplexDephasingCompleteCyclePackingReport = ReturnType<
  typeof certifyComplexDephasingCompleteCyclePacking
>;
/** Reconstruct the complete cycle census with maximum-vertex anchors and
 * canonical rotation/reversal, then independently replay the optimal packing. */
export function verifyComplexDephasingCompleteCyclePacking(
  input: ComplexDephasingCompleteCyclePackingRequest,
  claimed: ComplexDephasingCompleteCyclePackingReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.weightedCorrelation.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 2, 16) ||
    (n & (n - 1)) !== 0 ||
    r.weightedCorrelation.some((row) => row.length !== n) ||
    !safe(r.maximumSimpleCycles, 1, 20) ||
    !safe(r.maximumTraversalWork, 1, 10000000) ||
    !safe(r.maximumPackingWork, 1, 10000000)
  )
    throw new RangeError('Invalid complete cycle replay bounds');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxIntegerBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      adjacency = B.map((row, i) =>
        row.flatMap((v, j) => (i !== j && (v.re.n !== 0n || v.im.n !== 0n) ? [j] : [])),
      ),
      cycles: number[][] = [];
    let work = 0,
      exhausted = false;
    function canonical(path: number[]) {
      const i = path.indexOf(Math.min(...path)),
        rotated = [...path.slice(i), ...path.slice(0, i)];
      return rotated[1]! < rotated[rotated.length - 1]!
        ? rotated
        : [rotated[0]!, ...rotated.slice(1).reverse()];
    }
    for (let anchor = n - 1; anchor >= 0; anchor--) {
      const stack = [{ path: [anchor], visited: new Set([anchor]) }];
      while (stack.length && !exhausted) {
        const { path, visited } = stack.pop()!,
          tail = path[path.length - 1]!;
        for (const v of adjacency[tail]!) {
          if (++work > r.maximumTraversalWork) {
            exhausted = true;
            break;
          }
          if (v === anchor) {
            if (path.length >= 3 && path[1]! > tail) {
              if (cycles.length >= r.maximumSimpleCycles) {
                exhausted = true;
                break;
              }
              cycles.push(canonical(path));
            }
          } else if (v < anchor && !visited.has(v))
            stack.push({ path: [...path, v], visited: new Set([...visited, v]) });
        }
      }
      if (exhausted)
        return { status: 'complete-cycle-replay-census-withheld' as const, certificate: null };
    }
    cycles.sort((x, y) => {
      const first = x.findIndex((v, i) => i < y.length && v !== y[i]);
      return first < 0 ? x.length - y.length : x[first]! - y[first]!;
    });
    if (JSON.stringify(cycles) !== JSON.stringify(c.cycles))
      return mismatch('complete undirected graph cycle census differs');
    const v = verifyComplexDephasingCyclePacking(
      {
        weightedCorrelation: r.weightedCorrelation,
        maxIntegerBits: r.maxIntegerBits,
        candidateCycles: cycles,
        maximumPackingWork: r.maximumPackingWork,
      },
      c.packingProof,
    );
    if (
      !v.certificate ||
      JSON.stringify([
        p.status,
        p.scope,
        c.independentPackingReplay,
        c.selectedCandidateIndices,
        c.maximumCyclePenalty,
        c.cycleRefinedUpperBound,
        c.completeGraphCycleOptimalityEstablished,
        c.exactRecoveryOptimumEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-complete-dephasing-cycle-packing',
          'exact-complete-small-dephasing-graph-cycle-packing',
          v,
          v.certificate.selectedCandidateIndices,
          v.certificate.maximumDeclaredCyclePenalty,
          v.certificate.cycleRefinedUpperBound,
          true,
          false,
          false,
        ])
    )
      return mismatch('complete graph packing optimum or scope differs');
    return {
      status: 'verified-optimal-complete-dephasing-cycle-packing' as const,
      certificate: {
        cycleCount: cycles.length,
        maximumCyclePenalty: v.certificate.maximumDeclaredCyclePenalty,
        cycleRefinedUpperBound: v.certificate.cycleRefinedUpperBound,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complete-cycle-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
