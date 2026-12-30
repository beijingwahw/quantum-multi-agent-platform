import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeDistributedReadoutLedger,
  optimizeDistributedReadoutUnderBudget,
} from '../src/research/distributed-readout-ledger.js';
const value = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const model = {
  qubitsPerRegister: 20,
  pairs: 1024,
  coherentPairLimit: 1024,
  epsilon: { numerator: 1, denominator: 10 },
  failureTarget: { numerator: 1, denominator: 3 },
  maxWork: 2000000,
};
test('actual finite clock budget counts both sent register and Bell halves under coherence limit', () => {
  const r = optimizeDistributedReadoutLedger(model);
  assert.equal(r.oneWayQubits, 20480);
  assert.equal(r.transmittedQubits, 2499);
  assert.equal(r.controlledCalls, 49);
  assert.equal(r.classicalReplyBits, 2499);
  assert.ok(r.meetsDeclaredFailureTarget);
  assert.ok(value(r.worstCaseVarianceUpper) <= 2 / model.pairs);
  const direct = optimizeDistributedReadoutLedger({ ...model, coherentPairLimit: 1 });
  assert.equal(direct.transmittedQubits, 20480);
  assert.equal(direct.controlledCalls, 0);
  const constrained = optimizeDistributedReadoutLedger({
    ...model,
    coherentPairLimit: 16,
    qubitBudget: 100,
  });
  assert.equal(constrained.withinDeclaredQubitBudget, false);
  assert.ok(constrained.transmittedQubits >= r.transmittedQubits);
});
test('128 independent small partition censuses match bounded optimum and verify analytic variance upper', () => {
  let seed = 17;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 128; k++) {
    const N = 1 + draw(10),
      L = 1 + draw(N),
      n = 1 + draw(12);
    const r = optimizeDistributedReadoutLedger({
      ...model,
      pairs: N,
      coherentPairLimit: L,
      qubitsPerRegister: n,
      maxWork: 10000,
    });
    // Independent enumeration of compositions and conservative clock formula.
    const costs: number[] = [];
    for (let t = 1; t <= L; t++) {
      let q = 1;
      function upper(q: number) {
        if (q === 1) return 0.5;
        const x = 355 / 113 / (2 * (q + 1));
        return (q / (q + 1)) * (x / (1 - (x * x) / 2)) ** 2;
      }
      while (t > 1 && (t - 1) * upper(q) > 1) q++;
      costs.push(Math.min(n * t, q * (2 * n + 1 + Math.ceil(Math.log2(t)))));
    }
    function best(m: number): number {
      if (m === 0) return 0;
      let v = Infinity;
      for (let t = 1; t <= Math.min(m, L); t++) v = Math.min(v, costs[t - 1]! + best(m - t));
      return v;
    }
    assert.equal(r.transmittedQubits, best(N));
    let trueVariance = 0;
    for (const b of r.batches) {
      const q = b.queriesPerBatch,
        t = b.pairs;
      const lambda = q === 0 ? 0 : (q / (q + 1)) * Math.tan(Math.PI / (2 * q + 2)) ** 2;
      const variance = 1 / t + (1 - 1 / t) * lambda;
      assert.ok(value(b.varianceUpper) >= variance - 1e-12);
      trueVariance += ((b.count * t * t) / N ** 2) * variance;
    }
    assert.ok(value(r.worstCaseVarianceUpper) >= trueVariance - 1e-12);
  }
});
test('invalid coherent/sample budget and insufficient DP work fail closed', () => {
  assert.throws(
    () => optimizeDistributedReadoutLedger({ ...model, maxWork: 1 }),
    /partition budget/,
  );
  assert.throws(
    () => optimizeDistributedReadoutLedger({ ...model, coherentPairLimit: 2048 }),
    /Invalid/,
  );
  assert.throws(
    () => optimizeDistributedReadoutLedger({ ...model, epsilon: { numerator: 0, denominator: 1 } }),
    /ratio/,
  );
});

test('hard communication cap explicitly trades readout precision instead of pretending a low-query batch is resolved', () => {
  const r = {
    ...model,
    pairs: 32,
    coherentPairLimit: 32,
    maxClockQueries: 32,
    qubitBudget: 100,
    maxWork: 2000000,
  };
  const low = optimizeDistributedReadoutUnderBudget(r);
  assert.equal(low.status, 'optimal-certified-upper-bound-in-declared-family');
  if (low.status === 'optimal-certified-upper-bound-in-declared-family') {
    assert.ok(low.transmittedQubits <= 100);
    assert.ok(value(low.worstCaseVarianceUpper) > 2 / 32);
  }
  const high = optimizeDistributedReadoutUnderBudget({ ...r, qubitBudget: 640 });
  assert.equal(high.status, 'optimal-certified-upper-bound-in-declared-family');
  if (
    high.status === 'optimal-certified-upper-bound-in-declared-family' &&
    low.status === 'optimal-certified-upper-bound-in-declared-family'
  )
    assert.ok(value(high.worstCaseVarianceUpper) < value(low.worstCaseVarianceUpper));
  assert.equal(
    optimizeDistributedReadoutUnderBudget({ ...r, qubitBudget: 0 }).status,
    'cap-infeasible-in-declared-family',
  );
  assert.equal(
    optimizeDistributedReadoutUnderBudget({ ...r, maxWork: 1 }).status,
    'budget-exhausted',
  );
});
test('32 tiny exhaustive constrained compositions reproduce the certified variance upper objective', () => {
  let seed = 193;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 32; k++) {
    const N = 2 + draw(6),
      L = 1 + draw(N),
      n = 1 + draw(5),
      budget = 1 + draw(n * N + 3),
      maxClockQueries = 4;
    const r = optimizeDistributedReadoutUnderBudget({
      ...model,
      pairs: N,
      coherentPairLimit: L,
      qubitsPerRegister: n,
      qubitBudget: budget,
      maxClockQueries,
      maxWork: 100000,
    });
    function visit(m: number, b: number): number {
      if (!m) return 0;
      let best = Infinity;
      for (let t = 1; t <= Math.min(m, L); t++) {
        if (n * t <= b) best = Math.min(best, t + visit(m - t, b - n * t));
        if (t === 1) continue;
        for (let q = 1; q <= maxClockQueries; q++) {
          const cost = q * (2 * n + 1 + Math.ceil(Math.log2(t)));
          if (cost >= n * t || cost > b) continue;
          const x = 355 / 113 / (2 * (q + 1)),
            upper = q === 1 ? 0.5 : (q / (q + 1)) * (x / (1 - (x * x) / 2)) ** 2;
          best = Math.min(best, t + t * (t - 1) * upper + visit(m - t, b - cost));
        }
      }
      return best;
    }
    const expected = visit(N, budget);
    if (!Number.isFinite(expected)) assert.equal(r.status, 'cap-infeasible-in-declared-family');
    else {
      assert.equal(r.status, 'optimal-certified-upper-bound-in-declared-family');
      if (r.status === 'optimal-certified-upper-bound-in-declared-family')
        assert.ok(Math.abs(value(r.worstCaseVarianceUpper) - expected / N ** 2) < 1e-10);
    }
  }
});
