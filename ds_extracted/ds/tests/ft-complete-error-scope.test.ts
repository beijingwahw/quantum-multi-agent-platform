import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateFtCircuit,
  logicalErrorAcrossRounds,
  surfaceCode,
} from '../src/core/qpu/ft-estimate.js';
import { parallelEstimateFtCircuit, parallelizeLayer } from '../src/core/qpu/commutation-ft.js';
import { decideExecutionTier } from '../src/core/qpu/execution-tier.js';
import { exactBinary64Units as u } from '../src/utils/exact-binary64.js';
const profile = { logicalQubits: 2, couplings: 1, depth: 10 },
  code = surfaceCode(7);
test('strict declared synthesis budget includes every rotation rather than parallel groups', () => {
  const a = { pPhys: 1e-5, targetCircuitError: 0.01, synthesisErrorBoundPerRotation: 0.001 };
  const legacy = estimateFtCircuit(profile, code, {
    pPhys: a.pPhys,
    targetCircuitError: a.targetCircuitError,
  });
  assert.equal(legacy.meetsBudget, true);
  assert.equal(legacy.epsilonSynthesis, null);
  assert.equal(legacy.errorBudgetScope, 'channel-distillation-only');
  const strict = estimateFtCircuit(profile, code, a);
  assert.equal(strict.meetsBudget, false);
  assert.equal(strict.errorBudgetScope, 'declared-channel-distillation-synthesis');
  assert.ok(strict.epsilonSynthesis! >= 0.05);
  const dual = parallelEstimateFtCircuit(profile, code, parallelizeLayer(2, [[0, 1]]), a);
  assert.equal(dual.parallel.epsilonSynthesis, strict.epsilonSynthesis);
  assert.equal(dual.parallel.meetsBudget, false);
  assert.equal(
    decideExecutionTier({ ...profile, circuitDepth: profile.depth, nisq: { maxQubits: 0 }, ft: a })
      .tier,
    'classical',
  );
});
test('normal-range channel and total arithmetic is outward rounded rather than nearest', () => {
  const amp = 0.1;
  for (let k = 1; k <= 50; k++) {
    const p = 1e-4 * k,
      rounds = 111 * k,
      d = 2n;
    const c = surfaceCode(3);
    const actual = logicalErrorAcrossRounds(c, p, rounds, amp);
    const N = BigInt(rounds) * u(amp) * u(p) ** d,
      D = u(c.threshold) ** d;
    assert.ok(u(actual) * D >= N);
    const r = estimateFtCircuit(profile, c, { pPhys: p });
    assert.ok(u(r.epsilonDistillation) >= BigInt(r.tGatesTotal) * u(1e-12));
    assert.ok(u(r.epsilonTotal) >= u(r.epsilonChannel) + u(r.epsilonDistillation));
  }
});
test('strict error declaration validates probability and exposes scope in routing', () => {
  for (const x of [-1, NaN, 1.1])
    assert.throws(
      () => estimateFtCircuit(profile, code, { synthesisErrorBoundPerRotation: x }),
      /synthesis error/,
    );
  const r = decideExecutionTier({
    ...profile,
    circuitDepth: profile.depth,
    nisq: { maxQubits: 0 },
    ft: { synthesisErrorBoundPerRotation: 0.1 },
  });
  assert.match(r.reason, /declared-channel-distillation-synthesis/);
  const legacy = decideExecutionTier({
    ...profile,
    circuitDepth: profile.depth,
    nisq: { maxQubits: 0 },
  });
  assert.match(legacy.reason, /channel-distillation-only/);
});
