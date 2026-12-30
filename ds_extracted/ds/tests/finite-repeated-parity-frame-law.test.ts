import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteRepeatedParityFrameLaw } from '../src/research/finite-repeated-parity-frame-law.js';
test('finite repeated parity law normalizes, has Bob flip marginal 1/12 and exchange symmetry', () => {
  const {
    certificate: { law },
  } = compileFiniteRepeatedParityFrameLaw();
  const total = BigInt(law.denominator);
  assert.equal(total, 2457600n);
  assert.equal(
    law.atoms.reduce((s, a) => s + BigInt(a.numerator), 0n),
    total,
  );
  assert.equal(
    law.atoms.filter((a) => a.hiddenBit === 1).reduce((s, a) => s + BigInt(a.numerator), 0n) * 12n,
    total,
  );
  for (const a of law.atoms.filter((x) => x.sender === '01')) {
    assert.equal(
      a.numerator,
      law.atoms.find(
        (x) => x.sender === '10' && x.receiver === a.receiver && x.hiddenBit === a.hiddenBit,
      )?.numerator,
    );
  }
});
