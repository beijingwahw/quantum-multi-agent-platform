import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareRepetitionMeasurementOverhead,
  type RepetitionMeasurementRequest,
} from '../src/research/repetition-measurement-overhead.js';
const p = (numerator: number, denominator: number) => ({ numerator, denominator });
const base: RepetitionMeasurementRequest = {
  distance: 3,
  rounds: 3,
  gateDepolarizing: p(1, 400),
  dataReadoutFlip: p(1, 50),
  ancillaReadoutFlip: p(1, 50),
  idleDataFlip: p(0, 1),
  measurementDurationNs: 1000,
  maxObservationBits: 12,
  maxWork: 1_000_000,
  maxRationalBits: 4096,
};
const val = (r: { numerator: string; denominator: string }) => {
  const a = BigInt(r.numerator),
    b = BigInt(r.denominator),
    shift = 10n ** 20n;
  return Number((a * shift) / b) / Number(shift);
};
test('paper d=3 numerical crossover against exact full-record MAP on matched circuit', () => {
  const noIdle = compareRepetitionMeasurementOverhead(base);
  assert.equal(noIdle.status, 'certified');
  if (noIdle.status !== 'certified') throw new Error('failed');
  assert.equal(noIdle.verdict, 'full-record-map-lower-risk');
  assert.ok(Math.abs(val(noIdle.fullRecord.mapRisk) - 0.0017781) < 1e-7);
  assert.ok(Math.abs(val(noIdle.terminalOnly.majorityRisk) - 0.0018533) < 1e-7);
  const idle = compareRepetitionMeasurementOverhead({ ...base, idleDataFlip: p(1, 1000) });
  assert.equal(idle.status, 'certified');
  if (idle.status !== 'certified') throw new Error('failed');
  assert.equal(idle.verdict, 'terminal-majority-lower-risk');
  assert.ok(Math.abs(val(idle.fullRecord.mapRisk) - 0.002056) < 1e-7);
  assert.equal(idle.resources.removedDataIdleQubitNs, 6000);
  assert.equal(idle.resources.entanglingGates, 12);
});
test('distance-nine terminal result and exact resource count; MAP withheld rather than approximated', () => {
  const r = compareRepetitionMeasurementOverhead({ ...base, distance: 9, rounds: 9 });
  assert.equal(r.status, 'terminal-only-certified-full-record-budget-exceeded');
  if (!r.terminalOnly) throw new Error('failed');
  assert.ok(Math.abs(val(r.terminalOnly.majorityRisk) - 1.116e-5) < 1e-8);
  assert.equal(r.fullRecord, null);
  assert.equal(r.resources.entanglingGates, 144);
  assert.equal(r.resources.physicalQubits, 17);
  assert.equal(r.resources.removedIntermediateMeasurements, 64);
});
test('zero noise perfect decoding, no extra idle when one round, and budget refusals', () => {
  const z = compareRepetitionMeasurementOverhead({
    ...base,
    gateDepolarizing: p(0, 1),
    dataReadoutFlip: p(0, 1),
    ancillaReadoutFlip: p(0, 1),
  });
  assert.equal(z.status, 'certified');
  if (z.status !== 'certified') throw new Error('failed');
  assert.equal(z.verdict, 'equal-risk');
  assert.equal(z.fullRecord.stateCount, 1);
  const a = compareRepetitionMeasurementOverhead({ ...base, rounds: 1, idleDataFlip: p(1, 2) });
  assert.deepEqual(a.terminalOnly, a.measuredDataOnly);
  assert.equal(
    compareRepetitionMeasurementOverhead({ ...base, maxWork: 1 }).status,
    'budget-exceeded',
  );
  assert.throws(() => compareRepetitionMeasurementOverhead({ ...base, distance: 4 }), /Invalid/);
});
