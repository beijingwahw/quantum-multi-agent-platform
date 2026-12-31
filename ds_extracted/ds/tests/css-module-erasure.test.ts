import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCssModuleErasures,
  type CssModuleErasureRequest,
} from '../src/research/css-module-erasure.js';
const data = Array.from({ length: 8 }, (_, i) => String(i));
const base: CssModuleErasureRequest = {
  dataQubits: data,
  xChecks: ['11110000', '11111111'],
  zChecks: ['00001111', '11111111'],
  modules: Array.from({ length: 4 }, (_, i) => ({
    id: 'm' + i,
    qubits: [String(i), String(i + 4)],
  })),
  erasures: [{ id: 'single', moduleIds: ['m0'] }],
  maxSearchModules: 2,
  maxSubsets: 100,
  maxSearchRankWork: 100000,
};
test('canonical span decomposition survives raw generators crossing independent blocks; module grouping changes erasure protection', () => {
  const r = evaluateCssModuleErasures(base);
  assert.equal(r.k, 4);
  assert.deepEqual(
    r.components.map((c) => c.logicalQubits),
    [2, 2],
  );
  assert.equal(r.erasures[0]!.correctable, true);
  assert.equal(r.moduleSearch.verifiedTolerance, 1);
  assert.equal(r.moduleSearch.exactModuleDistance, 2);
  const contiguous = {
    ...base,
    modules: Array.from({ length: 4 }, (_, i) => ({
      id: 'm' + i,
      qubits: [String(2 * i), String(2 * i + 1)],
    })),
  };
  const q = evaluateCssModuleErasures(contiguous);
  assert.equal(q.codeDigest, r.codeDigest);
  assert.notEqual(q.layoutDigest, r.layoutDigest);
  assert.equal(q.erasures[0]!.correctable, false);
  assert.equal(q.moduleSearch.exactModuleDistance, 1);
  assert.equal(q.erasures[0]!.logicalX, 1);
  assert.equal(q.erasures[0]!.logicalZ, 1);
  assert.equal(q.erasures[0]!.supportedAnticommutingPairs, 0);
  assert.equal(q.erasures[0]!.supportedCommutingCenterDimension, 2);
});
test('full component supports two anticommuting logical pairs; budget does not overclaim', () => {
  const r = evaluateCssModuleErasures({
    ...base,
    erasures: [{ id: 'all', moduleIds: ['m0', 'm1', 'm2', 'm3'] }],
    maxSubsets: 1,
  });
  assert.equal(r.erasures[0]!.supportedAnticommutingPairs, 4);
  assert.equal(r.erasures[0]!.supportedCommutingCenterDimension, 0);
  assert.equal(r.moduleSearch.budgetExhausted, true);
  assert.equal(r.moduleSearch.verifiedTolerance, 0);
  assert.equal(r.moduleSearch.exactModuleDistance, null);
});
test('unequal module Singleton bound and k=0 stabilizer-state recovery', () => {
  const r = evaluateCssModuleErasures({
    ...base,
    modules: [
      { id: 'big', qubits: data.slice(0, 5) },
      { id: 'one', qubits: ['5'] },
      { id: 'two', qubits: ['6', '7'] },
    ],
    erasures: [],
    maxSearchModules: 0,
  });
  assert.equal(r.moduleSearch.singletonToleranceUpper, 0);
  assert.equal(r.moduleSearch.exactModuleDistance, 1);
  const s = evaluateCssModuleErasures({
    dataQubits: ['a', 'b'],
    xChecks: ['11'],
    zChecks: ['11'],
    modules: [
      { id: 'a', qubits: ['a'] },
      { id: 'b', qubits: ['b'] },
    ],
    erasures: [{ id: 'all', moduleIds: ['a', 'b'] }],
    maxSearchModules: 2,
    maxSubsets: 10,
    maxSearchRankWork: 100000,
  });
  assert.equal(s.k, 0);
  assert.equal(s.erasures[0]!.correctable, true);
  assert.equal(s.moduleSearch.verifiedTolerance, 2);
});

test('rank-work budget is distinct from subset budget and does not count a partial proof', () => {
  const r = evaluateCssModuleErasures({ ...base, maxSearchRankWork: 1 });
  assert.equal(r.moduleSearch.budgetReason, 'rank-work');
  assert.equal(r.moduleSearch.searched, 0);
  assert.equal(r.moduleSearch.verifiedTolerance, 0);
});
test('30 random small CSS codes match exhaustive stabilizer/normalizer support and finest partition oracle', () => {
  let state = 261240289;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const n = 6,
    all = (1 << n) - 1,
    ids = Array.from({ length: n }, (_, i) => String(i));
  const parity = (v: number) => {
    let p = 0;
    while (v) {
      v &= v - 1;
      p ^= 1;
    }
    return p;
  };
  const span = (rows: number[]) => {
    const s = new Set([0]);
    for (const row of rows) for (const v of [...s]) s.add(v ^ row);
    return [...s];
  };
  const str = (v: number) => ids.map((_, i) => (v & (1 << i) ? '1' : '0')).join('');
  for (let t = 0; t < 30; t++) {
    const x = [next() & all, next() & all],
      nx = Array.from({ length: all + 1 }, (_, i) => i).filter((v) =>
        x.every((q) => parity(q & v) === 0),
      );
    const z = [nx[next() % nx.length]!, nx[next() % nx.length]!],
      sx = span(x),
      sz = span(z);
    const mask = next() & all;
    const r = evaluateCssModuleErasures({
      dataQubits: ids,
      xChecks: x.map(str),
      zChecks: z.map(str),
      modules: ids.map((id) => ({ id, qubits: [id] })),
      erasures: [{ id: 'cut', moduleIds: ids.filter((_, i) => mask & (1 << i)) }],
      maxSearchModules: 0,
      maxSubsets: 1,
      maxSearchRankWork: 10000,
    });
    const supported = (s: number[]) => s.filter((v) => (v & ~mask) === 0).length;
    const nz = Array.from({ length: all + 1 }, (_, i) => i).filter((v) =>
      z.every((q) => parity(q & v) === 0),
    );
    assert.equal(r.erasures[0]!.logicalX, Math.log2(supported(nz) / supported(sx)));
    assert.equal(r.erasures[0]!.logicalZ, Math.log2(supported(nx) / supported(sz)));
    const same = Array.from({ length: n }, () => new Array<boolean>(n).fill(true));
    for (let cut = 1; cut < all; cut++) {
      const decomposes = (s: number[]) =>
        s.filter((v) => (v & ~cut) === 0).length * s.filter((v) => (v & cut) === 0).length ===
        s.length;
      if (decomposes(sx) && decomposes(sz))
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            if (Boolean(cut & (1 << i)) !== Boolean(cut & (1 << j))) same[i]![j] = false;
    }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        assert.equal(
          r.components.some((c) => c.qubits.includes(ids[i]!) && c.qubits.includes(ids[j]!)),
          same[i]![j],
        );
  }
});
