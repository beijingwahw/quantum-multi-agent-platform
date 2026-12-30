import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCertifiedCzzdNativeArtifact } from '../src/core/qpu/index.js';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0);
const template: CzzdRationalTemplateRequest = {
  q1Initial: id4,
  q1FinalZ: id2,
  q1FinalY: id2,
  q2XY: Array.from({ length: 8 }, () => id3),
  q2Final: id4,
  q3XY: Array.from({ length: 5 }, () => id3),
  q3K5: id4,
  q3Y: [id2, id2],
  q3Final: id4,
  couplings: Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: 3 }, (_, j) =>
      (k === 2 && j === 1) || (k === 5 && j === 0) || (k === 6 && j === 0) ? null : id2,
    ),
  ),
  maxRationalBits: 1024,
};
test('core CZZD native artifact keeps actual fixed gates, shifted-Z compensation and resource-gated native parallel slots', () => {
  const circuit = { template, maxTemplateReplayProducts: 20_000 },
    w = evaluateCzzdRationalizedTemplate(circuit);
  if (!w.certificate) throw new Error('missing circuit');
  const r = {
    target: {
      circuit,
      exactTarget: w.certificate.matrix,
      precisionBits: 5,
      roundingBits: 8,
      maxRationalizedReplayProducts: 20_000,
    },
    hardwareProfileId: 'declared-synthetic',
    independentParallelZzDeclared: true,
    layers: Array.from({ length: 17 }, (_, i) => ({
      layer: i % 2 === 0 ? `K${i / 2}` : `A${(i + 1) / 2}`,
      durationTicks: 1,
      halfDiamondErrorUpper: { numerator: '0', denominator: '1' },
    })),
    maxDurationTicks: 17,
    maxTotalHalfDiamondError: { numerator: '0', denominator: '1' },
  };
  const a = compileCertifiedCzzdNativeArtifact(r);
  assert.equal(a.status, 'compiled-certified-native-CZZD-artifact');
  assert.equal(a.certificate?.slots.length, 17);
  const A6 = a.certificate?.slots[11];
  assert.equal(A6?.kind, 'independent-parallel-ZZ-native-layer');
  if (A6?.kind === 'independent-parallel-ZZ-native-layer')
    assert.equal(A6.pairs[0]?.rotation.kind, 'fixed-positive-quarter');
  const K8 = a.certificate?.slots[16];
  if (K8?.kind === 'local-layer')
    assert.deepEqual(
      K8.wires[0]?.sequence.map((x) => x.kind),
      ['RZ', 'fixed-Z-quarter', 'RY'],
    );
  assert.equal(a.certificate?.executionSubmitted, false);
  assert.equal(
    compileCertifiedCzzdNativeArtifact({ ...r, independentParallelZzDeclared: false }).status,
    'native-artifact-admission-withheld',
  );
});
