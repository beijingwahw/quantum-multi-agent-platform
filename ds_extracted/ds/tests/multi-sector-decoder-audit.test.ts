import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  freezeMultiSectorDecoderAudit,
  type MultiSectorAuditModel,
} from '../src/research/multi-sector-decoder-audit.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const model: MultiSectorAuditModel = {
  contextId: 'four-sector',
  syndromeBits: 0,
  logicalBits: 2,
  maxRationalBits: 128,
  groups: [
    {
      id: 'cat',
      outcomes: [
        { id: 'A1', syndrome: '', sector: '00', probability: f(2, 10) },
        { id: 'A2', syndrome: '', sector: '00', probability: f(2, 10) },
        { id: 'B', syndrome: '', sector: '01', probability: f(3, 10) },
        { id: 'C', syndrome: '', sector: '10', probability: f(2, 10) },
        { id: 'D', syndrome: '', sector: '11', probability: f(1, 10) },
      ],
    },
  ],
};
test('multi-sector leader payment and overlapping directions cannot mark more mass than true MAP loss', () => {
  const dirs = [
    [['A1'], ['A2'], ['B'], ['C']],
    [['A1'], ['B'], ['C'], ['D']],
  ];
  const audit = freezeMultiSectorDecoderAudit(
    model,
    [{ syndrome: '', prediction: '01', directions: dirs }],
    20,
  );
  assert.equal(audit.rows[0]?.leader, '00');
  assert.deepEqual(audit.foundUnionMapLossLowerBound, f(3, 5));
  assert.deepEqual(audit.expectedMarkedLowerBound, f(3, 5));
  // A's two-direction overlap must not spend competitor B twice; A1/A2
  // each receive 3/4, C and D each fully marked, B is the decoder choice.
  assert.equal(audit.mark(['A1'], '01', f(3, 4)).marked, true);
  assert.equal(audit.mark(['A1'], '01', f(1, 1)).marked, false);
  assert.equal(audit.mark(['B'], '01', f(1, 4)).marked, false);
  assert.equal(audit.mark(['D'], '01', f(1, 1)).marked, true);
  assert.throws(() => audit.mark(['A1'], '10', f(1, 2)), /frozen/);
  assert.throws(
    () =>
      freezeMultiSectorDecoderAudit(
        model,
        [{ syndrome: '', prediction: '01', directions: [[['A1'], ['A1']]] }],
        10,
      ),
    /duplicated/,
  );
});
test('64 seeded categorical sector distributions and incomplete overlapping searches bound true exact MAP loss', () => {
  let rng = 433;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const masses = Array.from({ length: 8 }, () => 1 + draw(6));
    const den = masses.reduce((a, b) => a + b);
    const outcomes = masses.map((p, i) => ({
      id: String(i),
      syndrome: '',
      sector: (i % 4).toString(2).padStart(2, '0'),
      probability: f(p, den),
    }));
    const r = freezeMultiSectorDecoderAudit(
      { ...model, groups: [{ id: 'cat', outcomes }] },
      [
        {
          syndrome: '',
          prediction: draw(4).toString(2).padStart(2, '0'),
          directions: [0, 1].map(() => outcomes.filter(() => draw(2)).map((o) => [o.id])),
        },
      ],
      100,
    );
    const sectorMass = [0, 0, 0, 0];
    masses.forEach((p, i) => (sectorMass[i % 4]! += p));
    const trueLoss = den - Math.max(...sectorMass),
      a = r.expectedMarkedLowerBound;
    assert.ok(BigInt(a.numerator) * BigInt(den) <= BigInt(trueLoss) * BigInt(a.denominator));
  }
});
