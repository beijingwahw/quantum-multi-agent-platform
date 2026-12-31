import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundedComplexRational,
  type GaussianRational,
} from '../src/research/bounded-complex-rational.js';
import { certifyTimeLocalGeneratorGksl } from '../src/research/time-local-generator-gksl.js';
import { verifyTimeLocalGeneratorGksl } from '../src/research/time-local-generator-gksl-replay.js';

test('complex qutrit and ququart two-channel generators have exact rank and independently replay signed rate obstructions', () => {
  const a = boundedComplexRational(256);
  const c = (r: number, i = 0): GaussianRational => ({ re: a.f(BigInt(r)), im: a.f(BigInt(i)) });
  for (const d of [3, 4]) {
    const grid = (f: (i: number, j: number) => GaussianRational) =>
      Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => f(i, j)));
    const sum = (f: (k: number) => GaussianRational) =>
      Array.from({ length: d }, (_, k) => f(k)).reduce(a.cadd, a.zero);
    const v = grid((i, j) => (i === 0 && j === 1 ? c(1) : i === 1 && j === 2 ? c(0, 1) : a.zero));
    const w = grid((i, j) => (i === 0 && j === 2 ? c(1, 1) : i === 1 && j === 0 ? c(1) : a.zero));
    const operators = [v, w];
    const id = grid((i, j) => (i === j ? a.one : a.zero)).map((row) => row.map(a.serialize));
    for (const signed of [1, -1]) {
      const images = Array.from({ length: d * d }, (_, k) => {
        const p = Math.floor(k / d),
          q = k % d;
        return grid((i, j) => {
          let s = a.zero;
          for (let t = 0; t < operators.length; t++) {
            const x = operators[t]!,
              rate = t === 0 ? 1 : signed;
            const gain = a.cmul(x[i]![p]!, a.conj(x[j]![q]!));
            const left = j === q ? sum((h) => a.cmul(a.conj(x[h]![i]!), x[h]![p]!)) : a.zero;
            const right = i === p ? sum((h) => a.cmul(a.conj(x[h]![q]!), x[h]![j]!)) : a.zero;
            s = a.cadd(
              s,
              a.cscale(a.cadd(gain, a.cscale(a.cadd(left, right), -1n, 2n)), BigInt(rate)),
            );
          }
          return s;
        }).map((row) => row.map(a.serialize));
      });
      const r = {
        dimension: d,
        generatorImages: images,
        unitaryGenerators: [{ id: 'I', matrix: id }],
        maxRationalBits: 256,
      };
      const e = certifyTimeLocalGeneratorGksl(r);
      assert.equal(e.status, signed === 1 ? 'gksl-at-declared-time' : 'not-gksl-at-declared-time');
      assert.equal(e.rank, signed === 1 ? 2 : null);
      const replay = verifyTimeLocalGeneratorGksl(r, e);
      assert.equal(replay.valid, true, replay.error ?? 'unknown replay failure');
    }
  }
});
