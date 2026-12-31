import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyNeutralAtomReloadReserve as certify,
  evaluateStochasticNeutralAtomReload as risk,
  minimizeStochasticReloadReserve as minimize,
} from '../src/research/neutral-atom-reload-reserve.js';
test('same aggregate reload supply and loss can require a nonzero initial burst reserve', () => {
  const result = certify({
    reserveCapacity: 4,
    rounds: [
      { id: 'burst', supply: 0, demand: 3 },
      { id: 'refill', supply: 3, demand: 0 },
    ],
    closedCycle: true,
    initialReserve: 0,
  });
  assert.equal(result.status, 'feasible');
  assert.equal(result.minimumInitialReserve, 3);
  assert.equal(result.minimumWitness?.finalReserve, 3);
  assert.equal(result.declaredReplay?.feasible, false);
});
test('storage capacity and cyclic replenishment are separate feasibility constraints', () => {
  assert.equal(
    certify({ reserveCapacity: 2, rounds: [{ id: 'burst', supply: 4, demand: 3 }] }).status,
    'capacity-infeasible',
  );
  const open = certify({ reserveCapacity: 5, rounds: [{ id: 'loss', supply: 0, demand: 1 }] });
  assert.equal(open.minimumInitialReserve, 1);
  assert.equal(
    certify({
      reserveCapacity: 5,
      rounds: [{ id: 'loss', supply: 0, demand: 1 }],
      closedCycle: true,
    }).status,
    'closed-cycle-infeasible',
  );
});
test('128 direct reserve trajectory censuses verify minimal initial inventory and closed-cycle proof', () => {
  let seed = 9124;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 128; i++) {
    const reserveCapacity = random(8),
      rounds = Array.from({ length: 5 }, (_, j) => ({
        id: String(j),
        supply: random(8),
        demand: random(8),
      })),
      closedCycle = i % 2 === 0;
    const expected =
      Array.from({ length: reserveCapacity + 1 }, (_, initial) => {
        let reserve = initial;
        for (const round of rounds) {
          reserve = Math.min(reserveCapacity, reserve + round.supply) - round.demand;
          if (reserve < 0) return null;
        }
        return !closedCycle || reserve >= initial ? initial : null;
      }).find((v) => v !== null) ?? null;
    assert.equal(certify({ reserveCapacity, rounds, closedCycle }).minimumInitialReserve, expected);
  }
});
const stochastic = {
  reserveCapacity: 2,
  initialReserve: 0,
  independentLosses: true as const,
  rounds: [{ id: 'loss', supply: 0, groups: [{ atoms: 2, lossNumerator: 1, lossDenominator: 2 }] }],
  maxIntegerBits: 256,
  maxTransitions: 1000,
};
test('finite independent replacement stockout and minimum reserve meet exact binomial risk target', () => {
  assert.deepEqual(risk(stochastic).stockoutProbability, { numerator: '3', denominator: '4' });
  assert.deepEqual(risk({ ...stochastic, initialReserve: 1 }).stockoutProbability, {
    numerator: '1',
    denominator: '4',
  });
  assert.deepEqual(risk({ ...stochastic, initialReserve: 2 }).stockoutProbability, {
    numerator: '0',
    denominator: '4',
  });
  const result = minimize({
    ...stochastic,
    maximumStockoutNumerator: 1,
    maximumStockoutDenominator: 4,
  });
  assert.equal(result.status, 'minimal');
  assert.equal(result.minimumInitialReserve, 1);
  assert.equal(
    minimize({
      ...stochastic,
      reserveCapacity: 0,
      maximumStockoutNumerator: 1,
      maximumStockoutDenominator: 4,
    }).status,
    'no-reserve-meets-target',
  );
});
test('64 independent full Bernoulli trajectory censuses verify finite stochastic reserve risk', () => {
  let state = 6724;
  const random = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const reserveCapacity = 1 + random(4),
      initialReserve = random(reserveCapacity + 1);
    const rounds = Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      supply: random(3),
      groups: [{ atoms: 2, lossNumerator: random(4), lossDenominator: 4 }],
    }));
    let failure = 0n,
      total = 0n;
    for (let mask = 0; mask < 64; mask++) {
      let reserve = initialReserve,
        mass = 1n,
        failed = false;
      for (let i = 0; i < 3; i++) {
        const p = BigInt(rounds[i]!.groups[0]!.lossNumerator),
          losses = ((mask >> (2 * i)) & 1) + ((mask >> (2 * i + 1)) & 1);
        mass *= p ** BigInt(losses) * (4n - p) ** BigInt(2 - losses);
        reserve = Math.min(reserveCapacity, reserve + rounds[i]!.supply) - losses;
        if (reserve < 0) failed = true;
      }
      total += mass;
      if (failed) failure += mass;
    }
    const result = risk({
      ...stochastic,
      reserveCapacity,
      initialReserve,
      rounds,
      maxTransitions: 10000,
    });
    assert.equal(result.status, 'evaluated');
    assert.equal(
      BigInt(result.stockoutProbability.numerator) * total,
      failure * BigInt(result.stockoutProbability.denominator),
    );
  }
  assert.equal(risk({ ...stochastic, maxTransitions: 1 }).status, 'transition-budget-exhausted');
});
