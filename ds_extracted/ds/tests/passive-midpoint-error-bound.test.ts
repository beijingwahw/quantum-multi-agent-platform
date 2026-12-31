import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundPassiveMidpointError } from '../src/research/passive-midpoint-error-bound.js';
import type { PassiveMidpointLossRequest } from '../src/research/passive-midpoint-loss-ledger.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
function scalar(n: number): PassiveMidpointLossRequest {
  return {
    initial: [c(1)],
    steps: Array.from({ length: n }, () => ({
      duration: { numerator: 1, denominator: n },
      hamiltonian: [[c(0)]],
      lossFactor: [[c(1)]],
    })),
    maxRationalBits: 1024,
    maxWork: 10000,
  };
}
test('frozen scalar evolution bound contracts quadratically under mesh refinement and contains true numerical error', () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const e = boundPassiveMidpointError({
      trajectory: scalar(n),
      tolerance: { numerator: 1, denominator: 100 },
    });
    assert.deepEqual(e.bound?.operatorErrorUpper, f(5, 12 * n * n));
    const exact = Math.exp(-1),
      midpoint = ((1 - 1 / (2 * n)) / (1 + 1 / (2 * n))) ** n;
    assert.ok(Math.abs(midpoint - exact) <= 5 / (12 * n * n));
    assert.equal(e.status, n >= 8 ? 'certified-within-tolerance' : 'bound-exceeds-tolerance');
  }
});
test('noncommuting time-sliced models telescope, conservative cap and work exhaustion remain explicit', () => {
  const request: PassiveMidpointLossRequest = {
    initial: [c(1), c(0)],
    steps: [
      {
        duration: { numerator: 1, denominator: 4 },
        hamiltonian: [
          [c(0), c(1)],
          [c(1), c(0)],
        ],
        lossFactor: [[c(1), c(0)]],
      },
      {
        duration: { numerator: 1, denominator: 4 },
        hamiltonian: [
          [c(0), c(0, 1)],
          [c(0, -1), c(0)],
        ],
        lossFactor: [[c(0), c(1)]],
      },
    ],
    maxRationalBits: 256,
    maxWork: 10000,
  };
  const result = boundPassiveMidpointError({
    trajectory: request,
    tolerance: { numerator: 1, denominator: 8 },
  });
  assert.deepEqual(result.bound?.operatorErrorUpper, f(5, 48));
  assert.equal(result.status, 'certified-within-tolerance');
  assert.deepEqual(
    boundPassiveMidpointError({
      trajectory: {
        ...request,
        steps: [{ ...request.steps[0]!, duration: { numerator: 100, denominator: 1 } }],
      },
      tolerance: { numerator: 2, denominator: 1 },
    }).bound?.operatorErrorUpper,
    f(2),
  );
  assert.equal(
    boundPassiveMidpointError({
      trajectory: { ...request, maxWork: 1 },
      tolerance: { numerator: 1, denominator: 8 },
    }).status,
    'work-budget-exhausted',
  );
});
