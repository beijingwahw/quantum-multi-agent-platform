import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compileSymbolicPauliFrame as compile,
  type AffineParity,
  type SymbolicFrameOperation,
} from '../src/research/symbolic-pauli-frame.js';
const p = (bits: readonly string[] = [], constant: 0 | 1 = 0): AffineParity => ({ bits, constant });
const base = {
  qubits: 2,
  externalBits: [
    { id: 'a', readyCycle: 0 },
    { id: 'b', readyCycle: 0 },
  ],
  maxParityWork: 10000,
};
test('symbolic CNOT propagation flips both logical Z measurements and aliases preserve raw causal parity', () => {
  const operations: SymbolicFrameOperation[] = [
    { id: 'c', cycle: 0, kind: 'correction', qubit: 0, x: p(['a']), z: p() },
    { id: 'cx', cycle: 1, kind: 'gate', gate: 'cx', qubits: [0, 1] },
    {
      id: 'm0',
      cycle: 2,
      kind: 'measure',
      qubit: 0,
      basis: 'Z',
      rawBit: 'r0',
      logicalBit: 'l0',
      latency: 1,
    },
    {
      id: 'm1',
      cycle: 2,
      kind: 'measure',
      qubit: 1,
      basis: 'Z',
      rawBit: 'r1',
      logicalBit: 'l1',
      latency: 1,
    },
  ];
  const result = compile({ ...base, operations });
  assert.deepEqual(
    result.measurements.map((m) => m.flip),
    [p(['a']), p(['a'])],
  );
  assert.deepEqual(result.measurements[0]!.expression, p(['a', 'r0']));
  assert.equal(result.physicalCorrections.length, 0);
  const alias = compile({
    ...base,
    operations: [
      operations[0]!,
      operations[2]!,
      { id: 'use', cycle: 3, kind: 'correction', qubit: 1, x: p(['l0']), z: p() },
      {
        id: 'm1',
        cycle: 4,
        kind: 'measure',
        qubit: 1,
        basis: 'Z',
        rawBit: 'r1',
        logicalBit: 'l1',
        latency: 0,
      },
    ],
  });
  assert.deepEqual(alias.measurements[1]!.flip, p(['a', 'r0']));
  assert.throws(
    () =>
      compile({
        ...base,
        operations: [
          operations[0]!,
          operations[2]!,
          { id: 'soon', cycle: 2, kind: 'correction', qubit: 1, x: p(['l0']), z: p() },
        ],
      }),
    /premature/,
  );
});
test('non-Clifford and conditional barriers materialize only necessary affine frame components', () => {
  const result = compile({
    ...base,
    operations: [
      { id: 'xz', cycle: 0, kind: 'correction', qubit: 0, x: p(['a']), z: p(['a']) },
      { id: 'z', cycle: 0, kind: 'correction', qubit: 1, x: p(), z: p(['b']) },
      { id: 't0', cycle: 1, kind: 'gate', gate: 't', qubits: [0] },
      { id: 't1', cycle: 1, kind: 'gate', gate: 'tdg', qubits: [1] },
      {
        id: 'conditional',
        cycle: 2,
        kind: 'gate',
        gate: 'h',
        qubits: [1],
        condition: { bit: 'a', value: 1 },
      },
    ],
  });
  assert.deepEqual(result.physicalCorrections, [
    { beforeOperation: 't0', qubit: 0, pauli: 'Y', parity: p(['a']) },
    { beforeOperation: 'conditional', qubit: 1, pauli: 'Z', parity: p(['b']) },
  ]);
  assert.deepEqual(result.gates[2]!.resolvedCondition, { expression: p(['a']), value: 1 });
  assert.ok(result.finalFrames.every((w) => w.x.bits.length === 0 && w.z.bits.length === 0));
});
test('64 independent Boolean Clifford propagations replay every branch of affine symbolic frames', () => {
  let seed = 1071;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const evaluate = (v: AffineParity, bits: Record<string, number>) =>
    v.bits.reduce<number>((sum, id) => sum ^ bits[id]!, v.constant);
  for (let trial = 0; trial < 64; trial++) {
    const operations: SymbolicFrameOperation[] = [];
    const choices = ['h', 's', 'sdg', 'x', 'y', 'z', 'cx', 'cz', 'swap'] as const;
    for (let cycle = 0; cycle < 18; cycle++) {
      if (cycle % 4 === 0) {
        const expr = () =>
          p(
            ['a', 'b'].filter(() => random(2) === 1),
            random(2) as 0 | 1,
          );
        operations.push({
          id: String(cycle),
          cycle,
          kind: 'correction',
          qubit: random(3),
          x: expr(),
          z: expr(),
        });
      } else {
        const gate = choices[random(choices.length)]!,
          a = random(3),
          b = (a + 1 + random(2)) % 3;
        operations.push({
          id: String(cycle),
          cycle,
          kind: 'gate',
          gate,
          qubits: gate === 'cx' || gate === 'cz' || gate === 'swap' ? [a, b] : [a],
        });
      }
    }
    const bases = ['X', 'Y', 'Z'] as const;
    const withMeasure = [
      ...operations,
      ...Array.from({ length: 3 }, (_, q): SymbolicFrameOperation => ({
        id: 'm' + q,
        cycle: 18,
        kind: 'measure',
        qubit: q,
        basis: bases[random(3)]!,
        rawBit: 'raw' + q,
        logicalBit: 'logical' + q,
        latency: 0,
      })),
    ];
    const result = compile({ ...base, qubits: 3, operations: withMeasure });
    for (let state = 0; state < 4; state++) {
      const bits = { a: state & 1, b: (state >> 1) & 1 };
      const x = [0, 0, 0],
        z = [0, 0, 0];
      for (const op of withMeasure) {
        if (op.kind === 'correction') {
          x[op.qubit]! ^= evaluate(op.x, bits);
          z[op.qubit]! ^= evaluate(op.z, bits);
        } else if (op.kind === 'gate') {
          const a = op.qubits[0]!,
            b = op.qubits[1]!;
          if (op.gate === 'h') [x[a], z[a]] = [z[a]!, x[a]!];
          else if (op.gate === 's' || op.gate === 'sdg') z[a]! ^= x[a]!;
          else if (op.gate === 'cx') {
            x[b]! ^= x[a]!;
            z[a]! ^= z[b]!;
          } else if (op.gate === 'cz') {
            z[a]! ^= x[b]!;
            z[b]! ^= x[a]!;
          } else if (op.gate === 'swap') {
            [x[a], x[b]] = [x[b]!, x[a]!];
            [z[a], z[b]] = [z[b]!, z[a]!];
          }
        } else if (op.kind === 'measure') {
          const expected =
            op.basis === 'Z'
              ? x[op.qubit]!
              : op.basis === 'X'
                ? z[op.qubit]!
                : x[op.qubit]! ^ z[op.qubit]!;
          assert.equal(evaluate(result.measurements[op.qubit]!.flip, bits), expected);
        }
      }
    }
    assert.equal(result.physicalCorrections.length, 0);
  }
});
test('frame work, inactive qubits and cycle overlap fail closed', () => {
  const correction: SymbolicFrameOperation = {
    id: 'c',
    cycle: 0,
    kind: 'correction',
    qubit: 0,
    x: p(['a', 'b']),
    z: p(),
  };
  assert.throws(() => compile({ ...base, operations: [correction], maxParityWork: 1 }), /budget/);
  assert.throws(
    () =>
      compile({
        ...base,
        operations: [
          { id: 'x', cycle: 0, kind: 'gate', gate: 'x', qubits: [0] },
          { id: 'z', cycle: 0, kind: 'gate', gate: 'z', qubits: [0] },
        ],
      }),
    /Overlapping/,
  );
  assert.throws(
    () =>
      compile({
        ...base,
        operations: [
          {
            id: 'm',
            cycle: 0,
            kind: 'measure',
            qubit: 0,
            basis: 'Z',
            rawBit: 'r',
            logicalBit: 'l',
            latency: 0,
          },
          { id: 'c', cycle: 1, kind: 'correction', qubit: 0, x: p(['a']), z: p() },
        ],
      }),
    /Inactive/,
  );
});
