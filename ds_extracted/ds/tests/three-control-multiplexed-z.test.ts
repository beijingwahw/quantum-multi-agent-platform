import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileThreeControlMultiplexedZ,
  czzdRecursiveNativeCallBound,
} from '../src/research/three-control-multiplexed-z.js';
test('closed six-call Walsh schedule reserves the native count only with explicit parallel support', () => {
  const r = compileThreeControlMultiplexedZ({
    angleNumerators: [1, -2, 3, -4, 5, 6, -7, 8],
    denominator: 17,
    independentlyTunableTargetZz: true,
  });
  assert.equal(r.reservedNativeParallelCalls, 6);
  assert.equal(r.serialTargetPairCallsInSameConstruction, 10);
  assert.equal(r.verifiedBranches, 16);
  assert.equal(
    compileThreeControlMultiplexedZ({
      angleNumerators: Array(8).fill(0) as number[],
      denominator: 1,
      independentlyTunableTargetZz: false,
    }).reservedNativeParallelCalls,
    null,
  );
  assert.throws(
    () =>
      compileThreeControlMultiplexedZ({
        angleNumerators: [1],
        denominator: 1,
        independentlyTunableTargetZz: true,
      }),
    /eight/,
  );
});
test('96 angle tables match independent high-level computational-basis phase replay, including relative signs', () => {
  let rng = 616;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let trial = 0; trial < 96; trial++) {
    const angles = Array.from({ length: 8 }, () => draw(63) - 31),
      den = 1 + draw(29);
    const r = compileThreeControlMultiplexedZ({
      angleNumerators: angles,
      denominator: den,
      independentlyTunableTargetZz: true,
    });
    for (let basis = 0; basis < 16; basis++) {
      const control = basis & 7,
        original = (basis >>> 3) & 1;
      let bit = original,
        re = 1,
        im = 0;
      const rotate = (theta: number) => {
        const c = Math.cos(theta),
          s = Math.sin(theta),
          next = re * c - im * s;
        im = re * s + im * c;
        re = next;
      };
      for (const step of r.steps) {
        const sign = bit === 0 ? 1 : -1;
        if (step.kind === 'local-z')
          rotate((sign * Math.PI * Number(step.numerator)) / Number(r.denominator));
        else if (step.kind === 'parallel-target-zz') {
          for (const [i, c] of step.controls.entries())
            rotate(
              (sign * ((control >>> c) & 1 ? -1 : 1) * Math.PI * Number(step.angleNumerators[i]!)) /
                Number(r.denominator),
            );
        } else {
          let count = 0;
          for (let i = 0; i < 3; i++) if (control & step.controlMask & (1 << i)) count++;
          bit ^= count % 2;
        }
      }
      assert.equal(bit, original);
      const expected = ((Math.PI * angles[control]!) / den) * (original === 0 ? 1 : -1);
      assert.ok(Math.hypot(re - Math.cos(expected), im - Math.sin(expected)) < 1e-13);
    }
  }
});

test('exact recursive native call ledger charges global phase restoration and verifies closed-form count', () => {
  for (const [i, expected] of [8, 48, 223, 950, 3917].entries())
    assert.equal(czzdRecursiveNativeCallBound(i + 3).constructionCalls, String(expected));
  assert.equal(czzdRecursiveNativeCallBound(8).phaseCorrectionCalls, '0');
  assert.equal(czzdRecursiveNativeCallBound(9).phaseCorrectionCalls, '72');
  for (let n = 3; n <= 128; n++) {
    const r = czzdRecursiveNativeCallBound(n);
    assert.ok(BigInt(r.constructionCalls) <= BigInt(r.closedFormUpperBound));
  }
  assert.throws(() => czzdRecursiveNativeCallBound(2), /qubits/);
});
