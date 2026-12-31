import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteBellPatchFrameLaw } from '../src/research/finite-bell-patch-frame-law.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from '../src/research/finite-selective-binary-frame-decoder.js';
test('three-by-three Bell patch enumerates 13 faults and four seam shares, full record beats silence', () => {
  const r = {
      width: 3,
      height: 3,
      ownership: 'bell-shared' as const,
      bitFlip: { numerator: '1', denominator: '10' },
      maxFaultShareEvaluations: 100_000,
      maxIntegerBits: 256,
    },
    p = compileFiniteBellPatchFrameLaw(r);
  assert.equal(p.certificate?.edges, 13);
  assert.equal(p.certificate?.shareChoices, 4);
  assert.equal(p.certificate?.law.denominator, '40000000000000');
  if (!p.certificate) throw new Error('missing law');
  const law = p.certificate.law,
    coverage = { numerator: '9', denominator: '10' },
    full = evaluateFiniteSelectiveBinaryFrameDecoder({
      law,
      coverage,
      bitBudget: 4,
      encoder: law.senderRecords.map((sender, message) => ({ sender, message })),
    }),
    silent = evaluateFiniteSelectiveBinaryFrameDecoder({
      law,
      coverage,
      bitBudget: 0,
      encoder: law.senderRecords.map((sender) => ({ sender, message: 0 })),
    });
  assert.ok(
    BigInt(full.certificate.selectiveRisk.numerator) *
      BigInt(silent.certificate.selectiveRisk.denominator) <
      BigInt(silent.certificate.selectiveRisk.numerator) *
        BigInt(full.certificate.selectiveRisk.denominator),
  );
  assert.equal(
    compileFiniteBellPatchFrameLaw({ ...r, maxFaultShareEvaluations: 100 }).status,
    'patch-fault-share-budget-exhausted',
  );
});
