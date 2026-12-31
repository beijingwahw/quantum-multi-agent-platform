import { createHash } from 'node:crypto';
import {
  boundLocalCircuitSpread,
  certifyCssCleaningSequence,
  type CssCleaningSequenceRequest,
} from '../../research/css-cleaning-sequence.js';
import { verifyLocalCircuitSpread } from '../../research/local-circuit-spread-replay.js';
import { verifyCssCleaningSequence } from '../../research/css-cleaning-sequence-replay.js';
import {
  certifyCssSignedCliffordPreservation,
  type CssSignedCliffordPreservationRequest,
} from '../../research/css-signed-clifford-preservation.js';
import { verifyCssSignedCliffordPreservation } from '../../research/css-signed-clifford-preservation-replay.js';
export interface CssLocalityHierarchyPlanningArtifactRequest {
  readonly circuit: CssSignedCliffordPreservationRequest;
  readonly edges: CssCleaningSequenceRequest['edges'];
  readonly cleanableRegions: CssCleaningSequenceRequest['cleanableRegions'];
  readonly maxLevel: number;
  readonly maxTransitions: number;
  readonly maximumExhaustiveOperations: number;
  readonly maximumCertifiedHierarchyLevel: number;
}
/** Compose exact signed code preservation and independently verified
 * geometric spread with the finite CSS cleaning-sequence sufficient
 * bound. If a candidate sequence is not found, withhold that theorem
 * certificate rather than claiming the circuit cannot exist. */
export function compileCssLocalityHierarchyPlanningArtifact(
  input: CssLocalityHierarchyPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-CSS-locality-hierarchy-sufficient-bound' as const;
  if (
    !Number.isSafeInteger(r.maximumCertifiedHierarchyLevel) ||
    r.maximumCertifiedHierarchyLevel < 1 ||
    r.maximumCertifiedHierarchyLevel > 8
  )
    throw new RangeError('Invalid CSS hierarchy admission cap');
  const model = {
      qubits: r.circuit.qubits,
      edges: r.edges,
      layers: r.circuit.layers.map((layer) => layer.map((g) => g.qubits)),
    },
    spread = boundLocalCircuitSpread(model),
    spreadReplay = verifyLocalCircuitSpread(model, spread),
    preservation = certifyCssSignedCliffordPreservation(r.circuit),
    preservationReplay = verifyCssSignedCliffordPreservation(r.circuit, preservation);
  if (!spreadReplay.certificate || !preservationReplay.certificate)
    return {
      status: 'CSS-locality-hierarchy-circuit-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const cleaningRequest = {
      qubits: r.circuit.qubits,
      xChecks: r.circuit.xChecks,
      zChecks: r.circuit.zChecks,
      edges: r.edges,
      cleanableRegions: r.cleanableRegions,
      spread: spreadReplay.certificate.spreadUpper,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
    },
    cleaning = certifyCssCleaningSequence(cleaningRequest),
    cleaningReplay = verifyCssCleaningSequence(
      { model: cleaningRequest, maximumExhaustiveOperations: r.maximumExhaustiveOperations },
      cleaning,
    );
  if (!cleaningReplay.certificate)
    return {
      status: 'CSS-locality-hierarchy-cleaning-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const level = cleaningReplay.certificate.level,
    decision = !preservationReplay.certificate.codePreservationEstablished
      ? ('reject-code-preservation' as const)
      : level === null
        ? ('withhold-no-sufficient-cleaning-sequence' as const)
        : level > r.maximumCertifiedHierarchyLevel
          ? ('withhold-hierarchy-bound-cap' as const)
          : ('admit-sufficient-hierarchy-bound' as const),
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          spreadReplay.certificate,
          preservationReplay.certificate,
          cleaningReplay.certificate,
          decision,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-CSS-locality-hierarchy-planning' as const,
    scope,
    certificate: {
      decision,
      spreadProof: spread,
      independentSpreadReplay: spreadReplay,
      preservationProof: preservation,
      independentPreservationReplay: preservationReplay,
      cleaningProof: cleaning,
      independentCleaningReplay: cleaningReplay,
      sufficientLogicalHierarchyLevel: preservationReplay.certificate.codePreservationEstablished
        ? level
        : null,
      artifactDigest,
      globalCircuitInfeasibilityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
