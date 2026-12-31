import { createHash } from 'node:crypto';
import type { NeutralAtomWorldlineRequest } from './neutral-atom-worldline-ledger.js';
type Stage = NeutralAtomWorldlineRequest['stages'][number];
export interface NeutralAtomLayeredProgramCompositionRequest {
  readonly contextId: string;
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly atomIds: readonly string[];
    readonly arrivalTick: number;
    readonly layers: ReadonlyArray<{
      readonly id: string;
      readonly opcode: Stage['opcode'];
      readonly groups: Stage['groups'];
      readonly transportReadyTick: number;
    }>;
  }>;
  readonly composition: ReadonlyArray<{
    readonly stageId: string;
    readonly layers: ReadonlyArray<{ readonly jobId: string; readonly layerId: string }>;
  }>;
  readonly maxWork: number;
}
const id = (x: string) => typeof x === 'string' && x.trim().length > 0;
const tick = (x: number) => Number.isSafeInteger(x) && x >= 0;
/** Compose original per-job ordered native layers into a declared global
 * pulse sequence, preserving job ownership, arrival and observed readiness.
 * This is logical composition only; geometry is checked downstream. */
export function composeNeutralAtomLayeredPrograms(
  input: NeutralAtomLayeredProgramCompositionRequest,
) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20000000 ||
    r.jobs.length < 1 ||
    r.jobs.length > 256 ||
    r.composition.length < 1 ||
    r.composition.length > 4096
  )
    throw new RangeError('Invalid bounded layered composition model');
  let work = 0,
    total = 0;
  const charge = (n: number) => {
    work += n;
    if (work > r.maxWork) throw new RangeError('Layered composition work exceeded');
  };
  const jobs = new Map<
    string,
    {
      job: NeutralAtomLayeredProgramCompositionRequest['jobs'][number];
      next: number;
      lastStage: string | null;
    }
  >();
  const ownership = new Map<string, string>();
  for (const job of r.jobs) {
    if (
      !id(job.id) ||
      jobs.has(job.id) ||
      !tick(job.arrivalTick) ||
      job.atomIds.length < 1 ||
      job.atomIds.length > 256 ||
      job.layers.length < 1 ||
      job.layers.length > 4096
    )
      throw new RangeError('Invalid layered job declaration');
    charge(1 + job.atomIds.length);
    for (const atom of job.atomIds) {
      if (!id(atom) || ownership.has(atom))
        throw new RangeError('Duplicate or shared job atom identity');
      ownership.set(atom, job.id);
    }
    const layers = new Set<string>();
    for (const layer of job.layers) {
      const arity = layer.opcode === 'cz' ? 2 : Object.is(layer.opcode, 'ccz') ? 3 : 0,
        used = new Set<string>();
      charge(1 + layer.groups.length);
      if (
        !id(layer.id) ||
        layers.has(layer.id) ||
        arity === 0 ||
        !tick(layer.transportReadyTick) ||
        layer.groups.length < 1 ||
        layer.groups.length > job.atomIds.length
      )
        throw new RangeError('Invalid ordered job native layer');
      layers.add(layer.id);
      for (const group of layer.groups) {
        charge(group.length);
        if (group.length !== arity) throw new RangeError('Invalid native gate arity');
        for (const atom of group) {
          if (ownership.get(atom) !== job.id || used.has(atom))
            throw new RangeError('Native layer uses unowned or repeated atom');
          used.add(atom);
        }
      }
      total++;
    }
    jobs.set(job.id, { job, next: 0, lastStage: null });
  }
  if (ownership.size > 256 || total > 4096)
    throw new RangeError('Layered composition population exceeds bound');
  const stages: Stage[] = [],
    stageReadiness: Array<{ stageId: string; transportNotBeforeTick: number }> = [],
    seenStages = new Set<string>();
  for (const stage of r.composition) {
    charge(1 + stage.layers.length);
    if (
      !id(stage.stageId) ||
      seenStages.has(stage.stageId) ||
      stage.layers.length < 1 ||
      stage.layers.length > jobs.size
    )
      throw new RangeError('Invalid global pulse identity or layer population');
    seenStages.add(stage.stageId);
    const usedJobs = new Set<string>(),
      groups: string[][] = [];
    let opcode: Stage['opcode'] | null = null,
      ready = 0;
    for (const ref of stage.layers) {
      const state = jobs.get(ref.jobId);
      if (!state || usedJobs.has(ref.jobId))
        throw new RangeError('Unknown or repeated job in composed pulse');
      usedJobs.add(ref.jobId);
      const layer = state.job.layers[state.next];
      if (layer?.id !== ref.layerId)
        throw new RangeError('Composed pulse violates original job layer order');
      if (opcode !== null && opcode !== layer.opcode)
        throw new RangeError('Incompatible native opcodes cannot share one pulse');
      opcode = layer.opcode;
      ready = Math.max(ready, state.job.arrivalTick, layer.transportReadyTick);
      groups.push(...layer.groups.map((group) => [...group]));
      state.next++;
      state.lastStage = stage.stageId;
    }
    if (opcode === null) throw new Error('Empty native pulse composition');
    stages.push({ id: stage.stageId, opcode, groups });
    stageReadiness.push({ stageId: stage.stageId, transportNotBeforeTick: ready });
  }
  if ([...jobs.values()].some((state) => state.next !== state.job.layers.length))
    throw new RangeError('Incomplete original native layer population');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    stages,
    stageReadiness,
    jobCompletion: [...jobs.values()].map((x) => ({
      jobId: x.job.id,
      lastStageId: x.lastStage,
      completedLayers: x.next,
    })),
    totalNativeLayers: total,
    work,
    scope: 'declared-ordered-multiprogram-native-layer-composition' as const,
    hardwareExecuted: false as const,
  };
}
