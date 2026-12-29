import { verifyNeutralAtomAodStroke } from '../src/research/neutral-atom-aod-stroke.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeNeutralAtomAodTransport as plan,
  type NeutralAtomAodTransportRequest,
} from '../src/research/neutral-atom-aod-transport-dp.js';
const r: NeutralAtomAodTransportRequest = {
  contextId: 'direct',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 1,
  maximumSpeedUnitsPerTick: 3,
  strokeOverheadTicks: 1,
  maxWork: 100000,
  atoms: [
    { id: 'a', from: [0, 0], to: [2, 0] },
    { id: 'b', from: [0, 3], to: [3, 3] },
  ],
};
test('line-order-constrained direct moves require two strokes, aligned moves one', () => {
  const a = plan(r);
  assert.equal(a.minimumTicks, '4');
  assert.equal(a.strokes, 2);
  assert.equal(a.transferCount, 4);
  assert.ok(a.witness.every((x) => x.proof.admitted));
  const b = plan({ ...r, atoms: [r.atoms[0]!, { ...r.atoms[1]!, to: [2, 3] }] });
  assert.equal(b.minimumTicks, '2');
  assert.equal(b.strokes, 1);
  assert.equal(b.transferCount, 4);
});
test('occupied-site exchange cannot be solved without intermediate waypoints', () => {
  const a = plan({
    ...r,
    atoms: [
      { id: 'a', from: [0, 0], to: [4, 0] },
      { id: 'b', from: [4, 0], to: [0, 0] },
    ],
  });
  assert.equal(a.status, 'infeasible-fixed-direct-moves');
  assert.equal(a.minimumTicks, null);
  assert.throws(() => plan({ ...r, maxWork: 1 }), /budget/);
});

test('ordered set-partition census independently matches minimum direct transport ticks', () => {
  for (let trial = 0; trial < 24; trial++) {
    const n = 3 + (trial % 2),
      atoms = Array.from({ length: n }, (_, i) => ({
        id: String(i),
        from: [0, 4 * i] as const,
        to: [1 + ((trial + i * 3) % 5), 4 * ((i + trial) % n)] as const,
      })),
      q = {
        ...r,
        atoms,
        maximumSpeedUnitsPerTick: 1 + (trial % 4),
        strokeOverheadTicks: trial % 3,
      };
    let optimum = Infinity;
    function search(done: number, cost: number) {
      if (done === (1 << n) - 1) {
        optimum = Math.min(optimum, cost);
        return;
      }
      for (let bits = 1; bits < 1 << n; bits++) {
        if (bits & done) continue;
        const a = atoms.map((x, i) => {
          const moved = (done & (1 << i)) !== 0,
            active = (bits & (1 << i)) !== 0;
          return {
            id: x.id,
            from: moved ? x.to : x.from,
            to: moved || active ? x.to : x.from,
            carriedByAod: active,
          };
        });
        const d = Math.max(
          1,
          ...a
            .filter((x) => x.carriedByAod)
            .map((x) =>
              Math.ceil(
                Math.hypot(x.to[0] - x.from[0], x.to[1] - x.from[1]) / q.maximumSpeedUnitsPerTick,
              ),
            ),
        );
        if (verifyNeutralAtomAodStroke({ ...q, startTick: 0, endTick: d, atoms: a }).admitted)
          search(done | bits, cost + d + q.strokeOverheadTicks);
      }
    }
    search(0, 0);
    assert.equal(
      plan(q).minimumTicks,
      optimum === Infinity ? null : String(optimum),
      'case ' + trial,
    );
  }
});
