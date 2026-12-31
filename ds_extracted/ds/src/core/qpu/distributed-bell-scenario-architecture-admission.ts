import { createHash } from 'node:crypto';
import {
  certifyDistributedBellScenarioArchitectureSelection,
  type DistributedBellScenarioArchitectureSelectionRequest,
} from '../../research/distributed-bell-scenario-architecture-selection.js';
import { verifyDistributedBellScenarioArchitectureSelection } from '../../research/distributed-bell-scenario-architecture-selection-replay.js';
export interface DistributedBellScenarioArchitectureAdmissionRequest {
  readonly selection: DistributedBellScenarioArchitectureSelectionRequest;
  readonly requireCertifiedNonWorse: boolean;
}
/** Admit a model-level architecture only when its verified lower probability
 * bound establishes the declared target; optionally require proof that no
 * competing declared architecture is better. No scenario trace is assumed known. */
export function compileDistributedBellScenarioArchitectureAdmission(
  input: DistributedBellScenarioArchitectureAdmissionRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-declared-Bell-scenario-architecture-admission' as const;
  if (typeof r.requireCertifiedNonWorse !== 'boolean')
    throw new RangeError('Invalid Bell architecture admission policy');
  const proof = certifyDistributedBellScenarioArchitectureSelection(r.selection),
    replay = verifyDistributedBellScenarioArchitectureSelection(r.selection, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'Bell-scenario-architecture-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    row = c.rows.find((x) => x.id === replay.certificate.selectedArchitectureId)!,
    targetEstablished = row.replay.certificate.decision === 'target-established',
    admitted =
      targetEstablished &&
      (!r.requireCertifiedNonWorse ||
        replay.certificate.certifiedNonWorseThanEveryDeclaredAlternative),
    plan = admitted
      ? {
          architectureId: row.id,
          admissionProbabilityLower: row.replay.certificate.admissionProbabilityLower,
          admissionProbabilityUpper: row.replay.certificate.admissionProbabilityUpper,
        }
      : null,
    digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate, plan, targetEstablished, admitted]))
      .digest('hex');
  return {
    status: 'compiled-verified-Bell-scenario-architecture-admission' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      selectionProof: proof,
      independentSelectionReplay: replay,
      decision: admitted
        ? ('admit-declared-architecture' as const)
        : ('withhold-declared-architecture' as const),
      targetEstablished,
      requireCertifiedNonWorse: r.requireCertifiedNonWorse,
      plan,
      physicalScenarioDistributionAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
