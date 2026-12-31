import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
import { certifyQepGroupedDyadicConfidenceOptimization } from '../src/research/qep-grouped-dyadic-confidence-optimization.js';
import { certifyQepGroupedDyadicResourceCap } from '../src/research/qep-grouped-dyadic-resource-cap.js';
import { verifyQepGroupedDyadicResourceCap } from '../src/research/qep-grouped-dyadic-resource-cap-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent capped allocation search rejects omitted feasible optimum', () => {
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
    },
    p = certifyQepGroupedDyadicResourceCap(r);
  assert.equal(
    verifyQepGroupedDyadicResourceCap(r, p).status,
    'verified-QEP-dyadic-resource-capped-allocation',
  );
  if (p.status !== 'certified-QEP-dyadic-resource-capped-allocation')
    throw new Error('Expected complete proof');
  assert.ok(p.certificate.selected);
  assert.equal(
    verifyQepGroupedDyadicResourceCap(r, {
      ...p,
      certificate: { ...p.certificate, selected: null },
    }).status,
    'proof-mismatch',
  );
});
