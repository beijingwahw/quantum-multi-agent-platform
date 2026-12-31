import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('all complex Pauli matrix entries and projected label block match, including Y phases', () => {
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
  assert.equal(p.status, 'certified-higher-order-QBM-clamping-dense-audit');
  assert.equal(p.certificate?.fullMatrixElements, 16);
  assert.equal(p.certificate?.projectedMatrixElements, 4);
  assert.ok(compilation.certificate);
  const projected = compilation.certificate.projected;
  assert.equal(
    certifyHigherOrderQbmClampingDenseAudit({
      ...r,
      compilation: {
        ...compilation,
        certificate: {
          ...compilation.certificate,
          projected: { ...projected, nonidentityTerms: projected.nonidentityTerms.slice(1) },
        },
      },
    }).status,
    'higher-order-QBM-projected-matrix-mismatch',
  );
});
