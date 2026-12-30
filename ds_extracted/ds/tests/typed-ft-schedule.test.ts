import assert from 'node:assert/strict';
import test from 'node:test';
import {
  scheduleTypedFtLogicalIr as schedule,
  type UntimedFtLogicalOperation,
} from '../src/research/typed-ft-schedule.js';
import type { FtLogicalCodeType } from '../src/research/typed-ft-logical-ir.js';
const code: FtLogicalCodeType = {
  id: 's',
  family: 'steane',
  distance: 3,
  physicalBlockQubits: 7,
  syndromeBits: 6,
  temporarySyndromeQubits: 3,
  allowedCliffords: ['h', 'x', 'z', 'cx'],
};
function fixture(
  weights: readonly [number, number],
  workspace: readonly [number, number] = [0, 0],
): UntimedFtLogicalOperation[] {
  return [
    { id: 'i0', kind: 'init', codeId: 's', output: 'q0', duration: 1 },
    { id: 'i1', kind: 'init', codeId: 's', output: 'q1', duration: 1 },
    {
      id: 'p0',
      kind: 'prepare-magic',
      magic: 'T',
      codeId: 's',
      output: 'm0',
      resourceQubits: weights[0],
      workspaceQubits: workspace[0],
      duration: 2,
    },
    {
      id: 'p1',
      kind: 'prepare-magic',
      magic: 'T',
      codeId: 's',
      output: 'm1',
      resourceQubits: weights[1],
      workspaceQubits: workspace[1],
      duration: 2,
    },
    { id: 't0', kind: 'inject-t', input: 'q0', magicInput: 'm0', output: 'o0', duration: 1 },
    { id: 't1', kind: 'inject-t', input: 'q1', magicInput: 'm1', output: 'o1', duration: 1 },
    { id: 'd0', kind: 'measure', input: 'o0', outputBit: 'b0', duration: 1 },
    { id: 'd1', kind: 'measure', input: 'o1', outputBit: 'b1', duration: 1 },
  ];
}
test('typed FT earliest critical path trades physical peak against exact serial-order space optimum', () => {
  const result = schedule({
    codes: [code],
    operations: fixture([10, 10]),
    returnedLogicalValues: [],
    maxSerialStates: 1000,
    maxPhysicalQubits: 17,
  });
  assert.equal(result.criticalPathCycles, 4);
  assert.equal(result.earliest.report.peakPhysicalQubits, 34);
  assert.equal(result.serial.status, 'optimal-serial-peak');
  assert.equal(result.serial.report.peakPhysicalQubits, 17);
  assert.equal(result.serial.report.makespan, 10);
  assert.equal(result.selected?.kind, 'serial');
  const no = schedule({
    codes: [code],
    operations: fixture([10, 10]),
    returnedLogicalValues: [],
    maxSerialStates: 1000,
    maxPhysicalQubits: 16,
  });
  assert.equal(no.selected, null);
  assert.equal(no.capBelowNecessaryPeak, true);
});
test('32 independent direct topological-order lifetime enumerations agree with exact serial peak', () => {
  let seed = 9123;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const weights = [1 + random(15), 1 + random(15)] as const,
      workspace = [random(10), random(10)] as const;
    const result = schedule({
      codes: [code],
      operations: fixture(weights, workspace),
      returnedLogicalValues: [],
      maxSerialStates: 1000,
    });
    const deps = [0, 0, 0, 0, 5, 10, 16, 32],
      delta = [7, 7, ...weights, -weights[0], -weights[1], -7, -7],
      extra = [7, 7, weights[0] + workspace[0], weights[1] + workspace[1], 0, 0, 0, 0];
    let best = Infinity;
    function brute(mask: number, live: number, peak: number) {
      if (mask === 255) {
        best = Math.min(best, peak);
        return;
      }
      for (let i = 0; i < 8; i++)
        if ((mask & (1 << i)) === 0 && (deps[i]! & mask) === deps[i]!) {
          const next = live + delta[i]!;
          brute(mask | (1 << i), next, Math.max(peak, live + extra[i]!, next));
        }
    }
    brute(0, 0, 0);
    assert.equal(result.serial.status, 'optimal-serial-peak');
    assert.equal(result.serial.report.peakPhysicalQubits, best);
    assert.ok(result.peakResourceLower <= best);
  }
});
test('bounded order search returns replayed baseline without a false global or serial optimum', () => {
  const result = schedule({
    codes: [code],
    operations: fixture([10, 10]),
    returnedLogicalValues: [],
    maxSerialStates: 1,
    maxPhysicalQubits: 17,
  });
  assert.equal(result.serial.status, 'bounded');
  assert.equal(result.selected, null);
  assert.equal(result.capBelowNecessaryPeak, false);
  assert.throws(
    () =>
      schedule({
        codes: [code],
        operations: [{ id: 'bad', kind: 'measure', input: 'missing', outputBit: 'b', duration: 1 }],
        returnedLogicalValues: [],
        maxSerialStates: 10,
      }),
    /unavailable/,
  );
});
test('syndrome workspace correctly follows ECC identity rather than equal block size', () => {
  const other = { ...code, id: 'other', temporarySyndromeQubits: 20 };
  const operations: UntimedFtLogicalOperation[] = [
    { id: 'init', kind: 'init', codeId: 'other', output: 'q', duration: 1 },
    {
      id: 'ex',
      kind: 'extract-syndrome',
      input: 'q',
      output: 'q1',
      syndrome: 's',
      bits: 6,
      duration: 1,
    },
    { id: 'cor', kind: 'correct', input: 'q1', syndrome: 's', output: 'q2', duration: 1 },
    { id: 'end', kind: 'measure', input: 'q2', outputBit: 'b', duration: 1 },
  ];
  const result = schedule({
    codes: [code, other],
    operations,
    returnedLogicalValues: [],
    maxSerialStates: 100,
  });
  assert.equal(result.earliest.report.peakPhysicalQubits, 27);
  assert.equal(result.serial.report.peakPhysicalQubits, 27);
  assert.equal(result.peakResourceLower, 27);
});
