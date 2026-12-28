import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShadowPriceAdmissionController } from '../src/core/admission-control.js';
test('strict exact reserve comparison cannot lose a positive binary64-scale margin', () => {
  const c = new ShadowPriceAdmissionController({
    ewmaAlpha: 1,
    reservePrice: 1 - 2 ** -53,
    verify: 'dual',
  });
  c.update({
    dualCertified: false,
    agents: [{ agentId: 'a', shadowPrice: 3 * 2 ** -55, saturated: true }],
  });
  const d = c.decide({ taskId: 't', scores: [{ agentId: 'a', score: 1 }] });
  assert.equal(d.admitted, true);
  assert.equal(d.effectiveMargin, 2 ** -55);
});
test('ranking on exact differences resolves a rounded tie, then stable exact ties', () => {
  const c = new ShadowPriceAdmissionController({ ewmaAlpha: 1, reservePrice: 0, verify: 'dual' });
  c.update({
    dualCertified: false,
    agents: [
      { agentId: 'a', shadowPrice: 3 * 2 ** -56, saturated: true },
      { agentId: 'b', shadowPrice: 2 * 2 ** -56, saturated: true },
      { agentId: 'c', shadowPrice: 2 * 2 ** -56, saturated: true },
    ],
  });
  const d = c.decide({
    taskId: 't',
    scores: [
      { agentId: 'a', score: 1 },
      { agentId: 'b', score: 1 },
      { agentId: 'c', score: 1 },
    ],
  });
  assert.equal(d.best?.agentId, 'b');
});
test('EWMA half of the smallest positive binary64 rent ties to even zero rather than retaining ghost rent', () => {
  const c = new ShadowPriceAdmissionController({ ewmaAlpha: 0.5, reservePrice: 0, verify: 'dual' });
  c.update({
    dualCertified: false,
    agents: [{ agentId: 'a', shadowPrice: Number.MIN_VALUE, saturated: true }],
  });
  c.update({ dualCertified: false, agents: [{ agentId: 'a', shadowPrice: 0, saturated: false }] });
  const d = c.decide({ taskId: 't', scores: [{ agentId: 'a', score: Number.MIN_VALUE }] });
  assert.equal(d.best?.shadowPrice, 0);
  assert.equal(d.admitted, true);
});
