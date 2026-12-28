import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fuseExactPauliPhases, verifyPhaseRewrite } from '../src/research/exact-phase-rewrite.js';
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
