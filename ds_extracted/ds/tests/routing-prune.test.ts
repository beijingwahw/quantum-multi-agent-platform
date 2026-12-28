import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planRoutingAwarePruning } from '../src/research/routing-prune.js';
import type { RoutingPruneCandidate } from '../src/research/routing-prune.js';
import type { QuantumProvenanceRecord } from '../src/research/quantum-provenance.js';

const provenance: QuantumProvenanceRecord = {
  programDigest: 'synthetic-program-a',
  compilerName: 'fixture',
  compilerVersion: '1',
  targetId: 'synthetic-line',
  gateBasis: 'RZZ,CX',
  generatedAt: '2026-12-28T00:00:00Z',
  evidenceOrigin: 'synthetic',
  executionId: 'synthetic-artifact-a',
};

function rotation(id: string, angle: number, routeCount: number, p = 0.01): RoutingPruneCandidate {
  return {
    gateId: id,
    kind: 'pauli-rotation',
    angleRadians: angle,
    routeOperationIds: Array.from({ length: routeCount }, (_, i) => `${id}-route-${i}`),
    perRouteOperationFaultProbability: p,
    provenance,
  };
}

describe('Budgeted routing-aware pruning proposal', () => {
  it('ranks declared route savings but requires a separate cumulative omission budget', () => {
    const gates = [rotation('short', 0.1, 3), rotation('long', 0.1, 12)];
    const r = planRoutingAwarePruning(provenance, gates, 0.075);
    assert.deepEqual(r.selectedGateIds, ['long']);
    assert.equal(r.declaredRouteOperationsSaved, 12);
    assert.ok(r.omissionTvUpperBound >= 0.05 && r.omissionTvUpperBound <= 0.075);
    assert.equal(r.entries.find((e) => e.gateId === 'short')!.reason, 'omission-budget');
    assert.deepEqual(planRoutingAwarePruning(provenance, [...gates].reverse(), 0.075), r);
  });

  it('does not turn a route error estimate into a license to omit an essential rotation', () => {
    const r = planRoutingAwarePruning(
      provenance,
      [
        rotation('largeangle', Math.PI, 100, 1),
        rotation('cleanroute', 0.01, 100, 0),
        rotation('nearidentity', 0, 3),
      ],
      1,
    );
    assert.deepEqual(r.selectedGateIds, ['nearidentity']);
    assert.equal(r.omissionTvUpperBound, 0);
    assert.equal(r.entries.find((e) => e.gateId === 'largeangle')!.reason, 'heuristic-no-benefit');
  });

  it('bounds the pure-state trace-distance anchor and composes without rounding down', () => {
    const gates = [0, Number.MIN_VALUE, 0.001, 0.2, 1, Math.PI].map((angle, i) =>
      rotation(`g${i}`, angle, 20, 0.5),
    );
    const r = planRoutingAwarePruning(provenance, gates, 1);
    for (const gate of gates) {
      const entry = r.entries.find((x) => x.gateId === gate.gateId)!;
      assert.ok(entry.omissionTvUpperBound >= Math.sin(gate.angleRadians / 2));
      assert.ok(entry.omissionTvUpperBound <= 1);
    }
    assert.ok(r.entries.find((e) => e.gateId === 'g1')!.omissionTvUpperBound > 0);
    const two = planRoutingAwarePruning(
      provenance,
      [rotation('a', 0.1, 10), rotation('b', 0.1, 9)],
      0.2,
    );
    assert.ok(two.omissionTvUpperBound >= 0.1);
  });

  it('rejects ambiguous controlled-rotation phase and double-counted routing operations', () => {
    assert.throws(
      () =>
        planRoutingAwarePruning(
          provenance,
          [{ ...rotation('a', 2 * Math.PI, 5), kind: 'controlled-pauli-rotation' }],
          1,
        ),
      /angle/,
    );
    const a = rotation('a', 0.1, 2);
    assert.throws(
      () =>
        planRoutingAwarePruning(
          provenance,
          [a, { ...rotation('b', 0.1, 1), routeOperationIds: [a.routeOperationIds[0]!] }],
          1,
        ),
      /overlapping/,
    );
    assert.throws(() => planRoutingAwarePruning(provenance, [a, a], 1), /duplicate/);
  });

  it('requires same provenanced compiler artifact and rejects invalid probabilities', () => {
    const a = rotation('a', 0.1, 4);
    assert.throws(
      () =>
        planRoutingAwarePruning(
          provenance,
          [{ ...a, provenance: { ...provenance, executionId: 'other' } }],
          1,
        ),
      /provenance/,
    );
    assert.throws(
      () =>
        planRoutingAwarePruning(
          provenance,
          [{ ...a, provenance: { ...provenance, compilerVersion: '2' } }],
          1,
        ),
      /provenance/,
    );
    assert.throws(
      () => planRoutingAwarePruning(provenance, [rotation('a', 0.1, 4, -1)], 1),
      /probability/,
    );
    assert.throws(
      () =>
        planRoutingAwarePruning(
          provenance,
          [{ ...a, provenance: { ...provenance, generatedAt: '2026-12-28T00:00:01Z' } }],
          1,
        ),
      /provenance/,
    );
    assert.throws(() => planRoutingAwarePruning(provenance, [a], 1.1), /probability/);
  });
});
