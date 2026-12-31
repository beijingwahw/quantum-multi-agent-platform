import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
import { compileQepDyadicGradientPlanningArtifact } from '../src/core/qpu/qep-dyadic-gradient-planning-artifact.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('core dyadic resource plan respects simultaneous copy, interaction, coupling and basis caps', () => {
  const model = {
      qubits: 2,
      variableTerms: [
        { id: 'x', pauli: 'XI' },
        { id: 'z', pauli: 'ZI' },
        { id: 'xz', pauli: 'XZ' },
      ],
      axisCosts: [
        { X: 1, Y: 1, Z: 1 },
        { X: 1, Y: 1, Z: 1 },
      ],
      maximumCandidates: 16,
    },
    couplingRequest = { model, maximumFullPauliWords: 16 },
    couplingProof = certifyQepAnticommutingPauliSearch(model),
    groupsRequest = {
      couplingRequest,
      couplingProof,
      trainableTermIds: ['x', 'z', 'xz'],
      maximumSearchNodes: 1000,
    },
    groupsProof = certifyQepQubitwiseMeasurementGroups(groupsRequest),
    allocationRequest = {
      groupsRequest,
      groupsProof,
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
      maximumDyadicExponent: 8,
      maximumShotSearchWork: 10000,
      maximumComparisonsPerShotProof: 10000,
      maximumDpTransitions: 10000,
    },
    r = {
      allocationRequest,
      maximumTotalMeasuredCopies: 1000,
      maximumTotalInteractionApplications: 2000,
      maximumCapTransitions: 10000,
      maximumFixedCouplingCost: 1,
      maximumProductBasisGroups: 2,
    };
  assert.equal(compileQepDyadicGradientPlanningArtifact(r).certificate?.admitted, true);
  assert.deepEqual(
    compileQepDyadicGradientPlanningArtifact({ ...r, maximumTotalMeasuredCopies: 1 }).certificate
      ?.rejections,
    ['no-feasible-bounded-dyadic-resource-allocation'],
  );
});
