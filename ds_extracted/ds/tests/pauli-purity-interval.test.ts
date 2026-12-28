import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundPauliStabilizerPurity,
  type ContextPauliCounts,
} from '../src/research/pauli-purity-interval.js';
import { evaluateAffineZStabilizerPurity } from '../src/research/affine-z-stabilizer-purity.js';
const ctx = 'fixed-state-and-readout';
const row = (pauli: string, plus: number, minus: number, contextId = ctx): ContextPauliCounts => ({
  pauli,
  plus,
  minus,
  contextId,
});
const request = (qubits: number, measurements: readonly ContextPauliCounts[]) => ({
  qubits,
  measurements,
  contextId: ctx,
  confidence: 0.99,
});

test('complete finite-shot T-state expectations bound the independently verified exact purity', () => {
  const result = boundPauliStabilizerPurity(
    request(1, [row('X', 853553, 146447), row('Y', 853553, 146447), row('Z', 500000, 500000)]),
  );
  const ideal = evaluateAffineZStabilizerPurity(
    { offset: '0', generators: ['1'] },
    [{ id: 't', zMask: '1', quarterTurns: 1 }],
    {
      maxMonomialUpdates: 10,
      maxFreeStates: 2,
      maxPhaseTermChecks: 2,
      maxWalshButterflies: 2,
      maxPauliMoments: 4,
    },
  );
  assert.equal(ideal.approximatePurity, 0.75);
  assert.equal(result.status, 'bounded');
  assert.equal(result.completeCoverage, true);
  assert.equal(result.measuredPaulis, 3);
  assert.equal(result.observedShots, '3000000');
  assert.ok(result.purityInterval);
  assert.ok(result.momentEntropyInterval);
  assert.ok(result.purityInterval[0] <= 0.75 && result.purityInterval[1] >= 0.75);
  assert.ok(result.purityInterval[1] < 0.8 && result.purityInterval[0] > 0.7);
  assert.ok(
    result.momentEntropyInterval[0] <= Math.log2(4 / 3) &&
      result.momentEntropyInterval[1] >= Math.log2(4 / 3),
  );
});

test('partial Bell-state measurements retain unmeasured Pauli contribution and the known identity', () => {
  const bell = boundPauliStabilizerPurity(
    request(2, [row('XX', 1_000_000, 0), row('YY', 0, 1_000_000), row('ZZ', 1_000_000, 0)]),
  );
  assert.equal(bell.completeCoverage, false);
  assert.ok(bell.purityInterval);
  assert.ok(bell.purityInterval[0] > 0.98);
  assert.equal(bell.purityInterval[1], 1);
  const empty = boundPauliStabilizerPurity(request(2, []));
  assert.deepEqual(empty.purityInterval, [0.25, 1]);
  assert.equal(empty.observedShots, '0');
  assert.equal(empty.totalPaulis, '16');
  const wide = boundPauliStabilizerPurity(request(128, []));
  assert.equal(wide.totalPaulis, (1n << 256n).toString());
  assert.deepEqual(wide.purityInterval, [2 ** -128, 1]);
  const withIdentity = boundPauliStabilizerPurity(request(1, [row('I', 12, 0)]));
  assert.deepEqual(withIdentity.purityInterval, [0.5, 1]);
  assert.equal(withIdentity.observedShots, '12');
});

test('flags ideal-readout violations and mutually impossible high-confidence moment data', () => {
  const impossible = boundPauliStabilizerPurity(
    request(1, [row('X', 1_000_000, 0), row('Y', 1_000_000, 0), row('Z', 1_000_000, 0)]),
  );
  assert.equal(impossible.status, 'inconsistent-evidence');
  assert.deepEqual(impossible.reasons, ['pauli-moment-incompatible']);
  assert.equal(impossible.purityInterval, null);
  const identity = boundPauliStabilizerPurity(request(1, [row('I', 9, 1)]));
  assert.equal(identity.status, 'inconsistent-evidence');
  assert.deepEqual(identity.reasons, ['identity-readout']);
  assert.equal(identity.momentEntropyInterval, null);
});

test('rejects cross-context, duplicate, invalid-width and malformed-count evidence', () => {
  assert.throws(
    () => boundPauliStabilizerPurity(request(1, [row('X', 1, 0, 'other')])),
    /context mismatch/,
  );
  assert.throws(
    () => boundPauliStabilizerPurity(request(1, [row('X', 1, 0), row('X', 0, 1)])),
    /distinct/,
  );
  assert.throws(() => boundPauliStabilizerPurity(request(1, [row('XX', 1, 0)])), /width/);
  assert.throws(() => boundPauliStabilizerPurity(request(1, [row('A', 1, 0)])), /width/);
  assert.throws(() => boundPauliStabilizerPurity(request(1, [row('X', 0, 0)])), /positive shots/);
  assert.throws(
    () => boundPauliStabilizerPurity(request(1, [row('X', Number.MAX_SAFE_INTEGER, 1)])),
    /safe nonnegative/,
  );
  assert.throws(
    () => boundPauliStabilizerPurity({ ...request(1, []), confidence: 1 }),
    /confidence/,
  );
});
