import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  prepareDecoderFoundMassAudit,
  type DecoderAuditModel,
} from '../src/research/decoder-found-mass-audit.js';
const f = (numerator: number, denominator: number) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
const model: DecoderAuditModel = {
  contextId: 'test',
  syndromeBits: 1,
  maxRationalBits: 128,
  groups: [
    {
      id: 'a',
      outcomes: [
        { id: 'none', probability: f(1, 2), syndrome: '0', logical: 0 },
        { id: 'd', probability: f(1, 4), syndrome: '1', logical: 0 },
        { id: 'l', probability: f(1, 4), syndrome: '1', logical: 1 },
      ],
    },
    {
      id: 'b',
      outcomes: [
        { id: 'none', probability: f(3, 4), syndrome: '0', logical: 0 },
        { id: 'l', probability: f(1, 4), syndrome: '0', logical: 1 },
      ],
    },
  ],
};
test('full categorical found sets recover exact binary coset-MAP risk; partial sets only lower it', () => {
  const plans = [
    {
      syndrome: '0',
      prediction: 0 as const,
      foundConfigurations: [
        ['none', 'none'],
        ['none', 'l'],
      ],
    },
    {
      syndrome: '1',
      prediction: 1 as const,
      foundConfigurations: [
        ['d', 'none'],
        ['d', 'l'],
        ['l', 'none'],
        ['l', 'l'],
      ],
    },
  ];
  const full = prepareDecoderFoundMassAudit(model, plans, 10);
  // s=0 masses 3/8,1/8; s=1 masses 1/4,1/4.
  assert.deepEqual(full.optimalLogicalFailureLowerBound, f(3, 8));
  assert.deepEqual(full.rows[0]?.failureMarkProbability, f(1, 1));
  assert.deepEqual(full.rows[1]?.foundMass, [f(1, 4), f(1, 4)]);
  const partial = prepareDecoderFoundMassAudit(
    model,
    [
      {
        ...plans[1]!,
        foundConfigurations: [
          ['d', 'none'],
          ['l', 'l'],
        ],
      },
    ],
    10,
  );
  assert.deepEqual(partial.optimalLogicalFailureLowerBound, f(0, 1));
  assert.notEqual(partial.planDigest, full.planDigest);
  const ratio = prepareDecoderFoundMassAudit(
    model,
    [
      {
        ...plans[1]!,
        foundConfigurations: [
          ['d', 'none'],
          ['l', 'none'],
          ['l', 'l'],
        ],
      },
    ],
    10,
  );
  assert.deepEqual(ratio.rows[0]?.failureMarkProbability, f(3, 4));
  assert.deepEqual(ratio.optimalLogicalFailureLowerBound, f(3, 16));
  assert.deepEqual(
    prepareDecoderFoundMassAudit(model, [], 0).optimalLogicalFailureLowerBound,
    f(0, 1),
  );
});
test('duplicate configurations, wrong syndrome, bad probability, unknown and out-of-budget are rejected', () => {
  const row = { syndrome: '1', prediction: 0 as const, foundConfigurations: [['d', 'none']] };
  assert.throws(
    () =>
      prepareDecoderFoundMassAudit(
        model,
        [{ ...row, foundConfigurations: [...row.foundConfigurations, ...row.foundConfigurations] }],
        10,
      ),
    /Duplicate/,
  );
  assert.throws(() => prepareDecoderFoundMassAudit(model, [row, row], 10), /duplicate syndrome/);
  assert.throws(
    () => prepareDecoderFoundMassAudit(model, [{ ...row, syndrome: '0' }], 10),
    /wrong syndrome/,
  );
  assert.throws(
    () => prepareDecoderFoundMassAudit(model, [{ ...row, foundConfigurations: [['d', 'x']] }], 10),
    /Unknown/,
  );
  assert.throws(() => prepareDecoderFoundMassAudit(model, [row], 0), /budget/);
  assert.throws(
    () =>
      prepareDecoderFoundMassAudit(
        { ...model, groups: [{ ...model.groups[0]!, outcomes: [] }] },
        [row],
        10,
      ),
    /categorical/,
  );
  const changed = { ...model, contextId: 'next' };
  assert.notEqual(
    prepareDecoderFoundMassAudit(model, [row], 10).modelDigest,
    prepareDecoderFoundMassAudit(changed, [row], 10).modelDigest,
  );
});

test('seeded categorical exhaustive oracle bounds exact MAP risk under incomplete found sets', () => {
  let state = 889;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  };
  for (let trial = 0; trial < 48; trial++) {
    const groups = Array.from({ length: 3 }, (_, g) => {
      const a = 1 + draw(3),
        b = 1 + draw(3);
      const masses = [a, b, 8 - a - b];
      return {
        id: String(g),
        outcomes: masses.map((m, i) => ({
          id: String(i),
          probability: f(m, 8),
          syndrome: String(draw(2)),
          logical: draw(2) as 0 | 1,
        })),
      };
    });
    const testModel: DecoderAuditModel = {
      contextId: 'seed:' + trial,
      syndromeBits: 1,
      maxRationalBits: 128,
      groups,
    };
    const full = [0, 1].map((s) => ({
      syndrome: String(s),
      prediction: draw(2) as 0 | 1,
      foundConfigurations: [] as string[][],
    }));
    const partial = full.map((p) => ({ ...p, foundConfigurations: [] as string[][] }));
    const totals = [
      [0, 0],
      [0, 0],
    ];
    const subTotals = [
      [0, 0],
      [0, 0],
    ];
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++)
        for (let c = 0; c < 3; c++) {
          const indexes = [a, b, c];
          const outcomes = indexes.map((idx, g) => groups[g]!.outcomes[idx]!);
          const s = outcomes.reduce((acc, o) => acc ^ Number(o.syndrome), 0);
          const l = outcomes.reduce((acc, o) => acc ^ o.logical, 0);
          const mass = outcomes.reduce((acc, o) => acc * Number(o.probability.numerator), 1);
          totals[s]![l]! += mass;
          const config = indexes.map(String);
          full[s]!.foundConfigurations.push(config);
          if (draw(2) === 0) {
            partial[s]!.foundConfigurations.push(config);
            subTotals[s]![l]! += mass;
          }
        }
    const r = prepareDecoderFoundMassAudit(testModel, full, 27);
    const p = prepareDecoderFoundMassAudit(testModel, partial, 27);
    const expected = totals.reduce((sum, a) => sum + Math.min(...a), 0);
    const expectedPartial = subTotals.reduce((sum, a) => sum + Math.min(...a), 0);
    const units = (x: { numerator: string; denominator: string }) =>
      (BigInt(x.numerator) * 512n) / BigInt(x.denominator);
    assert.equal(units(r.optimalLogicalFailureLowerBound), BigInt(expected));
    assert.equal(units(p.optimalLogicalFailureLowerBound), BigInt(expectedPartial));
    assert.ok(expectedPartial <= expected);
  }
});
