import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  solveExactThreeBodyChainGround,
  type ExactThreeBodyChainGroundRequest,
} from '../src/research/exact-three-body-chain-ground.js';
import { verifyExactThreeBodyChainGround } from '../src/research/exact-three-body-chain-ground-replay.js';
test('64 signed integer chain ground optima, degeneracies and lexicographic witnesses match brute force', () => {
  let seed = 48077;
  const rand = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % n;
    },
    arr = (n: number) => Array.from({ length: n }, () => rand(9) - 4);
  for (let t = 0; t < 64; t++) {
    const n = 1 + rand(10),
      r = {
        fields: arr(n),
        nearestCouplings: arr(Math.max(0, n - 1)),
        nextNearestCouplings: arr(Math.max(0, n - 2)),
        tripletCouplings: arr(Math.max(0, n - 2)),
        maximumTransitions: 10000,
      };
    let best = Infinity,
      count = 0,
      word: number[] = [];
    for (let x = 0; x < 2 ** n; x++) {
      const s = Array.from({ length: n }, (_, i) => (x & (1 << (n - 1 - i)) ? 1 : -1));
      const e = s.reduce(
        (a, v, i) =>
          a +
          r.fields[i]! * v +
          (i > 0 ? r.nearestCouplings[i - 1]! * v * s[i - 1]! : 0) +
          (i > 1
            ? r.nextNearestCouplings[i - 2]! * v * s[i - 2]! +
              r.tripletCouplings[i - 2]! * v * s[i - 1]! * s[i - 2]!
            : 0),
        0,
      );
      if (e < best) {
        best = e;
        count = 1;
        word = s;
      } else if (e === best) count++;
    }
    const p = solveExactThreeBodyChainGround(r);
    assert.ok(p.certificate);
    assert.equal(p.certificate.optimalEnergy, String(best));
    assert.equal(p.certificate.groundStateDegeneracy, String(count));
    assert.deepEqual(p.certificate.lexicographicGroundSpins, word);
    assert.equal(
      verifyExactThreeBodyChainGround(r, p).status,
      'verified-exact-three-body-chain-ground-state',
    );
  }
});
test('433-spin zero chain carries exact exponentially large degeneracy under linear transition budget', () => {
  const n = 433,
    r: ExactThreeBodyChainGroundRequest = {
      fields: Array<number>(n).fill(0),
      nearestCouplings: Array<number>(n - 1).fill(0),
      nextNearestCouplings: Array<number>(n - 2).fill(0),
      tripletCouplings: Array<number>(n - 2).fill(0),
      maximumTransitions: 10000,
    },
    p = solveExactThreeBodyChainGround(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.groundStateDegeneracy, String(1n << 433n));
  assert.equal(p.certificate.transitions, 2 + 4 + 8 * (n - 2));
  assert.ok(p.certificate.lexicographicGroundSpins.every((x) => x === -1));
  assert.equal(
    verifyExactThreeBodyChainGround(r, p).status,
    'verified-exact-three-body-chain-ground-state',
  );
  const bad = structuredClone(p);
  bad.certificate.groundStateDegeneracy = '1';
  assert.equal(verifyExactThreeBodyChainGround(r, bad).status, 'proof-mismatch');
});
