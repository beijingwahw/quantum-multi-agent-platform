import { certifyCssFiniteSyndromeConfinement } from './css-finite-syndrome-confinement.js';
import { verifyCssFiniteSyndromeConfinement } from './css-finite-syndrome-confinement-replay.js';
import {
  certifyCssFiniteShadowContraction,
  type CssFiniteShadowContractionRequest,
} from './css-finite-shadow-contraction.js';
import { certifyCssFiniteDecoderBipartiteLocality } from './css-finite-decoder-bipartite-locality.js';
export interface CssFiniteSingleShotStructuralAuditRequest {
  readonly shadowContraction: CssFiniteShadowContractionRequest;
  readonly confinement: {
    readonly scale: number;
    readonly maxSyndromeStates: number;
    readonly maxTransitions: number;
    readonly maxReplayWork: number;
  };
  readonly locality: { readonly maxRadius: number; readonly maxWork: number };
}
/** Same finite CSS code: full Pauli same-syndrome confinement, a declared
 * binary-sector shadow decoder and stabilizer-quotient contraction, plus a
 * narrow support-locality diagnostic. The asymptotic theorem and general
 * circuit fault-cluster criterion remain unproved by these finite checks. */
export function auditCssFiniteSingleShotStructure(
  input: CssFiniteSingleShotStructuralAuditRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-CSS-structural-audit-confinement-contraction-support-locality-not-threshold' as const;
  const h = r.shadowContraction.shadow,
    stabilizers = r.shadowContraction.contraction.stabilizerRows;
  const code = {
    qubits: h.qubits,
    xChecks: stabilizers,
    zChecks: h.checkRows,
    scale: r.confinement.scale,
    maxSyndromeStates: r.confinement.maxSyndromeStates,
    maxTransitions: r.confinement.maxTransitions,
  };
  const confinement = certifyCssFiniteSyndromeConfinement(code);
  if (confinement.certificate === null)
    return { status: 'confinement-withheld' as const, scope, certificate: null };
  const confinementReplay = verifyCssFiniteSyndromeConfinement(
    code,
    confinement,
    r.confinement.maxReplayWork,
  );
  if (confinementReplay.certificate === null)
    return { status: 'confinement-replay-withheld' as const, scope, certificate: null };
  const shadow = certifyCssFiniteShadowContraction(r.shadowContraction);
  if (shadow.certificate === null)
    return { status: 'shadow-contraction-withheld' as const, scope, certificate: null };
  const decoder = shadow.certificate.shadow.certificate.rows.map((x) => ({
    syndrome: x.measured,
    correction: x.dataCorrection,
  }));
  const locality = certifyCssFiniteDecoderBipartiteLocality({
    qubits: h.qubits,
    checkRows: h.checkRows,
    decoder,
    ...r.locality,
  });
  if (locality.certificate === null)
    return { status: 'locality-withheld' as const, scope, certificate: null };
  const passed =
    shadow.status === 'verified-finite-shadow-contraction' &&
    locality.status === 'certified-finite-locality';
  return {
    status: passed
      ? ('finite-structural-checks-pass' as const)
      : ('finite-structural-checks-violated' as const),
    scope,
    certificate: {
      codeDigest: confinement.certificate.modelDigest,
      confinement,
      confinementReplay,
      shadow,
      locality,
      asymptoticThresholdEstablished: false as const,
      circuitFaultClusterCriterionEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
