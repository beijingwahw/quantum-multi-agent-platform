import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fuseExactPauliPhases,
  fuseCommutingPauliPhases,
  verifyPhaseRewrite,
} from '../src/research/exact-phase-rewrite.js';
import type { ExactPhaseRotation, PhaseOperation } from '../src/research/exact-phase-rewrite.js';

function z(
  id: string,
  quarterTurns: number,
  target = 0,
  control: number | null = null,
): ExactPhaseRotation {
  return { kind: 'rotation', id, support: [{ qubit: target, axis: 'Z' }], control, quarterTurns };
}

describe('Exact local Pauli phase rewrite', () => {
  it('keeps a 2π controlled relative phase and removes exact 4π identities', () => {
    const input = [z('phase', 8, 0, 1), z('identity', 16, 0, 1), z('a', 7), z('b', 9)];
    const output = fuseExactPauliPhases(input);
    assert.deepEqual(output.operations, [z('phase', 8, 0, 1)]);
    assert.equal(verifyPhaseRewrite(input, output).valid, true);
    assert.equal(
      verifyPhaseRewrite([z('phase', 8, 0, 1)], {
        operations: [],
        steps: [{ rule: 'identity', gateId: 'phase' }],
      }).valid,
      false,
    );
  });

  it('does not fuse across opaque barriers or different controlled supports', () => {
    const input: PhaseOperation[] = [
      z('a', 1),
      { kind: 'opaque', id: 'barrier', instructionDigest: 'cz' },
      z('b', 15),
      z('c', 1, 0, 1),
      z('d', 15, 1),
    ];
    const output = fuseExactPauliPhases(input);
    assert.deepEqual(output.operations, input);
    assert.equal(verifyPhaseRewrite(input, output).valid, true);
    assert.equal(
      verifyPhaseRewrite(input, {
        operations: [],
        steps: [{ rule: 'fuse', leftId: 'a', rightId: 'b' }],
      }).valid,
      false,
    );
  });

  it('replays chained cancellations and rejects forged final output', () => {
    const input = [z('a', 3), z('b', 13, 1), z('c', 3, 1), z('d', 5)];
    const output = fuseExactPauliPhases(input);
    assert.deepEqual(output.operations, [z('a', 8)]);
    assert.equal(verifyPhaseRewrite(input, output).valid, true);
    assert.equal(verifyPhaseRewrite(input, { ...output, operations: [z('a', 0)] }).valid, false);
  });

  it('preserves exact diagonal phases over every computational basis state', () => {
    // Independent diagonal evaluation in integer units of π/8.
    const evaluate = (ops: readonly PhaseOperation[], state: number) => {
      let phase = 0;
      for (const op of ops) {
        if (op.kind !== 'rotation') throw new Error('non-diagonal fixture operation');
        if (op.control !== null && (state & (1 << op.control)) === 0) continue;
        const sign = op.support.reduce((s, term) => s * (state & (1 << term.qubit) ? -1 : 1), 1);
        phase -= op.quarterTurns * sign;
      }
      return ((phase % 16) + 16) % 16;
    };
    for (let k = -20; k <= 20; k++) {
      const input = [z('a', k, 0, 1), z('b', k + 3, 0, 1), z('c', 8), z('d', -8)];
      const output = fuseExactPauliPhases(input);
      assert.equal(verifyPhaseRewrite(input, output).valid, true);
      for (let state = 0; state < 4; state++)
        assert.equal(evaluate(input, state), evaluate(output.operations, state));
    }
  });

  it('rejects unrecognized runtime operation kinds and rewrite rules', () => {
    const input = [z('a', 1), z('b', 15)];
    const forged = { operations: [], steps: [{ rule: 'unknown', leftId: 'a', rightId: 'b' }] };
    assert.equal(
      verifyPhaseRewrite(input, forged as unknown as ReturnType<typeof fuseExactPauliPhases>).valid,
      false,
    );
    assert.throws(() =>
      fuseExactPauliPhases([{ ...z('a', 1), kind: 'unknown' } as unknown as PhaseOperation]),
    );
  });

  it('rejects noninteger phase, malformed control/support and duplicate IDs', () => {
    assert.throws(() => fuseExactPauliPhases([z('x', 0.5)]));
    assert.throws(() => fuseExactPauliPhases([z('x', 1, 0, 0)]));
    assert.throws(() => fuseExactPauliPhases([z('x', 1), z('x', 2)]));
    assert.throws(() =>
      fuseExactPauliPhases([
        {
          ...z('x', 1),
          support: [
            { qubit: 1, axis: 'Z' },
            { qubit: 1, axis: 'X' },
          ],
        },
      ]),
    );
  });
});

// Independent dense, small-state oracle. Pauli action is derived directly
// from X/Y/Z matrix entries, not the rewrite's normalization or replay.
type Complex = readonly [number, number];
function applySmallPauliRotation(
  vector: readonly Complex[],
  rotation: ExactPhaseRotation,
): Complex[] {
  const cos = Math.cos((rotation.quarterTurns * Math.PI) / 8);
  const sin = Math.sin((rotation.quarterTurns * Math.PI) / 8);
  const output = vector.map(([re, im]) => [re, im] as [number, number]);
  for (let basis = 0; basis < vector.length; basis++) {
    if (rotation.control !== null && (basis & (1 << rotation.control)) === 0) continue;
    output[basis] = [0, 0];
  }
  for (let basis = 0; basis < vector.length; basis++) {
    if (rotation.control !== null && (basis & (1 << rotation.control)) === 0) continue;
    const [re, im] = vector[basis]!;
    output[basis]![0] += cos * re;
    output[basis]![1] += cos * im;
    let destination = basis;
    let phaseRe = 1;
    let phaseIm = 0;
    for (const term of rotation.support) {
      const bit = (basis >> term.qubit) & 1;
      if (term.axis === 'X') {
        destination ^= 1 << term.qubit;
      } else if (term.axis === 'Y') {
        destination ^= 1 << term.qubit;
        const sign = bit === 0 ? 1 : -1;
        [phaseRe, phaseIm] = [-phaseIm * sign, phaseRe * sign];
      } else if (bit === 1) {
        phaseRe = -phaseRe;
        phaseIm = -phaseIm;
      }
    }
    // -i sin(theta/2) P |state>
    output[destination]![0] += sin * (re * phaseIm + im * phaseRe);
    output[destination]![1] -= sin * (re * phaseRe - im * phaseIm);
  }
  return output;
}
function smallState(
  operations: readonly PhaseOperation[],
  qubits: number,
  basis: number,
): Complex[] {
  let vector: Complex[] = Array.from({ length: 1 << qubits }, (_, i) => [i === basis ? 1 : 0, 0]);
  for (const op of operations) {
    if (op.kind !== 'rotation') throw new Error('opaque operation has no matrix fixture');
    vector = applySmallPauliRotation(vector, op);
  }
  return vector;
}
function xPlusProbability(vector: readonly Complex[]): number {
  const [a, b] = vector;
  return ((a![0] + b![0]) ** 2 + (a![1] + b![1]) ** 2) / 2;
}

describe('Independent non-diagonal phase rewrite witnesses', () => {
  it('preserves X, Y and mixed multi-Pauli controlled rotations on every matrix column', () => {
    const rotation = (id: string, turns: number): ExactPhaseRotation => ({
      kind: 'rotation',
      id,
      quarterTurns: turns,
      control: 2,
      support: [
        { qubit: 0, axis: 'X' },
        { qubit: 1, axis: 'Y' },
      ],
    });
    const x = (id: string, turns: number): ExactPhaseRotation => ({
      ...z(id, turns),
      support: [{ qubit: 0, axis: 'X' }],
    });
    const y = (id: string, turns: number): ExactPhaseRotation => ({
      ...z(id, turns, 1),
      support: [{ qubit: 1, axis: 'Y' }],
    });
    for (let k = -8; k <= 8; k++) {
      const input = [
        rotation('a', k),
        rotation('b', k + 3),
        x('c', 3),
        x('d', 5),
        y('e', 12),
        y('f', 4),
      ];
      const result = fuseExactPauliPhases(input);
      assert.equal(verifyPhaseRewrite(input, result).valid, true);
      for (let basis = 0; basis < 8; basis++) {
        const before = smallState(input, 3, basis);
        const after = smallState(result.operations, 3, basis);
        for (let i = 0; i < before.length; i++) {
          assert.ok(Math.hypot(before[i]![0] - after[i]![0], before[i]![1] - after[i]![1]) < 1e-12);
        }
      }
    }
  });

  it('rejects same-count cross-axis order changes that alter a measurement', () => {
    const rx: ExactPhaseRotation = { ...z('rx', 2), support: [{ qubit: 0, axis: 'X' }] };
    const rz = z('rz', 2);
    const input = [rx, rz];
    assert.ok(Math.abs(xPlusProbability(smallState(input, 1, 0)) - 1) < 1e-12);
    assert.ok(Math.abs(xPlusProbability(smallState([rz, rx], 1, 0)) - 0.5) < 1e-12);
    assert.equal(verifyPhaseRewrite(input, { operations: [rz, rx], steps: [] }).valid, false);
    assert.equal(
      verifyPhaseRewrite(input, {
        operations: [],
        steps: [{ rule: 'fuse', leftId: 'rx', rightId: 'rz' }],
      }).valid,
      false,
    );
  });
});

function expectExactSmallMatrix(
  input: readonly PhaseOperation[],
  output: readonly PhaseOperation[],
  qubits: number,
): void {
  for (let basis = 0; basis < 2 ** qubits; basis++) {
    const before = smallState(input, qubits, basis),
      after = smallState(output, qubits, basis);
    for (let i = 0; i < before.length; i++)
      assert.ok(Math.hypot(before[i]![0] - after[i]![0], before[i]![1] - after[i]![1]) < 1e-12);
  }
}

describe('Budgeted exact cross-layer Pauli commutation', () => {
  it('fuses across commuting two-qubit and single-qubit layers without deleting a scalar phase', () => {
    const xx = (id: string, quarterTurns: number): ExactPhaseRotation => ({
      kind: 'rotation',
      id,
      control: null,
      quarterTurns,
      support: [
        { qubit: 0, axis: 'X' },
        { qubit: 1, axis: 'X' },
      ],
    });
    const yy: ExactPhaseRotation = {
      kind: 'rotation',
      id: 'yy',
      control: null,
      quarterTurns: 3,
      support: [
        { qubit: 0, axis: 'Y' },
        { qubit: 1, axis: 'Y' },
      ],
    };
    const input = [xx('a', 3), yy, xx('b', 5)];
    const result = fuseCommutingPauliPhases(input, 10);
    assert.deepEqual(result.steps, [
      { rule: 'commute', leftId: 'yy', rightId: 'b' },
      { rule: 'fuse', leftId: 'a', rightId: 'b' },
    ]);
    assert.deepEqual(result.operations, [xx('a', 8), yy]);
    assert.equal(verifyPhaseRewrite(input, result).valid, true);
    expectExactSmallMatrix(input, result.operations, 2);
    const zz = (id: string, quarterTurns: number): ExactPhaseRotation => ({
      kind: 'rotation',
      id,
      control: null,
      quarterTurns,
      support: [
        { qubit: 0, axis: 'Z' },
        { qubit: 1, axis: 'Z' },
      ],
    });
    const diagonal = [zz('a', 3), z('middle', 2), zz('b', 13)];
    const removed = fuseCommutingPauliPhases(diagonal, 10);
    assert.deepEqual(removed.operations, [z('middle', 2)]);
    assert.equal(verifyPhaseRewrite(diagonal, removed).valid, true);
    expectExactSmallMatrix(diagonal, removed.operations, 2);
  });
  it('accounts for the control projector rather than commuting solely on the target', () => {
    const a: ExactPhaseRotation = { ...z('a', 3, 0, 2), support: [{ qubit: 0, axis: 'X' }] };
    const b: ExactPhaseRotation = { ...a, id: 'b', quarterTurns: 5 };
    const xControl: ExactPhaseRotation = { ...z('xc', 2, 2), support: [{ qubit: 2, axis: 'X' }] };
    const blocked = [a, xControl, b];
    assert.deepEqual(fuseCommutingPauliPhases(blocked, 10).operations, blocked);
    assert.equal(
      verifyPhaseRewrite(blocked, {
        operations: [a, b, xControl],
        steps: [{ rule: 'commute', leftId: 'xc', rightId: 'b' }],
      }).valid,
      false,
    );
    const zControl = z('zc', 5, 2);
    const valid = [a, zControl, b];
    const result = fuseCommutingPauliPhases(valid, 10);
    assert.deepEqual(result.operations, [{ ...a, quarterTurns: 8 }, zControl]);
    assert.equal(verifyPhaseRewrite(valid, result).valid, true);
    expectExactSmallMatrix(valid, result.operations, 3);
  });
  it('refuses opaque or nonadjacent moves and preserves the budget boundary', () => {
    const input = [z('a', 3, 0), z('middle', 2, 1), z('b', 13, 0), z('c', 2, 2), z('d', 14, 2)];
    const capped = fuseCommutingPauliPhases(input, 0);
    assert.equal(capped.commutationBudgetExhausted, true);
    assert.equal(capped.commutationChecks, 0);
    assert.deepEqual(capped.operations, input.slice(0, 3));
    assert.equal(verifyPhaseRewrite(input, capped).valid, true);
    assert.equal(
      verifyPhaseRewrite(input, {
        operations: input,
        steps: [{ rule: 'commute', leftId: 'a', rightId: 'b' }],
      }).valid,
      false,
    );
    const opaque: PhaseOperation = { kind: 'opaque', id: 'opaque', instructionDigest: 'hash' };
    const barrier = [z('a', 3), opaque, z('b', 13)];
    assert.deepEqual(fuseCommutingPauliPhases(barrier, 100).operations, barrier);
    assert.throws(() => fuseCommutingPauliPhases(input, -1), /budget/);
  });
  it('cross-checks randomized controlled and mixed-axis rewrite certificates against every matrix column', () => {
    let state = 189;
    const draw = (n: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state * n) / 2 ** 32);
    };
    const axes = ['X', 'Y', 'Z'] as const;
    for (let trial = 0; trial < 30; trial++) {
      const input: ExactPhaseRotation[] = [];
      for (let i = 0; i < 9; i++) {
        if (i > 0 && draw(3) === 0) {
          const prior = input[draw(input.length)]!;
          input.push({ ...prior, id: String(i), quarterTurns: draw(31) - 15 });
          continue;
        }
        const target = draw(3),
          second = (target + 1) % 3;
        const support =
          draw(2) === 0
            ? [{ qubit: target, axis: axes[draw(3)]! }]
            : [
                { qubit: target, axis: axes[draw(3)]! },
                { qubit: second, axis: axes[draw(3)]! },
              ];
        const free = [0, 1, 2].filter((q) => !support.some((t) => t.qubit === q));
        const control = draw(2) === 0 ? null : free[draw(free.length)]!;
        input.push({
          kind: 'rotation',
          id: String(i),
          support,
          control,
          quarterTurns: draw(31) - 15,
        });
      }
      const result = fuseCommutingPauliPhases(input, trial % 2 === 0 ? 100 : 2);
      assert.equal(verifyPhaseRewrite(input, result).valid, true);
      expectExactSmallMatrix(input, result.operations, 3);
    }
  });
});
