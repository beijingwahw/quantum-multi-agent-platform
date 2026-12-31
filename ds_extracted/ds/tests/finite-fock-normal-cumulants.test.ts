import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteFockNormalCumulants } from '../src/research/finite-fock-normal-cumulants.js';
import { verifyFiniteFockNormalCumulants } from '../src/research/finite-fock-normal-cumulants-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const r = {
  components: [{ weight: { numerator: 1, denominator: 1 }, coefficients: [c(0), c(0), c(1)] }],
  maximumPhotonCutoff: 2,
  maximumOrder: 4,
  maxRationalBits: 1024,
  maxWork: 100000,
};
test('rational polynomial Fock basis exactly normalizes two photons and independently recovers fourth normal cumulant', () => {
  const p = certifyFiniteFockNormalCumulants(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.componentNorms, [{ numerator: '2', denominator: '1' }]);
  const k = p.certificate.table.find((x) => x.creationOrder === 2 && x.annihilationOrder === 2)!;
  assert.deepEqual(k.moment, { realNumerator: '2', imaginaryNumerator: '0', denominator: '1' });
  assert.deepEqual(k.cumulant, { realNumerator: '-6', imaginaryNumerator: '0', denominator: '1' });
  assert.equal(
    verifyFiniteFockNormalCumulants(r, p, 100000).status,
    'verified-finite-Fock-normal-cumulants',
  );
  const bad = structuredClone(p);
  bad.certificate.table[0]!.moment = c(0);
  assert.equal(verifyFiniteFockNormalCumulants(r, bad, 100000).status, 'proof-mismatch');
});
test('coherent finite states, complex mixtures and high normal cumulants match independent derivative recurrence', () => {
  const q = {
    ...r,
    maximumOrder: 6,
    components: [
      { weight: { numerator: 1, denominator: 2 }, coefficients: [c(3, 0, 5), c(4, 0, 5)] },
      { weight: { numerator: 1, denominator: 2 }, coefficients: [c(1), c(0, 1), c(1)] },
    ],
  };
  const p = certifyFiniteFockNormalCumulants(q);
  assert.equal(p.certificate?.verifiedPhotonSupport, 2);
  assert.equal(
    verifyFiniteFockNormalCumulants(q, p, 100000).status,
    'verified-finite-Fock-normal-cumulants',
  );
  assert.equal(
    verifyFiniteFockNormalCumulants(q, p, 1).status,
    'independent-finite-Fock-cumulant-work-withheld',
  );
  assert.throws(
    () =>
      certifyFiniteFockNormalCumulants({
        ...r,
        components: [{ weight: { numerator: 1, denominator: 1 }, coefficients: [c(0)] }],
      }),
    /norms/,
  );
});
