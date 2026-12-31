import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  replayCrossBlockErasureCnot,
  replayPostCnotDoubleLoss,
} from '../src/research/cross-block-erasure-cnot-replay.js';
test('all sixteen single-loss positions/timings exactly recover the logical CNOT matrix columns', () => {
  let counterexamples = 0;
  for (const erasedBlock of ['control', 'target'] as const)
    for (const timing of ['before', 'after'] as const)
      for (let site = 0; site < 4; site++) {
        const got = replayCrossBlockErasureCnot({ erasedBlock, site, timing });
        assert.equal(got.allCorrectedKrausScalarLogicalCnot, true);
        assert.deepEqual(got.correctedEntanglementFidelity, { numerator: '1', denominator: '1' });
        if (
          got.fixedRepresentativeWithoutRemoteFlagEntanglementFidelity.numerator !==
          got.fixedRepresentativeWithoutRemoteFlagEntanglementFidelity.denominator
        )
          counterexamples++;
        if (timing === 'after')
          assert.deepEqual(got.fixedRepresentativeWithoutRemoteFlagEntanglementFidelity, {
            numerator: '1',
            denominator: '1',
          });
      }
  assert.equal(counterexamples, 4);
});
test('unknown site and unsupported fault timing cannot become a certificate', () => {
  assert.throws(
    () => replayCrossBlockErasureCnot({ erasedBlock: 'control', site: 4, timing: 'before' }),
    /fixture/,
  );
});

test('the 16 two-block known postgate loss patterns remain recoverable on entangled logical states', () => {
  for (let controlSite = 0; controlSite < 4; controlSite++)
    for (let targetSite = 0; targetSite < 4; targetSite++)
      assert.equal(
        replayPostCnotDoubleLoss(controlSite, targetSite).allCorrectedKrausScalarLogicalCnot,
        true,
      );
});
