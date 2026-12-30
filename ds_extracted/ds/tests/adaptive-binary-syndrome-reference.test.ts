import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizeAdaptiveBinarySyndrome as optimize } from '../src/research/adaptive-binary-syndrome-reference.js';
const noisy = {
  denominator: 10,
  initialErrorNumerator: 3,
  rounds: [{ idleFlipNumerator: 1, extractionFlipNumerator: 3, readoutFlipNumerator: 0 }],
  maxExtractions: 1,
  maxWork: 1000,
};
test('perfect readout corrects terminal uncertainty, whereas the zero-budget comparator cannot inspect', () => {
  const result = optimize(noisy);
  assert.equal(result.status, 'optimal');
  assert.deepEqual(result.adaptiveError, { numerator: '0', denominator: '1000' });
  assert.deepEqual(optimize({ ...noisy, maxExtractions: 0 }).adaptiveError, {
    numerator: '340',
    denominator: '1000',
  });
  assert.equal(optimize({ ...noisy, maxWork: 1 }).status, 'work-budget-exhausted');
  assert.throws(() => optimize({ ...noisy, denominator: 0 }), RangeError);
});
test('uninformative extraction with more flip noise is never preferred', () => {
  const result = optimize({
    ...noisy,
    rounds: [{ idleFlipNumerator: 0, extractionFlipNumerator: 5, readoutFlipNumerator: 5 }],
  });
  assert.equal(result.status, 'optimal');
  assert.deepEqual(result.fixedSchedule, [false]);
  assert.equal(result.nodes.find((x) => x.id === result.root)?.decision, 'idle');
  assert.deepEqual(result.adaptiveError, { numerator: '300', denominator: '1000' });
});
test('32 independent trajectory censuses replay selected adaptive and fixed policies exactly', () => {
  let seed = 89153;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const denominator = 4,
      initialErrorNumerator = rand(5),
      rounds = Array.from({ length: 3 }, () => ({
        idleFlipNumerator: rand(3),
        extractionFlipNumerator: rand(3),
        readoutFlipNumerator: rand(3),
      }));
    const maxExtractions = rand(4),
      result = optimize({
        denominator,
        initialErrorNumerator,
        rounds,
        maxExtractions,
        maxWork: 100000,
      });
    if (result.status !== 'optimal') assert.fail('bounded test must complete');
    const nodes = new Map(result.nodes.map((x) => [x.id, x]));
    const fixed = result.fixedSchedule,
      root = result.root;
    // Enumerate actual hidden error and two independent noise indicators each
    // round, including dummy observation noise for an idle slot.
    function replay(adaptive: boolean, schedule: readonly boolean[]) {
      const leaves = new Map<string, [bigint, bigint]>();
      for (let mask = 0; mask < 128; mask++) {
        let hidden = mask & 1,
          weight = BigInt(hidden ? initialErrorNumerator : 4 - initialErrorNumerator),
          path = '',
          node = nodes.get(root)!;
        for (let t = 0; t < 3; t++) {
          const take = adaptive ? node.decision === 'extract' : schedule[t]!,
            round = rounds[t]!,
            flip = (mask >> (1 + 2 * t)) & 1,
            noise = (mask >> (2 + 2 * t)) & 1;
          const p = take ? round.extractionFlipNumerator : round.idleFlipNumerator;
          weight *= BigInt(flip ? p : 4 - p);
          hidden ^= flip;
          const e = take ? round.readoutFlipNumerator : 0;
          weight *= BigInt(noise ? e : 4 - e);
          const observation = take ? hidden ^ noise : 0;
          path += take ? String(observation) : '-';
          if (weight === 0n) break;
          if (adaptive) node = nodes.get(node.children[observation]!)!;
        }
        if (weight === 0n) continue;
        const leaf = leaves.get(path) ?? [0n, 0n];
        leaf[hidden as 0 | 1] += weight;
        leaves.set(path, leaf);
      }
      return [...leaves.values()].reduce((s, [a, b]) => s + (a < b ? a : b), 0n);
    }
    assert.equal(replay(true, []), BigInt(result.adaptiveError.numerator));
    assert.equal(replay(false, fixed), BigInt(result.fixedError.numerator));
    for (let mask = 0; mask < 8; mask++) {
      const schedule = rounds.map((_, t) => Boolean(mask & (1 << t)));
      if (schedule.filter(Boolean).length <= maxExtractions)
        assert.ok(replay(false, schedule) >= BigInt(result.fixedError.numerator));
    }
    assert.ok(BigInt(result.adaptiveError.numerator) <= BigInt(result.fixedError.numerator));
  }
});

test('observation-dependent action can strictly outperform every same-budget open-loop schedule in a finite model', () => {
  const result = optimize({
    denominator: 10,
    initialErrorNumerator: 2,
    maxExtractions: 2,
    maxWork: 100000,
    rounds: [
      [2, 3, 2],
      [3, 4, 3],
      [3, 3, 4],
      [0, 4, 4],
    ].map(([idle, extraction, readout]) => ({
      idleFlipNumerator: idle!,
      extractionFlipNumerator: extraction!,
      readoutFlipNumerator: readout!,
    })),
  });
  assert.equal(result.status, 'optimal');
  assert.deepEqual(result.adaptiveError, { numerator: '386176000', denominator: '1000000000' });
  assert.deepEqual(result.fixedError, { numerator: '400000000', denominator: '1000000000' });
  assert.deepEqual(result.adaptiveImprovement, {
    numerator: '13824000',
    denominator: '1000000000',
  });
});

test('tiny exact policy-tree enumeration proves the Bellman optimum independently', () => {
  type Policy =
    { take: false; next: Policy | null } | { take: true; children: [Policy | null, Policy | null] };
  function policies(steps: number, budget: number): Array<Policy | null> {
    if (steps === 0) return [null];
    const result: Policy[] = policies(steps - 1, budget).map((next) => ({ take: false, next }));
    if (budget > 0)
      for (const a of policies(steps - 1, budget - 1))
        for (const b of policies(steps - 1, budget - 1))
          result.push({ take: true, children: [a, b] });
    return result;
  }
  const rounds = [
    { idleFlipNumerator: 1, extractionFlipNumerator: 2, readoutFlipNumerator: 1 },
    { idleFlipNumerator: 0, extractionFlipNumerator: 1, readoutFlipNumerator: 0 },
    { idleFlipNumerator: 1, extractionFlipNumerator: 1, readoutFlipNumerator: 2 },
  ];
  for (const cap of [0, 1, 2, 3]) {
    const candidate = optimize({
      denominator: 4,
      initialErrorNumerator: 2,
      rounds,
      maxExtractions: cap,
      maxWork: 100000,
    });
    assert.equal(candidate.status, 'optimal');
    let best = 4n ** 7n;
    for (const policy of policies(3, cap)) {
      const leaf = new Map<string, [bigint, bigint]>();
      for (let mask = 0; mask < 128; mask++) {
        let node = policy,
          hidden = mask & 1,
          weight = 2n,
          path = '';
        for (let t = 0; t < 3; t++) {
          const p = rounds[t]!,
            take = node!.take,
            flip = (mask >> (2 * t + 1)) & 1,
            readout = (mask >> (2 * t + 2)) & 1;
          const q = take ? p.extractionFlipNumerator : p.idleFlipNumerator,
            e = take ? p.readoutFlipNumerator : 0;
          weight *= BigInt(flip ? q : 4 - q) * BigInt(readout ? e : 4 - e);
          hidden ^= flip;
          if (take) {
            const y = (hidden ^ readout) as 0 | 1;
            path += String(y);
            node = node!.take ? node!.children[y] : null;
          } else {
            path += '-';
            node = node!.take ? null : node!.next;
          }
        }
        const masses = leaf.get(path) ?? [0n, 0n];
        masses[hidden as 0 | 1] += weight;
        leaf.set(path, masses);
      }
      const error = [...leaf.values()].reduce((s, [a, b]) => s + (a < b ? a : b), 0n);
      if (error < best) best = error;
    }
    assert.equal(BigInt(candidate.adaptiveError.numerator), best);
  }
});
