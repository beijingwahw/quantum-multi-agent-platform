import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHypergraphKernel,
  fitHypergraphBandwidthReference,
  type HypergraphKernelRequest,
} from '../src/research/hypergraph-kernel-span.js';
const base = {
  contextId: 'kernel',
  qubits: 3,
  edges: [
    { support: [0, 1], coefficient: 1 },
    { support: [1, 2], coefficient: 1 },
    { support: [0, 2], coefficient: 1 },
  ],
  left: [0.1, 0.4, 0.8],
  right: [0.3, 0.9, 0.2],
  bandwidth: 0.2,
  repetitions: 1,
  maxRank: 10,
  maxWork: 1000000,
};
function dense(r: HypergraphKernelRequest) {
  const n = r.qubits,
    D = 1 << n;
  const state = (x: readonly number[]) => {
    const a = new Float64Array(D),
      b = new Float64Array(D);
    a[0] = 1;
    for (let rep = 0; rep < r.repetitions; rep++) {
      const c = new Float64Array(D),
        d = new Float64Array(D);
      for (let j = 0; j < D; j++)
        for (let k = 0; k < D; k++) {
          let mask = j & k,
            sign = 1;
          while (mask) {
            mask &= mask - 1;
            sign = -sign;
          }
          c[j]! += (sign * a[k]!) / Math.sqrt(D);
          d[j]! += (sign * b[k]!) / Math.sqrt(D);
        }
      for (let w = 0; w < D; w++) {
        let phi = 0;
        for (const e of r.edges) {
          const sign = e.support.reduce((p, q) => p * (w & (1 << q) ? -1 : 1), 1);
          const theta =
            e.support.length === 1
              ? r.bandwidth * x[e.support[0]!]!
              : e.support.reduce((p, q) => p * (Math.PI - r.bandwidth * x[q]!), e.coefficient);
          phi += sign * theta;
        }
        a[w] = c[w]! * Math.cos(phi) - d[w]! * Math.sin(phi);
        b[w] = c[w]! * Math.sin(phi) + d[w]! * Math.cos(phi);
      }
    }
    return { a, b };
  };
  const a = state(r.left),
    b = state(r.right);
  let real = 0,
    imag = 0;
  for (let w = 0; w < D; w++) {
    real += a.a[w]! * b.a[w]! + a.b[w]! * b.b[w]!;
    imag += a.b[w]! * b.a[w]! - a.a[w]! * b.b[w]!;
  }
  return real * real + imag * imag;
}
test('compressed odd/even coset bases match full dense Hadamard evolution for dependent hyperedges', () => {
  const families = [
    base.edges,
    [{ support: [0, 1], coefficient: 1 }],
    [
      { support: [0], coefficient: 1 },
      { support: [0, 1, 2], coefficient: -0.4 },
    ],
    [],
  ];
  for (const edges of families)
    for (let repetitions = 1; repetitions <= 6; repetitions++) {
      const r = { ...base, edges, repetitions },
        a = evaluateHypergraphKernel(r);
      assert.equal(a.status, 'evaluated');
      assert.ok(Math.abs(a.fidelity - dense(r)) < 1e-12);
    }
  assert.equal(evaluateHypergraphKernel(base).rank, 2);
});
test('rank rather than physical qubits controls exact compressed evaluation; the floor is a mean not a pair constraint', () => {
  const r = {
    ...base,
    qubits: 128,
    edges: [{ support: [0], coefficient: 1 }],
    left: Array(128).fill(0),
    right: Array(128).fill(1),
    bandwidth: Math.PI / 2,
  };
  const a = evaluateHypergraphKernel(r);
  assert.equal(a.compressedDimension, '2');
  assert.ok(a.fidelity! < 1e-20);
  assert.deepEqual(a.meanIidKernelFloor, { numerator: '1', denominator: '2' });
  assert.equal(evaluateHypergraphKernel({ ...base, maxRank: 1 }).fidelity, null);
  assert.equal(evaluateHypergraphKernel({ ...base, maxWork: 1 }).status, 'work-budget-exceeded');
});
test('leading r=1 signless incidence metric predicts small-bandwidth fidelity loss, not all-bandwidth agreement', () => {
  const r = {
    ...base,
    edges: [...base.edges, { support: [0, 1, 2], coefficient: 1 }],
    bandwidth: 1e-4,
  };
  const a = evaluateHypergraphKernel(r);
  assert.ok(Math.abs((1 - a.fidelity!) / (1 - a.r1StationarySurrogate!) - 1) < 1e-3);
  assert.ok(Math.abs(a.r1LeadingMetricTrace - (6 * Math.PI ** 2 + 3 * Math.PI ** 4)) < 1e-12);
  assert.equal(evaluateHypergraphKernel({ ...r, repetitions: 2 }).r1StationarySurrogate, null);
});
test('differentiated compressed state recovers the r=1 metric and the r=2 leading covariance without full statevectors', () => {
  const r = {
    ...base,
    edges: [...base.edges, { support: [0, 1, 2], coefficient: -0.7 }],
    bandwidth: 1e-5,
    includeLeadingMetric: true,
  };
  const one = evaluateHypergraphKernel(r);
  assert.ok(Math.abs(one.leadingMetricQuadratic! - one.r1LeadingMetricQuadratic) < 1e-10);
  for (let repetitions = 2; repetitions <= 5; repetitions++) {
    const a = evaluateHypergraphKernel({ ...r, repetitions });
    assert.equal(a.status, 'evaluated');
    assert.ok(Math.abs((1 - a.fidelity) / (1 - a.leadingMetricSurrogate!) - 1) < 2e-4);
  }
});
test('label-free bandwidth fit uses the full empirical covariance along hyperedges, not only marginal variances', () => {
  const req = {
    contextId: 'frozen-training',
    qubits: 2,
    edges: [{ support: [0, 1], coefficient: 1 }],
    targetMeanLoss: 0.02,
    maxWork: 100,
  };
  const aligned = [
      { id: '1', values: [0, 0] },
      { id: '2', values: [1, 1] },
    ],
    opposed = [
      { id: '1', values: [0, 1] },
      { id: '2', values: [1, 0] },
    ];
  const a = fitHypergraphBandwidthReference({ ...req, training: aligned });
  assert.ok(Math.abs(a.traceMetricCovariance! - Math.PI ** 2) < 1e-12);
  assert.ok(Math.abs(a.bandwidth! - 0.1 / Math.PI) < 1e-12);
  const b = fitHypergraphBandwidthReference({ ...req, training: opposed });
  assert.equal(b.status, 'flat-leading-metric');
  assert.equal(b.bandwidth, null);
  assert.equal(
    a.fitDigest,
    fitHypergraphBandwidthReference({ ...req, training: aligned.slice().reverse() }).fitDigest,
  );
  assert.notEqual(a.fitDigest, b.fitDigest);
  assert.equal(
    fitHypergraphBandwidthReference({ ...req, training: aligned, maxWork: 1 }).status,
    'work-budget-exceeded',
  );
});
