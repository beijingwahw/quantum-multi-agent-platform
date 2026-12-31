import {
  verifyCssDistanceProofBracket,
  type CssDistanceProofBracketModel,
  type CssDistanceProofBracketEvidence,
} from '../../research/css-distance-proof-bracket.js';
import { produceCssLowerBoundProof } from '../../research/css-proof-producer.js';

export interface CssDistanceProofAdmissionRequest extends CssDistanceProofBracketModel {
  readonly minimumCorrectableWeight: number;
  readonly cutoffX: number;
  readonly cutoffZ: number;
  readonly maximumNodesPerSector: number;
  readonly maximumDerivedCheckPairsPerSector?: number;
  readonly upperWitnessX?: string;
  readonly upperWitnessZ?: string;
}

/** Opt-in fault-tolerant resource admission. No admission on an unfinished
 * proof, low-weight witness, or insufficient verified distance. */
export function compileCssDistanceProofAdmission(input: CssDistanceProofAdmissionRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10
  )
    throw new RangeError('Invalid CSS correctable-weight requirement');
  const options = {
    halfPacking: true,
    maximumDerivedCheckPairs: r.maximumDerivedCheckPairsPerSector ?? 0,
  };
  const x = produceCssLowerBoundProof(
    { qubits: r.qubits, checks: r.zChecks, stabilizers: r.xChecks, weightCutoff: r.cutoffX },
    r.maximumNodesPerSector,
    options,
  );
  const z = produceCssLowerBoundProof(
    { qubits: r.qubits, checks: r.xChecks, stabilizers: r.zChecks, weightCutoff: r.cutoffZ },
    r.maximumNodesPerSector,
    options,
  );
  if (x.status !== 'proved' || z.status !== 'proved')
    return {
      status: 'css-distance-proof-withheld' as const,
      xStatus: x.status,
      zStatus: z.status,
      artifact: null,
    };
  const evidence: CssDistanceProofBracketEvidence = {
    x: {
      weightCutoff: r.cutoffX,
      lowerProof: x.proof,
      ...(r.upperWitnessX === undefined ? {} : { upperWitness: r.upperWitnessX }),
    },
    z: {
      weightCutoff: r.cutoffZ,
      lowerProof: z.proof,
      ...(r.upperWitnessZ === undefined ? {} : { upperWitness: r.upperWitnessZ }),
    },
  };
  const verified = verifyCssDistanceProofBracket(r, evidence);
  if (verified.guaranteedCorrectableWeight < r.minimumCorrectableWeight)
    return {
      status: 'css-distance-requirement-unproved' as const,
      verified,
      artifact: null,
    };
  return {
    status: 'css-distance-resource-admitted' as const,
    artifact: {
      minimumCorrectableWeight: r.minimumCorrectableWeight,
      evidence,
      verified,
      hardwareExecuted: false as const,
      scope: 'declared-css-code-distance-admission-not-decoder-or-logical-error-rate' as const,
    },
  };
}
