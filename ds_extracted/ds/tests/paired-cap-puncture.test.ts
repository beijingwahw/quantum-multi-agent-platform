import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { constructPairedCapPunctures } from '../src/research/paired-cap-puncture.js';
test('new deterministic 94-output candidate has correct 592 inputs but exact distance two, not the published eight', () => {
  const r = constructPairedCapPunctures(47, 10_000_000);
  assert.equal(r.fullRank, 140);
  assert.equal(r.punctureRank, 94);
  assert.equal(r.physicalInputs, 592);
  assert.equal(r.logicalOutputs, 94);
  assert.equal(r.selectedY.length, 47);
  assert.equal(new Set(r.selectedY.map((x) => x.join(','))).size, 47);
  assert.deepEqual(r.zDistance, { lower: 2, upper: 2 });
  assert.deepEqual(r.lowWeightWitness?.coordinates, [
    [5, 6, 0, 0],
    [6, 6, 0, 0],
  ]);
  assert.ok(r.lowWeightWitness?.logicalResponse.some((v) => v !== 0));
});
test('smaller candidate completes complete weight-one/two census without claiming full distance', () => {
  const r = constructPairedCapPunctures(4, 10_000_000);
  assert.equal(r.punctureRank, 8);
  assert.equal(r.physicalInputs, 678);
  assert.deepEqual(r.zDistance, { lower: 3, upper: 6 });
  assert.equal(r.lowWeightWitness, null);
});
test('work exhaustion, invalid count and count beyond smaller RM rank fail closed', () => {
  assert.throws(() => constructPairedCapPunctures(47, 10), /work budget/);
  assert.throws(() => constructPairedCapPunctures(57, 1000), /bounds/);
  assert.throws(() => constructPairedCapPunctures(0, 1000), /bounds/);
});

test('seeded independent candidate achieves a reproducible complete weight-three exclusion, not a distance-eight assertion', () => {
  const r = constructPairedCapPunctures(47, 100_000_000, 1, 3);
  assert.equal(r.selectionSeed, 1);
  assert.equal(r.punctureRank, 94);
  assert.equal(r.physicalInputs, 592);
  assert.deepEqual(r.zDistance, { lower: 4, upper: 4 });
  assert.equal(r.lowWeightWitness, null);
  assert.throws(() => constructPairedCapPunctures(47, 100_000, 1, 3), /work budget/);
});

test('affine line occupancy cap constructs a distinct full-size rank-certified candidate with explicit upper witness', () => {
  const r = constructPairedCapPunctures(47, 20_000_000, 1, 2, 1_100_000, 3);
  assert.equal(r.physicalInputs, 592);
  assert.equal(r.punctureRank, 94);
  assert.equal(r.heaviestLine, 3);
  assert.equal(r.lineUpperWitness.weight, 8);
  assert.ok(r.lineUpperWitness.logicalResponse.some((v) => v !== 0));
  assert.ok(r.zDistance.lower >= 3);
});

test('directed-swap fixture independently replays 94 punctures and a three-per-line cap', () => {
  const f = JSON.parse(
    readFileSync(
      new URL('../scripts/fixtures/paired-cap-directed-seed6.json', import.meta.url),
      'utf8',
    ),
  ) as { selectedY: number[][] };
  const r = constructPairedCapPunctures(47, 20_000_000, undefined, 2, 1_100_000, 3, f.selectedY);
  assert.equal(r.selectionMode, 'explicit');
  assert.equal(r.punctureRank, 94);
  assert.equal(r.heaviestLine, 3);
  assert.equal(r.physicalInputs, 592);
  assert.equal(r.lineUpperWitness.weight, 8);
  assert.throws(
    () =>
      constructPairedCapPunctures(2, 1000000, undefined, 2, 1000, 3, [
        [0, 0, 0],
        [0, 0, 0],
      ]),
    /explicit/,
  );
});

test('recorded complete directed proof is bound to the exact fixture and sublogarithmic arithmetic', () => {
  const bytes = readFileSync(
    new URL('../scripts/fixtures/paired-cap-directed-seed6.json', import.meta.url),
  );
  const c = JSON.parse(
    readFileSync(
      new URL('../scripts/fixtures/paired-cap-directed-certificate.json', import.meta.url),
      'utf8',
    ),
  ) as {
    fixtureSha256: string;
    physicalInputs: number;
    logicalOutputs: number;
    candidateZDistance: { lower: number; upper: number };
    exactSublogInequality: { lhs: number; rhs: number };
    weightSix: { status: string; entries: number; compared: number };
    gammaUpper: number;
  };
  assert.equal(createHash('sha256').update(bytes).digest('hex'), c.fixtureSha256);
  assert.deepEqual(c.candidateZDistance, { lower: 7, upper: 8 });
  assert.deepEqual(c.exactSublogInequality, {
    lhs: c.physicalInputs,
    rhs: c.logicalOutputs * c.candidateZDistance.lower,
  });
  assert.ok(c.exactSublogInequality.lhs < c.exactSublogInequality.rhs);
  assert.equal(c.weightSix.status, 'excluded');
  assert.equal(c.weightSix.entries, 154032480);
  assert.equal(c.weightSix.compared, 1942062279);
  assert.ok(Math.abs(c.gammaUpper - Math.log(592 / 94) / Math.log(7)) < 1e-12);
});
