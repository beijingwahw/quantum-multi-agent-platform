import { createHash } from 'node:crypto';
import {
  classifyGoldilocksCurrentState,
  type GoldilocksFockState,
} from './goldilocks-current-islands.js';
import {
  verifyGoldilocksLayerSymmetry,
  type GoldilocksLayerSymmetryRequest,
} from './goldilocks-layer-symmetry.js';
export interface GoldilocksIslandPostselectionRequest {
  readonly circuit: GoldilocksLayerSymmetryRequest;
  readonly initial: GoldilocksFockState;
  readonly circuitDigest: string;
  readonly executionId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  /** Null outcome denotes invalid/unclassified readout and stays in denominator. */
  readonly outcomes: ReadonlyArray<{
    readonly state: GoldilocksFockState | null;
    readonly count: number;
  }>;
  readonly confidence: number;
}
/** Conditional independent-shot Hoeffding envelope on observed mismatches.
 * This only diagnoses the declared symmetry label, not state fidelity or
 * other observables, and does not infer hardware noise from synthetic data. */
const isArray = (x: unknown): boolean => Array.isArray(x);
export function evaluateGoldilocksIslandPostselection(input: GoldilocksIslandPostselectionRequest) {
  const r = structuredClone(input),
    c = verifyGoldilocksLayerSymmetry(r.circuit);
  if (
    !c.currentIslandsCertified ||
    r.circuitDigest !== c.contextDigest ||
    typeof r.executionId !== 'string' ||
    !r.executionId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    !isArray(r.outcomes) ||
    r.outcomes.length < 1 ||
    r.outcomes.length > 100000 ||
    !Number.isFinite(r.confidence) ||
    r.confidence <= 0 ||
    r.confidence >= 1
  )
    throw new RangeError('Invalid or unproved island postselection context');
  const target = classifyGoldilocksCurrentState(r.circuit, r.initial).islandLabel;
  const labels = new Map<number, number>(),
    seen = new Set<string>();
  let total = 0,
    invalid = 0,
    inside = 0,
    outside = 0,
    work = 0;
  for (const row of r.outcomes) {
    const raw: unknown = row;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(row.count) ||
      row.count <= 0 ||
      !Number.isSafeInteger(total + row.count)
    )
      throw new RangeError('Invalid island occurrence count');
    total += row.count;
    if (row.state === null) {
      if (seen.has('invalid')) throw new RangeError('Duplicate invalid island outcome');
      seen.add('invalid');
      invalid += row.count;
      continue;
    }
    work += r.circuit.ringQubits;
    if (work > 10000000) throw new RangeError('Island classification work exceeded');
    const a = classifyGoldilocksCurrentState(r.circuit, row.state),
      key = JSON.stringify([row.state.grid, [...row.state.occupiedModes].sort((a, b) => a - b)]);
    if (seen.has(key)) throw new RangeError('Duplicate island Fock outcome');
    seen.add(key);
    labels.set(a.islandLabel, (labels.get(a.islandLabel) ?? 0) + row.count);
    if (a.islandLabel === target) inside += row.count;
    else outside += row.count;
  }
  if (total !== inside + outside + invalid) throw new Error('Island outcome conservation failed');
  // Simultaneous one-sided Hoeffding for confirmed-outside and
  // outside-or-unclassified Bernoulli indicators.
  const alpha = 1 - r.confidence,
    radius = Math.sqrt(Math.log(2 / alpha) / (2 * total)),
    guard = 8 * Number.EPSILON;
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    targetIsland: target,
    totalShots: total,
    insideShots: inside,
    outsideShots: outside,
    invalidShots: invalid,
    labelCounts: [...labels]
      .sort((a, b) => a[0] - b[0])
      .map(([label, count]) => ({ label, count })),
    allShotAcceptance: inside / total,
    validOnlyAcceptance: inside + outside === 0 ? null : inside / (inside + outside),
    observedViolationInterval: { lower: outside / total, upper: (outside + invalid) / total },
    confidenceViolationEnvelope: {
      lower: Math.max(0, outside / total - radius - guard),
      upper: Math.min(1, (outside + invalid) / total + radius + guard),
      confidence: r.confidence,
    },
    anyConfirmedMismatch: outside > 0,
    scope: 'matched-declared-symmetry-label-postselection' as const,
    postselectedObservableFidelityProved: false as const,
  };
}
