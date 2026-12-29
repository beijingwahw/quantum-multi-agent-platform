import type { Rng } from "../core/rng.js";
import { requireThat } from "../core/errors.js";

/**
 * Real-time decoder scheduling: the syndrome stream of each code block arrives
 * at one round per cycle period; decoder units consume it in windows. This is
 * a work-conserving discrete-event simulation of that pipeline plus its
 * steady-state analysis — the "scheduling" half of fault-tolerant deep QAOA.
 */

export interface DecoderUnitSpec {
  /** Fixed per-window processing overhead (pipeline latency) in microseconds. */
  readonly latencyUs: number;
  /** Rounds per second one unit can decode (one block's full syndrome round). */
  readonly roundsPerSecond: number;
}

export interface DecoderScenario {
  readonly id: string;
  readonly unit: DecoderUnitSpec;
  /** Total decoder units in the fleet, spread across code blocks. */
  readonly units: number;
  /** Rounds per decoding window. */
  readonly windowRounds: number;
  readonly note: string;
}

export interface ScheduleResult {
  readonly scenarioId: string;
  readonly utilization: number;
  readonly maxBacklogRounds: number;
  readonly p95BacklogRounds: number;
  /** Worst queue+service delay of the representative served block, including queued tail. */
  readonly maxEndToEndDelayUs: number;
  /** Null when a statically assigned block has no decoder at all. */
  readonly fleetMaxEndToEndDelayUs: number | null;
  readonly servedMaxBacklogRounds: number;
  readonly unservedBlocks: number;
  readonly unservedBacklogRoundsAtPrefix: number;
  readonly servedPrefixDrainUs: number;
  readonly verdict: "realtime" | "backlog-grows";
  /** Backward-compatible stable-regime estimate from the simulated prefix, not a full-run guarantee. */
  readonly extrapolatedDrainUs: number | null;
  readonly simulatedWindows: number;
  readonly totalWindows: number;
  readonly simulatedSyndromeRounds:number;
  readonly finalSimulatedWindowRounds:number;
  readonly completeHorizonSimulated:boolean;
  /** Known only after simulating every window and serving every block. */
  readonly fullHorizonDrainUs:number|null;
  /** p95 is a fixed-stride sample of the chronological backlog. */
  readonly backlogSampleCount:number;
  /** Even-spread units per block = floor(units / blocks); 0 when units < blocks
   *  (some blocks get 1, others 0 — the fleet still owes service to every block). */
  readonly unitsPerBlock: number;
  readonly servicePerWindowUs: number;
  readonly arrivalPerWindowUs: number;
}

export interface ScheduleSimOptions {
  readonly maxSimulatedWindows?: number;
  /** Utilization headroom required to call the pipeline real-time. */
  readonly realtimeUtilizationCeiling?: number;
}

/** Deterministic arrivals, seeded jittered service, work-conserving server pool. */
export function analyzeDecoderSchedule(
  totalRounds: number,
  cycleTimeUs: number,
  blocks: number,
  scenario: DecoderScenario,
  rng: Rng,
  options: ScheduleSimOptions = {},
): ScheduleResult {
  requireThat(
    Number.isSafeInteger(totalRounds) && totalRounds >= 1,
    "TOTAL_ROUNDS_INVALID",
    `totalRounds must be an integer >= 1, got ${totalRounds}`,
  );
  requireThat(Number.isFinite(cycleTimeUs) && cycleTimeUs > 0, "CYCLE_TIME_INVALID", `cycle time must be > 0 us, got ${cycleTimeUs}`);
  requireThat(
    Number.isSafeInteger(blocks) && blocks >= 1,
    "BLOCK_COUNT_INVALID",
    `code block count must be an integer >= 1, got ${blocks}`,
  );
  requireThat(
    Number.isSafeInteger(scenario.units) && scenario.units >= 1,
    "FLEET_SIZE_INVALID",
    `decoder fleet size must be an integer >= 1, got ${scenario.units}`,
  );
  requireThat(
    Number.isSafeInteger(scenario.windowRounds) && scenario.windowRounds >= 1,
    "WINDOW_ROUNDS_INVALID",
    `window size must be an integer >= 1 rounds, got ${scenario.windowRounds}`,
  );
  requireThat(
    Number.isFinite(scenario.unit.roundsPerSecond) && scenario.unit.roundsPerSecond > 0 && Number.isFinite(scenario.unit.latencyUs) && scenario.unit.latencyUs >= 0,
    "DECODER_UNIT_SPEC_INVALID",
    `decoder unit needs roundsPerSecond > 0 and latencyUs >= 0, got ${scenario.unit.roundsPerSecond}/s and ${scenario.unit.latencyUs}us`,
  );
  const maxWindows = options.maxSimulatedWindows ?? 20000;
  const ceiling = options.realtimeUtilizationCeiling ?? 0.95;
  requireThat(Number.isSafeInteger(maxWindows) && maxWindows >= 1 && maxWindows <= 1_000_000,
    "SIM_WINDOW_LIMIT_INVALID", "maxSimulatedWindows must be a safe integer in [1,1000000]");
  requireThat(Number.isFinite(ceiling) && ceiling > 0 && ceiling <= 1,
    "REALTIME_CEILING_INVALID", "realtime utilization ceiling must be in (0,1]");

  // 2026-11-01 修复：units < blocks 时不再把每块单元数钳制成 1（那等于把机队凭空
  // 放大 blocks 倍、低估利用率与积压）。按契约“尽量均匀铺开”：每块 floor(units/blocks)
  // 台，余数台摊给部分块；units < blocks 时部分块 1 台、其余 0 台——机队要伺候全部
  // blocks 条综合征流，利用率按 blocks/units 放大单台负载，无单元的块积压只增不减。
  const unitsPerBlock = Number(BigInt(scenario.units) / BigInt(blocks));
  const unservedBlocks = Math.max(0, blocks - scenario.units);
  const servedUnitsPerBlock = Math.max(1, unitsPerBlock); // 仿真取有单元的代表块
  const W = scenario.windowRounds;
  const arrivalPerWindowUs = W * cycleTimeUs;
  // One unit decodes one window: W rounds at unit throughput, plus fixed latency.
  const baseServiceUs = (W / scenario.unit.roundsPerSecond) * 1e6 + scenario.unit.latencyUs;
  const utilization =
    unitsPerBlock >= 1
      ? baseServiceUs / arrivalPerWindowUs / unitsPerBlock
      : (baseServiceUs / arrivalPerWindowUs) * (blocks / scenario.units);

  const totalWindows = Number((BigInt(totalRounds) + BigInt(W) - 1n) / BigInt(W));
  const simWindows = Math.min(totalWindows, maxWindows);
  requireThat(
    Number.isFinite(arrivalPerWindowUs) && arrivalPerWindowUs > 0 &&
    Number.isFinite(baseServiceUs) && baseServiceUs > 0 && Number.isFinite(utilization) &&
    Number.isFinite(simWindows * (arrivalPerWindowUs + 1.2 * baseServiceUs)),
    "DECODER_TIMING_OVERFLOW", "decoder service, arrival, or simulated prefix exceeds finite/safe bounds",
  );

  // FIFO list scheduling on identical decoder units. Reserving the earliest
  // server at each chronological arrival is exactly the work-conserving
  // event schedule, including completions BETWEEN arrivals. Reserving future
  // starts also prices every queued job in the simulated prefix, even beyond
  // its last arrival; it never pretends the unstarted tail has zero delay.
  const servers = new Float64Array(Math.min(servedUnitsPerBlock, simWindows));
  const pendingStarts: number[] = [], pendingRounds:number[]=[];
  let pendingHead=0, queuedRounds=0,maxQueued=0,maxServedQueued=0,maxDelay=0,lastCompletion=0,lastArrival=0,prefixRounds=0,lastWindowRounds=0;
  const queueSamples: number[] = [];
  const step = Math.max(1, Math.floor(simWindows / 200));
  for (let w = 0; w < simWindows; w++) {
    const windowRounds=Math.min(W,totalRounds-prefixRounds);
    prefixRounds+=windowRounds;
    lastWindowRounds=windowRounds;
    // Anchor the clock at the first available syndrome window. Keep the
    // old operation ordering for full windows; a partial final window fills
    // in its actual number of cycles, not another padded W cycles.
    const arrivalUs=w===0?0:windowRounds===W?w*arrivalPerWindowUs:(w-1)*arrivalPerWindowUs+windowRounds*cycleTimeUs;
    const serviceUs=windowRounds===W?baseServiceUs:(windowRounds/scenario.unit.roundsPerSecond)*1e6+scenario.unit.latencyUs;
    lastArrival=arrivalUs;
    while(pendingHead<pendingStarts.length&&pendingStarts[pendingHead]!<=arrivalUs){
      queuedRounds-=pendingRounds[pendingHead]!;pendingHead++;
    }
    const startUs=Math.max(arrivalUs,servers[0]!);
    const completion=startUs+serviceUs*(1+rng.range(-0.2,0.2));
    requireThat(Number.isFinite(arrivalUs)&&Number.isFinite(serviceUs)&&serviceUs>0&&Number.isFinite(completion)&&completion>startUs,
      "DECODER_TIMING_OVERFLOW","decoder completion must be finite and distinguishable from its start");
    replaceMinCompletion(servers,completion);
    if(startUs>arrivalUs){pendingStarts.push(startUs);pendingRounds.push(windowRounds);queuedRounds+=windowRounds;}
    maxServedQueued=Math.max(maxServedQueued,queuedRounds);
    const worstQueued=unservedBlocks>0?prefixRounds:queuedRounds;
    maxQueued=Math.max(maxQueued,worstQueued);
    if(w%step===0||(w===simWindows-1&&windowRounds!==W))queueSamples.push(worstQueued);
    maxDelay=Math.max(maxDelay,completion-arrivalUs);
    lastCompletion=Math.max(lastCompletion,completion);
  }
  const servedPrefixDrainUs=lastCompletion-lastArrival;
  const sorted = [...queueSamples].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
  const drainUs = unservedBlocks === 0 && utilization <= 1 ? servedPrefixDrainUs : null;
  return {
    scenarioId: scenario.id,
    utilization,
    maxBacklogRounds: maxQueued,
    p95BacklogRounds: p95,
    maxEndToEndDelayUs: maxDelay,
    fleetMaxEndToEndDelayUs: unservedBlocks > 0 ? null : maxDelay,
    servedMaxBacklogRounds: maxServedQueued,
    unservedBlocks,
    unservedBacklogRoundsAtPrefix: unservedBlocks > 0 ? prefixRounds : 0,
    servedPrefixDrainUs,
    verdict: unservedBlocks === 0 && utilization <= ceiling ? "realtime" : "backlog-grows",
    extrapolatedDrainUs: drainUs,
    simulatedWindows: simWindows,
    totalWindows,
    simulatedSyndromeRounds:prefixRounds,
    finalSimulatedWindowRounds:lastWindowRounds,
    completeHorizonSimulated:simWindows===totalWindows,
    fullHorizonDrainUs:simWindows===totalWindows&&unservedBlocks===0?servedPrefixDrainUs:null,
    backlogSampleCount:queueSamples.length,
    unitsPerBlock,
    servicePerWindowUs: baseServiceUs,
    arrivalPerWindowUs,
  };
}

// The replacement key is always >= the old minimum. A min heap gives the
// earliest free unit in logarithmic time without rescanning the entire fleet.
function replaceMinCompletion(heap: Float64Array, completion: number): void {
  let i = 0;
  while (2 * i + 1 < heap.length) {
    let child = 2 * i + 1;
    if (child + 1 < heap.length && heap[child + 1]! < heap[child]!) child++;
    if (!(heap[child]! < completion)) break;
    heap[i] = heap[child]!;
    i = child;
  }
  heap[i] = completion;
}

export interface WindowPolicyPoint {
  readonly windowRounds: number;
  readonly utilization: number;
  readonly verdict: "realtime" | "backlog-grows";
  /** Worst observed queue+service delay for one window (event simulation). */
  readonly maxEndToEndDelayUs: number;
  /** Full correction latency: the window must fill before decoding ends. */
  readonly correctionLatencyUs: number;
  /** Null when any statically assigned block has no decoder. */
  readonly fleetCorrectionLatencyUs: number | null;
}

export interface WindowPolicySweep {
  readonly scenarioId: string;
  readonly points: readonly WindowPolicyPoint[];
  /** Smallest-correction-latency window that still passes the realtime ceiling. */
  readonly minLatencyRealtimeWindow: number | null;
}

/**
 * Window-size scheduling policy: how many syndrome rounds to batch per decode
 * window. Small windows stream corrections with low latency but pay the fixed
 * per-window decode latency on every batch; large windows amortize throughput
 * but delay every correction by the fill time. This sweep prices that tradeoff
 * as data and picks the minimum-latency feasible window per fleet.
 */
export function windowPolicySweep(
  totalRounds: number,
  cycleTimeUs: number,
  blocks: number,
  base: DecoderScenario,
  windows: readonly number[],
  rng: Rng,
  options: ScheduleSimOptions = {},
): WindowPolicySweep {
  const points: WindowPolicyPoint[] = windows.map((w) => {
    const r = analyzeDecoderSchedule(totalRounds, cycleTimeUs, blocks, { ...base, windowRounds: w }, rng, options);
    return {
      windowRounds: w,
      utilization: r.utilization,
      verdict: r.verdict,
      maxEndToEndDelayUs: r.maxEndToEndDelayUs,
      correctionLatencyUs: r.maxEndToEndDelayUs + w * cycleTimeUs,
      fleetCorrectionLatencyUs: r.fleetMaxEndToEndDelayUs === null ? null : r.fleetMaxEndToEndDelayUs + w * cycleTimeUs,
    };
  });
  let best: number | null = null;
  let bestLatency = Number.POSITIVE_INFINITY;
  for (const pt of points) {
    if (pt.verdict === "realtime" && pt.fleetCorrectionLatencyUs !== null && pt.fleetCorrectionLatencyUs < bestLatency) {
      best = pt.windowRounds;
      bestLatency = pt.fleetCorrectionLatencyUs;
    }
  }
  return { scenarioId: base.id, points, minLatencyRealtimeWindow: best };
}

export const DECODER_SCENARIOS: readonly DecoderScenario[] = [
  {
    id: "cpu-bposd-1u",
    unit: { latencyUs: 1000, roundsPerSecond: 1000 },
    units: 1,
    windowRounds: 8,
    note: "CPU BP+OSD, ~1 ms per round, single unit",
  },
  {
    id: "cpu-bposd-64u",
    unit: { latencyUs: 1000, roundsPerSecond: 1000 },
    units: 64,
    windowRounds: 8,
    note: "CPU BP+OSD fleet x64",
  },
  {
    id: "fpga-100us-32u",
    unit: { latencyUs: 100, roundsPerSecond: 20000 },
    units: 32,
    windowRounds: 8,
    note: "FPGA-class decoder, ~100 us/round, 32 units",
  },
  {
    id: "asic-10us-32u",
    unit: { latencyUs: 10, roundsPerSecond: 200000 },
    units: 32,
    windowRounds: 8,
    note: "ASIC-class decoder, ~10 us/round, 32 units",
  },
  {
    id: "asic-1us-16u",
    unit: { latencyUs: 1, roundsPerSecond: 2000000 },
    units: 16,
    windowRounds: 8,
    note: "aggressive ASIC, ~1 us/round, 16 units",
  },
];
