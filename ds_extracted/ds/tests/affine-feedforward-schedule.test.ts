import assert from 'node:assert/strict';
import test from 'node:test';
import { scheduleAffineFeedforward as schedule } from '../src/research/affine-feedforward-schedule.js';
const rawBits = ['a', 'b', 'c', 'd'].map((id) => ({ id, readyCycle: 0 }));
const base = { rawBits, xorStartsPerCycle: 1, xorLatency: 2, maxNodes: 100 };
test('shared balanced parity DAG exposes critical-path deadline versus classical launch contention', () => {
  const conditions = [
    {
      id: 'all',
      expression: { constant: 0 as const, bits: ['a', 'b', 'c', 'd'] },
      deadlineCycle: 4,
    },
    { id: 'prefix', expression: { constant: 1 as const, bits: ['a', 'b'] }, deadlineCycle: 2 },
  ];
  const serial = schedule({ ...base, conditions });
  assert.equal(serial.xorOperationCount, 3);
  assert.equal(serial.conditions[0]!.criticalReadyLower, 4);
  assert.equal(serial.conditions[0]!.readyCycle, 5);
  assert.equal(serial.conditions[0]!.deadlineMet, false);
  assert.equal(serial.conditions[1]!.readyCycle, 2);
  assert.equal(serial.conditions[1]!.invert, true);
  const parallel = schedule({ ...base, conditions, xorStartsPerCycle: 2 });
  assert.equal(parallel.conditions[0]!.readyCycle, 4);
  assert.equal(parallel.allDeadlinesMet, true);
});
test('cancelled repeated terms and constant-only conditions allocate no XOR and raw readiness is retained', () => {
  const result = schedule({
    ...base,
    rawBits: [
      { id: 'a', readyCycle: 7 },
      { id: 'b', readyCycle: 1 },
    ],
    maxNodes: 0,
    conditions: [
      { id: 'raw', expression: { constant: 1, bits: ['a', 'b', 'b'] }, deadlineCycle: 6 },
      { id: 'constant', expression: { constant: 1, bits: ['a', 'a'] }, deadlineCycle: 0 },
    ],
  });
  assert.equal(result.xorOperationCount, 0);
  assert.equal(result.conditions[0]!.bit, 'a');
  assert.equal(result.conditions[0]!.readyCycle, 7);
  assert.equal(result.conditions[0]!.deadlineMet, false);
  assert.equal(result.conditions[1]!.bit, null);
  assert.equal(result.conditions[1]!.deadlineMet, true);
});
test('64 independent Boolean truth-table and launch-capacity witnesses recover all affine request bits', () => {
  let seed = 19381;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const raw = rawBits.map((b) => ({ ...b, readyCycle: random(4) }));
    const conditions = Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      expression: {
        constant: random(2) as 0 | 1,
        bits: Array.from({ length: 1 + random(8) }, () => rawBits[random(4)]!.id),
      },
      deadlineCycle: random(12),
    }));
    const cap = 1 + random(3),
      latency = 1 + random(3);
    const result = schedule({
      ...base,
      rawBits: raw,
      conditions,
      xorStartsPerCycle: cap,
      xorLatency: latency,
    });
    const readiness = new Map(raw.map((b) => [b.id, b.readyCycle])),
      launches = new Map<number, number>();
    for (const op of result.xorOperations) {
      assert.ok(
        op.startCycle >= readiness.get(op.left)! && op.startCycle >= readiness.get(op.right)!,
      );
      assert.equal(op.readyCycle, op.startCycle + latency);
      readiness.set(op.id, op.readyCycle);
      launches.set(op.startCycle, (launches.get(op.startCycle) ?? 0) + 1);
    }
    assert.ok([...launches.values()].every((x) => x <= cap));
    for (let mask = 0; mask < 16; mask++) {
      const bits = new Map(rawBits.map((b, i) => [b.id, (mask >> i) & 1]));
      for (const op of result.xorOperations)
        bits.set(op.id, bits.get(op.left)! ^ bits.get(op.right)!);
      for (const [i, c] of result.conditions.entries()) {
        const expr = conditions[i]!.expression;
        const expected = expr.bits.reduce<number>((sum, b) => sum ^ bits.get(b)!, expr.constant);
        const actual = (c.bit === null ? 0 : bits.get(c.bit)!) ^ (c.invert ? 1 : 0);
        assert.equal(actual, expected);
        assert.equal(c.deadlineMet, c.readyCycle <= c.deadlineCycle);
        assert.ok(c.readyCycle >= c.criticalReadyLower);
      }
    }
  }
});
test('construction budget and undeclared readout inputs fail closed', () => {
  const conditions = [
    { id: 'p', expression: { constant: 0 as const, bits: ['a', 'b', 'c'] }, deadlineCycle: 6 },
  ];
  assert.throws(() => schedule({ ...base, maxNodes: 1, conditions }), /node budget/);
  assert.throws(() => schedule({ ...base, maxParityWork: 1, conditions }), /construction budget/);
  assert.throws(
    () =>
      schedule({
        ...base,
        conditions: [{ ...conditions[0]!, expression: { constant: 0, bits: ['unknown'] } }],
      }),
    /Unknown/,
  );
});
