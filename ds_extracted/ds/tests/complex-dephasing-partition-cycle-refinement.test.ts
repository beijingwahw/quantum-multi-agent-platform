import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refineComplexDephasingPartitionCycleBounds } from '../src/research/complex-dephasing-partition-cycle-refinement.js';
import { verifyComplexDephasingPartitionCycleBounds } from '../src/research/complex-dephasing-partition-cycle-refinement-replay.js';
const z = (n: number, d = 1) => ({
  realNumerator: String(n),
  imaginaryNumerator: '0',
  denominator: String(d),
});
test('cycle refinement tightens complete partition upper envelope without claiming exact recovery', () => {
  const r = {
    partition: {
      labels: [
        {
          id: 'only',
          weightedCorrelation: [
            [z(1), z(1, 4), z(-1, 4), z(0)],
            [z(1, 4), z(1), z(1, 4), z(0)],
            [z(-1, 4), z(1, 4), z(1), z(0)],
            [z(0), z(0), z(0), z(1)],
          ],
        },
      ],
      candidates: [
        {
          mask: 0,
          cells: [
            {
              primalCorrelation: Array.from({ length: 4 }, (_, i) =>
                Array.from({ length: 4 }, (_, j) => z(i === j ? 1 : 0)),
              ),
              dualDiagonal: [0, 1, 2, 3].map(() => ({ numerator: '2', denominator: '1' })),
            },
          ],
        },
      ],
      maxPartitions: 1,
      maxIntegerBits: 128,
    },
    cycleMenus: [{ mask: 0, cells: [[[0, 1, 2]]] }],
    maximumPackingWorkPerCell: 100,
    maximumTotalPackingWork: 100,
  };
  const p = refineComplexDephasingPartitionCycleBounds(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.refinedGlobalUpperBound, { numerator: '31', denominator: '96' });
  assert.equal(p.certificate.completeOneBitPartitionOptimalityEstablished, false);
  assert.equal(
    verifyComplexDephasingPartitionCycleBounds(r, p).status,
    'verified-cycle-refined-one-bit-partition-envelope',
  );
  assert.equal(
    verifyComplexDephasingPartitionCycleBounds(r, {
      ...p,
      certificate: { ...p.certificate, exactGlobalOptimum: { numerator: '31', denominator: '96' } },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    refineComplexDephasingPartitionCycleBounds({ ...r, cycleMenus: [] }).status,
    'partition-cycle-menu-incomplete',
  );
});
