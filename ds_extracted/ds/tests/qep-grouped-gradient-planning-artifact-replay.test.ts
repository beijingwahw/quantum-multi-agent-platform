import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileQepGroupedGradientPlanningArtifact } from '../src/core/qpu/qep-grouped-gradient-planning-artifact.js';
import { verifyQepGroupedGradientPlanningArtifact } from '../src/core/qpu/qep-grouped-gradient-planning-artifact-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent core grouped gradient replay rejects false one-basis admission', () => {
  const model = {
      qubits: 2,
      variableTerms: [
        { id: 'x', pauli: 'XI' },
        { id: 'z', pauli: 'ZI' },
        { id: 'xz', pauli: 'XZ' },
        { id: 'zz', pauli: 'ZZ' },
      ],
      axisCosts: [
        { X: 1, Y: 1, Z: 1 },
        { X: 1, Y: 1, Z: 1 },
      ],
      maximumCandidates: 16,
    },
    couplingRequest = { model, maximumFullPauliWords: 16 };
  const r = {
      couplingRequest,
      trainableTermIds: ['x', 'z', 'xz', 'zz'],
      maximumSearchNodes: 1000,
      shotTemplate: {
        probeHalfWidth: f(1),
        gradientTolerance: f(1, 2),
        confidenceFailure: f(1, 4),
        outputGain: f(1),
        plusShotCost: 2,
        minusShotCost: 1,
        maxShotsPerEndpoint: 100,
        rounds: 2,
      },
      maximumComparisonsPerGroup: 10000,
      maximumTotalMeasuredCopies: 1000,
      maximumTotalInteractionApplications: 1000,
      maximumFixedCouplingCost: 1,
      maximumProductBasisGroups: 1,
    },
    p = compileQepGroupedGradientPlanningArtifact(r);
  assert.equal(verifyQepGroupedGradientPlanningArtifact(r, p).certificate?.admitted, false);
  assert.ok(p.certificate);
  assert.equal(
    verifyQepGroupedGradientPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});
