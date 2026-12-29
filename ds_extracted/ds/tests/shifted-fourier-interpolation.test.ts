import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planShiftedFourierInterpolation as plan,
  type ShiftedFourierInterpolationRequest,
} from '../src/research/shifted-fourier-interpolation.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base: ShiftedFourierInterpolationRequest = {
  contextId: 'shifted',
  axes: [
    {
      gridQubits: 5,
      modeQubits: 2,
      waveNumberShift: p(-2),
      gridShift: p(1, 2),
      maximumPhaseExponent: 5,
    },
  ],
  maximumStateNormError: p(1, 20),
};
const value = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
type C = [number, number];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const phase = (x: number): C => [Math.cos(2 * Math.PI * x), Math.sin(2 * Math.PI * x)];
function run(request: ShiftedFourierInterpolationRequest, coeff: C[]) {
  const r = plan(request),
    a = r.axes[0]!,
    n = a.gridQubits,
    N = 1 << n;
  const state: C[] = Array.from({ length: N }, (_, i) => coeff[i] ?? [0, 0]);
  for (const g of a.gates) {
    if (g.kind === 'h') {
      const mask = 1 << g.qubit;
      for (let i = 0; i < N; i++)
        if ((i & mask) === 0) {
          const x = state[i]!,
            y = state[i | mask]!;
          state[i] = [(x[0] + y[0]) / Math.sqrt(2), (x[1] + y[1]) / Math.sqrt(2)];
          state[i | mask] = [(x[0] - y[0]) / Math.sqrt(2), (x[1] - y[1]) / Math.sqrt(2)];
        }
    } else {
      const flag = g.kind === 'p' ? 1 << g.qubit : (1 << g.control) | (1 << g.target);
      for (let i = 0; i < N; i++)
        if ((i & flag) === flag) state[i] = mul(state[i]!, phase(value(g.turns)));
    }
  }
  const global = phase(value(r.globalPhaseTurns));
  return Array.from({ length: N }, (_, l) => {
    let index = 0;
    for (let j = 0; j < n; j++) if (l & (1 << (n - 1 - j))) index |= 1 << j;
    return mul(state[index]!, global);
  });
}
test('shifted full circuit replays direct complex Fourier isometry with declared reversed significance', () => {
  for (let n = 2; n <= 5; n++)
    for (let k = 0; k <= n; k++) {
      const r = {
        ...base,
        axes: [{ ...base.axes[0]!, gridQubits: n, modeQubits: k, maximumPhaseExponent: n }],
      };
      const q = 1 << k,
        coeff: C[] = Array.from({ length: q }, (_, i) => [
          Math.cos(i) / Math.sqrt(q),
          Math.sin(i) / Math.sqrt(q),
        ]);
      const a = run(r, coeff),
        N = 1 << n;
      for (let l = 0; l < N; l++) {
        const expected = coeff.reduce<C>(
          (s, c, i) => {
            const v = mul(c, phase(((i - 2) * (l + 0.5)) / N));
            return [s[0] + v[0] / Math.sqrt(N), s[1] + v[1] / Math.sqrt(N)] as C;
          },
          [0, 0],
        );
        assert.ok(Math.hypot(a[l]![0] - expected[0], a[l]![1] - expected[1]) < 1e-12);
      }
      assert.equal(plan(r).omittedControlledPhases, 0);
    }
});
test('truncation norm remains inside directed omitted-phase envelope', () => {
  const coeff: C[] = [
      [0.5, 0],
      [0, 0.5],
      [-0.5, 0],
      [0, -0.5],
    ],
    ideal = run(base, coeff);
  for (let cut = 1; cut <= 5; cut++) {
    const r = { ...base, axes: [{ ...base.axes[0]!, maximumPhaseExponent: cut }] },
      p = plan(r),
      a = run(r, coeff);
    const norm = Math.sqrt(
      a.reduce((s, v, i) => s + (v[0] - ideal[i]![0]) ** 2 + (v[1] - ideal[i]![1]) ** 2, 0),
    );
    assert.ok(norm <= value(p.stateNormErrorUpperBound) + 1e-12);
  }
});
test('large sparse axes avoid quadratic full-width controlled phase count', () => {
  const a = plan({
    contextId: 'large',
    axes: [
      {
        gridQubits: 64,
        modeQubits: 2,
        waveNumberShift: p(-2),
        gridShift: p(0),
        maximumPhaseExponent: 12,
      },
    ],
    maximumStateNormError: p(1, 100),
  });
  assert.equal(a.idealControlledPhases, 125);
  assert.equal(a.retainedControlledPhases, 22);
  assert.equal(a.axes[0]!.inputKnownZeroQubits.length, 62);
  assert.equal(a.meetsErrorBudget, true);
});
