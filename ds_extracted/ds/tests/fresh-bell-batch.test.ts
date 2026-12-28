import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeGraphEdgeBellRouting } from '../src/research/graph-edge-bell-routing.js';
import { certifyFreshBellBatch } from '../src/research/fresh-bell-batch.js';
const network = {
  adjacency: ['0011', '0011', '1100', '1100'],
  modules: ['a', 'b', 'relay'],
  placement: [0, 0, 1, 1],
  links: [
    { left: 0, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
    { left: 0, right: 2, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
    { left: 2, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
  ],
  deadlineRounds: 2,
  maxPathsPerDemand: 128,
  maxSearchNodes: 10000,
};
test('aggregate generation deadline alone is insufficient under Bell pair freshness and common-storage constraints', () => {
  const route = optimizeGraphEdgeBellRouting(network).incumbent!;
  const fresh = (maximumAgeRounds: number) =>
    network.links.map(() => ({ maximumAgeRounds, initialAgeRounds: 0 }));
  const expired = certifyFreshBellBatch({
    network,
    route,
    consumptionRound: 2,
    linkFreshness: fresh(0),
    moduleMemoryQubits: [4, 4, 4],
  });
  assert.equal(expired.status, 'route-freshness-infeasible');
  assert.ok(expired.links.every((l) => l.shortfall === 1));
  const storage = certifyFreshBellBatch({
    network,
    route,
    consumptionRound: 2,
    linkFreshness: fresh(1),
    moduleMemoryQubits: [4, 4, 3],
  });
  assert.equal(storage.status, 'route-memory-infeasible');
  const ok = certifyFreshBellBatch({
    network,
    route,
    consumptionRound: 2,
    linkFreshness: fresh(1),
    moduleMemoryQubits: [4, 4, 4],
  });
  assert.equal(ok.status, 'certified-common-consumption');
  assert.equal(ok.allocations.flatMap((d) => d.pairs).length, 6);
  assert.ok(ok.allocations.every((d) => d.pairs.every((p) => p.age <= 1 && !p.initial)));
});
test('initial inventory age is carried forward, and unused stale inventory need not be retained', () => {
  const network = {
    adjacency: ['01', '10'],
    modules: ['a', 'b'],
    placement: [0, 1],
    links: [{ left: 0, right: 1, initialPairs: 1, pairsPerRound: 0, startupRounds: 0 }],
    deadlineRounds: 2,
    maxPathsPerDemand: 8,
    maxSearchNodes: 100,
  };
  const route = optimizeGraphEdgeBellRouting(network).incumbent!;
  const yes = certifyFreshBellBatch({
    network,
    route,
    consumptionRound: 2,
    linkFreshness: [{ maximumAgeRounds: 3, initialAgeRounds: 1 }],
    moduleMemoryQubits: [1, 1],
  });
  assert.equal(yes.status, 'certified-common-consumption');
  assert.equal(yes.allocations[0]!.pairs[0]!.age, 3);
  const no = certifyFreshBellBatch({
    network,
    route,
    consumptionRound: 2,
    linkFreshness: [{ maximumAgeRounds: 2, initialAgeRounds: 1 }],
    moduleMemoryQubits: [1, 1],
  });
  assert.equal(no.status, 'route-freshness-infeasible');
});
test('80 seeded freshness and memory envelopes agree with explicit eligible slot counting', () => {
  const route = optimizeGraphEdgeBellRouting(network).incumbent!;
  let seed = 19;
  const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let i = 0; i < 80; i++) {
    const t = rand(5),
      linkFreshness = network.links.map(() => ({
        maximumAgeRounds: rand(4),
        initialAgeRounds: rand(3),
      })),
      moduleMemoryQubits = network.modules.map(() => rand(6));
    const ageFail = network.links.some((l, j) => {
      const f = linkFreshness[j]!;
      let slots = t + f.initialAgeRounds <= f.maximumAgeRounds ? l.initialPairs : 0;
      for (let round = l.startupRounds + 1; round <= t; round++)
        if (t - round <= f.maximumAgeRounds) slots += l.pairsPerRound;
      return slots < route.linkLoads[j]!.load;
    });
    const memoryFail = moduleMemoryQubits.some((v) => v < 4);
    const r = certifyFreshBellBatch({
      network,
      route,
      consumptionRound: t,
      linkFreshness,
      moduleMemoryQubits,
    });
    assert.equal(
      r.status,
      ageFail
        ? 'route-freshness-infeasible'
        : memoryFail
          ? 'route-memory-infeasible'
          : 'certified-common-consumption',
    );
    if (r.status === 'certified-common-consumption')
      assert.equal(
        new Set(
          r.allocations.flatMap((d) =>
            d.pairs.map((p) => p.link + ':' + p.generationRound + ':' + p.ordinal),
          ),
        ).size,
        6,
      );
  }
});
test('fresh-route optimization reroutes away from stale inventory even when unconstrained generation takes zero rounds', async () => {
  const { optimizeFreshBellBatch } = await import('../src/research/fresh-bell-batch.js');
  const network = {
    adjacency: ['0011', '0011', '1100', '1100'],
    modules: ['a', 'b', 'relay'],
    placement: [0, 0, 1, 1],
    links: [
      { left: 0, right: 1, initialPairs: 4, pairsPerRound: 0, startupRounds: 0 },
      { left: 0, right: 2, initialPairs: 0, pairsPerRound: 4, startupRounds: 0 },
      { left: 2, right: 1, initialPairs: 0, pairsPerRound: 4, startupRounds: 0 },
    ],
    deadlineRounds: 1,
    maxPathsPerDemand: 128,
    maxSearchNodes: 10000,
  };
  const linkFreshness = network.links.map(() => ({ maximumAgeRounds: 0, initialAgeRounds: 0 }));
  const plain = optimizeGraphEdgeBellRouting(network);
  assert.equal(plain.minimumGenerationRounds, 0);
  assert.equal(
    certifyFreshBellBatch({
      network,
      route: plain.incumbent!,
      consumptionRound: 1,
      linkFreshness,
      moduleMemoryQubits: [4, 4, 8],
    }).status,
    'route-freshness-infeasible',
  );
  const fresh = optimizeFreshBellBatch({
    network,
    consumptionRound: 1,
    linkFreshness,
    moduleMemoryQubits: [4, 4, 8],
    maxPathsPerDemand: 128,
    maxSearchNodes: 10000,
  });
  assert.equal(fresh.status, 'proven-edgewise-optimal');
  assert.deepEqual(
    fresh.route.incumbent!.linkLoads.map((l) => l.load),
    [0, 4, 4],
  );
  assert.equal(fresh.certificate!.status, 'certified-common-consumption');
  const memory = optimizeFreshBellBatch({
    network,
    consumptionRound: 1,
    linkFreshness,
    moduleMemoryQubits: [4, 4, 7],
    maxPathsPerDemand: 128,
    maxSearchNodes: 10000,
  });
  assert.equal(memory.status, 'edgewise-protocol-infeasible');
});
