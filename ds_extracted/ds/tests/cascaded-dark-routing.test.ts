import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyCascadedDarkRouting as flow,
  designCascadedDarkRouting as design,
  certifyCascadedReducedProtection,
} from '../src/research/cascaded-dark-routing.js';
const r = (numerator: number, denominator = 1) => ({ numerator, denominator });
const exact = (numerator: number, denominator = 1) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
const num = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);

test('finite equal one-to-three protected routing reproduces all exact terminal masses and physical-node correction', () => {
  const result = design({
    initialFirstCoupling: r(1, 100),
    finalResidualFirstNode: r(1, 100),
    downstreamDistribution: [r(1, 3), r(1, 3), r(1, 3)],
    maxIntegerBits: 1024,
  });
  assert.deepEqual(result.oddsMultiplier, exact(9801));
  assert.deepEqual(result.protectedTargetFidelity, exact(99, 100));
  assert.deepEqual(result.protectedFinalPopulations, [
    exact(1, 100),
    exact(33, 100),
    exact(33, 100),
    exact(33, 100),
  ]);
  assert.deepEqual(result.physicalNodeTargetFidelity, exact(9604, 9801));
  assert.deepEqual(result.physicalNodeRadiativeLoss, exact(98, 9801));
  const replay = flow({
    initialCouplingMasses: result.initialCouplingMasses,
    oddsMultiplier: result.oddsMultiplier,
    maxIntegerBits: 1024,
  });
  assert.deepEqual(replay.finalCouplingMasses, result.finalCouplingMasses);
});

test('rank-three four-node full protection allows only a rank-one upstream-downstream transfer', () => {
  const initialCouplingMasses = [r(1, 20), r(1, 20), r(9, 20), r(9, 20)];
  const result = flow({ initialCouplingMasses, oddsMultiplier: r(81), maxIntegerBits: 1024 });
  assert.deepEqual(result.finalCumulative[1], exact(9, 10));
  assert.deepEqual(result.fourNodeTransfer?.squaredSingularValues, [exact(64, 81), exact(0)]);
  assert.equal(result.fourNodeTransfer?.rank, 1);
  assert.equal(result.fourNodeTransfer?.cannotTransmitTwoDimensionalEncoding, true);
  const zero = flow({ initialCouplingMasses, oddsMultiplier: r(1), maxIntegerBits: 1024 });
  assert.equal(zero.fourNodeTransfer?.rank, 0);
});

test('128 independent rational odds-and-reduced-time derivative replay fixtures preserve invariants and normalization', () => {
  let seed = 5941;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const weights = Array.from({ length: 2 + random(6) }, () => 1 + random(15)),
      total = weights.reduce((a, b) => a + b, 0),
      z = 1 + random(100);
    const result = flow({
      initialCouplingMasses: weights.map((w) => r(w, total)),
      oddsMultiplier: r(z),
      maxIntegerBits: 1024,
    });
    let prefix = 0;
    for (let i = 0; i < weights.length; i++) {
      prefix += weights[i]!;
      const rational = result.finalCumulative[i]!;
      assert.equal(
        BigInt(rational.numerator) * BigInt(total - prefix + z * prefix),
        BigInt(rational.denominator) * BigInt(z * prefix),
      );
    }
    const p = result.finalCouplingMasses.map(num),
      derivatives = result.reducedTimeDerivatives.map(num);
    assert.ok(p.every((x) => x > 0));
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
    for (let i = 0; i < p.length; i++) {
      const expected =
        p[i]! *
        (p.slice(i + 1).reduce((a, b) => a + b, 0) - p.slice(0, i).reduce((a, b) => a + b, 0));
      assert.ok(Math.abs(derivatives[i]! - expected) < 1e-12);
    }
  }
});
test('exact accumulated-coupling cap and invalid boundary or normalization fail closed', () => {
  const base = {
    initialFirstCoupling: r(1, 10),
    finalResidualFirstNode: r(1, 5),
    downstreamDistribution: [r(1, 4), r(3, 4)],
    maxIntegerBits: 1024,
  };
  const result = design({ ...base, maxOddsMultiplier: r(36) });
  assert.deepEqual(result.oddsMultiplier, exact(36));
  assert.equal(result.withinDeclaredOddsCap, true);
  assert.equal(design({ ...base, maxOddsMultiplier: r(35) }).withinDeclaredOddsCap, false);
  assert.throws(() => design({ ...base, downstreamDistribution: [r(0), r(1)] }), /interior/);
  assert.throws(
    () => flow({ initialCouplingMasses: [r(1), r(0)], oddsMultiplier: r(2), maxIntegerBits: 256 }),
    /normalized/,
  );
  assert.throws(
    () =>
      flow({
        initialCouplingMasses: [r(1, 2), r(1, 2)],
        oddsMultiplier: r(1, 2),
        maxIntegerBits: 256,
      }),
    /Forward/,
  );
});

test('reduced protected frame can pass when the larger stationary frame leaks, and moving full frame cancels exactly', () => {
  const c = (realNumerator: number, denominator = 1, imaginaryNumerator = 0) => ({
    realNumerator,
    imaginaryNumerator,
    denominator,
  });
  const bright = [c(3, 5), c(4, 5), c(0)],
    stationary = [c(0), c(0), c(1)],
    dark = [c(4, 5), c(-3, 5), c(0)],
    zero = [c(0), c(0), c(0)];
  const reduced = certifyCascadedReducedProtection({
    bright,
    frame: [stationary],
    derivative: [zero],
    maxIntegerBits: 512,
  });
  assert.equal(reduced.status, 'protected-point');
  assert.equal(reduced.rank, 1);
  const full = certifyCascadedReducedProtection({
    bright,
    frame: [dark, stationary],
    derivative: [zero, zero],
    maxIntegerBits: 512,
  });
  assert.equal(full.status, 'not-protected-point');
  assert.notDeepEqual(full.leakageResidualSquared, exact(0));
  const corrected = certifyCascadedReducedProtection({
    bright,
    frame: [dark, stationary],
    derivative: [[c(-18, 125), c(-24, 125), c(0)], zero],
    maxIntegerBits: 512,
  });
  assert.equal(corrected.status, 'protected-point');
  assert.deepEqual(corrected.leakageResidualSquared, exact(0));
  const gauge = certifyCascadedReducedProtection({
    bright,
    frame: [stationary],
    derivative: [[c(0), c(0), c(0, 1, 2)]],
    maxIntegerBits: 512,
  });
  assert.equal(gauge.status, 'protected-point');
  assert.deepEqual(gauge.internalHamiltonian[0]![0], {
    realNumerator: '2',
    imaginaryNumerator: '0',
    denominator: '1',
  });
});
