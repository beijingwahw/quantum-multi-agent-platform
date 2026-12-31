import { produceCssLowerBoundProof } from './css-proof-producer.js';
import { deriveCssSectorWeightParity } from './css-sector-parity-distance-proof.js';
import { verifyCssParityDistanceBracket } from './css-parity-distance-bracket.js';
import {
  verifyCssDistanceProofBracket,
  type CssDistanceProofBracketModel,
  type CssDistanceProofSectorEvidence,
} from './css-distance-proof-bracket.js';
export interface CssDistanceProofSearchRequest extends CssDistanceProofBracketModel {
  readonly initialWeightCutoff: number;
  readonly maximumNodesPerSector: number;
  readonly maximumRoundsPerSector: number;
  readonly maximumDerivedCheckPairs?: number;
  readonly maximumUniformPackingDenominator?: number;
  readonly maximumCompletionBits?: number;
  readonly maximumCompletionStatesPerSector?: number;
  readonly enableParityRefinement?: boolean;
}
export interface CssDistanceProofSearchAttempt {
  readonly cutoff: number;
  readonly status: 'proved' | 'witness' | 'budget-exhausted';
  readonly chargedNodes: number;
  readonly chargedCompletionStates: number;
  readonly witnessWeight: number | null;
  readonly witness: string | null;
}
/** Jointly tighten a sector upper/lower bracket using each discovered logical
 * witness to shrink its next lower-proof cutoff. Every final bracket still
 * depends only on independent explicit proofs and logical rank checks. */
export function searchCssDistanceProofBracket(input: CssDistanceProofSearchRequest) {
  const r = structuredClone(input),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.qubits, 1, 128) ||
    !safe(r.initialWeightCutoff, 0, Math.min(r.qubits, 20)) ||
    !safe(r.maximumRoundsPerSector, 1, 21) ||
    !safe(r.maximumNodesPerSector, 0, 20000) ||
    !safe(r.maximumDerivedCheckPairs ?? 0, 0, 128) ||
    !safe(r.maximumUniformPackingDenominator ?? 0, 0, 8) ||
    !safe(r.maximumCompletionBits ?? 0, 0, 12) ||
    !safe(r.maximumCompletionStatesPerSector ?? 0, 0, 100000) ||
    (r.enableParityRefinement !== undefined && typeof r.enableParityRefinement !== 'boolean')
  )
    throw new RangeError('Invalid bounded CSS adaptive proof search');
  const options = {
    halfPacking: true,
    minimumSupportClosure: true,
    maximumDerivedCheckPairs: r.maximumDerivedCheckPairs ?? 0,
    maximumUniformPackingDenominator: r.maximumUniformPackingDenominator ?? 0,
    maximumCompletionBits: r.maximumCompletionBits ?? 0,
  };
  const sector = (checks: readonly string[], stabilizers: readonly string[]) => {
    let cutoff = r.initialWeightCutoff,
      remaining = r.maximumNodesPerSector,
      upperWitness: string | undefined;
    const attempts: CssDistanceProofSearchAttempt[] = [];
    const parity =
      r.enableParityRefinement === true
        ? deriveCssSectorWeightParity({ qubits: r.qubits, checks, stabilizers, weightCutoff: 0 })
            .parityClass
        : 'unrestricted';
    let remainingCompletion = r.maximumCompletionStatesPerSector ?? 0;
    for (let round = 0; round < r.maximumRoundsPerSector && remaining > 0; round++) {
      const p = produceCssLowerBoundProof(
        { qubits: r.qubits, checks, stabilizers, weightCutoff: cutoff },
        remaining,
        { ...options, maximumCompletionStates: remainingCompletion },
      );
      const charged =
        p.status === 'proved'
          ? p.proof.records.length
          : p.status === 'witness'
            ? Math.min(remaining, p.nodes + 1)
            : p.nodes;
      remaining -= charged;
      const completion = p.completionStatesVisited ?? 0;
      remainingCompletion -= completion;
      if (remainingCompletion < 0)
        throw new Error('CSS completion census exceeds declared remaining cap');
      attempts.push({
        cutoff,
        status: p.status,
        chargedNodes: charged,
        chargedCompletionStates: completion,
        witnessWeight: p.status === 'witness' ? p.weight : null,
        witness: p.status === 'witness' ? p.witness : null,
      });
      if (p.status === 'proved') {
        const evidence: CssDistanceProofSectorEvidence = {
          weightCutoff: cutoff,
          lowerProof: p.proof,
          ...(upperWitness === undefined ? {} : { upperWitness }),
        };
        return { status: 'sector-proved' as const, attempts, evidence };
      }
      if (p.status === 'budget-exhausted') break;
      if (!safe(p.weight, 1, cutoff)) throw new Error('CSS witness does not tighten cutoff');
      upperWitness = p.witness;
      const excludedPrevious =
        (parity === 'all-kernel-even' && (p.weight - 1) % 2 === 1) ||
        (parity === 'all-nontrivial-logicals-odd' && (p.weight - 1) % 2 === 0);
      cutoff = Math.max(0, p.weight - (excludedPrevious ? 2 : 1));
    }
    return { status: 'sector-withheld' as const, attempts, evidence: null };
  };
  const x = sector(r.zChecks, r.xChecks),
    z = sector(r.xChecks, r.zChecks);
  if (!x.evidence || !z.evidence)
    return { status: 'css-adaptive-distance-proof-withheld' as const, x, z, certificate: null };
  const evidence = { x: x.evidence, z: z.evidence },
    verified =
      r.enableParityRefinement === true
        ? verifyCssParityDistanceBracket(r, evidence)
        : verifyCssDistanceProofBracket(r, evidence);
  return {
    status: 'css-adaptive-distance-proof-verified' as const,
    x,
    z,
    certificate: { evidence, verified, hardwareExecuted: false as const },
  };
}
