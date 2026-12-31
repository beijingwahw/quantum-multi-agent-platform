import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyAuxiliaryStarGate,
  type AuxiliaryStarGateRequest,
} from '../src/research/auxiliary-star-gate-certificate.js';
const q = (rationalNumerator: number, sqrt2Numerator = 0, denominator = 1) => ({
  rationalNumerator,
  sqrt2Numerator,
  denominator,
});
const exact = (a: string, b = '0', d = '1') => ({
  rationalNumerator: a,
  sqrt2Numerator: b,
  denominator: d,
});
const base: AuxiliaryStarGateRequest = {
  contextId: 'bright-reflection',
  coupling110: q(1),
  coupling111: q(1),
  target: 'toffoli',
  correction: 'none',
  maxIntegerBits: 256,
};
test('paper equal-coupling reflection is controlled minus-X: a global pi phase cannot repair the spectator-relative sign', () => {
  const raw = certifyAuxiliaryStarGate(base),
    global = certifyAuxiliaryStarGate({ ...base, correction: 'global-pi' }),
    local = certifyAuxiliaryStarGate({ ...base, correction: 'control-pair-cz' });
  assert.deepEqual(raw.rawActiveMatrix, [
    [exact('0'), exact('-1')],
    [exact('-1'), exact('0')],
  ]);
  for (const r of [raw, global]) {
    assert.equal(r.computationalEquivalentUpToGlobalPhase, false);
    assert.equal(r.phaseSensitiveSuperpositionFidelity, '0');
    assert.deepEqual(r.entanglementFidelity, exact('1', '0', '4'));
  }
  assert.equal(local.computationalEquivalentUpToGlobalPhase, true);
  assert.deepEqual(local.entanglementFidelity, exact('1'));
  assert.equal(local.extraControlPairCZGates, 1);
  const relative = certifyAuxiliaryStarGate({ ...base, coupling111: q(-1) });
  assert.equal(relative.computationalEquivalentUpToGlobalPhase, true);
  assert.equal(relative.extraControlPairCZGates, 0);
});
test('CCZ active basis phase is exact without extra correction; CCH needs controlled sign for the positive paper ratio', () => {
  const ccz = certifyAuxiliaryStarGate({ ...base, coupling110: q(0), target: 'ccz' });
  assert.equal(ccz.computationalEquivalentUpToGlobalPhase, true);
  const cch = { ...base, target: 'cch' as const, coupling110: q(1, 1), coupling111: q(1) };
  const raw = certifyAuxiliaryStarGate(cch);
  assert.equal(raw.oppositeActiveSignDespiteSpectatorMatch, true);
  assert.deepEqual(raw.rawActiveMatrix, [
    [exact('0', '-1', '2'), exact('0', '-1', '2')],
    [exact('0', '-1', '2'), exact('0', '1', '2')],
  ]);
  assert.equal(
    certifyAuxiliaryStarGate({ ...cch, correction: 'control-pair-cz' })
      .computationalEquivalentUpToGlobalPhase,
    true,
  );
  assert.equal(
    certifyAuxiliaryStarGate({ ...cch, coupling110: q(1), coupling111: q(-1, -1) })
      .computationalEquivalentUpToGlobalPhase,
    true,
  );
});
test('arbitrary relative coupling magnitude is not automatically a target gate; zero and malformed inputs fail closed', () => {
  const r = certifyAuxiliaryStarGate({ ...base, coupling110: q(2), coupling111: q(1) });
  assert.equal(r.computationalEquivalentUpToGlobalPhase, false);
  assert.equal(r.oppositeActiveSignDespiteSpectatorMatch, false);
  assert.deepEqual(r.rawActiveMatrix, [
    [exact('-3', '0', '5'), exact('-4', '0', '5')],
    [exact('-4', '0', '5'), exact('3', '0', '5')],
  ]);
  assert.throws(
    () => certifyAuxiliaryStarGate({ ...base, coupling110: q(0), coupling111: q(0) }),
    /nonzero/,
  );
  assert.throws(
    () => certifyAuxiliaryStarGate({ ...base, coupling110: q(1, 0, -1) }),
    /denominator/,
  );
  assert.throws(() => certifyAuxiliaryStarGate({ ...base, maxIntegerBits: 1 }), /budget/);
});
