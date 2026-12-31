import { createHash } from 'node:crypto';
import { verifyCssSectorParityDistanceProof } from './css-sector-parity-distance-proof.js';
import type {
  CssDistanceProofBracketModel,
  CssDistanceProofBracketEvidence,
} from './css-distance-proof-bracket.js';
/** Full CSS bracket for non-dual or dual codes, refining each independent
 * sector lower bound by its directly checked allowed weight parity. */
export function verifyCssParityDistanceBracket(
  input: CssDistanceProofBracketModel,
  evidence: CssDistanceProofBracketEvidence,
) {
  const m = structuredClone(input),
    e = structuredClone(evidence);
  const x = verifyCssSectorParityDistanceProof({
    model: {
      qubits: m.qubits,
      checks: m.zChecks,
      stabilizers: m.xChecks,
      weightCutoff: e.x.weightCutoff,
    },
    lowerProof: e.x.lowerProof,
    ...(e.x.upperWitness === undefined ? {} : { upperWitness: e.x.upperWitness }),
  });
  const z = verifyCssSectorParityDistanceProof({
    model: {
      qubits: m.qubits,
      checks: m.xChecks,
      stabilizers: m.zChecks,
      weightCutoff: e.z.weightCutoff,
    },
    lowerProof: e.z.lowerProof,
    ...(e.z.upperWitness === undefined ? {} : { upperWitness: e.z.upperWitness }),
  });
  if (x.encodedQubits !== z.encodedQubits)
    throw new Error('CSS parity sector quotient dimensions differ');
  const lowerBound = Math.min(x.lowerBound, z.lowerBound),
    upperBound =
      x.upperBound === null
        ? z.upperBound
        : z.upperBound === null
          ? x.upperBound
          : Math.min(x.upperBound, z.upperBound);
  return {
    status:
      upperBound === lowerBound
        ? ('verified-exact-css-distance' as const)
        : ('verified-css-distance-bracket' as const),
    modelDigest: createHash('sha256')
      .update(JSON.stringify([m.qubits, m.xChecks, m.zChecks]))
      .digest('hex'),
    encodedQubits: x.encodedQubits,
    x,
    z,
    lowerBound,
    upperBound,
    guaranteedCorrectableWeight: Math.floor((lowerBound - 1) / 2),
    scope:
      'verified-explicit-two-sector-parity-refined-css-distance-not-decoder-performance' as const,
    hardwareExecuted: false as const,
  };
}
