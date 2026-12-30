import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactTwoSubsetDurationCoupling,
  type ExactTwoSubsetDurationCouplingRequest,
} from '../src/research/exact-two-subset-duration-coupling.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactTwoSubsetDurationCouplingRequest = {
  first: [
    { slots: 1, probability: f(3, 4) },
    { slots: 3, probability: f(1, 4) },
  ],
  second: [
    { slots: 1, probability: f(3, 4) },
    { slots: 3, probability: f(1, 4) },
  ],
  deadline: 2,
  maxRationalBits: 128,
  maxWork: 10000,
};
test('sharp arbitrary-correlation two-subset deadline lower bound includes an exact adversarial coupling', () => {
  const e = certifyExactTwoSubsetDurationCoupling(r);
  assert.equal(e.status, 'certified-sharp-lower-bound');
  assert.deepEqual(e.certificate?.minimumCompleteByDeadline, f(1, 2));
  assert.deepEqual([e.certificate?.firstCut, e.certificate?.secondCut], [1, 1]);
  assert.deepEqual(e.certificate?.coupling, [
    { firstSlots: 1, secondSlots: 3, probability: f(1, 4) },
    { firstSlots: 3, secondSlots: 1, probability: f(1, 4) },
    { firstSlots: 1, secondSlots: 1, probability: f(1, 2) },
  ]);
  assert.equal(
    certifyExactTwoSubsetDurationCoupling({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
  assert.throws(
    () =>
      certifyExactTwoSubsetDurationCoupling({ ...r, first: [{ slots: 1, probability: f(1, 2) }] }),
    /sum/,
  );
});
test('exhaustive discrete four-ticket marginal permutation reference matches the sharp bound', () => {
  const permute = (xs: number[]): number[][] =>
    xs.length === 0
      ? [[]]
      : xs.flatMap((x, i) => permute(xs.filter((_, j) => i !== j)).map((rest) => [x, ...rest]));
  const values = [0, 1, 3, 5];
  for (let a = 0; a <= 4; a++)
    for (let b = 0; b <= 4; b++) {
      const first = [...Array<number>(a).fill(0), ...Array<number>(4 - a).fill(3)],
        second = [...Array<number>(b).fill(1), ...Array<number>(4 - b).fill(5)];
      const dist = (xs: number[]) =>
        values
          .filter((x) => xs.includes(x))
          .map((x) => ({ slots: x, probability: f(xs.filter((y) => y === x).length, 4) }));
      for (let deadline = 0; deadline <= 6; deadline++) {
        const expected = Math.min(
          ...permute(second).map((p) => first.filter((x, i) => x + p[i]! <= deadline).length),
        );
        const e = certifyExactTwoSubsetDurationCoupling({
          ...r,
          first: dist(first),
          second: dist(second),
          deadline,
        });
        assert.ok(e.certificate);
        assert.equal(
          BigInt(e.certificate.minimumCompleteByDeadline.numerator) * 4n,
          BigInt(expected) * BigInt(e.certificate.minimumCompleteByDeadline.denominator),
        );
      }
    }
  const failure = certifyExactTwoSubsetDurationCoupling({
    ...r,
    first: [{ slots: null, probability: f(1, 1) }],
  });
  assert.deepEqual(failure.certificate?.minimumCompleteByDeadline, f(0, 1));
});
