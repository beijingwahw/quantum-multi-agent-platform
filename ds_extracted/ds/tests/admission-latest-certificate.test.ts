import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ShadowPriceAdmissionController,
  extractCapacityDuals,
} from '../src/core/admission-control.js';
import { MinCostFlowPotentials } from '../src/core/min-cost-flow-potentials.js';
function emptyDual(agentId: string) {
  const f = new MinCostFlowPotentials(4);
  f.run(0, 3);
  return extractCapacityDuals(f.getPotentials()!, {
    sourceNode: 0,
    sinkNode: 3,
    agents: [{ agentId, node: 1, used: 0, capacity: 1 }],
  });
}
function augmentedWelfare() {
  const f = new MinCostFlowPotentials(4);
  f.addEdge(0, 1, 1, 0);
  f.addEdge(1, 2, 1, -3);
  f.addEdge(2, 3, 1, 0);
  return -f.run(0, 3).cost;
}
test('a newly released agent is not rejected by a stale EWMA disguised as a current dual certificate', () => {
  let calls = 0;
  const ctl = new ShadowPriceAdmissionController({
    ewmaAlpha: 0.5,
    reservePrice: 0,
    counterfactual: () => {
      calls++;
      return { admitWelfare: augmentedWelfare(), rejectWelfare: 0 };
    },
  });
  ctl.update({
    agents: [{ agentId: 'a', shadowPrice: 10, saturated: true }],
    dualCertified: false,
  });
  ctl.update(emptyDual('a'));
  const d = ctl.decide({ taskId: 't', scores: [{ agentId: 'a', score: 3 }] });
  assert.equal(d.best?.shadowPrice, 5);
  assert.equal(d.certificate, 'exact');
  assert.equal(d.admitted, true);
  assert.equal(calls, 1);
  assert.equal(d.counterfactual?.welfareDelta, 3);
});
test('missing latest agent cannot inherit a certified price from old snapshot', () => {
  let calls = 0;
  const ctl = new ShadowPriceAdmissionController({
    ewmaAlpha: 1,
    reservePrice: 0,
    counterfactual: () => {
      calls++;
      return { admitWelfare: 3, rejectWelfare: 0 };
    },
  });
  ctl.update({ agents: [{ agentId: 'a', shadowPrice: 10, saturated: true }], dualCertified: true });
  ctl.update(emptyDual('b'));
  assert.equal(
    ctl.decide({ taskId: 'x', scores: [{ agentId: 'a', score: 3 }] }).certificate,
    'exact',
  );
  assert.equal(calls, 1);
  const d = ctl.decide({ taskId: 'negative', scores: [{ agentId: 'b', score: 0 }] });
  assert.equal(d.certificate, 'dual-certified');
  assert.equal(calls, 1);
});
test('positive reserve remains binding in measured welfare verification, not a false zero-gain dual proof', () => {
  let calls = 0;
  const ctl = new ShadowPriceAdmissionController({
    ewmaAlpha: 1,
    reservePrice: 2,
    counterfactual: () => {
      calls++;
      return { admitWelfare: 1, rejectWelfare: 0 };
    },
  });
  ctl.update(emptyDual('a'));
  const d = ctl.decide({ taskId: 'x', scores: [{ agentId: 'a', score: 1 }] });
  assert.equal(d.certificate, 'exact');
  assert.equal(d.admitted, false);
  assert.equal(calls, 1);
});
test('strict return edge, actual saturation, distinct graph nodes and downward-rounded rent', () => {
  const opts = {
    sourceNode: 0,
    sinkNode: 2,
    agents: [{ agentId: 'a', node: 1, used: 1, capacity: 1 }],
  };
  assert.equal(extractCapacityDuals([0, 1, -1e-10], opts).dualCertified, false);
  const d = extractCapacityDuals([0, 1, Number.MIN_VALUE], opts);
  assert.equal(d.agents[0]?.shadowPrice, 1 - 2 ** -53);
  assert.equal(
    extractCapacityDuals([0, 1, 0], {
      ...opts,
      agents: [{ ...opts.agents[0]!, used: 1 - 2 ** -53 }],
    }).agents[0]?.saturated,
    false,
  );
  assert.throws(
    () => extractCapacityDuals([0, 1, 0], { ...opts, agents: [{ ...opts.agents[0]!, node: 0 }] }),
    /distinct/,
  );
  assert.throws(
    () =>
      extractCapacityDuals([0, 1, 0], {
        ...opts,
        agents: [opts.agents[0]!, { ...opts.agents[0]!, agentId: 'b' }],
      }),
    /distinct/,
  );
});
test('alpha one tracks tiny latest raw price exactly; invalid report does not update history', () => {
  const ctl = new ShadowPriceAdmissionController({ ewmaAlpha: 1, reservePrice: 0 });
  ctl.update({
    agents: [{ agentId: 'a', shadowPrice: Number.MAX_VALUE, saturated: true }],
    dualCertified: true,
  });
  ctl.update({
    agents: [{ agentId: 'a', shadowPrice: Number.MIN_VALUE, saturated: true }],
    dualCertified: true,
  });
  assert.equal(ctl.getSmoothedPrice('a'), Number.MIN_VALUE);
  assert.throws(
    () =>
      ctl.update({
        agents: [{ agentId: 'a', shadowPrice: 2, saturated: false }],
        dualCertified: true,
      }),
    /unsaturated/,
  );
  assert.equal(ctl.getSmoothedPrice('a'), Number.MIN_VALUE);
});
