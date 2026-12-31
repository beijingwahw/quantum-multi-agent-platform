import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateQaoaTangentQfim,
  type QaoaIsingGeometryRequest,
} from '../src/research/qaoa-tangent-qfim.js';
test('shared QAOA derivative matches analytic single-qubit energy and QFIM', () => {
  const g = 0.37,
    b = 0.21;
  const r = evaluateQaoaTangentQfim({
    fields: [1],
    couplings: [],
    angles: [g, b],
    maxWork: 100000,
  });
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 2e-14);
  close(r.energy, Math.sin(2 * g) * Math.sin(2 * b));
  close(r.gradient[0]!, 2 * Math.cos(2 * g) * Math.sin(2 * b));
  close(r.gradient[1]!, 2 * Math.sin(2 * g) * Math.cos(2 * b));
  close(r.metric[0]![0]!, 4);
  close(r.metric[1]![1]!, 4 * Math.sin(2 * g) ** 2);
  close(r.normalizedMetric![0]![0]! + r.normalizedMetric![1]![1]!, 2);
});
test('independent central finite differences verify shared multi-valued cost and shared mixer derivatives', () => {
  let rng = 8881;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const n = 2 + draw(3),
      m = 2 + 2 * draw(3);
    const req: QaoaIsingGeometryRequest = {
      fields: Array.from({ length: n }, () => draw(9) / 4 - 1),
      couplings: Array.from({ length: n - 1 }, (_, i) => ({
        left: i,
        right: i + 1,
        coefficient: draw(9) / 4 - 1,
      })),
      angles: Array.from({ length: m }, () => draw(11) / 10 - 0.5),
      maxWork: 1000000,
    };
    const r = evaluateQaoaTangentQfim(req);
    for (let i = 0; i < m; i++) {
      const shift = 1e-6;
      const plus = evaluateQaoaTangentQfim({
        ...req,
        angles: req.angles.map((a, j) => a + (i === j ? shift : 0)),
      });
      const minus = evaluateQaoaTangentQfim({
        ...req,
        angles: req.angles.map((a, j) => a - (i === j ? shift : 0)),
      });
      assert.ok(Math.abs((plus.energy - minus.energy) / (2 * shift) - r.gradient[i]!) < 2e-7);
      for (let j = 0; j < m; j++) assert.equal(r.metric[i]![j], r.metric[j]![i]);
    }
    for (let q = 0; q < 8; q++) {
      const v = Array.from({ length: m }, () => draw(9) - 4);
      const gram = r.metric.reduce(
        (sum, row, i) => sum + row.reduce((s, x, j) => s + x * v[i]! * v[j]!, 0),
        0,
      );
      assert.ok(gram >= -1e-9);
    }
    if (r.normalizedMetric)
      assert.ok(Math.abs(r.normalizedMetric.reduce((s, row, i) => s + row[i]!, 0) - m) < 1e-10);
  }
  assert.throws(
    () => evaluateQaoaTangentQfim({ fields: [1], couplings: [], angles: [0, 0], maxWork: 1 }),
    /budget/,
  );
});
