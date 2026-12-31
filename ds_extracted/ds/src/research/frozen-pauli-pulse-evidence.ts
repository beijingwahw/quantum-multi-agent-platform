/** Finite-record, exact-rational evidence for a named sectorwise Pauli
 * pulse; arXiv:2612.45747v1 Eq. (42), (54). The chosen supporting
 * functional need not be a KL-optimal projection. */
import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface PulseRational {
  readonly numerator: number;
  readonly denominator: number;
}
export interface FrozenPauliPulseRequest {
  readonly pilotCohortId: string;
  readonly freezeTick: number;
  readonly maxMagnitudes: number;
  readonly sectors: ReadonlyArray<{
    readonly id: string;
    /** tan(phi/2): signed rational with magnitude <=1, so |phi|<=pi/2. */
    readonly halfAngleTangent: PulseRational;
    /** Positive AM-GM majorant ratio of the hidden Bloch quadrature. */
    readonly quadratureRatio: PulseRational;
  }>;
  readonly targetGain: PulseRational;
  readonly bettingScale: PulseRational;
  readonly alpha: PulseRational;
}
const math = boundedComplexRational(4096);
const id = (x: string) =>
  typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
function read(r: PulseRational) {
  if (
    !Number.isSafeInteger(r.numerator) ||
    Math.abs(r.numerator) > 1_000_000 ||
    !Number.isSafeInteger(r.denominator) ||
    r.denominator < 1 ||
    r.denominator > 1_000_000
  )
    throw new RangeError('Invalid bounded pulse rational');
  return math.f(BigInt(r.numerator), BigInt(r.denominator));
}
const one = math.f(1n);
function compile(r: FrozenPauliPulseRequest) {
  if (
    !id(r.pilotCohortId) ||
    !Number.isSafeInteger(r.freezeTick) ||
    r.freezeTick < 0 ||
    !Number.isSafeInteger(r.maxMagnitudes) ||
    r.maxMagnitudes < 1 ||
    r.maxMagnitudes > 16 ||
    r.sectors.length < 1 ||
    r.sectors.length > 32
  )
    throw new RangeError('Invalid frozen pulse envelope');
  const target = read(r.targetGain),
    eta = read(r.bettingScale),
    alpha = read(r.alpha);
  if (target.n < 0n || target.n >= target.d || eta.n <= 0n || alpha.n <= 0n || alpha.n >= alpha.d)
    throw new RangeError('Invalid target, betting scale or alpha');
  const used = new Set<string>(),
    magnitudes = new Set<string>();
  const sectors = r.sectors.map((s) => {
    if (!id(s.id) || used.has(s.id)) throw new RangeError('Duplicate or invalid pulse sector');
    used.add(s.id);
    const u = read(s.halfAngleTangent),
      t = read(s.quadratureRatio);
    if (u.n > u.d || u.n < -u.d || t.n <= 0n)
      throw new RangeError('Invalid pulse angle or quadrature ratio');
    if (u.n !== 0n) magnitudes.add((u.n < 0n ? -u.n : u.n).toString() + '/' + u.d);
    const sin = math.f(2n * u.n * u.d, u.d * u.d + u.n * u.n);
    const oneMinusCos = math.f(2n * u.n * u.n, u.d * u.d + u.n * u.n);
    // H_c=2 sqrt(p+ p-) <= t*p+ + p-/t. Multiplying by
    // -(1-cos phi) produces a linear lower support of guaranteed gain.
    const plus = math.sub(sin, math.mul(oneMinusCos, t));
    const minus = math.sub(math.neg(sin), math.mul(oneMinusCos, math.f(t.d, t.n)));
    const factor = (v: SignedRational) => math.add(one, math.mul(eta, math.sub(v, target)));
    const ep = factor(plus),
      em = factor(minus);
    if (ep.n < 0n || em.n < 0n) throw new RangeError('Negative outcome betting factor');
    return {
      id: s.id,
      halfAngle: serializeSignedRational(u),
      quadratureRatio: serializeSignedRational(t),
      lowerPlus: serializeSignedRational(plus),
      lowerMinus: serializeSignedRational(minus),
      ep,
      em,
    };
  });
  if (magnitudes.size > r.maxMagnitudes)
    throw new RangeError('Pulse exceeds distinct angle magnitude budget');
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        pilotCohortId: r.pilotCohortId,
        freezeTick: r.freezeTick,
        maxMagnitudes: r.maxMagnitudes,
        target: serializeSignedRational(target),
        eta: serializeSignedRational(eta),
        alpha: serializeSignedRational(alpha),
        sectors: sectors.map((s) => ({
          id: s.id,
          halfAngle: s.halfAngle,
          quadratureRatio: s.quadratureRatio,
          lowerPlus: s.lowerPlus,
          lowerMinus: s.lowerMinus,
          positiveFactor: serializeSignedRational(s.ep),
          negativeFactor: serializeSignedRational(s.em),
        })),
      }),
    )
    .digest('hex');
  return { sectors, digest, alpha, magnitudes: magnitudes.size };
}
export function freezePauliPulseEvidence(r: FrozenPauliPulseRequest) {
  const c = compile(r);
  return {
    digest: c.digest,
    distinctMagnitudes: c.magnitudes,
    sectors: c.sectors.map((s) => ({
      id: s.id,
      halfAngle: s.halfAngle,
      quadratureRatio: s.quadratureRatio,
      lowerPlus: s.lowerPlus,
      lowerMinus: s.lowerMinus,
      positiveFactor: serializeSignedRational(s.ep),
      negativeFactor: serializeSignedRational(s.em),
    })),
    scope: 'frozen-exact-linear-minorant-for-declared-sector-pauli-model' as const,
  };
}
export interface PauliPulseValidation {
  readonly planDigest: string;
  readonly validationCohortId: string;
  readonly acquiredAfterTick: number;
  readonly counts: ReadonlyArray<{
    readonly id: string;
    readonly plus: number;
    readonly minus: number;
  }>;
}
/** Under independent fresh validation draws and a true gain <= target,
 * E[factor]<=1 and the product is a valid fixed-sample e-value. Cohort
 * identifiers and tick order bind declared provenance, not physical proof. */
export function validateFrozenPauliPulse(r: FrozenPauliPulseRequest, v: PauliPulseValidation) {
  const c = compile(r);
  if (
    v.planDigest !== c.digest ||
    !id(v.validationCohortId) ||
    v.validationCohortId === r.pilotCohortId ||
    !Number.isSafeInteger(v.acquiredAfterTick) ||
    v.acquiredAfterTick <= r.freezeTick ||
    v.counts.length !== c.sectors.length
  )
    throw new RangeError('Validation must use a complete separately acquired frozen cohort');
  const counts = new Map<string, { plus: number; minus: number }>();
  let shots = 0;
  for (const row of v.counts) {
    if (
      counts.has(row.id) ||
      !Number.isSafeInteger(row.plus) ||
      !Number.isSafeInteger(row.minus) ||
      row.plus < 0 ||
      row.minus < 0 ||
      row.plus + row.minus > 4096
    )
      throw new RangeError('Invalid or duplicated validation counts');
    counts.set(row.id, row);
    shots += row.plus + row.minus;
  }
  if (shots < 1 || shots > 4096) throw new RangeError('Validation shot budget exceeded');
  let num = 1n,
    den = 1n;
  for (const s of c.sectors) {
    const row = counts.get(s.id);
    if (!row) throw new RangeError('Validation sector mismatch');
    // Limits above prevent unbounded arithmetic. Compute exact comparison:
    // never accept a finite precision log threshold on its own.
    for (const [factor, count] of [
      [s.ep, row.plus],
      [s.em, row.minus],
    ] as const) {
      num *= factor.n ** BigInt(count);
      den *= factor.d ** BigInt(count);
    }
  }
  const accepted = num * c.alpha.n >= den * c.alpha.d;
  return {
    planDigest: c.digest,
    validationCohortId: v.validationCohortId,
    shots,
    accepted,
    status: accepted ? 'gain-above-target-certified' : 'insufficient-evidence',
    alpha: serializeSignedRational(c.alpha),
    scope: 'fixed-sample-evidence-conditional-on-independent-readout' as const,
  };
}

export interface PauliPulsePilotRequest {
  readonly pilotCohortId: string;
  readonly freezeTick: number;
  readonly maxMagnitudes: number;
  readonly positiveHalfAngleGrid: readonly PulseRational[];
  readonly counts: ReadonlyArray<{
    readonly id: string;
    readonly plus: number;
    readonly minus: number;
  }>;
  readonly targetGain: PulseRational;
  readonly bettingScale: PulseRational;
  readonly alpha: PulseRational;
}
const compare = (a: SignedRational, b: SignedRational) => {
  const d = a.n * b.d - b.n * a.d;
  return d < 0n ? -1 : d > 0n ? 1 : 0;
};
/** Bounded pilot selection: choose at most L magnitudes from a declared
 * rational grid, then each sector's sign or idle. Optimize the exact
 * linear minorant on pilot counts, not the unknown true gain. */
export function selectPauliPulseFromPilot(r: PauliPulsePilotRequest) {
  if (
    !id(r.pilotCohortId) ||
    !Number.isSafeInteger(r.freezeTick) ||
    r.freezeTick < 0 ||
    !Number.isSafeInteger(r.maxMagnitudes) ||
    r.maxMagnitudes < 1 ||
    r.maxMagnitudes > 8 ||
    r.counts.length < 1 ||
    r.counts.length > 16 ||
    r.positiveHalfAngleGrid.length < 1 ||
    r.positiveHalfAngleGrid.length > 8
  )
    throw new RangeError('Invalid bounded Pauli pilot selection');
  const target = read(r.targetGain),
    eta = read(r.bettingScale),
    alpha = read(r.alpha);
  if (
    target.n < 0n ||
    target.n >= target.d ||
    eta.n <= 0n ||
    alpha.n <= 0n ||
    alpha.n >= alpha.d ||
    math.sub(one, math.mul(eta, target)).n < 0n
  )
    throw new RangeError('Invalid pilot target and betting scale');
  let shots = 0;
  const ids = new Set<string>();
  for (const row of r.counts) {
    if (
      !id(row.id) ||
      ids.has(row.id) ||
      !Number.isSafeInteger(row.plus) ||
      !Number.isSafeInteger(row.minus) ||
      row.plus < 0 ||
      row.minus < 0 ||
      row.plus + row.minus > 4096
    )
      throw new RangeError('Invalid pilot counts');
    ids.add(row.id);
    shots += row.plus + row.minus;
  }
  if (shots < 1 || shots > 4096) throw new RangeError('Pilot shot budget exceeded');
  const grid = r.positiveHalfAngleGrid.map(read).sort(compare);
  if (grid.some((x, i) => x.n <= 0n || x.n > x.d || (i > 0 && compare(x, grid[i - 1]!) === 0)))
    throw new RangeError('Invalid positive half-angle grid');
  const toInput = (x: SignedRational): PulseRational => ({
    numerator: Number(x.n),
    denominator: Number(x.d),
  });
  const choices = r.counts.map((row) => {
    // Laplace smoothing is used only to select the bound ratio. Any positive
    // rational is a valid AM-GM bound, even with zero observed outcomes.
    const ratio = math.f(
      BigInt(Math.max(1, Math.round(1000 * Math.sqrt((row.minus + 1) / (row.plus + 1))))),
      1000n,
    );
    const zero = {
      id: row.id,
      halfAngleTangent: { numerator: 0, denominator: 1 },
      quadratureRatio: toInput(ratio),
    };
    type Choice = { sector: typeof zero; score: SignedRational };
    const idle: Choice = { sector: zero, score: math.f(0n) };
    const perMagnitude = grid.map((x) => {
      let best = idle;
      for (const sign of [1n, -1n]) {
        const u = math.f(sign * x.n, x.d),
          s = math.f(2n * u.n * u.d, u.d * u.d + u.n * u.n);
        const k = math.f(2n * u.n * u.n, u.d * u.d + u.n * u.n);
        const plus = math.sub(s, math.mul(k, ratio)),
          minus = math.sub(math.neg(s), math.mul(k, math.f(ratio.d, ratio.n)));
        if ([plus, minus].some((v) => math.add(one, math.mul(eta, math.sub(v, target))).n < 0n))
          continue;
        const score = math.add(
          math.scale(plus, BigInt(row.plus)),
          math.scale(minus, BigInt(row.minus)),
        );
        if (compare(score, best.score) > 0)
          best = { sector: { ...zero, halfAngleTangent: toInput(u) }, score };
      }
      return best;
    });
    return { idle, perMagnitude };
  });
  let bestScore = math.f(0n),
    bestSectors = choices.map((c) => c.idle.sector),
    subsets = 0;
  for (let mask = 0; mask < 1 << grid.length; mask++) {
    const active = grid.map((_, j) => j).filter((j) => mask & (1 << j));
    if (active.length > r.maxMagnitudes) continue;
    subsets++;
    let score = math.f(0n);
    const sectors = choices.map((c) => {
      let best = c.idle;
      for (const j of active) {
        const candidate = c.perMagnitude[j]!;
        if (compare(candidate.score, best.score) > 0) best = candidate;
      }
      score = math.add(score, best.score);
      return best.sector;
    });
    if (compare(score, bestScore) > 0) {
      bestScore = score;
      bestSectors = sectors;
    }
  }
  const empiricalMinorant = math.scale(bestScore, 1n, BigInt(shots));
  const common = {
    pilotShots: shots,
    subsets,
    empiricalMinorant: serializeSignedRational(empiricalMinorant),
    scope: 'exact-declared-grid-pilot-selection-not-validation' as const,
  };
  if (compare(empiricalMinorant, target) <= 0)
    return { ...common, selected: null, planDigest: null, status: 'abstain-on-pilot' as const };
  const selected: FrozenPauliPulseRequest = {
    pilotCohortId: r.pilotCohortId,
    freezeTick: r.freezeTick,
    maxMagnitudes: r.maxMagnitudes,
    sectors: bestSectors,
    targetGain: r.targetGain,
    bettingScale: r.bettingScale,
    alpha: r.alpha,
  };
  return {
    ...common,
    selected,
    planDigest: freezePauliPulseEvidence(selected).digest,
    status: 'frozen-for-fresh-validation' as const,
  };
}
