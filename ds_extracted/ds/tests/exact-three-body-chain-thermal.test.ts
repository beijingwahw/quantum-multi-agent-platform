import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateExactThreeBodyChainThermal,
  type ExactThreeBodyChainThermalRequest,
} from '../src/research/exact-three-body-chain-thermal.js';
import { verifyExactThreeBodyChainThermal } from '../src/research/exact-three-body-chain-thermal-replay.js';
test('exact rational-base chain partition, mean and every weighted rank agree with brute force', () => {
  const chain = {
      fields: [1, -1, 0],
      nearestCouplings: [1, -1],
      nextNearestCouplings: [1],
      tripletCouplings: [-1],
      maximumTransitions: 10000,
    },
    biasPriorWeights = [
      [1, 2],
      [2, 1],
      [1, 1],
    ] as const;
  const base: ExactThreeBodyChainThermalRequest = {
    chain,
    boltzmannBase: { numerator: 1, denominator: 2 },
    biasPriorWeights,
    exactRanks: [],
    maximumLocalEnergyRange: 16,
    maximumIntegerBits: 1024,
    maximumWork: 100000,
  };
  const p = evaluateExactThreeBodyChainThermal(base);
  assert.ok(p.certificate);
  const total = BigInt(p.certificate.integerPartitionWeight);
  assert.ok(total <= 10000n);
  const records: Array<{ spins: number[]; energy: bigint; bias: bigint }> = [];
  for (let k = 0; k < 8; k++) {
    const s = Array.from({ length: 3 }, (_, i) => (k & (1 << (2 - i)) ? 1 : -1));
    const e = s[0]! - s[1]! + s[0]! * s[1]! - s[1]! * s[2]! + s[0]! * s[2]! - s[0]! * s[1]! * s[2]!;
    records.push({
      spins: s,
      energy: BigInt(e),
      bias: BigInt(biasPriorWeights.reduce((w, v, i) => w * v[s[i] === -1 ? 0 : 1], 1)),
    });
  }
  const min = records.reduce((x, y) => (x < y.energy ? x : y.energy), records[0]!.energy),
    raw = records.map((x) => ({
      ...x,
      w: x.bias * 2n ** (records.reduce((m, v) => (m > v.energy ? m : v.energy), min) - x.energy),
    })),
    sum = raw.reduce((a, x) => a + x.w, 0n),
    moment = raw.reduce((a, x) => a + x.w * x.energy, 0n),
    mean = p.certificate.meanEnergy;
  assert.equal(BigInt(mean.numerator) * sum, moment * BigInt(mean.denominator));
  assert.equal(total % sum, 0n);
  const scale = total / sum;
  const ranks = Array.from({ length: Number(total) }, (_, i) => String(i)),
    req = { ...base, exactRanks: ranks },
    q = evaluateExactThreeBodyChainThermal(req);
  assert.ok(q.certificate);
  let offset = 0n;
  for (const x of raw) {
    const weight = x.w * scale;
    for (let i = 0n; i < weight; i++) {
      const row: { spins: number[]; configurationWeight: string } =
        q.certificate.samples[Number(offset + i)]!;
      assert.deepEqual(row.spins, x.spins);
      assert.equal(BigInt(row.configurationWeight), weight);
    }
    offset += weight;
  }
  assert.equal(
    verifyExactThreeBodyChainThermal(req, q).status,
    'verified-exact-three-body-chain-thermal-unranking',
  );
  const bad = structuredClone(q);
  bad.certificate.samples[0]!.spins[0] = 1;
  assert.equal(verifyExactThreeBodyChainThermal(req, bad).status, 'proof-mismatch');
});
test('433-spin zero chain admits exact exponentially large endpoint ranks under finite bit budget', () => {
  const n = 433,
    total = 1n << 433n,
    r: ExactThreeBodyChainThermalRequest = {
      chain: {
        fields: Array<number>(n).fill(0),
        nearestCouplings: Array<number>(n - 1).fill(0),
        nextNearestCouplings: Array<number>(n - 2).fill(0),
        tripletCouplings: Array<number>(n - 2).fill(0),
        maximumTransitions: 10000,
      },
      boltzmannBase: { numerator: 1, denominator: 1 },
      biasPriorWeights: Array<readonly [number, number]>(n).fill([1, 1]),
      exactRanks: ['0', String(total - 1n)],
      maximumLocalEnergyRange: 0,
      maximumIntegerBits: 1024,
      maximumWork: 100000,
    };
  const p = evaluateExactThreeBodyChainThermal(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.integerPartitionWeight, String(total));
  assert.ok(p.certificate.samples[0]!.spins.every((x) => x === -1));
  assert.ok(p.certificate.samples[1]!.spins.every((x) => x === 1));
  assert.equal(
    verifyExactThreeBodyChainThermal(r, p).status,
    'verified-exact-three-body-chain-thermal-unranking',
  );
});
