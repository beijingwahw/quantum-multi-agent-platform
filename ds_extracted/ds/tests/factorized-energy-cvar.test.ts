import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFactorizedEnergyCvar as cvar } from '../src/research/factorized-energy-cvar.js';
const base = {
  alpha: { numerator: 1, denominator: 2 },
  independence: 'declared-product-of-factor-distributions' as const,
  maxBins: 1000,
  maxWork: 100000,
  maxRationalBits: 4096,
};
const unit = 1n << 1074n;
const factor = (id: string, energies: readonly number[], probabilities: readonly number[]) => ({
  id,
  energyUnits: energies.map((e) => (BigInt(e) * unit).toString()),
  rawBornWeights: probabilities,
});
test('global lower-tail CVaR is not the sum of locally optimized tails', () => {
  const r = cvar({
    ...base,
    factors: [factor('a', [0, 1], [0.5, 0.5]), factor('b', [0, 1], [0.5, 0.5])],
  });
  assert.deepEqual(r.meanEnergy, {
    numerator: unit.toString(),
    denominator: '1',
    exponent2: -1074,
  });
  assert.deepEqual(r.lowerTailCvar, {
    numerator: (unit / 2n).toString(),
    denominator: '1',
    exponent2: -1074,
  });
  assert.deepEqual(r.sumOfLocalCvarsCounterfactual, {
    numerator: '0',
    denominator: '1',
    exponent2: -1074,
  });
  assert.deepEqual(r.globalMinusLocalCvar, r.lowerTailCvar);
  assert.equal(r.jointBins, 3);
});
test('partial negative cutoff mass and alpha-one expectation retain exact signed rational values', () => {
  const factors = [factor('a', [-2, 3], [0.25, 0.75]), factor('b', [-1, 1], [0.5, 0.5])];
  const x = cvar({ ...base, factors, alpha: { numerator: 1, denominator: 3 } });
  // energies -3,-1,2,4 have mass 1/8,1/8,3/8,3/8. Lower third
  // sums -3/8-1/8+2/12 = -1/3, then divides by 1/3 => -1.
  assert.deepEqual(x.lowerTailCvar, {
    numerator: (-unit).toString(),
    denominator: '1',
    exponent2: -1074,
  });
  assert.equal(x.cutoffEnergyUnits, (2n * unit).toString());
  const mean = cvar({ ...base, factors, alpha: { numerator: 1, denominator: 1 } });
  assert.deepEqual(mean.lowerTailCvar, mean.meanEnergy);
});
test('64 independent exhaustive joint integer-weight sums match exact convolved lower-tail arithmetic', () => {
  let seed = 83;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let c = 0; c < 64; c++) {
    const fs = Array.from({ length: 1 + rng(4) }, (_, i) => {
      const w = 1 + rng(7);
      return { id: 'f' + i, energies: [rng(11) - 5, rng(11) - 5], weights: [w, 8 - w] };
    });
    const alpha = 1 + rng(7),
      factors = fs.map((f) =>
        factor(
          f.id,
          f.energies,
          f.weights.map((w) => w / 8),
        ),
      );
    const histogram = new Map<number, bigint>();
    const visit = (i: number, e: number, w: bigint) => {
      if (i === fs.length) {
        histogram.set(e, (histogram.get(e) ?? 0n) + w);
        return;
      }
      const f = fs[i]!;
      for (let j = 0; j < 2; j++) visit(i + 1, e + f.energies[j]!, w * BigInt(f.weights[j]!));
    };
    visit(0, 0, 1n);
    let remain = BigInt(alpha) * 8n ** BigInt(fs.length),
      weighted = 0n;
    for (const [e, w] of [...histogram].sort((a, b) => a[0] - b[0])) {
      const z = w * 8n,
        take = remain < z ? remain : z;
      weighted += take * BigInt(e) * unit;
      remain -= take;
      if (remain === 0n) break;
    }
    const r = cvar({ ...base, factors, alpha: { numerator: alpha, denominator: 8 } });
    assert.equal(
      BigInt(r.lowerTailCvar.numerator) * BigInt(alpha) * 8n ** BigInt(fs.length),
      weighted * BigInt(r.lowerTailCvar.denominator),
    );
  }
});
test('non-unit Born mass, exhausted bins, arithmetic and work are explicit refusals', () => {
  assert.throws(() => cvar({ ...base, factors: [factor('a', [0, 1], [0.1, 0.1])] }), /norm/);
  assert.throws(
    () =>
      cvar({
        ...base,
        factors: [factor('a', [0, 1], [0.5, 0.5]), factor('b', [0, 2], [0.5, 0.5])],
        maxBins: 3,
      }),
    /bin budget/,
  );
  assert.throws(
    () => cvar({ ...base, factors: [factor('a', [0, 1], [0.5, 0.5])], maxWork: 1 }),
    /work budget/,
  );
  assert.throws(
    () =>
      cvar({
        ...base,
        factors: [factor('a', [0, 1], [0.5, 0.5])],
        alpha: { numerator: 1, denominator: 1 },
        maxRationalBits: 1,
      }),
    /bit budget/,
  );
});
