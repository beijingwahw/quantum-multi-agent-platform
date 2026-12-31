import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileProgressiveCnotQsmDynamicComparison,
  type ProgressiveCnotQsmDynamicComparisonRequest,
} from '../src/research/progressive-cnot-qsm-dynamic-comparison.js';
import { verifyProgressiveCnotQsmDynamicComparison } from '../src/research/progressive-cnot-qsm-dynamic-comparison-replay.js';
test('original and exact-equivalent boundary rewrite compare under shared dynamic QSM model', () => {
  const r: ProgressiveCnotQsmDynamicComparisonRequest = {
    compiler: {
      qubitCount: 3,
      placement: ['A', 'B', 'B'],
      gates: [
        { control: 1, target: 2 },
        { control: 0, target: 1 },
        { control: 0, target: 1 },
        { control: 1, target: 2 },
      ],
      remoteGatePenalty: 9,
      maximumStates: 1000,
      maximumTransitions: 10000,
      maximumRegionGates: 2,
      maximumRegions: 20,
      maximumAggregateTransitionBudget: 200000,
    },
    qsm: {
      sites: [
        {
          id: 'A',
          maximumDataQubits: 1,
          maximumLiveDestinationAuxiliaries: 1,
          maximumTotalResidentQubits: 2,
        },
        {
          id: 'B',
          maximumDataQubits: 3,
          maximumLiveDestinationAuxiliaries: 1,
          maximumTotalResidentQubits: 3,
        },
      ],
      directBellLinks: [{ a: 'A', b: 'B' }],
      declaredCnotDurationTicks: 1,
      maximumAccessWork: 10000,
      maximumTraceWork: 10000,
      maximumSearchNodes: 10000,
      maximumCompletePlans: 4096,
      maximumAggregateTraceWork: 100000000,
    },
  };
  const p = compileProgressiveCnotQsmDynamicComparison(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.metrics.originalWeightedCost, 22);
  assert.equal(p.certificate.metrics.optimizedWeightedCost, 2);
  assert.equal(p.certificate.metrics.originalIdealDirectBellPairs, 1);
  assert.equal(p.certificate.metrics.optimizedIdealDirectBellPairs, 0);
  assert.equal(p.certificate.metrics.selected, 'optimized');
  assert.equal(
    verifyProgressiveCnotQsmDynamicComparison(r, p).status,
    'verified-declared-progressive-CNOT-QSM-dynamic-comparison',
  );
  assert.equal(
    verifyProgressiveCnotQsmDynamicComparison(
      { ...r, qsm: { ...r.qsm, declaredCnotDurationTicks: 2 } },
      p,
    ).status,
    'proof-mismatch',
  );
});
