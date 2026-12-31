import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
import { certifyQepGroupedDyadicConfidenceOptimization } from '../src/research/qep-grouped-dyadic-confidence-optimization.js';
import { certifyQepGroupedDyadicResourceCap } from '../src/research/qep-grouped-dyadic-resource-cap.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('exact dyadic allocation state retains copy and failure cap, with complete infeasible census at one copy', () => {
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
    allocationProof = certifyQepGroupedDyadicConfidenceOptimization(allocationRequest),
    r = {
      allocationRequest,
      allocationProof,
      maximumTotalMeasuredCopies: 1000,
      maximumTotalInteractionApplications: 2000,
      maximumCapTransitions: 10000,
    };
  assert.ok(certifyQepGroupedDyadicResourceCap(r).certificate?.selected);
  assert.equal(
    certifyQepGroupedDyadicResourceCap({ ...r, maximumTotalMeasuredCopies: 1 }).certificate
      ?.selected,
    null,
  );
});
