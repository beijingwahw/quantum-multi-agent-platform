import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditTemporalMemoryRank,
  auditTemporalBilocalParity,
  constructIdealBilocalParityStatistics,
} from '../src/research/temporal-memory-rank.js';
import { verifyTemporalBilocalParity } from '../src/research/temporal-bilocal-parity-replay.js';
test('independent rational parity means and threshold confirm ideal bilocal both-memory witness', () => {
  const table = constructIdealBilocalParityStatistics({
      visibilityNumerators: [10, 10],
      visibilityDenominator: 10,
      zNumerator: 3,
      xNumerator: 4,
      axisDenominator: 5,
    }),
    rankProof = auditTemporalMemoryRank(table),
    p = auditTemporalBilocalParity(table),
    r = { table, rankProof };
  assert.equal(
    verifyTemporalBilocalParity(r, p).certificate?.conditionallyCertifiesBothMemories,
    true,
  );
  assert.equal(
    verifyTemporalBilocalParity(r, { ...p, conditionallyCertifiesBothMemories: false }).status,
    'proof-mismatch',
  );
});
