import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deriveDelayedLossPriors,
  type DelayedLossPriorRequest,
} from '../src/research/delayed-loss-priors.js';
import { evaluateLossExclusivityFactor } from '../src/research/loss-exclusivity-factor.js';
const f = (numerator: number, denominator: number) => ({ numerator, denominator });
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const fixture: DelayedLossPriorRequest = {
  contextId: 'dem',
  flagId: 'atom',
  observedFlag: true,
  sensitivity: f(1, 1),
  falsePositive: f(0, 1),
  maxRationalBits: 4096,
  locations: [
    { locationId: 'early', cycle: 1, mechanisms: ['x'], ...f(1, 10) },
    { locationId: 'late', cycle: 2, mechanisms: ['y'], ...f(1, 5) },
  ],
};
test('first-loss mass conditions on survival and aggregates exactly equivalent envelope classes', () => {
  const r = deriveDelayedLossPriors(fixture);
  assert.deepEqual(
    r.firstLosses.map((v) => v.probability),
    [p('1', '10'), p('9', '50')],
  );
  assert.deepEqual(r.survivalProbability, p('18', '25'));
  assert.deepEqual(r.observedReadoutProbability, p('7', '25'));
  assert.deepEqual(r.classes!.find((c) => c.mechanisms[0] === 'x')!.exactProbability, p('5', '14'));
  assert.deepEqual(r.classes!.find((c) => c.mechanisms[0] === 'y')!.exactProbability, p('9', '14'));
  const merged = deriveDelayedLossPriors({
    ...fixture,
    locations: fixture.locations.map((v) => ({ ...v, mechanisms: ['x'] })),
  });
  assert.equal(merged.firstLosses[0]!.classId, merged.firstLosses[1]!.classId);
  assert.deepEqual(
    merged.classes!.find((c) => c.mechanisms.length > 0)!.exactProbability,
    p('1', '1'),
  );
  assert.deepEqual(
    deriveDelayedLossPriors({ ...fixture, locations: [...fixture.locations].reverse() }),
    r,
  );
});
test('imperfect readout distinguishes survival, loss and impossible observations', () => {
  const req = { ...fixture, sensitivity: f(9, 10), falsePositive: f(1, 50) };
  const r = deriveDelayedLossPriors(req);
  assert.deepEqual(r.observedReadoutProbability, p('333', '1250'));
  assert.deepEqual(r.posteriorSurvival, p('2', '37'));
  assert.deepEqual(
    r.classes!.find((c) => c.mechanisms[0] === 'x')!.exactProbability,
    p('25', '74'),
  );
  assert.deepEqual(
    r.classes!.find((c) => c.mechanisms[0] === 'y')!.exactProbability,
    p('45', '74'),
  );
  const unflagged = deriveDelayedLossPriors({ ...req, observedFlag: false });
  assert.deepEqual(unflagged.posteriorSurvival, p('126', '131'));
  const impossible = deriveDelayedLossPriors({ ...fixture, locations: [] });
  assert.equal(impossible.status, 'impossible-readout');
  assert.equal(impossible.classes, null);
});
test('exact priors integrate with the exclusivity factor without silently dropping subnormal support', () => {
  const r = deriveDelayedLossPriors({
    ...fixture,
    sensitivity: f(1, 1),
    falsePositive: f(1, 1),
    locations: Array.from({ length: 1100 }, (_, cycle) => ({
      locationId: String(cycle),
      cycle,
      mechanisms: ['x'],
      ...f(1, 2),
    })),
  });
  const survival = r.classes!.find((c) => c.mechanisms.length === 0)!;
  assert.ok(survival.logProbability! < -750);
  assert.notEqual(survival.logProbability, null);
  const factor = evaluateLossExclusivityFactor({
    contextId: r.contextId,
    flagId: r.flagId,
    mechanisms: r.mechanisms,
    classes: r.classes!,
    incoming: [{ mechanism: 'x', zero: 1, one: 1 }],
  });
  const retained = factor.classPosteriors!.find((c) => c.id === survival.id)!;
  assert.equal(retained.probability, 0);
  assert.ok(retained.logProbability! < -750);
  assert.throws(
    () =>
      deriveDelayedLossPriors({
        ...fixture,
        locations: [fixture.locations[0]!, fixture.locations[0]!],
      }),
    /duplicate/,
  );
  assert.throws(() => deriveDelayedLossPriors({ ...fixture, maxRationalBits: 2 }), /bit budget/);
});
