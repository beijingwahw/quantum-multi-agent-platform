import { verifyCssDistanceProofBracket } from '../../research/css-distance-proof-bracket.js';
import type {
  CssDistanceProofAdmissionRequest,
  compileCssDistanceProofAdmission,
} from './css-distance-proof-admission.js';
export type CssDistanceProofAdmissionReport = ReturnType<typeof compileCssDistanceProofAdmission>;
/** Independently replay the bound from proof records and require the original
 * requested admission, with no calls to the producer. */
export function verifyCssDistanceProofAdmission(
  input: CssDistanceProofAdmissionRequest,
  claimed: CssDistanceProofAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    !Number.isSafeInteger(r.maximumNodesPerSector) ||
    r.maximumNodesPerSector < 0 ||
    r.maximumNodesPerSector > 20000 ||
    !Number.isSafeInteger(r.maximumDerivedCheckPairsPerSector ?? 0) ||
    (r.maximumDerivedCheckPairsPerSector ?? 0) < 0 ||
    (r.maximumDerivedCheckPairsPerSector ?? 0) > 128
  )
    throw new RangeError('Invalid CSS admission replay request');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const a = p.artifact,
    e = a.evidence;
  if (
    !Object.is(p.status, 'css-distance-resource-admitted') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'declared-css-code-distance-admission-not-decoder-or-logical-error-rate') ||
    a.minimumCorrectableWeight !== r.minimumCorrectableWeight ||
    e.x.weightCutoff !== r.cutoffX ||
    e.z.weightCutoff !== r.cutoffZ ||
    e.x.upperWitness !== r.upperWitnessX ||
    e.z.upperWitness !== r.upperWitnessZ ||
    e.x.lowerProof.records.length > r.maximumNodesPerSector ||
    e.z.lowerProof.records.length > r.maximumNodesPerSector ||
    (e.x.lowerProof.completionStateCap ?? 0) > 0 ||
    (e.z.lowerProof.completionStateCap ?? 0) > 0 ||
    (e.x.lowerProof.derivedCheckPairs?.length ?? 0) > (r.maximumDerivedCheckPairsPerSector ?? 0) ||
    (e.z.lowerProof.derivedCheckPairs?.length ?? 0) > (r.maximumDerivedCheckPairsPerSector ?? 0)
  )
    return mismatch('admission request or evidence population differs');
  const v = verifyCssDistanceProofBracket(r, e);
  if (
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    JSON.stringify(v) !== JSON.stringify(a.verified)
  )
    return mismatch('independent bound does not certify declared admission');
  return {
    status: 'verified-css-distance-resource-admitted' as const,
    artifact: {
      modelDigest: v.modelDigest,
      lowerBound: v.lowerBound,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      hardwareExecuted: false as const,
    },
  };
}
