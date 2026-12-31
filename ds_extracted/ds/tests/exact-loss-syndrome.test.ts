import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateExactLossSyndrome,
  type ExactLossSyndromeRequest,
} from '../src/research/exact-loss-syndrome.js';
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const fixture: ExactLossSyndromeRequest = {
  contextId: 'dem',
  sourceDemDigest: 'source',
  independenceModel: 'declared-independent-background-and-flags',
  detectorIds: ['d1', 'd2'],
  logicalIds: ['L'],
  mechanisms: [
    { id: 'a', detectorIds: ['d1'], logicalIds: ['L'], background: p('0', '1') },
    { id: 'b', detectorIds: ['d2'], logicalIds: [], background: p('0', '1') },
  ],
  flags: [
    {
      contextId: 'dem',
      flagId: 'atom',
      classes: [
        { id: 'A', mechanisms: ['a'], exactProbability: p('1', '2') },
        { id: 'B', mechanisms: ['b'], exactProbability: p('1', '2') },
      ],
    },
  ],
  observedDetectors: ['d1'],
  maxStates: 128,
  maxWork: 10000,
  maxRationalBits: 64,
};
test('exact syndrome oracle excludes impossible loss classes and separates logical posterior from syndrome', () => {
  const r = evaluateExactLossSyndrome(fixture);
  assert.equal(r.status, 'conditioned');
  assert.deepEqual(r.evidenceProbability, p('1', '4'));
  assert.deepEqual(r.logicalPosteriors, [{ word: '1', probability: p('1', '1') }]);
  assert.deepEqual(r.mapConditionalRisk, p('0', '1'));
  const impossible = evaluateExactLossSyndrome({ ...fixture, observedDetectors: ['d1', 'd2'] });
  assert.equal(impossible.status, 'impossible-syndrome');
  assert.equal(impossible.logicalPosteriors, null);
  assert.equal(impossible.modelDigest, r.modelDigest);
  const background = evaluateExactLossSyndrome({
    ...fixture,
    flags: [],
    mechanisms: [
      { ...fixture.mechanisms[0]!, logicalIds: [], background: p('1', '10') },
      {
        ...fixture.mechanisms[1]!,
        detectorIds: ['d1'],
        logicalIds: ['L'],
        background: p('1', '5'),
      },
    ],
  });
  assert.deepEqual(background.logicalPosteriors, [
    { word: '0', probability: p('4', '13') },
    { word: '1', probability: p('9', '13') },
  ]);
  assert.deepEqual(background.mapConditionalRisk, p('4', '13'));
});
test('uniform image of dependent signatures uses rank rather than raw generator count', () => {
  const mechanisms = [fixture.mechanisms[0]!, { ...fixture.mechanisms[0]!, id: 'b' }];
  const flag = {
    contextId: 'dem',
    flagId: 'atom',
    classes: [{ id: 'same', mechanisms: ['a', 'b'], exactProbability: p('1', '1') }],
  };
  const r = evaluateExactLossSyndrome({ ...fixture, mechanisms, flags: [flag] });
  assert.equal(r.stateCount, 2);
  assert.deepEqual(r.evidenceProbability, p('1', '2'));
  const two = evaluateExactLossSyndrome({
    ...fixture,
    mechanisms,
    flags: [flag, { ...flag, flagId: 'other' }],
  });
  assert.deepEqual(two.evidenceProbability, p('1', '2'));
  assert.deepEqual(two.logicalPosteriors, r.logicalPosteriors);
  const limited = evaluateExactLossSyndrome({ ...fixture, maxStates: 1 });
  assert.equal(limited.status, 'budget-exceeded');
  assert.equal(limited.budgetReason, 'states');
  assert.equal(limited.logicalPosteriors, null);
  assert.throws(
    () => evaluateExactLossSyndrome({ ...fixture, flags: [{ ...flag, contextId: 'stale' }] }),
    /context/,
  );
});
test('small exact oracle agrees with independent exhaustive categorical and Bernoulli enumeration', () => {
  let seed = 0xab29;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let trial = 0; trial < 30; trial++) {
    const weights = Array.from({ length: 3 }, () => random(4)),
      signatures = Array.from({ length: 3 }, () => random(8));
    const members = [
      Array.from({ length: 3 }, (_, i) => i).filter(() => random(2) === 0),
      Array.from({ length: 3 }, (_, i) => i).filter(() => random(2) === 0),
    ];
    const observed = random(4);
    const ops = signatures.map((s, i) => ({
      id: String(i),
      detectorIds: ['d1', 'd2'].filter((_, j) => s & (1 << j)),
      logicalIds: s & 4 ? ['L'] : [],
      background: p(String(weights[i]!), '4'),
    }));
    const flags = [
      {
        contextId: 'dem',
        flagId: 'f',
        classes: members.map((m, i) => ({
          id: String(i),
          mechanisms: m.map(String),
          exactProbability: p('1', '2'),
        })),
      },
    ];
    const r = evaluateExactLossSyndrome({
      ...fixture,
      mechanisms: ops,
      flags,
      observedDetectors: ['d1', 'd2'].filter((_, i) => observed & (1 << i)),
    });
    const counts = [0n, 0n];
    let all = 0n;
    for (let b = 0; b < 8; b++) {
      let mass = 1n,
        mask = 0;
      for (let j = 0; j < 3; j++) {
        const bit = b & (1 << j);
        mass *= BigInt(bit ? weights[j]! : 4 - weights[j]!);
        if (bit) mask ^= signatures[j]!;
      }
      for (const cls of members)
        for (let f = 0; f < 1 << cls.length; f++) {
          let net = mask;
          for (let j = 0; j < cls.length; j++) if (f & (1 << j)) net ^= signatures[cls[j]!]!;
          const w = mass * BigInt(2 ** (3 - cls.length));
          all += w;
          if ((net & 3) === observed) counts[net >> 2]! += w;
        }
    }
    const evidence = counts[0]! + counts[1]!;
    assert.equal(
      BigInt(r.evidenceProbability!.numerator) * all,
      evidence * BigInt(r.evidenceProbability!.denominator),
    );
    if (evidence === 0n) {
      assert.equal(r.status, 'impossible-syndrome');
      continue;
    }
    for (let j = 0; j < 2; j++) {
      const record =
        r.logicalPosteriors!.find((c) => c.word === String(j))?.probability ?? p('0', '1');
      assert.equal(BigInt(record.numerator) * evidence, counts[j]! * BigInt(record.denominator));
    }
  }
});
