import { createHash } from 'node:crypto';
import {
  exactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface RepetitionNoiseProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface RepetitionMeasurementRequest {
  readonly distance: number;
  readonly rounds: number;
  readonly gateDepolarizing: RepetitionNoiseProbability;
  readonly dataReadoutFlip: RepetitionNoiseProbability;
  readonly ancillaReadoutFlip: RepetitionNoiseProbability;
  readonly idleDataFlip: RepetitionNoiseProbability;
  readonly measurementDurationNs: number;
  readonly maxObservationBits: number;
  readonly maxWork: number;
  readonly maxRationalBits: number;
}
const valid = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
type P = ExactProbability;
const cmp = (a: P, b: P) => a.p * b.q - b.p * a.q;
const frac = (a: P) => serializeExactProbability(a);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const bitCount = (x: number) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
class WorkBudget extends Error {
  readonly kind: 'work' | 'rational-bits';
  constructor(kind: 'work' | 'rational-bits') {
    super(kind);
    this.kind = kind;
  }
}
/** arXiv:2612.36532v1 sections II–III. Independent two-qubit depolarizing
 * faults after each ideal CNOT (equivalent bit-component distribution after
 * local ancilla basis changes); readout flips affect the record but not
 * the retained physical ancilla. Each nonfinal measurement stage introduces
 * an independent data idle bit flip. Terminal-only circuit omits those
 * idle stages, not the parity-check interactions. This is a bit-flip
 * repetition-code model, not active QEC or a physical calibration claim.
 */
export function compareRepetitionMeasurementOverhead(r: RepetitionMeasurementRequest) {
  const { distance: d, rounds: R, maxObservationBits, maxWork, maxRationalBits: bits } = r;
  if (
    !valid(d, 3, 31) ||
    d % 2 === 0 ||
    !valid(R, 1, 64) ||
    !valid(maxObservationBits, 1, 16) ||
    !valid(maxWork, 1, 10_000_000) ||
    !valid(bits, 64, 16384) ||
    !valid(r.measurementDurationNs, 0, 1_000_000_000)
  )
    throw new RangeError('Invalid bounded repetition-code request');
  const parse = (a: RepetitionNoiseProbability) => {
    if (!valid(a.denominator, 1, 1_000_000_000) || !valid(a.numerator, 0, a.denominator))
      throw new RangeError('Invalid rational fault probability');
    return exactProbability(BigInt(a.numerator), BigInt(a.denominator), bits);
  };
  const gate = parse(r.gateDepolarizing),
    data = parse(r.dataReadoutFlip),
    anc = parse(r.ancillaReadoutFlip),
    idle = parse(r.idleDataFlip);
  // Restrict idle/readout to the symmetric chance <= 1/2 regime; arbitrary
  // deliberately inverted readout is not the paper's majority model.
  if ([idle, data, anc].some((p) => 2n * p.p > p.q))
    throw new RangeError('Readout/idle probability exceeds symmetric model');
  const beta = exactProbability(8n * gate.p, 15n * gate.q, bits);
  if (beta.p * 2n > beta.q)
    throw new RangeError('Gate data-flip probability exceeds symmetric model');
  const measureStages = R - 1,
    obsBits = d + R * (d - 1),
    threshold = (d + 1) / 2;
  const resources = {
    physicalQubits: 2 * d - 1,
    entanglingGates: 2 * R * (d - 1),
    removedIntermediateMeasurements: measureStages * (d - 1),
    removedMeasurementStages: measureStages,
    removedDataIdleQubitNs: d * measureStages * r.measurementDurationNs,
    spatialFaultCorrectionRadius: (d - 1) / 2,
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        distance: d,
        rounds: R,
        gate: frac(gate),
        data: frac(data),
        anc: frac(anc),
        idle: frac(idle),
        measurementDurationNs: r.measurementDurationNs,
      }),
    )
    .digest('hex');
  let work = 0;
  function charge(n: number) {
    if (work + n > maxWork) throw new WorkBudget('work');
    work += n;
  }
  function checkBits(x: bigint) {
    if (x.toString(2).length > bits) throw new WorkBudget('rational-bits');
  }
  function normalize(p: bigint, q: bigint) {
    const g = gcd(p, q);
    checkBits(q / g);
    return { p: p / g, q: q / g };
  }
  function xor(a: P, b: P) {
    return normalize(a.p * b.q + b.p * a.q - 2n * a.p * b.p, a.q * b.q);
  }
  function parity(initial: P, p: P, count: number) {
    let out = initial;
    for (let i = 0; i < count; i++) {
      charge(1);
      out = xor(out, p);
    }
    return out;
  }
  function independentTerminal(withIdle: boolean) {
    const boundary = parity(data, beta, R),
      interior = parity(data, beta, 2 * R);
    const qb = withIdle ? parity(boundary, idle, measureStages) : boundary,
      qi = withIdle ? parity(interior, idle, measureStages) : interior;
    let weights = [1n],
      den = 1n;
    for (let i = 0; i < d; i++) {
      const p = i === 0 || i === d - 1 ? qb : qi,
        next = new Array<bigint>(i + 2).fill(0n);
      charge(2 * weights.length);
      for (const [j, v] of weights.entries()) {
        next[j] = next[j]! + v * (p.q - p.p);
        next[j + 1] = next[j + 1]! + v * p.p;
      }
      den *= p.q;
      checkBits(den);
      weights = next;
    }
    const risk = normalize(
      weights.slice(threshold).reduce((a, b) => a + b, 0n),
      den,
    );
    return { boundary: frac(qb), interior: frac(qi), majorityRisk: frac(risk), risk };
  }
  const base = {
    modelDigest: digest,
    observationBits: obsBits,
    resources,
    scope: 'declared-independent-bitflip-repetition-model-not-active-error-correction' as const,
  };
  let terminal: ReturnType<typeof independentTerminal>,
    measured: ReturnType<typeof independentTerminal>;
  try {
    terminal = independentTerminal(false);
    measured = independentTerminal(true);
  } catch (e) {
    if (e instanceof WorkBudget)
      return {
        ...base,
        status: 'budget-exceeded' as const,
        budgetReason: e.kind,
        work,
        terminalOnly: null,
        measuredDataOnly: null,
        fullRecord: null,
      };
    throw e;
  }
  const { risk: terminalRisk, ...terminalOnly } = terminal,
    { risk: measuredRisk, ...measuredDataOnly } = measured;
  if (obsBits > maxObservationBits)
    return {
      ...base,
      status: 'terminal-only-certified-full-record-budget-exceeded' as const,
      budgetReason: 'observation-bits' as const,
      work,
      terminalOnly,
      measuredDataOnly,
      fullRecord: null,
    };
  // Backward propagation of linear output signatures. Gate faults act
  // immediately after the CNOT and can flip both data and ancilla jointly.
  // Measurement noise affects the one reported bit, never the latent state.
  let weights = new Map<number, bigint>([[0, 1n]]),
    den = 1n;
  const D = new Array<number>(d).fill(0),
    A = new Array<number>(d - 1).fill(0);
  function convolve(categories: ReadonlyArray<readonly [number, bigint]>, q: bigint) {
    const merged = new Map<number, bigint>();
    for (const [mask, p] of categories) if (p > 0n) merged.set(mask, (merged.get(mask) ?? 0n) + p);
    if (merged.size === 1 && merged.get(0) === q) return;
    charge(weights.size * merged.size);
    let common = q;
    for (const v of merged.values()) common = gcd(common, v);
    const nextDen = den * (q / common);
    checkBits(nextDen);
    const next = new Map<number, bigint>();
    for (const [state, weight] of weights)
      for (const [mask, p] of merged) {
        const to = state ^ mask;
        next.set(to, (next.get(to) ?? 0n) + weight * (p / common));
      }
    den = nextDen;
    weights = next;
  }
  const bernoulli = (mask: number, p: P) => {
    convolve(
      [
        [0, p.q - p.p],
        [mask, p.p],
      ],
      p.q,
    );
  };
  function gateFault(i: number, j: number) {
    const q = 15n * gate.q,
      f = 4n * gate.p;
    convolve(
      [
        [0, q - 3n * f],
        [D[i]!, f],
        [A[j]!, f],
        [D[i]! ^ A[j]!, f],
      ],
      q,
    );
    // Reverse ideal CNOT; a data flip also propagates into the ancilla target.
    D[i] = D[i]! ^ A[j]!;
  }
  try {
    for (let i = 0; i < d; i++) {
      D[i] = 1 << i;
      bernoulli(D[i]!, data);
    }
    for (let round = R - 1; round >= 0; round--) {
      if (round < R - 1) for (let i = 0; i < d; i++) bernoulli(D[i]!, idle);
      for (let j = 0; j < d - 1; j++) {
        const mask = 1 << (d + round * (d - 1) + j);
        bernoulli(mask, anc);
        A[j] = A[j]! ^ mask;
      }
      for (let j = d - 2; j >= 0; j--) gateFault(j + 1, j);
      for (let j = d - 2; j >= 0; j--) gateFault(j, j);
    }
    const logicalMask = (1 << d) - 1;
    if (D.reduce((x, v) => x ^ v, 0) !== logicalMask)
      throw new Error('Logical complement changes temporal parity record');
    const stateTotal = [...weights.values()].reduce((a, b) => a + b, 0n);
    if (stateTotal !== den) throw new Error('Full record probability is not normalized');
    const marginal = new Map<number, bigint>();
    let sumMin = 0n,
      majority = 0n;
    charge(weights.size * 2);
    for (const [z, p] of weights) {
      sumMin += min(p, weights.get(z ^ logicalMask) ?? 0n);
      const x = z & logicalMask;
      marginal.set(x, (marginal.get(x) ?? 0n) + p);
      if (bitCount(x) >= threshold) majority += p;
    }
    // Independently check the complete terminal word marginal, not just
    // its majority tail. This can expose compensating propagation defects.
    const qb = {
      p: BigInt(measuredDataOnly.boundary.numerator),
      q: BigInt(measuredDataOnly.boundary.denominator),
    };
    const qi = {
      p: BigInt(measuredDataOnly.interior.numerator),
      q: BigInt(measuredDataOnly.interior.denominator),
    };
    const expectedDen = qb.q * qb.q * qi.q ** BigInt(d - 2);
    checkBits(expectedDen);
    charge(d * (logicalMask + 1));
    for (let word = 0; word <= logicalMask; word++) {
      let expected = 1n;
      for (let i = 0; i < d; i++) {
        const p = i === 0 || i === d - 1 ? qb : qi;
        expected *= (word & (1 << i)) !== 0 ? p.p : p.q - p.p;
      }
      if ((marginal.get(word) ?? 0n) * expectedDen !== expected * den)
        throw new Error(
          'Full record terminal word marginal disagrees with independent local model',
        );
    }
    const exactMeasured = normalize(majority, den);
    if (cmp(exactMeasured, measuredRisk) !== 0n)
      throw new Error('Full record terminal marginal disagrees with independent local model');
    let dataMapMin = 0n;
    charge(marginal.size);
    for (const [z, p] of marginal) dataMapMin += min(p, marginal.get(z ^ logicalMask) ?? 0n);
    const fullMap = normalize(sumMin, 2n * den),
      dataMap = normalize(dataMapMin, 2n * den);
    if (cmp(fullMap, dataMap) > 0n || cmp(dataMap, measuredRisk) > 0n)
      throw new Error('MAP data-processing bound violated');
    const comparison = cmp(terminalRisk, fullMap);
    return {
      ...base,
      status: 'certified' as const,
      work,
      terminalOnly,
      measuredDataOnly,
      fullRecord: {
        mapRisk: frac(fullMap),
        samePhysicalCircuitDataOnlyMapRisk: frac(dataMap),
        stateCount: weights.size,
        terminalMajorityMarginalVerified: true,
        terminalWordMarginalVerified: true,
      },
      verdict:
        comparison < 0n
          ? 'terminal-majority-lower-risk'
          : comparison > 0n
            ? 'full-record-map-lower-risk'
            : 'equal-risk',
    };
  } catch (e) {
    if (e instanceof WorkBudget)
      return {
        ...base,
        status: 'terminal-only-certified-full-record-budget-exceeded' as const,
        budgetReason: e.kind,
        work,
        terminalOnly,
        measuredDataOnly,
        fullRecord: null,
      };
    throw e;
  }
}
