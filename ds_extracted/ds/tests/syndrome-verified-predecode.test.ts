import { assessPredecodeModelRisk } from '../src/research/predecode-model-risk.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeDetectorModel,
  type ComposedDetectorModelRequest,
} from '../src/research/composed-detector-model.js';
import {
  syndromeVerifiedPredecode,
  type SyndromePredecodeRequest,
} from '../src/research/syndrome-verified-predecode.js';

type Fault = { d: readonly string[]; l: readonly string[]; p?: number };
function dem(faults: readonly Fault[]): ComposedDetectorModelRequest {
  const identity = { id: 'component', digest: 'circuit-v1' };
  return {
    contextId: 'fixture',
    independenceModel: 'declared-independent-bernoulli-faults',
    expectedComponents: [identity],
    components: [
      {
        ...identity,
        contextId: 'fixture',
        fragments: faults.map((f, i) => ({ faultId: 'f' + i, detectorIds: f.d, logicalIds: f.l })),
      },
    ],
    declaredDetectors: ['a', 'b', 'c'],
    declaredLogicalObservables: ['L', 'R'],
    faults: faults.map((f, i) => ({ id: 'f' + i, numerator: f.p ?? 1, denominator: 2 })),
    maxFragments: 100,
    maxRationalBits: 512,
  };
}
function context(
  model: ComposedDetectorModelRequest,
  observedDetectors: readonly string[],
  posteriors?: readonly number[],
): SyndromePredecodeRequest {
  const c = composeDetectorModel(model);
  return {
    model,
    expectedModelDigest: c.modelDigest,
    executionId: 'run',
    observedDetectors,
    posteriors: posteriors ?? c.mechanisms.map(() => 0.1),
    eligibleRepairIndices: c.mechanisms.flatMap((m, i) =>
      m.probability.numerator !== '0' && m.probability.numerator !== m.probability.denominator
        ? [i]
        : [],
    ),
    maxRepairFlips: 8,
    maxRepairCandidates: 10000,
  };
}

test('zero full syndrome does not determine a logical label when equal detector columns differ on logical action', () => {
  const o = context(
    dem([
      { d: ['a'], l: [] },
      { d: ['a'], l: ['L'] },
    ]),
    ['a'],
    [0.9, 0.1],
  );
  const r = syndromeVerifiedPredecode(o);
  assert.equal(r.fullSyndromeVerified, true);
  assert.equal(r.logicalAmbiguityDimension, 1);
  assert.equal(r.status, 'defer-logical-ambiguity');
  assert.equal(
    syndromeVerifiedPredecode({ ...o, allowSyndromeOnlyCommit: true }).status,
    'commit-syndrome-only-provisional',
  );
  assert.equal(r.logicalMAPCertified, false);
});
test('repair must replay the full DEM, not just cancel the initially fired detector', () => {
  const o = context(
    dem([
      { d: ['a', 'b'], l: ['L'] },
      { d: ['b'], l: ['R'] },
    ]),
    ['a'],
  );
  const r = syndromeVerifiedPredecode(o);
  assert.equal(r.fullSyndromeVerified, true);
  assert.equal(r.status, 'commit-logical-unique-under-model');
  assert.deepEqual(r.candidateLogicalPrediction, ['L', 'R']);
  assert.equal(r.repairIndices?.length, 2);
  assert.equal(syndromeVerifiedPredecode({ ...o, maxRepairFlips: 1 }).status, 'defer-unrepaired');
  assert.equal(
    syndromeVerifiedPredecode({ ...o, maxRepairCandidates: 1 }).status,
    'defer-repair-budget',
  );
  assert.equal(
    syndromeVerifiedPredecode({ ...o, observedDetectors: ['c'] }).status,
    'defer-impossible-syndrome',
  );
});
test('deterministic zero and one mechanisms are constrained independent of neural posteriors', () => {
  const model = dem([
    { d: ['a'], l: ['L'], p: 2 },
    { d: ['b'], l: ['R'], p: 0 },
  ]);
  const o = context(model, ['a'], [0, 1]);
  const r = syndromeVerifiedPredecode(o);
  assert.equal(r.status, 'commit-logical-unique-under-model');
  assert.deepEqual(r.candidateLogicalPrediction, ['L']);
  assert.equal(r.stochasticDetectorRank, 0);
  assert.equal(
    syndromeVerifiedPredecode({ ...o, observedDetectors: ['a', 'b'] }).status,
    'defer-impossible-syndrome',
  );
  assert.throws(
    () => syndromeVerifiedPredecode({ ...o, eligibleRepairIndices: [0] }),
    /stochastic/,
  );
});
test('64 independent exhaustive support censuses verify possible syndrome and exact logical affine cardinality', () => {
  let seed = 691;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  const ds = ['a', 'b', 'c'],
    ls = ['L', 'R'];
  for (let j = 0; j < 64; j++) {
    const model = dem(
      Array.from({ length: 1 + rng(7) }, () => ({
        d: ds.filter(() => rng(2) === 1),
        l: ls.filter(() => rng(2) === 1),
        p: rng(3),
      })),
    );
    const obs = ds.filter(() => rng(2) === 1),
      c = composeDetectorModel(model),
      o = context(
        model,
        obs,
        c.mechanisms.map(() => rng(101) / 100),
      );
    const words = new Set<string>();
    for (let state = 0; state < 2 ** c.mechanisms.length; state++) {
      const d = new Set<string>(),
        l = new Set<string>();
      let admitted = true;
      const xor = (set: Set<string>, values: readonly string[]) => {
        for (const v of values) {
          if (set.has(v)) set.delete(v);
          else set.add(v);
        }
      };
      for (let i = 0; i < c.mechanisms.length; i++) {
        const m = c.mechanisms[i]!,
          on = (state & (1 << i)) !== 0;
        if (
          (on && m.probability.numerator === '0') ||
          (!on && m.probability.numerator === m.probability.denominator)
        ) {
          admitted = false;
          break;
        }
        if (on) {
          xor(d, m.detectorIds);
          xor(l, m.logicalIds);
        }
      }
      if (admitted && JSON.stringify([...d].sort()) === JSON.stringify(obs))
        words.add(JSON.stringify([...l].sort()));
    }
    const r = syndromeVerifiedPredecode(o);
    assert.equal(r.syndromePossibleUnderDeclaredIndependentSupport, words.size > 0, 'case ' + j);
    if (words.size) {
      assert.equal(2 ** r.logicalAmbiguityDimension, words.size, 'case ' + j);
      assert.ok(r.fullSyndromeVerified, 'case ' + j);
      assert.ok(words.has(JSON.stringify(r.candidateLogicalPrediction)));
    } else assert.equal(r.status, 'defer-impossible-syndrome');
  }
});
test('digest, full detector universe and posterior/repair identity are hard context gates', () => {
  const o = context(dem([{ d: ['a'], l: ['L'] }]), ['a']);
  assert.throws(() => syndromeVerifiedPredecode({ ...o, expectedModelDigest: 'fake' }), /context/);
  assert.throws(
    () => syndromeVerifiedPredecode({ ...o, observedDetectors: ['a', 'a'] }),
    /duplicate/,
  );
  assert.throws(
    () => syndromeVerifiedPredecode({ ...o, observedDetectors: ['absent'] }),
    /Unknown/,
  );
  assert.throws(() => syndromeVerifiedPredecode({ ...o, posteriors: [NaN] }), /posterior/);
  assert.throws(
    () => syndromeVerifiedPredecode({ ...o, eligibleRepairIndices: [0, 0] }),
    /distinct/,
  );
});

test('exact model risk gate rejects a syndrome-valid rare logical class and admits only a common exact threshold', () => {
  const base = dem([
    { d: ['a'], l: [] },
    { d: ['a'], l: ['L'] },
  ]);
  const model = {
    ...base,
    faults: [
      { id: 'f0', numerator: 1, denominator: 5 },
      { id: 'f1', numerator: 4, denominator: 5 },
    ],
  };
  const posteriors = composeDetectorModel(model).mechanisms.map((m) =>
    m.logicalIds.length === 0 ? 0.9 : 0.1,
  );
  const predecode = context(model, ['a'], posteriors),
    bounds = {
      maxStates: 8,
      maxWork: 100,
      maximumConditionalLogicalRisk: { numerator: 1, denominator: 10 },
    };
  const wrong = assessPredecodeModelRisk({ predecode, ...bounds });
  assert.equal(wrong.status, 'defer-logical-risk');
  assert.deepEqual(wrong.candidateConditionalRisk, { numerator: '16', denominator: '17' });
  assert.deepEqual(wrong.excessRiskOverMAP, { numerator: '15', denominator: '17' });
  const right = assessPredecodeModelRisk({
    predecode: { ...predecode, posteriors: posteriors.map((p) => 1 - p) },
    ...bounds,
  });
  assert.equal(right.status, 'commit-declared-model-risk');
  assert.deepEqual(right.candidateConditionalRisk, { numerator: '1', denominator: '17' });
  assert.equal(right.empiricalLogicalErrorCertified, false);
  assert.equal(
    assessPredecodeModelRisk({ predecode, ...bounds, maxStates: 1 }).status,
    'defer-model-budget',
  );
  assert.equal(
    assessPredecodeModelRisk({
      predecode: { ...predecode, posteriors: [0.1, 0.1], maxRepairFlips: 0 },
      ...bounds,
    }).status,
    'defer-no-verified-candidate',
  );
});
