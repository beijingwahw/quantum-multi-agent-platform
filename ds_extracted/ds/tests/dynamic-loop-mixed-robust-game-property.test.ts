import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DynamicLoopDeadlineAdaptivePolicyRequest } from '../src/research/dynamic-loop-deadline-adaptive-policy.js';
import { certifyDynamicLoopDeadlineMixedRobustAdaptive } from '../src/research/dynamic-loop-deadline-mixed-robust-adaptive.js';
import { verifyDynamicLoopDeadlineMixedRobustAdaptive } from '../src/research/dynamic-loop-deadline-mixed-robust-adaptive-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete 81 two-policy two-scenario rational games match independent line-intersection oracle', () => {
  const reps: DynamicLoopDeadlineAdaptivePolicyRequest['model']['representatives'] = [
      {
        id: 'A',
        layout: [0, 1, 2],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'route',
            probability: f(1),
            bodyOutputLayout: [0, 1, 2],
            disposition: 'continue',
            alternatives: [
              { id: 'B', nextRepresentativeId: 'B', repair: [[1, 2]] },
              { id: 'C', nextRepresentativeId: 'C', repair: [[0, 2]] },
            ],
          },
        ],
      },
      {
        id: 'B',
        layout: [0, 2, 1],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(1),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'exit',
            alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [[1, 2]] }],
          },
          {
            id: 'retry',
            probability: f(0),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'continue',
            alternatives: [{ id: 'stay', nextRepresentativeId: 'B', repair: [] }],
          },
        ],
      },
      {
        id: 'C',
        layout: [2, 1, 0],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(0),
            bodyOutputLayout: [2, 1, 0],
            disposition: 'exit',
            alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [[0, 2]] }],
          },
          {
            id: 'retry',
            probability: f(1),
            bodyOutputLayout: [2, 1, 0],
            disposition: 'continue',
            alternatives: [{ id: 'stay', nextRepresentativeId: 'C', repair: [] }],
          },
        ],
      },
    ],
    initial = [{ representativeId: 'A', probability: f(1) }],
    model: DynamicLoopDeadlineAdaptivePolicyRequest['model'] = {
      qubits: 3,
      edges: [
        [0, 1],
        [0, 2],
        [1, 2],
      ],
      exitLayout: [0, 1, 2],
      initial,
      maxRationalBits: 128,
      representatives: reps,
    },
    r = {
      deterministic: {
        adaptive: {
          model,
          maximumIterations: 2,
          maximumSwaps: 2,
          maxBellmanStates: 100,
          maxAlternativeChecks: 1000,
        },
        scenarios: [
          { id: 'B-success', initial, outcomeProbabilities: [[f(1)], [f(1), f(0)], [f(0), f(1)]] },
          { id: 'C-success', initial, outcomeProbabilities: [[f(1)], [f(0), f(1)], [f(1), f(0)]] },
        ],
        minimumWorstScenarioSuccess: f(1, 2),
        maximumPolicies: 100,
        maximumEvaluationWork: 10000,
      },
      maximumBasisWork: 10000,
    };

  const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
  for (const a of [0, 1, 2])
    for (const b of [0, 1, 2])
      for (const c of [0, 1, 2])
        for (const d of [0, 1, 2]) {
          const scenarios = [
            {
              id: 'left',
              initial,
              outcomeProbabilities: [[f(1)], [f(a, 2), f(2 - a, 2)], [f(c, 2), f(2 - c, 2)]],
            },
            {
              id: 'right',
              initial,
              outcomeProbabilities: [[f(1)], [f(b, 2), f(2 - b, 2)], [f(d, 2), f(2 - d, 2)]],
            },
          ];
          const request = { ...r, deterministic: { ...r.deterministic, scenarios } };
          const p = certifyDynamicLoopDeadlineMixedRobustAdaptive(request);
          assert.ok(p.certificate);
          const candidates: [[number, number], [number, number]] = [
            [0, 1],
            [1, 1],
          ];
          const denominator = a - b - c + d,
            numerator = d - c;
          const points: Array<[number, number]> = [...candidates];
          if (denominator !== 0) {
            const sign = denominator < 0 ? -1 : 1,
              n = numerator * sign,
              den = denominator * sign;
            if (n >= 0 && n <= den) points.push([n, den]);
          }
          let bestNum = 0,
            bestDen = 1;
          for (const [x, den] of points) {
            const val = Math.min(c * den + x * (a - c), d * den + x * (b - d)),
              divisor = 2 * den;
            if (val * bestDen > bestNum * divisor) {
              bestNum = val;
              bestDen = divisor;
            }
          }
          const g = gcd(bestNum, bestDen);
          assert.deepEqual(
            p.certificate.maximumWorstScenarioSuccess,
            f(bestNum / g, bestDen / g),
            JSON.stringify([a, b, c, d]),
          );
          assert.equal(
            verifyDynamicLoopDeadlineMixedRobustAdaptive(request, p).status,
            'verified-optimal-finite-scenario-mixed-robust-adaptive-deadline',
          );
        }
});
