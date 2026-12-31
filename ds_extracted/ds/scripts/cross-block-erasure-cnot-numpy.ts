import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  replayCrossBlockErasureCnot,
  replayPostCnotDoubleLoss,
} from '../src/research/cross-block-erasure-cnot-replay.js';
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./cross-block-erasure-cnot-numpy.py', import.meta.url))],
  { encoding: 'utf8', timeout: 60_000 },
);
assert.equal(run.status, 0, run.stderr);
const ref = JSON.parse(run.stdout) as { single: number[][]; double: number[] };
const exact = (f: { numerator: string; denominator: string }) =>
  Number(f.numerator) / Number(f.denominator);
let i = 0,
  maxError = 0;
for (const erasedBlock of ['control', 'target'] as const)
  for (const timing of ['before', 'after'] as const)
    for (let site = 0; site < 4; site++) {
      const got = replayCrossBlockErasureCnot({ erasedBlock, site, timing });
      const row = ref.single[i++]!;
      maxError = Math.max(
        maxError,
        Math.abs(exact(got.correctedEntanglementFidelity) - row[0]!),
        Math.abs(exact(got.fixedRepresentativeWithoutRemoteFlagEntanglementFidelity) - row[1]!),
      );
    }
i = 0;
for (let a = 0; a < 4; a++)
  for (let b = 0; b < 4; b++) {
    assert.equal(replayPostCnotDoubleLoss(a, b).allCorrectedKrausScalarLogicalCnot, true);
    maxError = Math.max(maxError, Math.abs(ref.double[i++]! - 1));
  }
assert.ok(maxError < 1e-12);
console.log(
  JSON.stringify(
    { singleCases: ref.single.length, doubleCases: ref.double.length, maxError },
    null,
    2,
  ),
);
