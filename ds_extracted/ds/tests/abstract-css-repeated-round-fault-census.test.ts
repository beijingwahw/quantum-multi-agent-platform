import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  censusAbstractCssRepeatedRoundFaults,
  type AbstractCssRepeatedRoundFaultCensusRequest,
} from '../src/research/abstract-css-repeated-round-fault-census.js';
import { verifyAbstractCssRepeatedRoundFaultCensus } from '../src/research/abstract-css-repeated-round-fault-census-replay.js';
const round = {
  dataIds: ['a', 'b', 'c'],
  checks: [
    { id: 'z0', basis: 'Z' as const, dataIds: ['a', 'b'] },
    { id: 'z1', basis: 'Z' as const, dataIds: ['b', 'c'] },
  ],
  gateOrder: [
    { id: 'za', checkId: 'z0', dataId: 'a' },
    { id: 'zb0', checkId: 'z0', dataId: 'b' },
    { id: 'zb1', checkId: 'z1', dataId: 'b' },
    { id: 'zc', checkId: 'z1', dataId: 'c' },
  ],
  maximumWork: 10000,
};
const r: AbstractCssRepeatedRoundFaultCensusRequest = {
  rounds: [round, round],
  idleLocations: [{ id: 'idle-a', roundIndex: 1, beforeGateIndex: 0, dataId: 'a' }],
  maximumIndependentOrderWorkPerRound: 10000,
  maximumAggregateOrderWork: 40000,
  maximumFaultWeight: 2,
  maximumFaultCombinations: 10000,
  maximumFaultWork: 1000000,
};
test('repeated round actual fault population includes prep/CNOT/measurement/declared idle and detector terminal boundary', () => {
  const p = censusAbstractCssRepeatedRoundFaults(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumSilentLogicalFaultWeight, 1);
  assert.deepEqual(
    p.certificate.rows.map((x) => x.total),
    [139, 8736],
  );
  assert.equal(p.certificate.idealTerminalSyndromeBoundaryIncluded, true);
  assert.equal(
    verifyAbstractCssRepeatedRoundFaultCensus(r, p, 10000000).status,
    'verified-declared-repeated-abstract-CSS-fault-census',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.total = 138;
  assert.equal(
    verifyAbstractCssRepeatedRoundFaultCensus(r, bad, 10000000).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyAbstractCssRepeatedRoundFaultCensus(r, p, 1).status,
    'independent-repeated-CSS-fault-work-withheld',
  );
  assert.throws(
    () =>
      censusAbstractCssRepeatedRoundFaults({
        ...r,
        idleLocations: [...r.idleLocations, { ...r.idleLocations[0]!, id: 'duplicate-position' }],
      }),
    /caps/,
  );
});
