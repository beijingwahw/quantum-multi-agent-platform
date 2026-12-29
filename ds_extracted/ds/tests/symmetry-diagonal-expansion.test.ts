import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandSymmetryCorrectedDiagonals } from '../src/research/symmetry-diagonal-expansion.js';
test('48 seeded corrected phase polynomials cancel full support and exactly replay both parity corrections', () => {
  let seed = 47;
  const rand = (m: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % m;
  for (let t = 0; t < 48; t++) {
    const n = 2 + rand(6),
      d = 1 + rand(31),
      terms = Array.from({ length: 10 }, () => ({
        support: Array.from({ length: n }, (_, i) => i).filter(() => rand(2) === 1),
        phaseNumerator: rand(61) - 30,
      }));
    const target = {
      kind: 'diagonal-phase-polynomial' as const,
      qubits: n,
      phaseDenominator: d,
      terms,
    };
    const result = expandSymmetryCorrectedDiagonals(target, n - 1, 1 << n);
    assert.equal(result.status, 'certified');
    const replay = (candidate: NonNullable<typeof result.plus>, correction: string) => {
      const D = 1n << BigInt(n),
        M = 2n * BigInt(candidate.phaseDenominator),
        mod = (v: bigint) => ((v % M) + M) % M;
      assert.ok(candidate.terms.every((t) => t.support.length < n));
      let chi = 0n;
      for (let w = 0; w < Number(D); w++) {
        const parity = [...w.toString(2)].filter((c) => c === '1').length % 2 === 0 ? 1n : -1n;
        const original = terms.reduce(
          (s, t) =>
            t.support.every((q) => (w & (1 << q)) !== 0) ? s + BigInt(t.phaseNumerator) * D : s,
          0n,
        );
        const observed = candidate.terms.reduce(
          (s, t) =>
            t.support.every((q) => (w & (1 << q)) !== 0) ? s + BigInt(t.phaseNumerator) : s,
          0n,
        );
        assert.equal(mod(observed - original), mod(parity * BigInt(correction)));
        chi += parity * observed;
      }
      assert.equal(mod(chi), 0n);
    };
    replay(result.plus, result.floor.chordMixture!.firstEvenPhaseNumerator);
    replay(result.minus, result.floor.chordMixture!.secondEvenPhaseNumerator);
  }
});
test('large targets retain theorem metadata but no expanded circuit; smaller locality is not promoted', () => {
  const target = {
    kind: 'diagonal-phase-polynomial' as const,
    qubits: 16,
    phaseDenominator: 7,
    terms: [{ support: Array.from({ length: 16 }, (_, i) => i), phaseNumerator: 1 }],
  };
  const r = expandSymmetryCorrectedDiagonals(target, 15, 4096);
  assert.equal(r.status, 'budget-exceeded');
  assert.equal(r.plus, null);
  assert.equal(
    expandSymmetryCorrectedDiagonals(target, 2, 4096).status,
    'not-certified-for-smaller-locality',
  );
});
