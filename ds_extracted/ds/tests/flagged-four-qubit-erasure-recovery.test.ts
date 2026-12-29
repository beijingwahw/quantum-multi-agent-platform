import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFlaggedFourQubitRecovery } from '../src/research/flagged-four-qubit-erasure-recovery.js';
test('four single erasures and declared unflagged patterns are each recoverable', () => {
  const cases = [
    { id: 'unflagged', erasedSites: [] },
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'q' + i, erasedSites: [i] })),
  ];
  const r = certifyFlaggedFourQubitRecovery({ contextId: 'code', cases });
  assert.equal(r.allCorrectable, true);
  for (const c of r.cases) {
    assert.equal(c.errorCount, 4);
    assert.equal(c.decisions.length, 4);
    assert.equal(
      c.decisions.every((d) => d.correction !== null),
      true,
    );
  }
});
test('every pair of erased sites has a logical ambiguity; lost flag may confuse logical Z', () => {
  const cases = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 - i - 1 }, (_, j) => ({
      id: i + ':' + (i + j + 1),
      erasedSites: [i, i + j + 1],
    })),
  ).flat();
  const result = certifyFlaggedFourQubitRecovery({ contextId: 'two', cases });
  assert.equal(result.allCorrectable, false);
  for (const c of result.cases)
    assert.ok(
      c.decisions.some((d) => d.ambiguityWitness?.logical.x || d.ambiguityWitness?.logical.z),
    );
  const missed = certifyFlaggedFourQubitRecovery({
    contextId: 'missed',
    cases: [{ id: 'unflagged', erasedSites: [], unflaggedCandidates: ['ZIII', 'IZII'] }],
  });
  assert.equal(missed.cases[0]!.correctable, false);
  assert.equal(missed.cases[0]!.decisions[0]!.ambiguityWitness?.logical.z, true);
  assert.throws(
    () =>
      certifyFlaggedFourQubitRecovery({
        contextId: 'bad',
        cases: [{ id: 'x', erasedSites: [0], unflaggedCandidates: ['IIII'] }],
      }),
    /combine/,
  );
});
test('independent full encoded basis vectors verify each corrected Pauli up to global phase', () => {
  const cases = [
    { id: 'unflagged', erasedSites: [] },
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'q' + i, erasedSites: [i] })),
  ];
  const r = certifyFlaggedFourQubitRecovery({ contextId: 'independent', cases });
  // Exact Gaussian integer vector, unnormalized amplitudes 1 for the four basis terms.
  type Amp = readonly [number, number];
  const encoded = (bit: number): Amp[] =>
    Array.from({ length: 16 }, (_, i) => [
      [0, 3, 12, 15].some((v) => (v ^ (bit ? 10 : 0)) === i) ? 1 : 0,
      0,
    ]);
  const apply = (v: readonly Amp[], p: string) => {
    const out: Amp[] = Array.from({ length: 16 }, () => [0, 0]);
    for (let i = 0; i < 16; i++) {
      let j = i,
        [re, im] = v[i]!;
      for (let q = 0; q < 4; q++) {
        const op = p[q]!,
          mask = 1 << (3 - q),
          one = (i & mask) !== 0;
        if (op === 'X' || op === 'Y') j ^= mask;
        if (op === 'Z' && one) {
          re = -re;
          im = -im;
        }
        if (op === 'Y') [re, im] = one ? [im, -re] : [-im, re];
      }
      out[j] = [re, im];
    }
    return out;
  };
  for (const c of r.cases)
    for (const d of c.decisions)
      for (const e of d.candidates) {
        const recovered = [0, 1].map((bit) => apply(apply(encoded(bit), e), d.correction!));
        const phase = recovered[0]![0]!;
        for (const bit of [0, 1])
          assert.deepEqual(
            recovered[bit],
            encoded(bit).map(([re]) => [re * phase[0], re * phase[1]]),
          );
      }
});
