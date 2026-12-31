import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePairedFermionNegativity } from '../src/research/paired-fermion-negativity.js';
const a = (mask: number, real = 1, imaginary = 0) => ({ mask, real, imaginary });
const c = (
  id: string,
  amplitudes: Array<ReturnType<typeof a>>,
  probabilityNumerator = 1,
  probabilityDenominator = 1,
) => ({ id, amplitudes, probabilityNumerator, probabilityDenominator });
const base = {
  contextId: 'paired',
  pairModes: 2,
  occupiedPairs: 1,
  components: [c('coherent', [a(1), a(2)])],
  maxIntegerBits: 64,
};
const interval = (r: ReturnType<typeof evaluatePairedFermionNegativity>) => r.negativityInterval;
function contains(r: ReturnType<typeof evaluatePairedFermionNegativity>, p: bigint, q: bigint) {
  const a = interval(r);
  assert.ok(
    BigInt(a.lowerNumerator) * q <= p * BigInt(a.denominator) &&
      BigInt(a.upperNumerator) * q >= p * BigInt(a.denominator),
  );
}
test('same particle occupation marginals distinguish coherent pairing from incoherent Slater mixture', () => {
  const coherent = evaluatePairedFermionNegativity(base),
    incoherent = evaluatePairedFermionNegativity({
      ...base,
      components: [c('a', [a(1)], 1, 2), c('b', [a(2)], 1, 2)],
    });
  contains(coherent, 3n, 2n);
  contains(incoherent, 1n, 2n);
  assert.deepEqual(coherent.occupationNumerators, incoherent.occupationNumerators);
  assert.equal(coherent.slaterMixturesExcluded, true);
  assert.equal(incoherent.slaterMixturesExcluded, false);
  assert.ok(coherent.pureFullParticleNegativity);
  assert.equal(incoherent.pureFullParticleNegativity, null);
});
test('full occupied-mode Slater state has nonzero particle negativity but is not a certified correlation beyond Slater mixtures', () => {
  const r = evaluatePairedFermionNegativity({
    ...base,
    pairModes: 3,
    occupiedPairs: 2,
    components: [c('slater', [a(3)])],
  });
  contains(r, 1n, 4n);
  assert.equal(r.slaterMixturesExcluded, false);
});
test('complex pair transfer preserves full magnitude and validates fixed particle number', () => {
  const complex = evaluatePairedFermionNegativity({
    ...base,
    components: [c('phase', [a(1), a(2, 0, 1)])],
  });
  contains(complex, 3n, 2n);
  assert.notEqual(complex.pairTransferImaginaryNumerators[0]![1], '0');
  assert.throws(
    () => evaluatePairedFermionNegativity({ ...base, components: [c('bad', [a(3)])] }),
    /occupation/,
  );
  assert.throws(
    () => evaluatePairedFermionNegativity({ ...base, components: [c('bad', [a(1)], 1, 2)] }),
    /normalize/,
  );
});
test('full pure particle negativity is distinct from the two-body RDM and obeys a projective occupation control', () => {
  const r = {
    ...base,
    pairModes: 3,
    occupiedPairs: 2,
    components: [c('pair-condensate', [a(3), a(5), a(6)])],
  };
  const full = evaluatePairedFermionNegativity(r).pureFullParticleNegativity!;
  const d = BigInt(full.denominator);
  assert.ok(
    2n * BigInt(full.lowerNumerator) <= 5n * d && 2n * BigInt(full.upperNumerator) >= 5n * d,
  );
  assert.equal(full.slaterBeyondMinimum, true);
  const occupied = evaluatePairedFermionNegativity({
    ...r,
    components: [c('occupied', [a(3), a(5)])],
  }).pureFullParticleNegativity!;
  const empty = evaluatePairedFermionNegativity({
    ...r,
    components: [c('empty', [a(6)])],
  }).pureFullParticleNegativity!;
  // Born weights 2/3 and 1/3; directed upper bound is strictly below
  // the input lower bound, rather than assuming branch independence.
  assert.ok(
    2n * BigInt(occupied.upperNumerator) + BigInt(empty.upperNumerator) <
      3n * BigInt(full.lowerNumerator),
  );
});
