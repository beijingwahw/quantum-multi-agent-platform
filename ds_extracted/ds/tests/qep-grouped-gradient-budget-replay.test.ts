import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
import { certifyQepGroupedGradientBudget } from '../src/research/qep-grouped-gradient-budget.js';
import { verifyQepGroupedGradientBudget } from '../src/research/qep-grouped-gradient-budget-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent group shot census detects undercounted copies', () => {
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
    couplingRequest = { model, maximumFullPauliWords: 16 },
    couplingProof = certifyQepAnticommutingPauliSearch(model),
    groupsRequest = {
      couplingRequest,
      couplingProof,
      trainableTermIds: ['x', 'z', 'xz', 'zz'],
      maximumSearchNodes: 1000,
    },
    groupsProof = certifyQepQubitwiseMeasurementGroups(groupsRequest),
    r = {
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
      maximumComparisonsPerGroup: 10000,
      maximumTotalMeasuredCopies: 1000,
      maximumTotalInteractionApplications: 1000,
    },
    p = certifyQepGroupedGradientBudget(r);
  assert.equal(verifyQepGroupedGradientBudget(r, p).certificate?.admitted, true);
  assert.ok(p.certificate);
  assert.equal(
    verifyQepGroupedGradientBudget(r, {
      ...p,
      certificate: { ...p.certificate, totalMeasuredCopies: p.certificate.totalMeasuredCopies - 1 },
    }).status,
    'proof-mismatch',
  );
});
