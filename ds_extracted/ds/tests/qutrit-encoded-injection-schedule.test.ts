import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyQutritEncodedInjectionSchedule,
  type QutritEncodedInjectionScheduleRequest,
} from '../src/research/qutrit-encoded-injection-schedule.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-injection-schedule',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: QutritEncodedInjectionScheduleRequest = {
  injection: {
    dataCode: code,
    resourceCode: code,
    dataPhaseSitePowers: signs,
    resourcePhaseExponents: [0, 1, 8],
    targetPhaseExponents: [0, 8, 1],
  },
  supply: {
    contextId: 'typed-qutrit-injection-schedule',
    factoryResourceCode: code,
    factoryPhaseExponents: [0, 1, 8],
    physicalQutritsPerFactory: 10,
    firstReleaseTick: 0,
    periodTicks: 3,
    bufferCapacity: 0,
    initialStored: 0,
    maximumFactories: 4,
  },
  events: ['a', 'b', 'c'].map((id) => ({ id, dataBlockId: id, startTick: 0 })),
  perInjectionMaximumParallelGates: 3,
  perInjectionMaximumActiveQutrits: 6,
  maximumConcurrentInjections: 3,
  declaredLogicalMeasurementTicks: 1,
};
test('verified worst qutrit injection branch reserves exact typed supply and nonoverlapping data block schedule', () => {
  const e = certifyQutritEncodedInjectionSchedule(r);
  assert.equal(e.status, 'certified-scheduled-injection-demand');
  assert.equal(e.certificate?.worstDurationTicks, 10);
  assert.equal(e.certificate?.peakConcurrentInjections, 3);
  assert.equal(e.certificate?.supply.selected?.factories, 3);
  assert.equal(e.certificate?.peakReservedResourceQutrits, 21);
  assert.equal(
    certifyQutritEncodedInjectionSchedule({ ...r, maximumConcurrentInjections: 2 }).status,
    'dedicated-concurrency-capacity-refused',
  );
  assert.equal(
    certifyQutritEncodedInjectionSchedule({
      ...r,
      events: r.events.map((x) => ({ ...x, dataBlockId: 'same' })),
    }).status,
    'data-block-overlap-refused',
  );
  assert.equal(
    certifyQutritEncodedInjectionSchedule({ ...r, supply: { ...r.supply, maximumFactories: 2 } })
      .status,
    'supply-deadline-refused',
  );
});
