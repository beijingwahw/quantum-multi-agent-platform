import test from 'node:test';
import assert from 'node:assert/strict';
import { auditExtrinsicSectorFolding as audit } from '../src/research/extrinsic-sector-folding-audit.js';
const fixture = {
  denominator: 4,
  witnessBits: 1,
  primaryBits: 0,
  logicalBits: 1,
  observedWitness: 1,
  observedPrimary: 0,
  maxWork: 1000,
  events: [
    { id: 'a', probabilityNumerator: 3, witnessMask: 1, primaryMask: 0, logicalMask: 1 },
    { id: 'b', probabilityNumerator: 1, witnessMask: 1, primaryMask: 0, logicalMask: 1 },
  ],
};
function eq(x: { numerator: string; denominator: string }, n: number, d: number) {
  assert.equal(BigInt(x.numerator) * BigInt(d), BigInt(n) * BigInt(x.denominator));
}
test('conditioning on a witness parity makes independent bridge folding lose exact column parity', () => {
  const result = audit(fixture);
  assert.equal(result.status, 'evaluated');
  const r = result.report;
  eq(r.extrinsicEventMarginals[0]!.probability, 9, 10);
  eq(r.extrinsicEventMarginals[1]!.probability, 1, 10);
  eq(r.columns[0]!.exactColumnParity, 1, 1);
  eq(r.columns[0]!.independentFoldedParity, 82, 100);
  eq(r.exactMapRisk, 0, 1);
  assert.equal(audit({ ...fixture, maxWork: 1 }).status, 'budget-exhausted');
  assert.equal(
    audit({ ...fixture, events: fixture.events.map((e) => ({ ...e, probabilityNumerator: 0 })) })
      .status,
    'impossible-witness',
  );
});
test('64 independent exact fault censuses verify both the extrinsic marginals and joint logical posterior', () => {
  let seed = 1299;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const events = Array.from({ length: 5 }, (_, j) => ({
      id: String(j),
      probabilityNumerator: 1 + rand(3),
      witnessMask: rand(4),
      primaryMask: rand(4),
      logicalMask: rand(4),
    }));
    const observedWitness = rand(4),
      observedPrimary = rand(4);
    const r = audit({
      ...fixture,
      witnessBits: 2,
      primaryBits: 2,
      logicalBits: 2,
      observedWitness,
      observedPrimary,
      events,
      maxWork: 10000,
    });
    let wm = 0,
      pm = 0;
    const marg = Array<number>(5).fill(0),
      logical = Array<number>(4).fill(0);
    for (let m = 0; m < 32; m++) {
      let w = 0,
        p = 0,
        l = 0,
        weight = 1;
      for (const [i, e] of events.entries()) {
        if (m & (1 << i)) {
          w ^= e.witnessMask;
          p ^= e.primaryMask;
          l ^= e.logicalMask;
          weight *= e.probabilityNumerator;
        } else weight *= 4 - e.probabilityNumerator;
      }
      if (w !== observedWitness) continue;
      wm += weight;
      for (let j = 0; j < 5; j++) if (m & (1 << j)) marg[j] = marg[j]! + weight;
      if (p === observedPrimary) {
        pm += weight;
        logical[l] = logical[l]! + weight;
      }
    }
    if (wm === 0) {
      assert.equal(r.status, 'impossible-witness');
      continue;
    }
    if (pm === 0) {
      assert.equal(r.status, 'impossible-primary');
      continue;
    }
    assert.equal(r.status, 'evaluated');
    for (const [i, m] of r.report.extrinsicEventMarginals.entries())
      eq(m.probability, marg[i]!, wm);
    for (const [i, m] of r.report.exactPosterior.entries()) eq(m.probability, logical[i]!, pm);
    if (r.report.excessTrueRisk !== null)
      assert.ok(BigInt(r.report.excessTrueRisk.numerator) >= 0n);
  }
});
