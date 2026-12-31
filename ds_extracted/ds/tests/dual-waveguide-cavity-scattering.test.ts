import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyDualWaveguideCavityScattering as cert } from '../src/research/dual-waveguide-cavity-scattering.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const o = {
  cavityWaveguideDecay: f(1),
  freeSpaceDecay: f(0),
  probeCavityWaveguideDecay: f(1, 10),
  probeAuxiliaryWaveguideDecay: f(2),
  mirrorDimerCoupling: f(0),
  probeDetuning: f(0),
  incidentDetuning: f(0),
  phaseQuarterPi: 2,
};
test('the dark cavity pole is exact transparency at a quarter wavelength, not a singular eigenvector calculation', () => {
  const x = cert(o);
  assert.equal(x.exactTransparencyZero, true);
  assert.equal(x.antisymmetricFeedbackActive, true);
  assert.equal(x.symmetricFeedbackActive, false);
  assert.deepEqual(x.reflectionProbability, r('0'));
  assert.deepEqual(x.transmissionProbability, r('1'));
  assert.deepEqual(x.probabilityOutsideAuxiliaryPorts, r('0'));
  const y = cert({ ...o, phaseQuarterPi: 4 });
  assert.equal(y.antisymmetricFeedbackActive, false);
  assert.equal(y.symmetricFeedbackActive, true);
  assert.deepEqual(y.reflectionProbability, r('1'));
  assert.deepEqual(y.transmissionProbability, r('0'));
});
test('uncoupled probe at resonance reflects exactly, while a nonzero free-space decay leaves an explicit missing probability', () => {
  const x = cert({ ...o, probeCavityWaveguideDecay: f(0) });
  assert.deepEqual(x.reflectionProbability, r('1'));
  assert.deepEqual(x.transmissionProbability, r('0'));
  const y = cert({ ...o, probeCavityWaveguideDecay: f(0), freeSpaceDecay: f(1) });
  assert.deepEqual(y.reflectionProbability, r('4', '9'));
  assert.deepEqual(y.transmissionProbability, r('1', '9'));
  assert.deepEqual(y.probabilityOutsideAuxiliaryPorts, r('4', '9'));
});
test('at cavity block exceptional point the exact resolvent remains finite, but does not imply a resolvable doublet', () => {
  const x = cert({ ...o, mirrorDimerCoupling: f(1), freeSpaceDecay: f(1, 20), phaseQuarterPi: 1 });
  assert.equal(x.antisymmetricRegime, 'exceptional-point');
  assert.equal(x.passivityVerified, true);
  assert.equal(x.nonHermitianPoleSplittingDoesNotCertifyMeasuredDoublet, true);
  assert.equal(x.hardwareAdvantageClaimAllowed, false);
  assert.deepEqual(x.sineSquared, r('1', '2'));
});
test('only physical passive parameters and declared exact intracavity positions are admitted', () => {
  assert.throws(() => cert({ ...o, phaseQuarterPi: 0 }), /context/);
  assert.throws(() => cert({ ...o, freeSpaceDecay: f(-1) }), /context/);
  assert.throws(() => cert({ ...o, probeAuxiliaryWaveguideDecay: f(0) }), /context/);
});
