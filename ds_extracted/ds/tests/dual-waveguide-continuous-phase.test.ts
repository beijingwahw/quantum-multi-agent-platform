import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyContinuousDualWaveguidePhase as continuous } from '../src/research/dual-waveguide-continuous-phase.js';
import { certifyDualWaveguideCavityScattering as exact } from '../src/research/dual-waveguide-cavity-scattering.js';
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
};
test('arbitrarily small but nonzero angular coupling to a dark pole yields transparency, exactly inactive position does not', () => {
  const x = continuous({ ...o, phaseOverPi: f(1, 1000000) });
  assert.equal(x.responseRegime, 'active-dark-pole');
  assert.deepEqual(x.transmissionProbability, { lower: r('1'), upper: r('1') });
  const y = continuous({ ...o, phaseOverPi: f(1) });
  assert.equal(y.responseRegime, 'inactive-dark-pole');
  assert.deepEqual(y.reflectionProbability, { lower: r('1'), upper: r('1') });
});
test('quarter-pi special cases reproduce exact rational response, including passive leakage', () => {
  for (let p = 1; p <= 7; p++) {
    const model = {
      ...o,
      freeSpaceDecay: f(1, 20),
      mirrorDimerCoupling: f(2, 3),
      incidentDetuning: f(1, 7),
    };
    const x = continuous({ ...model, phaseOverPi: f(p, 4) }),
      y = exact({ ...model, phaseQuarterPi: p });
    assert.deepEqual(x.reflectionProbability, {
      lower: y.reflectionProbability,
      upper: y.reflectionProbability,
    });
    assert.deepEqual(x.transmissionProbability, {
      lower: y.transmissionProbability,
      upper: y.transmissionProbability,
    });
    assert.deepEqual(x.probabilityOutsideAuxiliaryPorts, {
      lower: y.probabilityOutsideAuxiliaryPorts,
      upper: y.probabilityOutsideAuxiliaryPorts,
    });
  }
});
test('arbitrary angle enclosures keep sin² and cos² complementary and are symmetric under phase reflection', () => {
  const model = {
    ...o,
    freeSpaceDecay: f(1, 20),
    mirrorDimerCoupling: f(2, 3),
    incidentDetuning: f(1, 7),
  };
  const x = continuous({ ...model, phaseOverPi: f(1, 3) }),
    y = continuous({ ...model, phaseOverPi: f(5, 3) });
  assert.deepEqual(x.sineSquared, y.sineSquared);
  assert.deepEqual(x.reflectionProbability, y.reflectionProbability);
  assert.equal(x.passivityVerified, true);
  assert.throws(() => continuous({ ...model, phaseOverPi: f(2) }), /context/);
});
