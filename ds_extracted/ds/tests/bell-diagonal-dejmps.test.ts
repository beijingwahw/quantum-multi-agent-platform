import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBellDiagonalDejmps as evaluate,
  evaluateStagedBellDejmps as staged,
  type BellDiagonalDejmpsRequest,
} from '../src/research/bell-diagonal-dejmps.js';
type Dist = Extract<
  BellDiagonalDejmpsRequest['inputs'],
  { independence: 'independent' }
>['control'];
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const pure = (i: number) =>
  Array.from({ length: 4 }, (_, j) => p(Number(i === j))) as unknown as Dist;
const probability = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('all sixteen Bell-label input pairs replay direct four-qubit bilateral Rx/CNOT statevector projections', () => {
  const s = Math.SQRT1_2;
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 4; b++) {
      let re = Array<number>(16).fill(0),
        im = Array<number>(16).fill(0);
      const label = (i: number, k: number) => (k << 1) | (k ^ (i >> 1));
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++)
          re[(label(a, i) << 2) | label(b, j)] = 0.5 * (-1) ** ((a & 1) * i + (b & 1) * j);
      // A1,B1,A2,B2; Rx(+pi/2) on A, inverse on B.
      for (const [bit, sign] of [
        [3, -1],
        [2, 1],
        [1, -1],
        [0, 1],
      ] as const) {
        const nr = re.map((x, i) => s * (x - sign * im[i ^ (1 << bit)]!));
        im = im.map((x, i) => s * (x + sign * re[i ^ (1 << bit)]!));
        re = nr;
      }
      function cx(i: number) {
        let j = i;
        if (i & 8) j ^= 2;
        if (i & 4) j ^= 1;
        return j;
      }
      re = re.map((_, i) => re[cx(i)]!);
      im = im.map((_, i) => im[cx(i)]!);
      const expected = Array<number>(4).fill(0);
      for (const target of [0, 3])
        for (let l = 0; l < 4; l++) {
          const i = label(l, 0) * 4 + target,
            j = label(l, 1) * 4 + target,
            sgn = (-1) ** (l & 1);
          expected[l]! += ((re[i]! + sgn * re[j]!) ** 2 + (im[i]! + sgn * im[j]!) ** 2) / 2;
        }
      const got = evaluate({
        inputs: { independence: 'independent', control: pure(a), target: pure(b) },
        maxIntegerBits: 512,
      });
      assert.ok(
        Math.abs(probability(got.successProbability) - expected.reduce((x, y) => x + y, 0)) < 1e-12,
      );
      for (const [i, v] of got.unconditionalRetainedBellMass!.entries())
        assert.ok(Math.abs(probability(v) - expected[i]!) < 1e-12);
    }
});
test('same Bell marginals can have different purification probabilities under declared correlations', () => {
  const mixed: Dist = [p(1, 2), p(0), p(1, 2), p(0)];
  const independent = evaluate({
    inputs: { independence: 'independent', control: mixed, target: mixed },
    maxIntegerBits: 512,
  });
  const joint = [
    mixed.map(() => p(0)),
    mixed.map(() => p(0)),
    mixed.map(() => p(0)),
    mixed.map(() => p(0)),
  ];
  joint[0]![0] = p(1, 2);
  joint[2]![2] = p(1, 2);
  const correlated = evaluate({
    inputs: {
      independence: 'declared-joint',
      joint: joint as unknown as Extract<
        BellDiagonalDejmpsRequest['inputs'],
        { independence: 'declared-joint' }
      >['joint'],
    },
    maxIntegerBits: 512,
  });
  assert.equal(probability(independent.successProbability), 0.5);
  assert.equal(probability(correlated.successProbability), 1);
});
test('staged background failure preserves the aged service Bell state; final output success is joint', () => {
  const base = {
    independence: 'independent-initial-pairs-and-memory-channels' as const,
    service: pure(0),
    backgroundA: pure(0),
    backgroundB: pure(2),
    serviceRetention: p(1, 2),
    backgroundResultRetention: p(1),
    maxIntegerBits: 512,
  };
  const fail = staged(base);
  assert.equal(probability(fail.backgroundSuccess), 0);
  assert.equal(probability(fail.serviceOnBackgroundFailure![0]!), 0.625);
  assert.equal(fail.finalSuccessGivenBackground, null);
  const success = staged({ ...base, backgroundB: pure(0), serviceRetention: p(1) });
  assert.equal(probability(success.jointFinalSuccess), 1);
  assert.equal(probability(success.finalConditionalOutput![0]!), 1);
});
