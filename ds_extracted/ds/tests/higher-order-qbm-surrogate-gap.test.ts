import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { certifyHigherOrderQbmSurrogateGap } from '../src/research/higher-order-qbm-surrogate-gap.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('one visible X hyperparameter proves projected Gibbs surrogate differs from true label probability', () => {
  const model: HigherOrderQbmClampingRequest = {
    labelQubits: ['l'],
    hiddenQubits: [],
    labelBits: [0],
    featureValues: [],
    maximumOrder: 3,
    maximumTerms: 10,
    maximumIntegerBits: 1024,
    terms: [
      {
        id: 'visible-x',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'l', pauli: 'X' }],
        featureIds: [],
        trainable: false,
      },
    ],
  };
  const compilation = compileHigherOrderQbmClamping(model),
    denseRequest = { model, compilation, maximumMatrixElements: 4 },
    denseProof = certifyHigherOrderQbmClampingDenseAudit(denseRequest),
    r = {
      denseRequest,
      denseProof,
      inverseTemperature: f(1),
      maximumTaylorOrder: 18,
      maximumMatrixProducts: 36,
    },
    p = certifyHigherOrderQbmSurrogateGap(r);
  assert.equal(p.status, 'certified-higher-order-QBM-surrogate-gap');
  assert.equal(p.certificate?.strictSurrogateGapEstablished, true);
  assert.equal(
    certifyHigherOrderQbmSurrogateGap({ ...r, maximumMatrixProducts: 35 }).status,
    'higher-order-QBM-surrogate-matrix-cap-withheld',
  );
});
