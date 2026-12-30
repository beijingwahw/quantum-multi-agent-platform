import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  derivePrimeQuditPuncture,
  evaluatePrimeQuditDistillation,
  type PrimeQuditPunctureRequest,
} from '../src/research/prime-qudit-distillation.js';
const rm = (p: number, r: number, punctures: number[]): PrimeQuditPunctureRequest => ({
  prime: p,
  punctures,
  rows: Array.from({ length: r + 1 }, (_, k) => Array.from({ length: p }, (_, x) => x ** k % p)),
});
const number = (x: { numerator: string; denominator: string } | null) =>
  x === null ? NaN : Number(x.numerator) / Number(x.denominator);
function enumerate(code: PrimeQuditPunctureRequest, weights: ReadonlyArray<readonly number[]>) {
  const c = derivePrimeQuditPuncture(code),
    p = code.prime,
    n = c.physicalInputs,
    k = c.logicalOutputs;
  let total = 0n,
    accepted = 0n,
    any = 0n,
    avg = 0n,
    pair = 0n;
  const marginals = Array.from({ length: k }, () => 0n);
  function visit(e: number[], w: bigint) {
    if (e.length < n) {
      for (const [j, x] of weights[e.length]!.entries()) if (x) visit([...e, j], w * BigInt(x));
      return;
    }
    total += w;
    const dot = (a: readonly number[]) => a.reduce((s, x, i) => s + x * e[i]!, 0) % p;
    if (c.checks.some((row) => dot(row) !== 0)) return;
    accepted += w;
    let wrong = 0;
    for (const [i, row] of c.logical.entries())
      if (dot(row) !== 0) {
        wrong++;
        marginals[i]! += w;
      }
    if (wrong) any += w;
    avg += BigInt(wrong) * w;
    pair += BigInt(wrong * (wrong - 1)) * w;
  }
  visit([], 1n);
  return { total, accepted, any, avg, pair, marginals, k };
}
function check(code: PrimeQuditPunctureRequest, weights: ReadonlyArray<readonly number[]>) {
  const r = evaluatePrimeQuditDistillation({
    code,
    siteWeights: weights,
    maxStates: 262144,
    maxTransitions: 1_000_000,
  });
  const z = enumerate(code, weights);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
  near(number(r.acceptance), Number(z.accepted) / Number(z.total));
  near(number(r.conditionalAnyLogicalError), Number(z.any) / Number(z.accepted));
  near(number(r.conditionalAverageLogicalError), Number(z.avg) / Number(z.accepted * BigInt(z.k)));
  if (z.k > 1)
    near(
      number(r.conditionalPairError),
      Number(z.pair) / Number(z.accepted * BigInt(z.k * (z.k - 1))),
    );
  for (const [i, m] of z.marginals.entries())
    near(number(r.conditionalMarginals[i]!), Number(m) / Number(z.accepted));
  return r;
}
test('unweighted RM5 puncture derives checks, verifies single-site detection and exact ideal acceptance', () => {
  const c = derivePrimeQuditPuncture(rm(5, 1, [0]));
  assert.deepEqual(c.checks, [[1, 2, 3, 4]]);
  // RREF logical representative differs from constant row by a check.
  assert.deepEqual(
    c.logical[0]!.map((x, i) => (x + c.checks[0]![i]!) % 5),
    [1, 1, 1, 1],
  );
  assert.equal(c.distanceAtLeastTwo, true);
  const r = check(
    rm(5, 1, [0]),
    Array.from({ length: 4 }, () => [1, 0, 0, 0, 0]),
  );
  assert.deepEqual(r.acceptance, { numerator: '1', denominator: '1' });
  assert.deepEqual(r.conditionalAverageLogicalError, { numerator: '0', denominator: '1' });
});
test('64 independent heterogeneous prime-5 error censuses reproduce exact conditional masses', () => {
  let seed = 73;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const weights = Array.from({ length: 4 }, () => [
      1 + draw(8),
      ...Array.from({ length: 4 }, () => draw(4)),
    ]);
    check(rm(5, 1, [draw(5)]), weights);
  }
});
test('multi-output prime-11 puncture tracks correlated accepted output errors, not independent marginals', () => {
  const code = rm(11, 3, [0, 1]),
    c = derivePrimeQuditPuncture(code);
  assert.equal(c.logicalOutputs, 2);
  assert.equal(c.distanceAtLeastTwo, true);
  const weights = Array.from({ length: c.physicalInputs }, () => [5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const r = check(code, weights);
  const joint = number(r.conditionalPairError);
  assert.ok(joint >= 0);
  assert.ok(
    Math.abs(joint - number(r.conditionalMarginals[0]!) * number(r.conditionalMarginals[1]!)) >
      1e-9,
  );
});
test('reject invalid triorthogonality, dependent puncture, composite dimension and work exhaustion', () => {
  const r = rm(5, 1, [0]);
  assert.throws(() => derivePrimeQuditPuncture({ ...r, prime: 6 }), /Invalid/);
  assert.throws(
    () =>
      derivePrimeQuditPuncture({
        ...r,
        rows: [
          [1, 1, 1, 1, 1],
          [0, 1, 2, 3, 3],
        ],
      }),
    /orthogonal/,
  );
  const request = {
    code: r,
    siteWeights: Array.from({ length: 4 }, () => [1, 1, 1, 1, 1]),
    maxStates: 25,
    maxTransitions: 1000,
  };
  assert.throws(
    () => evaluatePrimeQuditDistillation({ ...request, maxStates: 24 }),
    /state budget/,
  );
  assert.throws(
    () => evaluatePrimeQuditDistillation({ ...request, maxTransitions: 1 }),
    /transition budget/,
  );
  assert.throws(
    () =>
      evaluatePrimeQuditDistillation({
        ...request,
        siteWeights: [[0, 0, 0, 0, 0], ...request.siteWeights.slice(1)],
      }),
    /Zero/,
  );
});
