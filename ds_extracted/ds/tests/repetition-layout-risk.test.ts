import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateRepetitionLayoutRisk,
  diagnoseRepetitionTerminalDependence,
} from '../src/research/repetition-layout-risk.js';
import {
  verifyRepetitionLayout,
  type RepetitionLayoutModel,
} from '../src/research/repetition-layout.js';
const path = ['a', 'b', 'c', 'd', 'e'];
const model: RepetitionLayoutModel = {
  calibrationId: 'one',
  distance: 3,
  rounds: 1,
  qubits: path.map((id, x) => ({
    id,
    x,
    y: 0,
    t1Ns: 100,
    t2Ns: 100,
    readoutErrorPpm: 0,
    rbErrorPpm: 0,
    simultaneousRbErrorPpm: 0,
  })),
  couplers: path.slice(1).map((b, i) => ({ a: path[i]!, b, czErrorPpm: 30000 })),
  cutoffPpm: 50000,
  t1ReferenceNs: 100,
  t2ReferenceNs: 100,
  weights: {
    twoQubitPpm: 1,
    readoutPpm: 1,
    rbPpm: 1,
    t1Ppm: 1,
    t2Ppm: 1,
    crosstalkPpm: 1,
    bendPpm: 1,
  },
};
const layout = verifyRepetitionLayout(model, path),
  p = (numerator: number, denominator: number) => ({ numerator, denominator });
test('same CZ calibration does not determine direct data bit-flip probability', () => {
  const surrogate = evaluateRepetitionLayoutRisk(model, path, {
    kind: 'depolarizing-calibration-surrogate',
    maxRationalBits: 4096,
  });
  assert.deepEqual(surrogate.terminalBitFlipRates, [
    { numerator: '1', denominator: '50' },
    { numerator: '49', denominator: '1250' },
    { numerator: '1', denominator: '50' },
  ]);
  const req = {
    kind: 'declared-independent-bit-components' as const,
    layoutDigest: layout.layoutDigest,
    evidenceId: 'direct',
    evidenceOrigin: 'synthetic-bit-components' as const,
    maxRationalBits: 4096,
    dataReadout: layout.dataQubits.map((qubitId) => ({ qubitId, probability: p(0, 1) })),
    edgeDataFlip: model.couplers.map(({ a, b }) => ({ a, b, probability: p(0, 1) })),
  };
  const measured = evaluateRepetitionLayoutRisk(model, path, req);
  assert.deepEqual(measured.majorityRisk, { numerator: '0', denominator: '1' });
  assert.throws(
    () => evaluateRepetitionLayoutRisk(model, path, { ...req, layoutDigest: 'stale' }),
    /Mismatched/,
  );
});
test('common-mode empirical distribution yields different logical risk from same marginals fitted independently', () => {
  const r = diagnoseRepetitionTerminalDependence(model, path, {
    layoutDigest: layout.layoutDigest,
    contextId: 'shots',
    logicalInput: 0,
    counts: [
      { word: '000', count: 99 },
      { word: '111', count: 1 },
    ],
    maxRationalBits: 4096,
  });
  assert.deepEqual(r.empiricalMajorityRisk, { numerator: '1', denominator: '100' });
  assert.deepEqual(r.sameSampleProductRisk, { numerator: '149', denominator: '500000' });
  assert.deepEqual(r.empiricalMinusProduct, { numerator: '4851', denominator: '500000' });
  const one = diagnoseRepetitionTerminalDependence(model, path, {
    layoutDigest: layout.layoutDigest,
    contextId: 'shots',
    logicalInput: 1,
    counts: [
      { word: '111', count: 99 },
      { word: '000', count: 1 },
    ],
    maxRationalBits: 4096,
  });
  assert.deepEqual(one.empiricalMajorityRisk, r.empiricalMajorityRisk);
});
test('exact nonuniform majority agrees with independently enumerated product words', () => {
  const m = { ...model, rounds: 3 };
  const l = verifyRepetitionLayout(m, path);
  for (let seed = 1; seed <= 12; seed++) {
    const rates = [seed, seed + 1, seed + 2, seed + 3],
      reads = [seed + 1, seed + 2, seed + 3];
    const result = evaluateRepetitionLayoutRisk(m, path, {
      kind: 'declared-independent-bit-components',
      layoutDigest: l.layoutDigest,
      evidenceId: 'seed' + seed,
      evidenceOrigin: 'synthetic-bit-components',
      maxRationalBits: 4096,
      dataReadout: l.dataQubits.map((qubitId, i) => ({ qubitId, probability: p(reads[i]!, 100) })),
      edgeDataFlip: m.couplers.map(({ a, b }, i) => ({ a, b, probability: p(rates[i]!, 100) })),
    });
    // Independent parity closed form, common denominator using exact products.
    const parity = (read: number, rs: number[]) => {
      const den = 100n ** BigInt(1 + 3 * rs.length);
      const evenMinusOdd =
        BigInt(100 - 2 * read) * rs.reduce((t, v) => t * BigInt(100 - 2 * v) ** 3n, 1n);
      return { n: den - evenMinusOdd, d: 2n * den };
    };
    const q = [
      parity(reads[0]!, [rates[0]!]),
      parity(reads[1]!, rates.slice(1, 3)),
      parity(reads[2]!, [rates[3]!]),
    ];
    let majority = 0n;
    for (let word = 0; word < 8; word++)
      if ([1, 2, 4].filter((v) => word & v).length >= 2)
        majority += q.reduce((a, v, i) => a * (word & (1 << i) ? v.n : v.d - v.n), 1n);
    const den = q.reduce((a, v) => a * v.d, 1n),
      r = result.majorityRisk;
    assert.equal(BigInt(r.numerator) * den, majority * BigInt(r.denominator));
  }
});

test('nonphysical depolarizing conversion and rational budget exhaustion are explicit', () => {
  const m = {
    ...model,
    cutoffPpm: 1_000_000,
    couplers: model.couplers.map((e) => ({ ...e, czErrorPpm: 900_000 })),
  };
  assert.throws(
    () =>
      evaluateRepetitionLayoutRisk(m, path, {
        kind: 'depolarizing-calibration-surrogate',
        maxRationalBits: 4096,
      }),
    /probability domain/,
  );
  const long = { ...model, rounds: 1000 };
  assert.throws(
    () =>
      evaluateRepetitionLayoutRisk(long, path, {
        kind: 'depolarizing-calibration-surrogate',
        maxRationalBits: 64,
      }),
    /bit budget/,
  );
});
import {
  testRepetitionTerminalIndependence,
  type RepetitionDependenceTest,
} from '../src/research/repetition-layout-risk.js';
const hist = (counts: Array<{ word: string; count: number }>) => ({
  layoutDigest: layout.layoutDigest,
  contextId: 'frozen-context',
  logicalInput: 0 as const,
  counts,
  maxRationalBits: 4096,
});
const req: RepetitionDependenceTest = {
  fit: {
    batchId: 'fit',
    startEpochMs: 1,
    endEpochMs: 2,
    histogram: hist([
      { word: '000', count: 99_000_000 },
      { word: '111', count: 1_000_000 },
    ]),
  },
  test: {
    batchId: 'test',
    startEpochMs: 3,
    endEpochMs: 4,
    histogram: hist([
      { word: '000', count: 99_000_000 },
      { word: '111', count: 1_000_000 },
    ]),
  },
  evidenceOrigin: 'synthetic-counts',
  samplingAssumption: 'declared-iid-stationary-shots-across-disjoint-batches',
  failureProbability: p(1, 20),
  maxRationalBits: 4096,
};
test('disjoint held-out confidence bands strictly refute excess common-mode risk', () => {
  const r = testRepetitionTerminalIndependence(model, path, req);
  assert.equal(r.status, 'refuted-excess-joint-risk');
  const b = r.confidenceFailureUpper;
  assert.ok(20n * BigInt(b.numerator) <= BigInt(b.denominator));
  assert.equal(r.fitHistogramDigest, r.testHistogramDigest); // deterministic equal histograms do not imply the batches overlap
});
test('product model and small sample are inconclusive, never proof of independence', () => {
  const independent = Array.from({ length: 8 }, (_, i) => {
    const word = i.toString(2).padStart(3, '0'),
      ones = word.split('1').length - 1;
    return { word, count: 100 * 99 ** (3 - ones) };
  });
  const r = testRepetitionTerminalIndependence(model, path, {
    ...req,
    fit: { ...req.fit, histogram: hist(independent) },
    test: { ...req.test, histogram: hist(independent) },
  });
  assert.equal(r.status, 'inconclusive');
  const small = hist([
    { word: '000', count: 99 },
    { word: '111', count: 1 },
  ]);
  assert.equal(
    testRepetitionTerminalIndependence(model, path, {
      ...req,
      fit: { ...req.fit, histogram: small },
      test: { ...req.test, histogram: small },
    }).status,
    'inconclusive',
  );
  assert.throws(
    () =>
      testRepetitionTerminalIndependence(model, path, {
        ...req,
        test: { ...req.test, startEpochMs: 2 },
      }),
    /overlapping/,
  );
});
test('mutually exclusive errors refute the product model in the opposite direction', () => {
  const h = hist([
    { word: '000', count: 70_000_000 },
    { word: '001', count: 10_000_000 },
    { word: '010', count: 10_000_000 },
    { word: '100', count: 10_000_000 },
  ]);
  const r = testRepetitionTerminalIndependence(model, path, {
    ...req,
    fit: { ...req.fit, histogram: h },
    test: { ...req.test, histogram: h },
  });
  assert.equal(r.status, 'refuted-lower-joint-risk');
});
