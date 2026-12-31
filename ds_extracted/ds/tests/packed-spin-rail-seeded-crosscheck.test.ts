import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizePackedSpinRailPlacement,
  type PackedSpinRailPlacementRequest,
} from '../src/research/packed-spin-rail-placement.js';
import { verifyPackedSpinRailPlacement } from '../src/research/packed-spin-rail-placement-replay.js';
import { optimizePackedSpinRailReadout } from '../src/research/packed-spin-rail-readout.js';
import { verifyPackedSpinRailReadout } from '../src/research/packed-spin-rail-readout-replay.js';
import {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from '../src/research/abstract-css-syndrome-order-equivalence.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from '../src/research/abstract-css-syndrome-order-equivalence-replay.js';
function rand(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
}
function shuffle<T>(input: readonly T[], next: (n: number) => number) {
  const v = [...input];
  for (let i = v.length - 1; i > 0; i--) {
    const j = next(i + 1);
    [v[i], v[j]] = [v[j]!, v[i]!];
  }
  return v;
}
test('24 reproducible finite packed spin rail graphs and sensor caps match independent permutation/subset proofs', () => {
  const next = rand(0x125e818);
  for (let trial = 0; trial < 24; trial++) {
    const data = Array.from({ length: 2 + next(3) }, (_, i) => 'd' + i),
      checks = Array.from({ length: 1 + next(3) }, (_, i) => 'c' + i);
    const pairs = new Set<string>();
    for (const d of data) pairs.add(d + ':' + checks[next(checks.length)]!);
    for (const c of checks) pairs.add(data[next(data.length)]! + ':' + c);
    for (const d of data) for (const c of checks) if (next(3) === 0) pairs.add(d + ':' + c);
    const interactions = [...pairs].map((id) => {
      const [dataId, checkId] = id.split(':');
      return { id, dataId: dataId!, checkId: checkId! };
    });
    const r: PackedSpinRailPlacementRequest = {
      dataIds: data,
      conveyorRails: [{ id: 'rail', checkIds: checks }],
      interactions,
      maximumWidth: 16,
      maximumPackedDotCount: 32,
      maximumPlacements: 1000,
      maximumWork: 1000000,
    };
    const p = optimizePackedSpinRailPlacement(r);
    assert.ok(p.certificate, 'placement ' + trial);
    assert.equal(
      verifyPackedSpinRailPlacement(r, p, 1000000).status,
      'verified-optimal-declared-packed-spin-rail-placement',
    );
    const extent = p.certificate.placement.railSpans[0]!,
      offs = Array.from(
        { length: extent.maximumOffset - extent.minimumOffset + 1 },
        (_, i) => i + extent.minimumOffset,
      );
    const readout = {
      placement: r,
      conveyorRailId: 'rail',
      initialOffset: 0,
      eligibleReadoutOffsets: offs,
      sensorWindowPitch: 2,
      availableSensorWindows: [-4, -3, -2, -1, 0, 1, 2, 3, 4],
      capacityPerWindowPerStop: 1,
      maximumStops: 3,
      maximumSequences: 1000,
      maximumMatchingWork: 1000000,
      maximumIndependentPlacementWork: 1000000,
    };
    const q = optimizePackedSpinRailReadout(readout);
    assert.ok(q.certificate, 'readout ' + trial);
    assert.equal(
      verifyPackedSpinRailReadout(readout, q, 1000000).status,
      'verified-optimal-declared-packed-spin-readout',
    );
  }
});
test('seeded CSS commuting check crossing order permutations match direct CNOT columns and independent crossing block derivations', () => {
  const next = rand(0x731ba7);
  for (let trial = 0; trial < 48; trial++) {
    const dataIds = ['a', 'b', 'c', 'd'],
      checks = [
        { id: 'x0', basis: 'X' as const, dataIds: ['a', 'b'] },
        { id: 'x1', basis: 'X' as const, dataIds: ['c', 'd'] },
        { id: 'z0', basis: 'Z' as const, dataIds: ['a', 'b', 'c', 'd'] },
      ];
    const gates = checks.flatMap((x) =>
      x.dataIds.map((d) => ({ id: x.id + d, checkId: x.id, dataId: d })),
    );
    const r: AbstractCssSyndromeOrderEquivalenceRequest = {
      dataIds,
      checks,
      gateOrder: shuffle(gates, next),
      maximumWork: 100000,
    };
    const p = certifyAbstractCssSyndromeOrderEquivalence(r);
    assert.equal(p.certificate?.cssChecksCommute, true);
    assert.equal(
      verifyAbstractCssSyndromeOrderEquivalence(r, p, 100000).status,
      'verified-abstract-CSS-syndrome-order-equivalence',
      'order ' + trial,
    );
  }
});
