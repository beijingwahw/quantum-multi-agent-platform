import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyPassiveMidpointTrajectory as f,
  evaluatePassiveQueryScales,
  certifyComplexPassiveMidpointTrajectory,
  chooseOracleClockDelays,
  certifyMultiPortPassiveMidpoint,
  evaluateScalarDecayCoupling,
  certifyPassiveTransferClock,
} from '../src/research/passive-midpoint.js';
const step = {
  stepSize: { numerator: 1, denominator: 1 },
  portScale: 1,
  skewTransport: [[0]],
  transportDenominator: 1,
  shiftedLoss: [[-1]],
  lossDenominator: 1,
};
const v = (a: { numerator: string; denominator: string }) =>
  Number(a.numerator) / Number(a.denominator);
test('scalar conserved and absorbing midpoint endpoints exactly replay port energy and slack', () => {
  const r = f({ dimension: 1, initial: [1], initialDenominator: 1, steps: [step] });
  assert.deepEqual(r.finalState, [{ numerator: '0', denominator: '1' }]);
  assert.deepEqual(r.cumulativePortPowerLoss, { numerator: '0', denominator: '1' });
  assert.deepEqual(r.cumulativeUnusedPassivitySlack, { numerator: '1', denominator: '1' });
  const c = f({
    dimension: 1,
    initial: [1],
    initialDenominator: 1,
    steps: [{ ...step, shiftedLoss: [[1]] }],
  });
  assert.deepEqual(c.finalEnergy, { numerator: '1', denominator: '1' });
});
test('noncommuting transport and loss preserve exact discrete passivity across changing steps', () => {
  const a = {
    ...step,
    stepSize: { numerator: 1, denominator: 3 },
    skewTransport: [
      [0, -1],
      [1, 0],
    ],
    shiftedLoss: [
      [1, 0],
      [0, -1],
    ],
  };
  const b = {
    ...a,
    skewTransport: [
      [0, 2],
      [-2, 0],
    ],
    shiftedLoss: [
      [0, 1],
      [1, 0],
    ],
  };
  const r = f({ dimension: 2, initial: [1, 2], initialDenominator: 1, steps: [a, b, a] });
  assert.ok(v(r.finalEnergy) <= v(r.initialEnergy));
  assert.ok(r.steps.every((s) => v(s.energyAfter) <= v(s.energyBefore)));
  assert.throws(
    () =>
      f({
        dimension: 2,
        initial: [1, 0],
        initialDenominator: 1,
        steps: [
          {
            ...a,
            shiftedLoss: [
              [2, 0],
              [0, 0],
            ],
          },
        ],
      }),
    /contraction/,
  );
  assert.throws(
    () =>
      f({
        dimension: 2,
        initial: [1, 0],
        initialDenominator: 1,
        steps: [
          {
            ...a,
            skewTransport: [
              [0, 1],
              [1, 0],
            ],
          },
        ],
      }),
    /skew symmetric/,
  );
});
test('64 independent direct 2x2 midpoint inverse calculations agree with rational state reference', () => {
  let seed = 101;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const a = draw(7) - 3,
      b = draw(7) - 3,
      sd = 4,
      ld = 4,
      s = 1 + draw(3),
      h = (1 + draw(4)) / 5;
    const A = [
        [0, -a],
        [a, 0],
      ],
      B = [
        [b, 0],
        [0, draw(7) - 3],
      ];
    const r = {
      dimension: 2,
      initial: [draw(5) - 2, draw(5) - 2],
      initialDenominator: 2,
      steps: [
        {
          stepSize: { numerator: Math.round(h * 5), denominator: 5 },
          portScale: s,
          skewTransport: A,
          transportDenominator: sd,
          shiftedLoss: B,
          lossDenominator: ld,
        },
      ],
    };
    const x = r.initial.map((x) => x / 2),
      M = A.map((row, j) => row.map((a, k) => a / sd + s * s * (Number(j === k) - B[j]![k]! / ld)));
    const L = M.map((row, j) => row.map((a, k) => Number(j === k) + (h * a) / 2)),
      R = M.map((row, j) => row.map((a, k) => Number(j === k) - (h * a) / 2));
    const y = R.map((row) => row.reduce((s, a, k) => s + a * x[k]!, 0)),
      det = L[0]![0]! * L[1]![1]! - L[0]![1]! * L[1]![0]!;
    const expected = [
      (L[1]![1]! * y[0]! - L[0]![1]! * y[1]!) / det,
      (-L[1]![0]! * y[0]! + L[0]![0]! * y[1]!) / det,
    ];
    const actual = f(r);
    for (let j = 0; j < 2; j++)
      assert.ok(Math.abs(v(actual.finalState[j]!) - expected[j]!) < 1e-12);
  }
});
test('separate shifted-loss and ordinary-loss scales never masquerade as exact executable counts', () => {
  const r = evaluatePassiveQueryScales({
    duration: 1,
    coherentRateBound: 100,
    shiftedLossRateBound: 10000,
    couplingOmegaSquaredBound: 1,
    absoluteError: 1e-6,
    prescribedDecay: { couplingNormBound: 100, decayRate: 100 },
  });
  assert.ok(r.ordinaryLossDegreeProxy! > r.separateDegreeProxies.shiftedLoss);
  assert.equal(r.scales.b, 10000);
  assert.equal(r.prescribedDecayCrossover?.decayWeightedScale, 100);
  assert.ok(
    r.prescribedDecayCrossover?.preferredDegreeProxy ===
      Math.min(
        r.prescribedDecayCrossover.coherentDegreeProxy,
        r.prescribedDecayCrossover.weightedDegreeProxy,
      ),
  );
  assert.equal(
    evaluatePassiveQueryScales({
      duration: 1,
      coherentRateBound: 0,
      shiftedLossRateBound: 0,
      couplingOmegaSquaredBound: 0,
      absoluteError: 1e-6,
    }).separateDegreeProxies.coherent,
    0,
  );
});
test('complex Hermitian X and Y transport use exact real embedding with correct phase orientation', () => {
  const r = {
    dimension: 2,
    initialReal: [1, 0],
    initialImaginary: [0, 0],
    initialDenominator: 1,
    steps: [
      {
        stepSize: { numerator: 1, denominator: 1 },
        portScale: 1,
        hamiltonian: {
          real: [
            [0, 1],
            [1, 0],
          ],
          imaginary: [
            [0, 0],
            [0, 0],
          ],
        },
        hamiltonianDenominator: 1,
        shiftedLoss: {
          real: [
            [1, 0],
            [0, 1],
          ],
          imaginary: [
            [0, 0],
            [0, 0],
          ],
        },
        lossDenominator: 1,
      },
    ],
  };
  const x = certifyComplexPassiveMidpointTrajectory(r);
  assert.deepEqual(x.finalReal, [
    { numerator: '3', denominator: '5' },
    { numerator: '0', denominator: '1' },
  ]);
  assert.deepEqual(x.finalImaginary, [
    { numerator: '0', denominator: '1' },
    { numerator: '-4', denominator: '5' },
  ]);
  assert.deepEqual(x.finalEnergy, { numerator: '1', denominator: '1' });
  const y = certifyComplexPassiveMidpointTrajectory({
    ...r,
    steps: [
      {
        ...r.steps[0]!,
        hamiltonian: {
          real: [
            [0, 0],
            [0, 0],
          ],
          imaginary: [
            [0, -1],
            [1, 0],
          ],
        },
      },
    ],
  });
  assert.deepEqual(y.finalReal, [
    { numerator: '3', denominator: '5' },
    { numerator: '4', denominator: '5' },
  ]);
  assert.deepEqual(y.finalImaginary, [
    { numerator: '0', denominator: '1' },
    { numerator: '0', denominator: '1' },
  ]);
});

test('oracle passage caps cannot be simultaneously saturated by one required path merely because separate caps hold', () => {
  const ports = [
    { id: 'coherent', maximumPassages: 2 },
    { id: 'loss', maximumPassages: 1 },
  ];
  assert.equal(
    chooseOracleClockDelays({
      ports,
      requiredPaths: [[2, 1]],
      maximumClockLength: 100,
      maxWork: 10000,
    }).status,
    'clock-cap-infeasible-in-declared-model',
  );
  const a = chooseOracleClockDelays({
    ports,
    requiredPaths: [
      [2, 0],
      [0, 1],
    ],
    maximumClockLength: 100,
    maxWork: 10000,
  });
  assert.equal(a.status, 'minimum-clock-length-for-declared-paths');
  if (a.status === 'minimum-clock-length-for-declared-paths') {
    assert.equal(a.clockLength, 2);
    assert.deepEqual(a.requiredPathAdvances, [2, 2]);
  }
});
test('128 bounded clock/delay exhaustive independent searches agree with exact minimal clock', () => {
  let seed = 94;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 128; i++) {
    const caps = [draw(4), draw(4), draw(4)],
      requiredPaths = Array.from({ length: 1 + draw(3) }, () => caps.map((c) => draw(c + 1))),
      maximumClockLength = draw(9);
    const r = chooseOracleClockDelays({
      ports: caps.map((c, j) => ({ id: String(j), maximumPassages: c })),
      requiredPaths,
      maximumClockLength,
      maxWork: 100000,
    });
    let best = -1;
    for (let K = 0; K <= maximumClockLength && best < 0; K++)
      for (let a = 1; a <= K + 1; a++)
        for (let b = 1; b <= K + 1; b++)
          for (let c = 1; c <= K + 1; c++) {
            const d = [a, b, c];
            if (d.some((v, j) => Math.floor(K / v) > caps[j]!)) continue;
            if (requiredPaths.every((path) => path.reduce((s, v, j) => s + v * d[j]!, 0) <= K))
              best = K;
          }
    if (best < 0) assert.equal(r.status, 'clock-cap-infeasible-in-declared-model');
    else {
      assert.equal(r.status, 'minimum-clock-length-for-declared-paths');
      if (r.status === 'minimum-clock-length-for-declared-paths') assert.equal(r.clockLength, best);
    }
  }
});

test('simultaneous noncommuting loss ports share one exact midpoint and conserve the energy ledger', () => {
  const base = {
    stepSize: { numerator: 1, denominator: 3 },
    skewTransport: [
      [0, -1],
      [1, 0],
    ],
    transportDenominator: 1,
  };
  const A = {
    id: 'a',
    portScale: 1,
    shiftedLoss: [
      [1, 0],
      [0, -1],
    ],
    lossDenominator: 1,
  };
  const B = {
    id: 'b',
    portScale: 2,
    shiftedLoss: [
      [0, 1],
      [1, 0],
    ],
    lossDenominator: 1,
  };
  const r = certifyMultiPortPassiveMidpoint({
    dimension: 2,
    initial: [1, 2],
    initialDenominator: 1,
    steps: [
      { ...base, ports: [A, B] },
      { ...base, ports: [B, A] },
    ],
  });
  assert.ok(v(r.finalEnergy) <= 5);
  assert.ok(r.steps.every((s) => s.portLedger.length === 2));
  assert.ok(
    Math.abs(5 - v(r.finalEnergy) - v(r.cumulativePortLoss) - v(r.cumulativeUnusedSlack)) < 1e-12,
  );
  const one = certifyMultiPortPassiveMidpoint({
    dimension: 2,
    initial: [1, 2],
    initialDenominator: 1,
    steps: [{ ...base, ports: [A] }],
  });
  const legacy = f({
    dimension: 2,
    initial: [1, 2],
    initialDenominator: 1,
    steps: [{ ...base, ...A }],
  });
  assert.deepEqual(one.finalState, legacy.finalState);
  assert.deepEqual(one.cumulativePortLoss, legacy.cumulativePortPowerLoss);
  assert.deepEqual(one.cumulativeUnusedSlack, legacy.cumulativeUnusedPassivitySlack);
});

test('weighted coupling and zero-frequency self-energy stay invariant as the decay sector stiffens', () => {
  const r = {
    omega: { numerator: 1, denominator: 1 },
    duration: { numerator: 1, denominator: 1 },
    midpointSteps: 32,
    absoluteError: 1e-6,
  };
  const small = evaluateScalarDecayCoupling({ ...r, decayRoot: 1 }),
    large = evaluateScalarDecayCoupling({ ...r, decayRoot: 8 });
  assert.deepEqual(small.weightedCouplingScale, { numerator: '1', denominator: '1' });
  assert.deepEqual(large.weightedCouplingScale, small.weightedCouplingScale);
  assert.deepEqual(large.zeroFrequencySelfEnergyImaginary, { numerator: '-1', denominator: '1' });
  assert.ok(v(large.coherentCouplingScale) > v(small.coherentCouplingScale));
  assert.equal(
    large.degreeProxies.separateDegreeProxies.weightedCoupling,
    small.degreeProxies.separateDegreeProxies.weightedCoupling,
  );
  const err = (x: typeof small) =>
    Math.abs(v(x.trajectory.finalReal[0]!) - x.effectiveSlowAmplitudeLimit);
  assert.ok(err(large) < err(small));
});

test('delayed scalar port has exact geometric clock coefficients and matching certified absolute tail', () => {
  const a = certifyPassiveTransferClock({
    knownOpenMap: [
      [0, 1],
      [1, 1],
    ],
    openMapDenominator: 2,
    feedback: [{ numerator: 1, denominator: 1, delay: 2 }],
    clockLimit: 4,
  });
  assert.equal(a.status, 'closed-feedback-replayed');
  if (a.status === 'closed-feedback-replayed') {
    assert.deepEqual(a.coefficients.map(v), [0, 0, 0.25, 0, 0.125]);
    assert.deepEqual(a.closedAtOne, { numerator: '1', denominator: '2' });
    assert.deepEqual(a.finiteAtOne, { numerator: '3', denominator: '8' });
    assert.deepEqual(a.provenAbsoluteSeriesTailUpper, { numerator: '1', denominator: '8' });
    assert.deepEqual(a.exactClosedMinusFiniteAbsolute, a.provenAbsoluteSeriesTailUpper);
  }
});
test('singular closed feedback and noncontractive open map are never represented as a converged polynomial', () => {
  const a = certifyPassiveTransferClock({
    knownOpenMap: [
      [1, 0],
      [0, 1],
    ],
    openMapDenominator: 1,
    feedback: [{ numerator: 1, denominator: 1, delay: 1 }],
    clockLimit: 3,
  });
  assert.equal(a.status, 'finite-polynomial-only-closed-feedback-singular');
  assert.throws(
    () =>
      certifyPassiveTransferClock({
        knownOpenMap: [
          [2, 0],
          [0, 1],
        ],
        openMapDenominator: 1,
        feedback: [{ numerator: 1, denominator: 1, delay: 1 }],
        clockLimit: 3,
      }),
    /not a contraction/,
  );
});
test('64 independent path-polynomial convolutions reproduce delayed multiport coefficients', () => {
  let seed = 86;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const matrix = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => draw(5) - 2)),
      feedback = Array.from({ length: 2 }, () => ({
        numerator: draw(5) - 2,
        denominator: 2,
        delay: 1 + draw(3),
      })),
      clockLimit = 2 + draw(8);
    const a = certifyPassiveTransferClock({
      knownOpenMap: matrix,
      openMapDenominator: 10,
      feedback,
      clockLimit,
    });
    assert.equal(a.status, 'closed-feedback-replayed');
    if (a.status !== 'closed-feedback-replayed') continue;
    const expected = Array<number>(clockLimit + 1).fill(0);
    expected[0] = matrix[0]![0]! / 10;
    function paths(port: number, clock: number, amplitude: number) {
      const f = feedback[port]!,
        next = clock + f.delay;
      if (next > clockLimit) return;
      const w = (amplitude * f.numerator) / f.denominator;
      expected[next]! += (matrix[0]![port + 1]! / 10) * w;
      for (let j = 0; j < 2; j++) paths(j, next, (w * matrix[j + 1]![port + 1]!) / 10);
    }
    for (let j = 0; j < 2; j++) paths(j, 0, matrix[j + 1]![0]! / 10);
    for (const [k, x] of a.coefficients.entries()) assert.ok(Math.abs(v(x) - expected[k]!) < 1e-12);
    assert.ok(a.provenAbsoluteSeriesTailUpper !== null);
    assert.ok(v(a.exactClosedMinusFiniteAbsolute) <= v(a.provenAbsoluteSeriesTailUpper) + 1e-12);
  }
});
