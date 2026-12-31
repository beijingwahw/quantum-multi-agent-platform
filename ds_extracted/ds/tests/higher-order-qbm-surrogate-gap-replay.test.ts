import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { certifyHigherOrderQbmSurrogateGap } from '../src/research/higher-order-qbm-surrogate-gap.js';
import { verifyHigherOrderQbmSurrogateGap } from '../src/research/higher-order-qbm-surrogate-gap-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent sparse Pauli moment recurrence confirms strict surrogate gap and rejects modified bound', () => {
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
        id: 'fixed-x',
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
  assert.equal(
    verifyHigherOrderQbmSurrogateGap(r, p).certificate?.strictSurrogateGapEstablished,
    true,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyHigherOrderQbmSurrogateGap(r, {
      ...p,
      certificate: {
        ...p.certificate,
        rigorousProbabilityGapLower: { numerator: '1', denominator: '1' },
      },
    }).status,
    'proof-mismatch',
  );
});
