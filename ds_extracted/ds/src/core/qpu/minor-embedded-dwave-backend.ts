import { BackendError } from '../../utils/errors.js';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';
import { decodeCouplingKey, couplingKey } from '../quantum-optimizer.js';
import { DWaveBackend, type DWaveConfig } from './dwave-backend.js';
import {
  compileMinorEmbeddedIsing,
  decodeAlignedMinorIsingSample,
  type EmbeddedIsingRequest,
} from './minor-embedding-ising.js';
import type { SapiIsingRangeRequest } from './sapi-ising-range.js';
import type { QuantumBackend, QpuSampleSet, QpuSolveOptions } from './quantum-backend.js';
export interface MinorEmbeddedDWaveConfig extends Omit<DWaveConfig, 'structuredTarget'> {
  readonly topology: EmbeddedIsingRequest['topology'];
  readonly chains: EmbeddedIsingRequest['chains'];
  readonly chainPenalties: EmbeddedIsingRequest['chainPenalties'];
  readonly maxPhysicalQubits: number;
  /** Required: programmed chain margins must remain exact after downscaling. */
  readonly programmingRange: Omit<SapiIsingRangeRequest, 'model'>;
}
/** Verify an actual logical Ising model against the declared minor embedding,
 * submit only an exactly scaled physical model, and preserve the full raw
 * occurrence denominator. Broken-chain samples are explicitly rejected,
 * never converted into plausible logical spin vectors. */
export class MinorEmbeddedDWaveBackend implements QuantumBackend {
  readonly realHardware: boolean;
  readonly name: string;
  private readonly config: Pick<
    MinorEmbeddedDWaveConfig,
    'topology' | 'chains' | 'chainPenalties' | 'maxPhysicalQubits' | 'programmingRange'
  >;
  private readonly physical: DWaveBackend;
  constructor(c: MinorEmbeddedDWaveConfig) {
    this.config = structuredClone({
      topology: c.topology,
      chains: c.chains,
      chainPenalties: c.chainPenalties,
      maxPhysicalQubits: c.maxPhysicalQubits,
      programmingRange: c.programmingRange,
    });
    this.physical = new DWaveBackend({
      ...(c.token === undefined ? {} : { token: c.token }),
      ...(c.endpoint === undefined ? {} : { endpoint: c.endpoint }),
      ...(c.solver === undefined ? {} : { solver: c.solver }),
      ...(c.fetch === undefined ? {} : { fetch: c.fetch }),
      structuredTarget: {
        topology: this.config.topology,
        logicalToPhysical: this.config.chains.flat(),
        programmingRange: this.config.programmingRange,
      },
    });
    this.realHardware = this.physical.realHardware;
    this.name = 'minor-embedded:' + this.physical.name;
  }
  isAvailable() {
    return this.physical.isAvailable();
  }
  async solveIsing(
    h: number[],
    j: Map<number, number>,
    nqubits: number,
    options: QpuSolveOptions = {},
  ): Promise<QpuSampleSet> {
    if (h.length !== nqubits || this.config.chains.length !== nqubits)
      throw new BackendError('Minor embedding logical dimension mismatch');
    const logicalLinear = [...h],
      logicalQuadratic = [...j].map(([key, coefficient]) => {
        const { q1, q2 } = decodeCouplingKey(key, nqubits);
        return { left: q1, right: q2, coefficient };
      });
    const plan = compileMinorEmbeddedIsing({ ...this.config, logicalLinear, logicalQuadratic });
    const physicalMap = new Map(
      plan.physicalQuadratic.map((e) => [
        couplingKey(e.left, e.right, plan.physicalQubits),
        e.coefficient,
      ]),
    );
    const result = await this.physical.solveIsing(
      plan.physicalLinear,
      physicalMap,
      plan.physicalQubits,
      options,
    );
    const fields = logicalLinear.map(exactBinary64Units),
      couplings = logicalQuadratic.map((e) => ({ ...e, units: exactBinary64Units(e.coefficient) }));
    let brokenChainOccurrences = 0;
    const logicalSpins: number[][] = [],
      energies: number[] = [];
    for (const [i, row] of result.spins.entries()) {
      const decoded = decodeAlignedMinorIsingSample(plan, row);
      if (decoded.logicalSpins === null) {
        brokenChainOccurrences += result.occurrences[i]!;
        logicalSpins.push([]);
        energies.push(Number.NaN); // explicit rejected row, no fake logical energy
        continue;
      }
      const s = decoded.logicalSpins;
      let value = fields.reduce((sum, v, j) => sum + v * BigInt(s[j]!), 0n);
      for (const e of couplings) value += e.units * BigInt(s[e.left]! * s[e.right]!);
      const energy = roundExactBinary64Units(value, 1n);
      if (energy === null)
        throw new BackendError('Original minor-embedded Ising energy outside finite domain');
      logicalSpins.push(s);
      energies.push(energy);
    }
    return {
      spins: logicalSpins,
      energies,
      occurrences: result.occurrences,
      solver: result.solver,
      realHardware: result.realHardware,
      ...(result.executionOrigin === undefined ? {} : { executionOrigin: result.executionOrigin }),
      ...(result.programmingEvidence === undefined
        ? {}
        : { programmingEvidence: result.programmingEvidence }),
      embeddingEvidence: {
        modelDigest: plan.modelDigest,
        physicalQubits: plan.physicalQubits,
        brokenChainOccurrences,
      },
    };
  }
}
