import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentDyadicCompiledHostAdmission } from '../src/core/qpu/assignment-dyadic-compiled-host-admission.js';
import { verifyAssignmentDyadicCompiledHostAdmission } from '../src/core/qpu/assignment-dyadic-compiled-host-admission-replay.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
test('16 fractional two-task assignment models match independent direct hard welfare census', () => {
  let seed = 29122026;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (((seed >>> 16) % 17) - 8) / 8;
  };
  for (let fixture = 0; fixture < 16; fixture++) {
    const weights = [
        [rnd(), rnd()],
        [rnd(), rnd()],
      ],
      couplings = new Map<number, number>([
        [3, rnd()],
        [6, rnd()],
      ]),
      problem = {
        taskIds: ['t0', 't1'],
        agentIds: ['a0', 'a1'],
        weights,
        ineligible: [
          [false, fixture % 3 === 0],
          [fixture % 4 === 0, false],
        ],
        couplings,
        penaltyOneHot: fixture + 1,
        penaltyCapacity: fixture + 2,
      };
    const r = {
      planning: {
        problem,
        calibration: {
          additiveTolerance: 0,
          maximumStates: 16,
          maximumWork: 100000,
          maximumIntegerBits: 4096,
        },
        maximumHostWork: 100000,
        maximumEvaluationWork: 100000,
        maximumEnergyRows: 16,
      },
      maximumCompiledWork: 100000,
    };
    // Only permutations [0,1] and [1,0] are hard feasible. Keys 3 and 6
    // encode pairs (0,3) and (1,2) for four variables.
    const a =
        exactBinary64Units(weights[0]![0]!) +
        exactBinary64Units(weights[1]![1]!) +
        exactBinary64Units(couplings.get(3)!),
      b =
        exactBinary64Units(weights[0]![1]!) +
        exactBinary64Units(weights[1]![0]!) +
        exactBinary64Units(couplings.get(6)!),
      best = problem.ineligible[0]![1] || problem.ineligible[1]![0] || a >= b ? a : b;
    const p = certifyAssignmentDyadicCompiledHostAdmission(r);
    assert.ok(p.certificate, JSON.stringify({ fixture, weights }));
    assert.equal(p.certificate.exactBestHardWelfareUnits, String(best));
    assert.equal(p.certificate.admission, 'admitted-actual-compiled-host-priorities');
    assert.equal(
      verifyAssignmentDyadicCompiledHostAdmission(r, p).status,
      'verified-actual-assignment-dyadic-compiled-host-audit',
    );
    assert.equal(problem.penaltyOneHot, fixture + 1);
  }
});
