import { createHash } from 'node:crypto';
import type {
  NeutralAtomLayeredProgramCompositionRequest,
  composeNeutralAtomLayeredPrograms,
} from './neutral-atom-layered-program-composition.js';
export interface NeutralAtomLayeredProgramCompositionReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independent inverse layer-to-stage index: prove the original layer
 * bijection, strictly increasing per-job positions, atom ownership and
 * max readiness across every composed native pulse. */
export function verifyNeutralAtomLayeredProgramComposition(
  r: NeutralAtomLayeredProgramCompositionRequest,
  e: ReturnType<typeof composeNeutralAtomLayeredPrograms>,
): NeutralAtomLayeredProgramCompositionReplayReport {
  try {
    const id = (x: string) => typeof x === 'string' && x.trim().length > 0,
      tick = (x: number) => Number.isSafeInteger(x) && x >= 0;
    if (
      !id(r.contextId) ||
      !tick(r.maxWork) ||
      r.maxWork < 1 ||
      r.maxWork > 20000000 ||
      r.jobs.length < 1 ||
      r.jobs.length > 256 ||
      r.composition.length < 1 ||
      r.composition.length > 4096
    )
      throw new Error('Invalid layered source bounds');
    if (new Set(r.jobs.map((j) => j.id)).size !== r.jobs.length)
      throw new Error('Duplicate job identity');
    const owners = r.jobs.flatMap((j) => j.atomIds);
    if (owners.length > 256 || new Set(owners).size !== owners.length || !owners.every(id))
      throw new Error('Job ownership population differs');
    let work = 0,
      total = 0;
    const charge = (n: number) => {
      work += n;
      if (work > r.maxWork) throw new Error('Layered work cap exceeded');
    };
    const jobById = new Map(r.jobs.map((j) => [j.id, j]));
    const layerByJob = new Map<
      string,
      Map<string, NeutralAtomLayeredProgramCompositionRequest['jobs'][number]['layers'][number]>
    >();
    for (const j of r.jobs) {
      charge(1 + j.atomIds.length);
      if (
        !id(j.id) ||
        !tick(j.arrivalTick) ||
        j.atomIds.length < 1 ||
        j.atomIds.length > 256 ||
        j.layers.length < 1 ||
        j.layers.length > 4096
      )
        throw new Error('Invalid job source');
      const layerById = new Map(j.layers.map((l) => [l.id, l]));
      if (layerById.size !== j.layers.length) throw new Error('Duplicate original native layer');
      layerByJob.set(j.id, layerById);
      for (const l of j.layers) {
        charge(1 + l.groups.length);
        const arity = l.opcode === 'cz' ? 2 : Object.is(l.opcode, 'ccz') ? 3 : 0;
        const atoms = l.groups.flat();
        charge(atoms.length);
        if (
          !id(l.id) ||
          arity === 0 ||
          !tick(l.transportReadyTick) ||
          l.groups.length < 1 ||
          l.groups.length > j.atomIds.length ||
          l.groups.some((g) => g.length !== arity) ||
          new Set(atoms).size !== atoms.length ||
          atoms.some((a) => !j.atomIds.includes(a))
        )
          throw new Error('Invalid original native layer ownership');
        total++;
      }
    }
    if (total > 4096 || new Set(r.composition.map((s) => s.stageId)).size !== r.composition.length)
      throw new Error('Invalid global stage population');
    const positions = new Map<string, Map<string, number>>();
    const stages: ReturnType<typeof composeNeutralAtomLayeredPrograms>['stages'] = [],
      stageReadiness = [];
    for (let index = 0; index < r.composition.length; index++) {
      const s = r.composition[index]!;
      charge(1 + s.layers.length);
      if (
        !id(s.stageId) ||
        s.layers.length < 1 ||
        s.layers.length > r.jobs.length ||
        new Set(s.layers.map((x) => x.jobId)).size !== s.layers.length
      )
        throw new Error('Invalid global pulse population');
      const entries = s.layers.map((ref) => {
        const job = jobById.get(ref.jobId),
          layer = layerByJob.get(ref.jobId)?.get(ref.layerId);
        if (!job || !layer) throw new Error('Unknown job or layer reference');
        const prior = positions.get(job.id) ?? new Map<string, number>();
        if (prior.has(layer.id)) throw new Error('Repeated original layer');
        prior.set(layer.id, index);
        positions.set(job.id, prior);
        return { job, layer };
      });
      const opcode = entries[0]!.layer.opcode;
      if (entries.some((x) => x.layer.opcode !== opcode))
        throw new Error('Mixed native pulse opcode');
      stages.push({
        id: s.stageId,
        opcode,
        groups: entries.flatMap((x) => x.layer.groups.map((g) => [...g])),
      });
      stageReadiness.push({
        stageId: s.stageId,
        transportNotBeforeTick: Math.max(
          ...entries.flatMap((x) => [x.job.arrivalTick, x.layer.transportReadyTick]),
        ),
      });
    }
    const jobCompletion = r.jobs.map((j) => {
      const pos = positions.get(j.id);
      if (pos?.size !== j.layers.length) throw new Error('Incomplete original layer bijection');
      const indices = j.layers.map((l) => pos.get(l.id)!);
      if (indices.some((x, i) => i > 0 && x <= indices[i - 1]!))
        throw new Error('Original job layer order differs');
      return {
        jobId: j.id,
        lastStageId: r.composition[indices[indices.length - 1]!]!.stageId,
        completedLayers: j.layers.length,
      };
    });
    if (
      e.contextDigest !== createHash('sha256').update(JSON.stringify(r)).digest('hex') ||
      JSON.stringify(e.stages) !== JSON.stringify(stages) ||
      JSON.stringify(e.stageReadiness) !== JSON.stringify(stageReadiness) ||
      JSON.stringify(e.jobCompletion) !== JSON.stringify(jobCompletion) ||
      e.totalNativeLayers !== total ||
      e.work !== work ||
      !Object.is(e.scope, 'declared-ordered-multiprogram-native-layer-composition') ||
      !Object.is(e.hardwareExecuted, false)
    )
      throw new Error('Global composed layer population, readiness, work or scope mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
