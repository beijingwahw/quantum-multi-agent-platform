import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteQsmAccessDag,
  type FiniteQsmAccessDagRequest,
  type QsmGateKind,
} from '../src/research/finite-qsm-access-dag.js';
import { verifyFiniteQsmAccessDag } from '../src/research/finite-qsm-access-dag-replay.js';
test('QSM common control reads coexist, writes fence earlier readers and reused measurement slots preserve original order', () => {
  const r: FiniteQsmAccessDagRequest = {
    objectIds: ['a', 'b', 'c'],
    maximumWork: 1000,
    operations: [
      { id: 'i', gate: 'h', operands: ['a'], durationTicks: 2 },
      { id: 'b', gate: 'cx', operands: ['a', 'b'], durationTicks: 3 },
      { id: 'c', gate: 'cx', operands: ['a', 'c'], durationTicks: 5 },
      { id: 'w', gate: 'x', operands: ['a'], durationTicks: 1 },
      {
        id: 'm1',
        gate: 'measure',
        operands: ['b'],
        durationTicks: 2,
        resultSlot: 'v',
      },
      {
        id: 'm2',
        gate: 'measure',
        operands: ['c'],
        durationTicks: 1,
        resultSlot: 'v',
      },
      {
        id: 'r',
        gate: 'rz',
        operands: ['a'],
        durationTicks: 2,
        dependsOn: ['m2'],
      },
    ],
  };
  const p = compileFiniteQsmAccessDag(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.rows.map((x) => x.earliestStartTick),
    [0, 2, 2, 7, 5, 7, 8],
  );
  assert.deepEqual(p.certificate.rows[3]?.predecessorIds, ['i', 'b', 'c']);
  assert.deepEqual(p.certificate.rows[5]?.predecessorIds, ['c', 'm1']);
  assert.equal(p.certificate.unconstrainedLogicalMakespanTicks, 10);
  assert.equal(verifyFiniteQsmAccessDag(r, p).status, 'verified-declared-QSM-access-DAG');
  const forged = structuredClone(p);
  forged.certificate.rows[3]!.predecessorIds.pop();
  assert.equal(verifyFiniteQsmAccessDag(r, forged).status, 'proof-mismatch');
  assert.equal(compileFiniteQsmAccessDag({ ...r, maximumWork: 1 }).certificate, null);
  assert.throws(
    () =>
      compileFiniteQsmAccessDag({
        ...r,
        operations: [{ id: 'x', gate: 'cx', operands: ['a'], durationTicks: 1 }],
      }),
    /arity/,
  );
});
test('independent pairwise conflict timing matches compressed frontier across 64 seeded original programs', () => {
  let seed = 20261231;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  const gates: ReadonlyArray<{ gate: QsmGateKind; arity: number }> = [
      { gate: 'h', arity: 1 },
      { gate: 'rz', arity: 1 },
      { gate: 'cx', arity: 2 },
      { gate: 'cz', arity: 2 },
      { gate: 'swap', arity: 2 },
      { gate: 'opaque', arity: 2 },
      { gate: 'measure', arity: 1 },
    ],
    objectIds = ['a', 'b', 'c', 'd', 'e'];
  for (let t = 0; t < 64; t++) {
    const operations = Array.from({ length: 10 + rand(15) }, (_, i) => {
      const g = gates[rand(gates.length)]!,
        a = rand(objectIds.length),
        b = (a + 1 + rand(objectIds.length - 1)) % objectIds.length;
      return {
        id: 'op' + i,
        gate: g.gate,
        operands: g.arity === 1 ? [objectIds[a]!] : [objectIds[a]!, objectIds[b]!],
        durationTicks: 1 + rand(7),
        ...(g.gate === 'measure' ? { resultSlot: 's' + rand(3) } : {}),
        ...(i > 0 && rand(3) === 0 ? { dependsOn: ['op' + rand(i)] } : {}),
      };
    });
    const r = { objectIds, operations, maximumWork: 100000 },
      p = compileFiniteQsmAccessDag(r);
    assert.equal(verifyFiniteQsmAccessDag(r, p).status, 'verified-declared-QSM-access-DAG');
  }
});
