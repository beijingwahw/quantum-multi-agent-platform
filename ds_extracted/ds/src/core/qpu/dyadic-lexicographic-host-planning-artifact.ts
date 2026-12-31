import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';
import {
  certifyDyadicLexicographicHostEvaluationSelection,
  type DyadicLexicographicHostEvaluationSelectionRequest,
} from '../../research/dyadic-lexicographic-host-evaluation-selection.js';
import { verifyDyadicLexicographicHostEvaluationSelection } from '../../research/dyadic-lexicographic-host-evaluation-selection-replay.js';
export type DyadicHostEvaluationMethod =
  'sequential' | 'balanced-pairwise' | 'neumaier-compensated' | 'exact-dyadic-single-round';
export interface DyadicHostQubo {
  readonly constant: number;
  readonly linear: readonly number[];
  readonly couplings: ReadonlyArray<{
    readonly i: number;
    readonly j: number;
    readonly coefficient: number;
  }>;
}
export interface DyadicLexicographicHostPlanningArtifactRequest {
  readonly selection: DyadicLexicographicHostEvaluationSelectionRequest;
  readonly maximumEnergyRows: number;
}
/** Explicit opt-in classical QUBO energy reference. The caller supplies a
 * certified rounded model; no default scheduler or device evaluator is changed. */
export function evaluateDyadicHostQubo(
  q: DyadicHostQubo,
  bits: readonly number[],
  method: DyadicHostEvaluationMethod,
): number | null {
  if (
    bits.length !== q.linear.length ||
    bits.some((x) => x !== 0 && x !== 1) ||
    !Number.isFinite(q.constant) ||
    q.linear.some((x) => !Number.isFinite(x)) ||
    q.couplings.some(
      (x) =>
        !Number.isSafeInteger(x.i) ||
        !Number.isSafeInteger(x.j) ||
        x.i < 0 ||
        x.j >= bits.length ||
        x.i >= x.j ||
        !Number.isFinite(x.coefficient),
    )
  )
    throw new RangeError('Invalid explicit rounded QUBO state');
  const terms = [
    q.constant,
    ...q.linear.filter((_, i) => bits[i] === 1),
    ...q.couplings.filter((e) => bits[e.i] === 1 && bits[e.j] === 1).map((e) => e.coefficient),
  ];
  function pairwise(start: number, end: number): number {
    const n = end - start;
    if (n === 0) return 0;
    if (n === 1) return terms[start]!;
    const k = start + Math.floor(n / 2);
    return pairwise(start, k) + pairwise(k, end);
  }
  let result: number | null;
  switch (method) {
    case 'sequential':
      result = terms.reduce((s, x) => s + x, 0);
      break;
    case 'balanced-pairwise':
      result = pairwise(0, terms.length);
      break;
    case 'neumaier-compensated': {
      let sum = 0,
        correction = 0;
      for (const x of terms) {
        const t = sum + x;
        correction += Math.abs(sum) >= Math.abs(x) ? sum - t + x : x - t + sum;
        sum = t;
      }
      result = sum + correction;
      break;
    }
    case 'exact-dyadic-single-round':
      result = roundExactBinary64Units(
        terms.reduce((s, x) => s + exactBinary64Units(x), 0n),
        1n,
      );
      break;
    default:
      throw new RangeError('Unknown explicit host energy method');
  }
  return result !== null && Number.isFinite(result) ? result : null;
}
/** Compile the verified opt-in host evaluator and exact complete energy
 * table, withholding an executable plan when strict priority is not admitted. */
export function compileDyadicLexicographicHostPlanningArtifact(
  input: DyadicLexicographicHostPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-dyadic-lexicographic-opt-in-host-QUBO-energy-plan' as const;
  if (
    !Number.isSafeInteger(r.maximumEnergyRows) ||
    r.maximumEnergyRows < 1 ||
    r.maximumEnergyRows > 65536
  )
    throw new RangeError('Invalid host energy table row cap');
  const proof = certifyDyadicLexicographicHostEvaluationSelection(r.selection),
    replay = verifyDyadicLexicographicHostEvaluationSelection(r.selection, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'dyadic-host-core-evaluator-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    host = c.hostAdmissionProof.certificate,
    base = host.baseProof.certificate,
    q = host.roundedQubo,
    method = replay.certificate.selectedMethod,
    rows = [];
  if (method !== null) {
    if (base.states > r.maximumEnergyRows)
      return {
        status: 'dyadic-host-core-energy-table-cap-withheld' as const,
        scope,
        certificate: null,
      };
    for (let state = 0; state < base.states; state++) {
      const bits = Array.from({ length: q.linear.length }, (_, i) => (state >> i) & 1),
        energy = evaluateDyadicHostQubo(q, bits, method);
      if (energy === null)
        return {
          status: 'dyadic-host-core-energy-evaluation-withheld' as const,
          scope,
          certificate: null,
        };
      rows.push({ state, energyUnits: String(exactBinary64Units(energy)) });
    }
  }
  const plan = method === null ? null : { method, roundedQubo: q, energyRows: rows },
    digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate, plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-dyadic-lexicographic-host-energy-plan' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      evaluationSelectionProof: proof,
      independentEvaluationSelectionReplay: replay,
      plan,
      earlierPriorityAdmissionEstablished: method !== null,
      schedulerDefaultEvaluatorChanged: false as const,
      hardwareExecuted: false as const,
    },
  };
}
