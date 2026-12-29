import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyGoldilocksLayerSymmetry } from '../src/research/goldilocks-layer-symmetry.js';
import {
  evaluateGoldilocksIslandPostselection as evaluate,
  type GoldilocksIslandPostselectionRequest,
} from '../src/research/goldilocks-island-postselection.js';
const circuit = {
  contextId: 'post',
  ringQubits: 12,
  currentDistance: 4,
  layers: [
    Array.from({ length: 6 }, (_, i) => ({
      site: 2 * i,
      rule: 'pxp' as const,
      cosHalfNumerator: 3,
      sinHalfNumerator: 4,
      denominator: 5,
    })),
  ],
};
const initial = { grid: 'integer-odd-parity' as const, occupiedModes: [0] };
const r: GoldilocksIslandPostselectionRequest = {
  circuit,
  initial,
  circuitDigest: verifyGoldilocksLayerSymmetry(circuit).contextDigest,
  executionId: 'trace',
  evidenceOrigin: 'synthetic',
  confidence: 0.95,
  outcomes: [
    { state: initial, count: 70 },
    { state: { grid: 'integer-odd-parity', occupiedModes: [1] }, count: 20 },
    { state: null, count: 10 },
  ],
};
test('confirmed symmetry violation and unclassified shots remain separate over the full population', () => {
  const a = evaluate(r);
  assert.equal(a.insideShots, 70);
  assert.equal(a.outsideShots, 20);
  assert.equal(a.invalidShots, 10);
  assert.equal(a.totalShots, 100);
  assert.deepEqual(a.observedViolationInterval, { lower: 0.2, upper: 0.3 });
  assert.ok(a.confidenceViolationEnvelope.lower < 0.2 && a.confidenceViolationEnvelope.upper > 0.3);
  assert.equal(a.postselectedObservableFidelityProved, false);
});
test('stale circuit digest and an incomplete symmetry orbit do not admit postselection', () => {
  assert.throws(() => evaluate({ ...r, circuitDigest: 'wrong' }), /unproved/);
  const c = { ...circuit, layers: [circuit.layers[0]!.slice(0, 5)] };
  assert.throws(
    () =>
      evaluate({ ...r, circuit: c, circuitDigest: verifyGoldilocksLayerSymmetry(c).contextDigest }),
    /unproved/,
  );
});
