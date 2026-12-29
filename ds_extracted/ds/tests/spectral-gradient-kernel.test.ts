import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconstructSpectralGradientKernel } from '../src/research/spectral-gradient-kernel.js';
const metric = [1, 4, 9],
  directions = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
    [1, 0, 1],
    [0, 1, 1],
  ],
  probes = directions.map((direction, i) => ({
    id: String(i),
    direction,
    gradient: direction.map((x, j) => x * metric[j]!),
  }));
const base = {
  contextId: 'exact-metric',
  coordinates: ['X', 'Y', 'Z'],
  probes,
  maxWork: 100000,
  maxIntegerBits: 256,
};
test('full quadratic invariant probes recover three exact anisotropic skew generators', () => {
  const result = reconstructSpectralGradientKernel(base);
  assert.equal(result.status, 'complete');
  assert.equal(result.rank, 6);
  assert.equal(result.nullity, 3);
  assert.equal(result.commutatorClosed, true);
  for (const w of result.integerGenerators)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++)
        assert.equal(
          BigInt(w[j * 3 + k]!) * BigInt(metric[j]!) + BigInt(w[k * 3 + j]!) * BigInt(metric[k]!),
          0n,
        );
});
test('restricted exact directions can leave a larger non-Lie finite kernel', () => {
  const r = reconstructSpectralGradientKernel({ ...base, probes: probes.slice(0, 3) });
  assert.equal(r.rank, 3);
  assert.equal(r.nullity, 6);
  assert.equal(r.commutatorClosed, false);
  assert.ok(r.violation);
  assert.notEqual(r.violation.exactResidual, '0');
});
test('scaled duplicate constraints do not add rank, malformed context or exhausted budget cannot certify a basis', () => {
  const duplicate = {
    id: 'scaled',
    direction: probes[4]!.direction.map((x) => 3 * x),
    gradient: probes[4]!.gradient.map((x) => -7 * x),
  };
  const r = reconstructSpectralGradientKernel({ ...base, probes: [...probes, duplicate] });
  assert.equal(r.rank, 6);
  assert.equal(r.nullity, 3);
  assert.equal(
    r.contextDigest,
    reconstructSpectralGradientKernel({ ...base, probes: [duplicate, ...probes] }).contextDigest,
  );
  assert.notEqual(
    r.contextDigest,
    reconstructSpectralGradientKernel({ ...base, contextId: 'different' }).contextDigest,
  );
  assert.throws(
    () => reconstructSpectralGradientKernel({ ...base, probes: [...probes, probes[0]!] }),
    /duplicate/,
  );
  const incomplete = reconstructSpectralGradientKernel({ ...base, maxWork: 12 });
  assert.equal(incomplete.status, 'budget-exceeded');
  assert.equal(incomplete.integerGenerators, null);
  assert.ok(incomplete.work <= 12);
});
