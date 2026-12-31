import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('third-order feature substitution, label sign, and fixed off-diagonal visible term projection are exact', () => {
  const r: HigherOrderQbmClampingRequest = {
    labelQubits: ['label'],
    hiddenQubits: ['h'],
    labelBits: [1],
    featureValues: [
      { id: 'x', ...f(1, 2) },
      { id: 'y', ...f(-1, 3) },
    ],
    maximumOrder: 3,
    maximumTerms: 10,
    maximumIntegerBits: 128,
    terms: [
      {
        id: 'third',
        coefficient: f(6),
        quantumFactors: [{ qubit: 'h', pauli: 'Z' }],
        featureIds: ['x', 'y'],
        trainable: true,
      },
      {
        id: 'label-hidden',
        coefficient: f(2),
        quantumFactors: [
          { qubit: 'label', pauli: 'Z' },
          { qubit: 'h', pauli: 'Z' },
        ],
        featureIds: [],
        trainable: true,
      },
      {
        id: 'label-x',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'label', pauli: 'X' }],
        featureIds: [],
        trainable: false,
      },
    ],
  };
  const p = compileHigherOrderQbmClamping(r);
  assert.equal(p.status, 'compiled-higher-order-QBM-clamping');
  assert.deepEqual(p.certificate?.projected.nonidentityTerms, [
    { word: 'Z', coefficient: { numerator: '-3', denominator: '1' } },
  ]);
  assert.equal(p.certificate?.termRows[2]?.labelProjection, 'vanishes-off-diagonal-label');
  assert.throws(
    () => compileHigherOrderQbmClamping({ ...r, terms: [{ ...r.terms[2]!, trainable: true }] }),
    /fixed hyperparameters/,
  );
});
