import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeCzzdRationalChartManifest } from '../src/research/czzd-rational-chart-manifest.js';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import { selectCzzdRationalChartMenu } from '../src/research/czzd-rational-chart-menu.js';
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
test('complete candidate chart menu selects exact target and preserves deterministic first tie', () => {
  const w = evaluateCzzdRationalizedTemplate({ template, maxTemplateReplayProducts: 20_000 });
  if (!w.certificate) throw new Error('missing circuit');
  const good = encodeCzzdRationalChartManifest(template).manifest,
    bad = encodeCzzdRationalChartManifest({ ...template, q1Initial: p(-1, 0, 0, 0) }).manifest,
    r = {
      exactTarget: w.certificate.matrix,
      candidates: [
        { id: 'phase-flipped', manifest: bad },
        { id: 'first-exact', manifest: good },
        { id: 'second-exact', manifest: good },
      ],
      precisionBits: 4,
      roundingBits: 8,
      maxRationalBits: 1024,
      maxTemplateReplayProducts: 20_000,
      maxRationalizedReplayProducts: 20_000,
      maxCandidateEvaluations: 3,
      maxTotalReplayProductReservation: 400_000,
    };
  const a = selectCzzdRationalChartMenu(r);
  assert.equal(a.status, 'selected-exact-declared-menu-minimum');
  assert.equal(a.certificate?.selectedCandidateId, 'first-exact');
  assert.equal(a.certificate?.rows[0]?.admitted, false);
  assert.equal(
    selectCzzdRationalChartMenu({ ...r, maxCandidateEvaluations: 2 }).status,
    'menu-budget-exhausted',
  );
  assert.equal(a.certificate?.universalParameterSynthesisEstablished, false);
});
