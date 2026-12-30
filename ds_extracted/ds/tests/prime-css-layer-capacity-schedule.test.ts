import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssLayerCapacitySchedule,
  type PrimeCssLayerCapacityScheduleRequest,
} from '../src/research/prime-css-layer-capacity-schedule.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-capacity-layers',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssLayerCapacityScheduleRequest = {
  program: {
    blocks: [
      { id: 'a', code },
      { id: 'b', code },
    ],
    operations: [
      {
        id: 'h',
        kind: 'local',
        blockId: 'a',
        cycle: 0,
        sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
      },
      {
        id: 's',
        kind: 'local',
        blockId: 'b',
        cycle: 0,
        sitePrograms: signs.map((s) => [s === 1 ? 'P' : 'Pinv']),
      },
      { id: 'sum', kind: 'sum', controlId: 'a', targetId: 'b', cycle: 1 },
    ],
  },
  maximumParallelGates: 5,
  maximumActiveQudits: 7,
  maxOutputLayers: 100,
  maxPackingWork: 10000,
};
test('minimum packed physical sublayers preserve verified barriers and explicit gate/qudit capacity', () => {
  const e = certifyPrimeCssLayerCapacitySchedule(r);
  assert.equal(e.status, 'certified-minimum');
  assert.ok(e.certificate);
  assert.deepEqual(
    e.certificate.originals.map((x) => x.minimumSublayers),
    [3, 3],
  );
  assert.equal(e.certificate.scheduledSublayers, 6);
  assert.equal(e.certificate.physicalGateCount, 21);
  assert.ok(e.certificate.peakActiveQudits <= 7);
  assert.equal(
    certifyPrimeCssLayerCapacitySchedule({ ...r, maximumActiveQudits: 1 }).status,
    'two-qudit-capacity-infeasible',
  );
  assert.equal(
    certifyPrimeCssLayerCapacitySchedule({ ...r, maxOutputLayers: 2 }).status,
    'output-layer-budget-exhausted',
  );
});
test('balanced two-qudit distribution attains four sublayers for mixed disjoint original layer', () => {
  const e = certifyPrimeCssLayerCapacitySchedule({
    ...r,
    maximumParallelGates: 4,
    maximumActiveQudits: 6,
    program: {
      blocks: [...r.program.blocks, { id: 'c', code }],
      operations: [
        {
          id: 'local',
          kind: 'local',
          blockId: 'c',
          cycle: 0,
          sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
        },
        { id: 'sum', kind: 'sum', cycle: 0, controlId: 'a', targetId: 'b' },
      ],
    },
  });
  assert.equal(e.status, 'certified-minimum');
  assert.equal(e.certificate?.scheduledSublayers, 4);
  assert.equal(e.certificate?.physicalGateCount, 14);
});

test('small disjoint physical gate capacity census matches independent brute bin packing', () => {
  function brute(s: number, d: number, G: number, Q: number): number | null {
    const sizes = [...Array<number>(d).fill(2), ...Array<number>(s).fill(1)];
    if (sizes.length === 0) return 0;
    if (d > 0 && Q < 2) return null;
    for (let L = 1; L <= sizes.length; L++) {
      const gates = Array<number>(L).fill(0),
        qudits = Array<number>(L).fill(0);
      function place(i: number): boolean {
        if (i === sizes.length) return true;
        const w = sizes[i]!;
        for (let j = 0; j < L; j++) {
          if (gates[j] === G || qudits[j]! + w > Q) continue;
          gates[j] = gates[j]! + 1;
          qudits[j] = qudits[j]! + w;
          if (place(i + 1)) return true;
          gates[j] = gates[j]! - 1;
          qudits[j] = qudits[j]! - w;
        }
        return false;
      }
      if (place(0)) return L;
    }
    return null;
  }
  const one: PrimeCssLogicalCode = {
    contextId: 'unencoded-packing-reference',
    prime: 3,
    physicalQudits: 1,
    xChecks: [],
    zChecks: [],
    logicalX: [[1]],
    logicalZ: [[1]],
  };
  for (let s = 0; s <= 3; s++)
    for (let d = 0; d <= 3; d++) {
      if (s + d === 0) continue;
      const blocks = Array.from({ length: s + 2 * d }, (_, i) => ({ id: 'b' + i, code: one }));
      const operations: PrimeCssLayerCapacityScheduleRequest['program']['operations'] = [
        ...Array.from({ length: s }, (_, i) => ({
          id: 'local' + i,
          kind: 'local' as const,
          cycle: 0,
          blockId: 'b' + i,
          sitePrograms: [['F' as const]],
        })),
        ...Array.from({ length: d }, (_, i) => ({
          id: 'sum' + i,
          kind: 'sum' as const,
          cycle: 0,
          controlId: 'b' + (s + 2 * i),
          targetId: 'b' + (s + 2 * i + 1),
        })),
      ];
      for (let G = 1; G <= 3; G++)
        for (let Q = 1; Q <= 4; Q++) {
          const expected = brute(s, d, G, Q);
          const e = certifyPrimeCssLayerCapacitySchedule({
            ...r,
            program: { blocks, operations },
            maximumParallelGates: G,
            maximumActiveQudits: Q,
          });
          assert.equal(e.certificate?.scheduledSublayers ?? null, expected);
        }
    }
});
