import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeNeutralAtomAodTransport,
  type NeutralAtomAodTransportRequest,
} from '../src/research/neutral-atom-aod-transport-dp.js';
import { verifyNeutralAtomAodTransport } from '../src/research/neutral-atom-aod-transport-dp-replay.js';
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
test('independent reverse-optimized reachable DAG verifies explicit direct move scope, rejects forged census and exhausts safely', () => {
  const cases = [
    r,
    { ...r, atoms: [r.atoms[0]!, { ...r.atoms[1]!, to: [2, 3] as const }] },
    {
      ...r,
      atoms: [
        { id: 'a', from: [0, 0] as const, to: [4, 0] as const },
        { id: 'b', from: [4, 0] as const, to: [0, 0] as const },
      ],
    },
    { ...r, atoms: r.atoms.map((x) => ({ ...x, to: x.from })) },
  ];
  for (const q of cases) {
    const e = optimizeNeutralAtomAodTransport(q);
    const verified = verifyNeutralAtomAodTransport(q, e, 100000);
    assert.equal(verified.valid, true, verified.error ?? 'failed');
    assert.equal(
      verifyNeutralAtomAodTransport(q, { ...e, states: e.states + 1 }, 100000).valid,
      false,
    );
    assert.equal(verifyNeutralAtomAodTransport(q, e, 1).status, 'independent-work-exhausted');
  }
});
test('24 seeded direct move graphs independently reproduce exact original minimum and all reachable transition counts', () => {
  for (let k = 0; k < 24; k++) {
    const n = 3 + (k % 2);
    const q = {
      ...r,
      atoms: Array.from({ length: n }, (_, i) => ({
        id: String(i),
        from: [0, 4 * i] as const,
        to: [1 + ((k + i * 3) % 5), 4 * ((i + k) % n)] as const,
      })),
      maximumSpeedUnitsPerTick: 1 + (k % 4),
      strokeOverheadTicks: k % 3,
    };
    const e = optimizeNeutralAtomAodTransport(q),
      v = verifyNeutralAtomAodTransport(q, e, 100000);
    assert.equal(v.valid, true, 'case ' + k + ': ' + (v.error ?? 'unknown'));
  }
});
