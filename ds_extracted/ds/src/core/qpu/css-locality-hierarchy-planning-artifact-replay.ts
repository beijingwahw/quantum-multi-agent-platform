import { createHash } from 'node:crypto';
import { verifyLocalCircuitSpread } from '../../research/local-circuit-spread-replay.js';
import { verifyCssCleaningSequence } from '../../research/css-cleaning-sequence-replay.js';
import { verifyCssSignedCliffordPreservation } from '../../research/css-signed-clifford-preservation-replay.js';
import type {
  CssLocalityHierarchyPlanningArtifactRequest,
  compileCssLocalityHierarchyPlanningArtifact,
} from './css-locality-hierarchy-planning-artifact.js';
export type CssLocalityHierarchyPlanningArtifactReport = ReturnType<
  typeof compileCssLocalityHierarchyPlanningArtifact
>;
/** Independently replay the common circuit's signed stabilizer action,
 * support cones and declared CSS cleaning frontier, and verify the
 * sufficient-bound admission without calling the artifact compiler. */
export function verifyCssLocalityHierarchyPlanningArtifact(
  input: CssLocalityHierarchyPlanningArtifactRequest,
  claimed: CssLocalityHierarchyPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumCertifiedHierarchyLevel) ||
    r.maximumCertifiedHierarchyLevel < 1 ||
    r.maximumCertifiedHierarchyLevel > 8
  )
    throw new RangeError('Invalid CSS hierarchy replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    spread = verifyLocalCircuitSpread(
      {
        qubits: r.circuit.qubits,
        edges: r.edges,
        layers: r.circuit.layers.map((layer) => layer.map((g) => g.qubits)),
      },
      c.spreadProof,
    ),
    preservation = verifyCssSignedCliffordPreservation(r.circuit, c.preservationProof);
  if (!spread.certificate || !preservation.certificate)
    return mismatch('spread or signed code preservation replay withheld');
  const cleaning = verifyCssCleaningSequence(
    {
      model: {
        qubits: r.circuit.qubits,
        xChecks: r.circuit.xChecks,
        zChecks: r.circuit.zChecks,
        edges: r.edges,
        cleanableRegions: r.cleanableRegions,
        spread: spread.certificate.spreadUpper,
        maxLevel: r.maxLevel,
        maxTransitions: r.maxTransitions,
      },
      maximumExhaustiveOperations: r.maximumExhaustiveOperations,
    },
    c.cleaningProof,
  );
  if (!cleaning.certificate) return mismatch('CSS cleaning sequence replay withheld');
  const level = cleaning.certificate.level;
  let decision = 'withhold-no-sufficient-cleaning-sequence';
  if (!preservation.certificate.codePreservationEstablished) decision = 'reject-code-preservation';
  else if (level !== null)
    decision =
      level <= r.maximumCertifiedHierarchyLevel
        ? 'admit-sufficient-hierarchy-bound'
        : 'withhold-hierarchy-bound-cap';
  const sufficient = preservation.certificate.codePreservationEstablished ? level : null,
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          spread.certificate,
          preservation.certificate,
          cleaning.certificate,
          decision,
        ]),
      )
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-CSS-locality-hierarchy-planning') ||
    !Object.is(p.scope, 'verified-CSS-locality-hierarchy-sufficient-bound') ||
    JSON.stringify([
      c.decision,
      c.independentSpreadReplay,
      c.independentPreservationReplay,
      c.independentCleaningReplay,
      c.sufficientLogicalHierarchyLevel,
      c.artifactDigest,
      c.globalCircuitInfeasibilityEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        decision,
        spread,
        preservation,
        cleaning,
        sufficient,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('hierarchy admission or digest differs');
  return {
    status: 'verified-CSS-locality-hierarchy-planning' as const,
    certificate: {
      decision,
      sufficientLogicalHierarchyLevel: sufficient,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
