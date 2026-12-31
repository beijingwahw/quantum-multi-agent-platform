import { createHash } from 'node:crypto';
import { verifyDistributedBellScenarioArchitectureSelection } from '../../research/distributed-bell-scenario-architecture-selection-replay.js';
import type {
  DistributedBellScenarioArchitectureAdmissionRequest,
  compileDistributedBellScenarioArchitectureAdmission,
} from './distributed-bell-scenario-architecture-admission.js';
export type DistributedBellScenarioArchitectureAdmissionReport = ReturnType<
  typeof compileDistributedBellScenarioArchitectureAdmission
>;
/** Independently replay architecture comparison and enforce the exact
 * probability-target and optional non-worse policy before binding a plan. */
export function verifyDistributedBellScenarioArchitectureAdmission(
  input: DistributedBellScenarioArchitectureAdmissionRequest,
  claimed: DistributedBellScenarioArchitectureAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (typeof r.requireCertifiedNonWorse !== 'boolean')
    throw new RangeError('Invalid Bell architecture admission replay policy');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDistributedBellScenarioArchitectureSelection(r.selection, c.selectionProof),
    selection = c.selectionProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(selection, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentSelectionReplay)
  )
    return mismatch('verified scenario architecture selection differs');
  const row = selection.rows.find((x) => x.id === v.certificate.selectedArchitectureId);
  if (!row?.replay.certificate) return mismatch('selected architecture bracket missing');
  const targetEstablished = row.replay.certificate.decision === 'target-established',
    admitted =
      targetEstablished &&
      (!r.requireCertifiedNonWorse || v.certificate.certifiedNonWorseThanEveryDeclaredAlternative),
    plan = admitted
      ? {
          architectureId: row.id,
          admissionProbabilityLower: row.replay.certificate.admissionProbabilityLower,
          admissionProbabilityUpper: row.replay.certificate.admissionProbabilityUpper,
        }
      : null,
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, plan, targetEstablished, admitted]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.decision,
      c.targetEstablished,
      c.requireCertifiedNonWorse,
      c.plan,
      c.physicalScenarioDistributionAuthenticated,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-Bell-scenario-architecture-admission',
      'verified-finite-declared-Bell-scenario-architecture-admission',
      digest,
      admitted ? 'admit-declared-architecture' : 'withhold-declared-architecture',
      targetEstablished,
      r.requireCertifiedNonWorse,
      plan,
      false,
      false,
    ])
  )
    return mismatch('declared chance threshold, selection or digest differs');
  return {
    status: 'verified-Bell-scenario-architecture-admission' as const,
    certificate: { artifactDigest: digest, plan, hardwareExecuted: false as const },
  };
}
