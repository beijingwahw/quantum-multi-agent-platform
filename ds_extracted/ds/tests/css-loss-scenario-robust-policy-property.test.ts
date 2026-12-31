import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLossScenarioRobustPolicy } from '../src/research/css-loss-scenario-robust-policy.js';
import { verifyCssLossScenarioRobustPolicy } from '../src/research/css-loss-scenario-robust-policy-replay.js';
const h = ['1111000', '1100110', '1010101'],
  checks = [...h.map((x) => x + '00'), '000000011'],
  common = { id: 'r0', maximumUnknownErrors: 1, durationTicks: 1 };
test('32 finite exact scenario boxes match complete integer probability simplex guarantee mass enumeration', () => {
  let seed = 997;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const D = 3 + draw(8),
      known = [0, 0, 0];
    for (let j = 0; j < D; j++) {
      const q = draw(3);
      known[q] = known[q]! + 1;
    }
    const ids = ['safe', 'failure', 'unresolved'];
    const policy = {
      geometry: {
        qubits: 9,
        xChecks: checks,
        zChecks: checks,
        maximumRegions: 100,
        maximumRankWork: 100000,
      },
      scenarios: [
        {
          id: ids[0]!,
          weightNumerator: known[0]!,
          initialErasures: [],
          rounds: [{ ...common, locatedLossEvents: [7] }],
        },
        {
          id: ids[1]!,
          weightNumerator: known[1]!,
          initialErasures: [],
          rounds: [{ ...common, locatedLossEvents: [0] }],
        },
        {
          id: ids[2]!,
          weightNumerator: known[2]!,
          initialErasures: [8],
          rounds: [{ ...common, locatedLossEvents: [] }],
        },
      ],
      denominator: D,
      policy: [{ roundIndex: 0, observedErasures: [], reload: [] }],
      assumption: 'finite-declared-scenarios-ideal-interround-recovery' as const,
      reloadTicksPerSlot: 1,
      maximumTotalTicks: 10,
      maximumTotalReloads: 2,
      minimumSuccessNumerator: draw(D + 1),
      maximumDeclaredProofRegions: 300,
      maximumDeclaredRankWork: 300000,
    };
    const probabilityBox = known.map((x, i) => ({
      id: ids[i]!,
      lowerNumerator: draw(x + 1),
      upperNumerator: x + draw(D - x + 1),
    }));
    const r = { policy, probabilityBox },
      p = certifyCssLossScenarioRobustPolicy(r);
    assert.equal(
      verifyCssLossScenarioRobustPolicy(r, p).status,
      'verified-css-loss-scenario-robust-policy',
    );
    if (!p.certificate) throw new Error('Missing robust scenario certificate');
    let lower = Infinity,
      upper = -Infinity;
    for (let a = probabilityBox[0]!.lowerNumerator; a <= probabilityBox[0]!.upperNumerator; a++)
      for (let b = probabilityBox[1]!.lowerNumerator; b <= probabilityBox[1]!.upperNumerator; b++) {
        const c = D - a - b;
        if (c < probabilityBox[2]!.lowerNumerator || c > probabilityBox[2]!.upperNumerator)
          continue;
        lower = Math.min(lower, a);
        upper = Math.max(upper, a + c);
      }
    assert.equal(p.certificate.lowerWitness.numerator, lower);
    assert.equal(p.certificate.upperWitness.numerator, upper);
  }
});
