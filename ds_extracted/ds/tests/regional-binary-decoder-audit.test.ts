import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freezeRegionalBinaryDecoderAudit } from '../src/research/regional-binary-decoder-audit.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const model = {
  contextId: 'main-region',
  syndromeBits: 0,
  maxRationalBits: 128,
  groups: [
    {
      id: 'inside',
      outcomes: [
        { id: 'A1', syndrome: '', logical: 0 as const, probability: f(1, 10) },
        { id: 'A2', syndrome: '', logical: 0 as const, probability: f(4, 10) },
        { id: 'B1', syndrome: '', logical: 1 as const, probability: f(4, 10) },
        { id: 'B2', syndrome: '', logical: 1 as const, probability: f(1, 10) },
      ],
    },
  ],
};
test('regional second chance spends only unused main competitor mass under frozen partition', () => {
  const plan = {
    syndrome: '',
    prediction: 1 as const,
    foundConfigurations: [['A1'], ['B1']],
    variedGroupIndices: [0],
    regionalFoundConfigurations: [['A2'], ['B2']],
  };
  const audit = freezeRegionalBinaryDecoderAudit(model, [plan], 8);
  assert.deepEqual(audit.rows[0]?.mainMarkedMass, f(1, 10));
  assert.deepEqual(audit.rows[0]?.regionalScale, f(3, 4));
  assert.deepEqual(audit.expectedMarkedMassLower, f(7, 40));
  assert.deepEqual(audit.foundUnionOptimalFailureLower, f(1, 2));
  assert.equal(audit.mark(['A1'], 1, f(1, 1)).marked, true);
  assert.equal(audit.mark(['A2'], 1, f(3, 16)).marked, true);
  assert.equal(audit.mark(['A2'], 1, f(1, 4)).marked, false);
  assert.equal(audit.mark(['B2'], 1, f(1, 16)).marked, false);
  assert.throws(() => audit.mark(['A1'], 0, f(1, 2)), /frozen/);
  assert.throws(
    () => freezeRegionalBinaryDecoderAudit(model, [{ ...plan, variedGroupIndices: [0, 0] }], 8),
    /indices/,
  );
  assert.throws(() => freezeRegionalBinaryDecoderAudit(model, [plan], 3), /budget/);
  const separated = freezeRegionalBinaryDecoderAudit(
    model,
    [{ ...plan, variedGroupIndices: [] }],
    8,
  );
  assert.deepEqual(separated.expectedMarkedMassLower, f(1, 10));
});
