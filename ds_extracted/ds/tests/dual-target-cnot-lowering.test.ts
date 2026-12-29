import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lowerDualTargetCnot as lower,
  type DualTargetCnotRequest,
} from '../src/research/dual-target-cnot-lowering.js';
const base = {
  calibrationId: 'c1',
  evidenceOrigin: 'synthetic' as const,
  durationTicks: 512,
  conditionalLeakageUpperPpb: 500000,
  mixedTargetRotationUpperNrad: 100,
};
const r: DualTargetCnotRequest = {
  contextId: 'same-target',
  calibrationId: 'c1',
  evidenceOrigin: 'synthetic',
  qubits: 4,
  gates: [
    { id: 'a', control: 0, target: 1 },
    { id: 'b', control: 0, target: 2 },
    { id: 'c', control: 0, target: 3 },
  ],
  singles: [1, 2, 3].map((target) => ({ ...base, control: 0, target })),
  duals: [
    {
      ...base,
      control: 0,
      targets: [1, 2],
      conditionalLeakageUpperPpb: 1500000,
      mixedTargetRotationUpperNrad: 2000000,
    },
    {
      ...base,
      durationTicks: 640,
      control: 0,
      targets: [2, 3],
      conditionalLeakageUpperPpb: 900000,
      mixedTargetRotationUpperNrad: 500000,
    },
  ],
  maxConditionalLeakagePpb: 2000000,
  maxMixedTargetRotationNrad: 2000100,
  maxStates: 1000,
  maxWork: 100000,
};
test('calibrated adjacent native lowering preserves ideal GF2 map, gates and independent risk budgets', () => {
  const a = lower(r);
  assert.equal(a.selected?.durationTicks, '1024');
  assert.deepEqual(a.events[0]?.gateIds, ['a', 'b']);
  assert.equal(a.exactIdealLinearTransformation, true);
  const b = lower({ ...r, maxMixedTargetRotationNrad: 600000 });
  assert.equal(b.selected?.durationTicks, '1152');
  assert.deepEqual(b.events[1]?.gateIds, ['b', 'c']);
  const c = lower({ ...r, maxConditionalLeakagePpb: 1400000 });
  assert.equal(c.selected?.durationTicks, '1152');
  assert.equal(lower({ ...r, maxConditionalLeakagePpb: 1399999 }).selected, null);
});
test('exhaustive tilings give the same minimum on small overlapping native candidates', () => {
  for (let trial = 0; trial < 45; trial++) {
    const gates = Array.from({ length: 3 + (trial % 9) }, (_, i) => ({
      id: String(i),
      control: 0,
      target: 1 + ((i + trial) % 3),
    }));
    const request = {
      ...r,
      gates,
      maxConditionalLeakagePpb: 1000000 + trial * 110000,
      maxMixedTargetRotationNrad: 300000 + trial * 100000,
    };
    let min = Infinity;
    function visit(i: number, t: number, l: number, a: number) {
      if (l > request.maxConditionalLeakagePpb || a > request.maxMixedTargetRotationNrad) return;
      if (i === gates.length) {
        min = Math.min(min, t);
        return;
      }
      visit(i + 1, t + 512, l + 500000, a + 100);
      const x = gates[i],
        y = gates[i + 1];
      const p =
        y === undefined
          ? undefined
          : r.duals.find((p) => p.targets.includes(x!.target) && p.targets.includes(y.target));
      if (p !== undefined)
        visit(
          i + 2,
          t + p.durationTicks,
          l + p.conditionalLeakageUpperPpb,
          a + p.mixedTargetRotationUpperNrad,
        );
    }
    visit(0, 0, 0, 0);
    const result = lower(request);
    assert.equal(result.selected === null ? Infinity : Number(result.selected.durationTicks), min);
  }
});
test('context, duplicate calibration, nonmatching target and work exhaustion are not silent admission', () => {
  assert.throws(
    () => lower({ ...r, duals: [{ ...r.duals[0]!, calibrationId: 'other' }] }),
    /calibration/,
  );
  assert.throws(
    () => lower({ ...r, duals: [r.duals[0]!, { ...r.duals[0]!, targets: [2, 1] }] }),
    /duplicate/,
  );
  assert.throws(() => lower({ ...r, maxWork: 1 }), /work/);
  assert.equal(lower({ ...r, duals: [] }).selected?.durationTicks, '1536');
});
