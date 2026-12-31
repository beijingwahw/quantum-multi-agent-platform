import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planCzzdCertifiedInstanceResources } from '../src/research/czzd-certified-instance-resource-plan.js';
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
test('concrete CZZD resource plan charges every layer and fails closed on unadmitted capability or error budget', () => {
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
      durationTicks: i % 2 === 0 ? 1 : 2,
      halfDiamondErrorUpper: { numerator: '1', denominator: '1000' },
    })),
    maxDurationTicks: 25,
    maxTotalHalfDiamondError: { numerator: '17', denominator: '1000' },
  };
  const a = planCzzdCertifiedInstanceResources(r);
  assert.equal(a.status, 'declared-instance-resource-admitted');
  assert.equal(a.certificate?.totalDurationTicks, '25');
  assert.deepEqual(a.certificate?.totalHalfDiamondUpper, { numerator: '17', denominator: '1000' });
  assert.equal(
    planCzzdCertifiedInstanceResources({ ...r, maxDurationTicks: 24 }).status,
    'declared-instance-resource-not-admitted',
  );
  assert.equal(
    planCzzdCertifiedInstanceResources({ ...r, independentParallelZzDeclared: false }).status,
    'declared-instance-resource-not-admitted',
  );
  assert.equal(a.certificate?.hardwarePerformanceEstablished, false);
});
