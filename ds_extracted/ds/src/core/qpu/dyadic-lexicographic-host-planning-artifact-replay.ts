import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';
import { verifyDyadicLexicographicHostEvaluationSelection } from '../../research/dyadic-lexicographic-host-evaluation-selection-replay.js';
import {
  evaluateDyadicHostQubo,
  type DyadicLexicographicHostPlanningArtifactRequest,
  type compileDyadicLexicographicHostPlanningArtifact,
} from './dyadic-lexicographic-host-planning-artifact.js';
export type DyadicLexicographicHostPlanningArtifactReport = ReturnType<
  typeof compileDyadicLexicographicHostPlanningArtifact
>;
/** Reconstruct each finite selected-method energy independently and bind
 * exact table, model and evaluator selection to the artifact digest. */
export function verifyDyadicLexicographicHostPlanningArtifact(
  input: DyadicLexicographicHostPlanningArtifactRequest,
  claimed: DyadicLexicographicHostPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumEnergyRows) ||
    r.maximumEnergyRows < 1 ||
    r.maximumEnergyRows > 65536
  )
    throw new RangeError('Invalid host energy artifact replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDyadicLexicographicHostEvaluationSelection(r.selection, c.evaluationSelectionProof),
    select = c.evaluationSelectionProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(select, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentEvaluationSelectionReplay)
  )
    return mismatch('complete matched evaluator proof differs');
  const host = select.hostAdmissionProof.certificate,
    base = host.baseProof.certificate,
    q = host.roundedQubo,
    method = v.certificate.selectedMethod,
    rows = [];
  if (method !== null) {
    if (base.states > r.maximumEnergyRows) return mismatch('energy table cap exceeded');
    for (let state = 0; state < base.states; state++) {
      const bits = Array.from({ length: q.linear.length }, (_, i) => (state >> i) & 1),
        terms = [q.constant];
      q.linear.forEach((x, i) => {
        if (bits[i] === 1) terms.push(x);
      });
      q.couplings.forEach((x) => {
        if (bits[x.i] === 1 && bits[x.j] === 1) terms.push(x.coefficient);
      });
      function balanced(x: number[]): number {
        if (x.length <= 1) return x[0] ?? 0;
        const i = Math.floor(x.length / 2);
        return balanced(x.slice(0, i)) + balanced(x.slice(i));
      }
      let sum = 0,
        correction = 0;
      for (const x of terms) {
        const before = sum;
        sum += x;
        correction += Math.abs(before) < Math.abs(x) ? x - sum + before : before - sum + x;
      }
      const energy =
        method === 'sequential'
          ? sum
          : method === 'balanced-pairwise'
            ? balanced(terms)
            : method === 'neumaier-compensated'
              ? sum + correction
              : roundExactBinary64Units(
                  terms.map(exactBinary64Units).reduce((a, b) => a + b, 0n),
                  1n,
                );
      if (energy === null || !Number.isFinite(energy))
        return mismatch('declared selected energy overflows');
      rows.push({ state, energyUnits: String(exactBinary64Units(energy)) });
    }
  }
  const plan = method === null ? null : { method, roundedQubo: q, energyRows: rows },
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, plan]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.plan,
      c.earlierPriorityAdmissionEstablished,
      c.schedulerDefaultEvaluatorChanged,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-dyadic-lexicographic-host-energy-plan',
      'verified-dyadic-lexicographic-opt-in-host-QUBO-energy-plan',
      digest,
      plan,
      method !== null,
      false,
      false,
    ])
  )
    return mismatch('selected host energy table or digest differs');
  return {
    status: 'verified-dyadic-lexicographic-host-energy-plan' as const,
    certificate: { artifactDigest: digest, plan, hardwareExecuted: false as const },
  };
}
/** Return an opt-in evaluator closure only after independently verifying the
 * whole plan. Snapshot the rounded model and selected method. */
export function prepareVerifiedDyadicHostEvaluator(
  input: DyadicLexicographicHostPlanningArtifactRequest,
  claimed: DyadicLexicographicHostPlanningArtifactReport,
) {
  const v = verifyDyadicLexicographicHostPlanningArtifact(input, claimed);
  if (!v.certificate?.plan) return null;
  const { roundedQubo, method } = structuredClone(v.certificate.plan);
  return (bits: readonly number[]) => evaluateDyadicHostQubo(roundedQubo, bits, method);
}
