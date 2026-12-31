import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyComplexDephasingPartitionCycleBounds } from '../../research/complex-dephasing-partition-cycle-refinement-replay.js';
import type {
  ComplexDephasingCycleRecoveryAdmissionRequest,
  compileComplexDephasingCycleRecoveryAdmission,
} from './complex-dephasing-cycle-recovery-admission.js';
export type ComplexDephasingCycleRecoveryAdmissionReport = ReturnType<
  typeof compileComplexDephasingCycleRecoveryAdmission
>;
/** Independently replay all envelopes, exact threshold inequalities and
 * the admitted original primal plan; excluded/unresolved targets cannot carry a plan. */
export function verifyComplexDephasingCycleRecoveryAdmission(
  input: ComplexDephasingCycleRecoveryAdmissionRequest,
  claimed: ComplexDephasingCycleRecoveryAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.refinement.partition.maxIntegerBits),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    t = parse(r.minimumFidelity);
  if (t.n < 0n || t.n > t.d) throw new RangeError('Invalid recovery fidelity replay target');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyComplexDephasingPartitionCycleBounds(r.refinement, c.refinementProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate) return mismatch('complete refinement proof withheld');
  const lower = parse(v.certificate.bestFidelityLowerBound),
    upper = parse(v.certificate.refinedGlobalUpperBound),
    decision =
      lower.n * t.d >= t.n * lower.d
        ? ('attainable-target-established' as const)
        : upper.n * t.d < t.n * upper.d
          ? ('target-excluded-by-complete-upper-bound' as const)
          : ('target-unresolved-by-fidelity-bracket' as const),
    mask = v.certificate.selectedMask,
    selected = r.refinement.partition.candidates.find((x) => x.mask === mask);
  if (!selected) return mismatch('selected partition is absent');
  const plan =
      decision === 'attainable-target-established'
        ? {
            selectedMask: mask,
            cells: selected.cells.map((x, g) => ({
              labelIds: r.refinement.partition.labels.flatMap((label, i) =>
                ((mask >> i) & 1) === g ? [label.id] : [],
              ),
              primalCorrelation: x.primalCorrelation,
            })),
          }
        : null,
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, decision, plan]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.independentRefinementReplay,
      c.decision,
      c.plan,
      c.fidelityLowerBound,
      c.refinedFidelityUpperBound,
      c.exactGlobalOptimum,
      c.recoveryCircuitConstructed,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-cycle-recovery-fidelity-admission',
      'verified-cycle-refined-one-bit-recovery-fidelity-admission',
      digest,
      v,
      decision,
      plan,
      v.certificate.bestFidelityLowerBound,
      v.certificate.refinedGlobalUpperBound,
      v.certificate.exactGlobalOptimum,
      false,
      false,
    ])
  )
    return mismatch('threshold decision, plan or digest differs');
  return {
    status: 'verified-cycle-recovery-fidelity-admission' as const,
    certificate: { artifactDigest: digest, decision, plan, hardwareExecuted: false as const },
  };
}
