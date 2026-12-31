import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichPolaronLlpExactCompression } from '../src/research/finite-frohlich-polaron-llp-exact-compression.js';
import { verifyFiniteFrohlichPolaronLlpExactCompression } from '../src/research/finite-frohlich-polaron-llp-exact-compression-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator }),
  z = (realNumerator: number, imaginaryNumerator: number, denominator = 1) => ({
    realNumerator,
    imaginaryNumerator,
    denominator,
  });
test('16 deterministic finite bosonic operators including the zero operator retain exact weighted matrix digest after compression', () => {
  let seed = 0x844757;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return ((seed >>> 24) % 5) - 2;
  };
  for (let fixture = 0; fixture < 16; fixture++) {
    const sample = () => (fixture === 0 ? 0 : random()),
      mpoRequest = {
        momenta: Array.from({ length: 3 }, () => [f(sample()), f(sample())]),
        phononEnergies: Array.from({ length: 3 }, () => f(Math.abs(sample()))),
        couplings: Array.from({ length: 3 }, () => z(sample(), sample(), 2)),
        localOccupationCutoffs: [1, 1, 1],
        totalMomentum: [f(sample()), f(sample())],
        impurityMass: f(2),
        maxModes: 4,
        maxIntegerBits: 1024,
      },
      mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
      denseRequest = { mpoRequest, mpoProof, maxMatrixElements: 64 },
      denseProof = certifyFiniteFrohlichPolaronLlpDenseAudit(denseRequest),
      rankRequest = { denseRequest, denseProof },
      rankProof = certifyFiniteFrohlichPolaronLlpOperatorRank(rankRequest),
      r = { rankRequest, rankProof, maximumDenseScalarSlots: 128, maximumSparseEntries: 128 },
      p = compileFiniteFrohlichPolaronLlpExactCompression(r),
      v = verifyFiniteFrohlichPolaronLlpExactCompression(r, p);
    assert.equal(
      v.status,
      'verified-finite-Frohlich-LLP-exact-compression',
      JSON.stringify({ fixture, mpoRequest, p, v }),
    );
    if (fixture === 0) assert.deepEqual(v.certificate?.ranks, [1, 1, 1, 1]);
  }
});
