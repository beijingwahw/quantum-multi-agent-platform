import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileComplexDephasingCycleRecoveryAdmission } from '../src/core/qpu/complex-dephasing-cycle-recovery-admission.js';
import { verifyComplexDephasingCycleRecoveryAdmission } from '../src/core/qpu/complex-dephasing-cycle-recovery-admission-replay.js';
const z = (n: number, d = 1) => ({
  realNumerator: String(n),
  imaginaryNumerator: '0',
  denominator: String(d),
});
test('cycle-refined recovery admission distinguishes attainable excluded and unresolved thresholds', () => {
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

  for (const [num, den, expected] of [
    [1, 4, 'attainable-target-established'],
    [1, 3, 'target-excluded-by-complete-upper-bound'],
    [3, 10, 'target-unresolved-by-fidelity-bracket'],
  ] as const) {
    const request = {
      refinement: r,
      minimumFidelity: { numerator: String(num), denominator: String(den) },
    };
    const p = compileComplexDephasingCycleRecoveryAdmission(request);
    assert.ok(p.certificate);
    assert.equal(p.certificate.decision, expected);
    assert.equal(p.certificate.plan !== null, expected === 'attainable-target-established');
    assert.equal(
      verifyComplexDephasingCycleRecoveryAdmission(request, p).status,
      'verified-cycle-recovery-fidelity-admission',
    );
    assert.equal(
      verifyComplexDephasingCycleRecoveryAdmission(request, {
        ...p,
        certificate: { ...p.certificate, artifactDigest: 'changed' },
      }).status,
      'proof-mismatch',
    );
  }
});
