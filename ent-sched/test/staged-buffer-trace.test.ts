import assert from "node:assert/strict";
import { test } from "node:test";
import {
  verifyStagedBufferTrace,
  type StagedBufferEvent,
} from "../src/net/staged-buffer-trace.js";
const gen = (
  lane: number,
  slot: number,
  pairId: string,
  at = 0,
  expires = 100,
): StagedBufferEvent => ({ type: "generate", at, lane, slot, pairId, expires });
const initial = (lane: number): StagedBufferEvent[] => [
  gen(lane, 0, "g" + lane),
  { type: "promote", at: 0, lane, slot: 0 },
  gen(lane, 0, "b0-" + lane),
  gen(lane, 1, "b1-" + lane),
];
const start = (lane: number): StagedBufferEvent => ({
  type: "start-background",
  at: 1,
  lane,
  operationId: "bg" + lane,
  keep: 0,
  sac: 1,
  finish: 4,
});
const finish = (lane: number, success: boolean): StagedBufferEvent => ({
  type: "finish",
  at: 4,
  lane,
  operationId: "bg" + lane,
  success,
});
const request = (lane: number): StagedBufferEvent => ({
  type: "request-final",
  at: 5,
  lane,
});
const final = (lane: number): StagedBufferEvent => ({
  type: "start-final",
  at: 6,
  lane,
  operationId: "fin" + lane,
  finish: 10,
});
const run = (events: readonly StagedBufferEvent[]) =>
  verifyStagedBufferTrace({
    lanes: 2,
    backgroundPerLane: 2,
    maxFinalReservations: 1,
    events,
  });
test("background purification never reserves or discards G; it can be consumed while purification runs", () => {
  const r = run([
    ...initial(0),
    start(0),
    { type: "consume", at: 2, lane: 0, expectedPairId: "g0" },
    finish(0, false),
  ]);
  assert.deepEqual(r.consumed, [{ id: "g0", at: 2, lane: 0 }]);
  assert.equal(r.peakFinalReservations, 0);
  const failed = run([
    ...initial(0),
    start(0),
    finish(0, false),
    { type: "consume", at: 5, lane: 0, expectedPairId: "g0" },
  ]);
  assert.equal(failed.consumed.length, 1);
});
test("final-stage admission cannot reserve both G lanes; waiting G can be consumed and queue cancellation is causal", () => {
  const prefix = [
    ...initial(0),
    ...initial(1),
    start(0),
    start(1),
    finish(0, true),
    finish(1, true),
    request(0),
    request(1),
    final(0),
  ];
  assert.throws(() => run([...prefix, final(1)]), /reservation limit/);
  assert.throws(
    () =>
      run([
        ...prefix,
        { type: "consume", at: 7, lane: 0, expectedPairId: "g0" },
      ]),
    /unavailable/,
  );
  const r = run([
    ...prefix,
    { type: "consume", at: 7, lane: 1, expectedPairId: "g1" },
    { type: "finish", at: 10, lane: 0, operationId: "fin0", success: true },
    { type: "consume", at: 10, lane: 0, expectedPairId: "g0" },
  ]);
  assert.equal(r.physicalMemoriesPerNode, 6);
  assert.equal(r.minUnreservedG, 1);
  assert.equal(r.minEligibleG, 0);
  assert.equal(r.peakFinalReservations, 1);
  assert.deepEqual(r.pendingAdmission, []);
  assert.equal(r.consumed.length, 2);
});
test("expiry and operation identity are physical and not reset by promotion or purification", () => {
  const prefix = [
    gen(0, 0, "g", 0, 5),
    { type: "promote", at: 0, lane: 0, slot: 0 } as const,
    gen(0, 0, "b0", 0, 3),
    gen(0, 1, "b1", 0, 100),
    start(0),
  ];
  assert.throws(() => run([...prefix, finish(0, true)]), /expired/);
  assert.throws(
    () =>
      run([
        ...prefix,
        { type: "consume", at: 5, lane: 0, expectedPairId: "g" },
      ]),
    /Missing scheduled/,
  );
  assert.throws(
    () =>
      run([
        ...prefix,
        finish(0, false),
        { type: "consume", at: 5, lane: 0, expectedPairId: "g" },
      ]),
    /expired/,
  );
  assert.throws(
    () => run([gen(0, 0, "p"), gen(0, 1, "p")]),
    /Invalid background/,
  );
});

test("FIFO cannot skip an eligible waiting lane, and ordinary B promotion takes precedence", () => {
  const prefix = [
    ...initial(0),
    ...initial(1),
    start(0),
    start(1),
    finish(0, true),
    finish(1, true),
    request(0),
    request(1),
  ];
  assert.throws(() => run([...prefix, final(1)]), /FIFO/);
  const lanePrefix = [
    ...initial(0),
    start(0),
    finish(0, true),
    { type: "consume", at: 5, lane: 0, expectedPairId: "g0" } as const,
    gen(0, 1, "fresh", 5),
  ];
  assert.throws(
    () => run([...lanePrefix, { type: "promote", at: 5, lane: 0, slot: 0 }]),
    /Ordinary eligible/,
  );
  const ok = run([
    ...lanePrefix,
    { type: "promote", at: 5, lane: 0, slot: 1 },
    { type: "consume", at: 5, lane: 0, expectedPairId: "fresh" },
  ]);
  assert.equal(ok.consumed.length, 2);
});
