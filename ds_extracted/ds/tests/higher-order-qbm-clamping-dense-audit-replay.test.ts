import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { verifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('tensor-product independent replay validates both digests and rejects forged Pauli normalization', () => {
  const model: HigherOrderQbmClampingRequest = {
    labelQubits: ['l'],
    hiddenQubits: ['h'],
    labelBits: [1],
    featureValues: [{ id: 'x', ...f(1, 2) }],
    maximumOrder: 3,
    maximumTerms: 10,
    maximumIntegerBits: 128,
    terms: [
      {
        id: 'zy',
        coefficient: f(2),
        quantumFactors: [
          { qubit: 'l', pauli: 'Z' },
          { qubit: 'h', pauli: 'Y' },
        ],
        featureIds: [],
        trainable: true,
      },
      {
        id: 'visible-x',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'l', pauli: 'X' }],
        featureIds: [],
        trainable: false,
      },
      {
        id: 'feature',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'h', pauli: 'Z' }],
        featureIds: ['x'],
        trainable: true,
      },
    ],
  };
  const compilation = compileHigherOrderQbmClamping(model),
    r = { model, compilation, maximumMatrixElements: 16 },
    p = certifyHigherOrderQbmClampingDenseAudit(r);
  assert.equal(
    verifyHigherOrderQbmClampingDenseAudit(r, p).status,
    'verified-higher-order-QBM-clamping-dense-audit',
  );
  assert.ok(compilation.certificate);
  const full = compilation.certificate.full;
  assert.equal(
    verifyHigherOrderQbmClampingDenseAudit(
      {
        ...r,
        compilation: {
          ...compilation,
          certificate: {
            ...compilation.certificate,
            full: { ...full, shiftedPauliL1Normalization: { numerator: '0', denominator: '1' } },
          },
        },
      },
      p,
    ).status,
    'proof-mismatch',
  );
});
