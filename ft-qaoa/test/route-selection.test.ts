import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Rng } from "../src/core/rng.js";
import { randomIsing } from "../src/core/ising.js";
import { grossCode, surfaceCode } from "../src/ft/codes.js";
import { DEFAULT_FT_ASSUMPTIONS, estimateDeepQaoa, selectFtRoute } from "../src/ft/estimate.js";

const model = randomIsing(new Rng(20260905 + 12), 12, { fieldRange: [0, 0] });
const moderate = { tFactory: { ...DEFAULT_FT_ASSUMPTIONS.tFactory, nsPerT: 10000 } };

test("code selection is re-optimized for actual factory throughput and reports time tradeoff", () => {
  const fast = selectFtRoute(model, 8);
  assert.equal(fast.selected?.code.id, "gross-bb-144-12-12");
  const slow = selectFtRoute(model, 8, moderate);
  assert.equal(slow.selected?.code.id, "surface-d31");
  assert.equal(slow.selected?.totalPhysicalQubits, 128052);
  assert.equal(slow.candidatesTried, 16);
  const gross = estimateDeepQaoa({model, code:grossCode(), qaoaDepth:8, assumptions:moderate});
  assert.equal(gross.totalPhysicalQubits, 270288);
  assert.ok(slow.selected.wallTimeUs > gross.wallTimeUs);
  assert.ok(slow.pareto.some(c => c.code.id === gross.code.id));
  const deadline = selectFtRoute(model, 8, moderate, gross.wallTimeUs);
  assert.ok(deadline.selected!.wallTimeUs <= gross.wallTimeUs);
  assert.notEqual(deadline.selected!.code.id, slow.selected.code.id);
});

test("all feasible Pareto points and selected footprint agree with independent catalog scan", () => {
  for (const p of [8, 100, 256]) for (const nsPerT of [100, 10000, 60000]) {
    const assumptions = { tFactory: { ...DEFAULT_FT_ASSUMPTIONS.tFactory, nsPerT } };
    const codes = [grossCode(), ...Array.from({length:15},(_,i)=>surfaceCode(3+2*i))];
    const feasible = codes.map(code => estimateDeepQaoa({model, code, qaoaDepth:p, assumptions})).filter(r => r.meetsBudget);
    const r = selectFtRoute(model,p,assumptions);
    assert.equal(r.selected?.totalPhysicalQubits, Math.min(...feasible.map(c=>c.totalPhysicalQubits)));
    const expected = feasible.filter(candidate=>!feasible.some(other=>
      other.wallTimeUs <= candidate.wallTimeUs && other.totalPhysicalQubits <= candidate.totalPhysicalQubits &&
      (other.wallTimeUs < candidate.wallTimeUs || other.totalPhysicalQubits < candidate.totalPhysicalQubits),
    )).map(c=>c.code.id).sort();
    assert.deepEqual(r.pareto.map(c=>c.code.id).sort(), expected);
  }
});

test("no feasible route has no selection or Pareto witness", () => {
  const above = selectFtRoute(model, 8, {pPhys:.01});
  assert.equal(above.status,"no-feasible-route");
  assert.equal(above.selected,null);
  assert.equal(above.diagnostic.meetsBudget,false);
  assert.deepEqual(above.pareto,[]);
  const deadline = selectFtRoute(model,8,undefined,1);
  assert.equal(deadline.selected,null);
  assert.deepEqual(deadline.pareto,[]);
  assert.throws(()=>selectFtRoute(model,8,undefined,NaN),/deadline/);
});
