import { createHash } from 'node:crypto';
import { oddParity, binaryMaskToRow } from './binary-linear.js';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  censusAbstractCssRepeatedRoundFaults,
  type AbstractCssRepeatedRoundFaultCensusRequest,
} from './abstract-css-repeated-round-fault-census.js';
import { verifyAbstractCssRepeatedRoundFaultCensus } from './abstract-css-repeated-round-fault-census-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface AbstractCssRepeatedFaultDecoderEnvelopeRequest {
  readonly census: AbstractCssRepeatedRoundFaultCensusRequest;
  readonly maximumIndependentCensusWork: number;
  /** Independent declared locations with uniform nonidentity Pauli alternatives
   * conditional on a fault at that location. Measurement has one alternative. */
  readonly faultProbabilityByKind: {
    readonly prep: Fraction;
    readonly gate: Fraction;
    readonly idle: Fraction;
    readonly measurement: Fraction;
  };
  readonly perLocationOverrides?: ReadonlyArray<{
    readonly locationId: string;
    readonly probability: Fraction;
  }>;
  readonly maxRationalBits: number;
  readonly maximumDecoderWork: number;
  readonly maximumDetectorCosetEntries: number;
}
type Response = { x: bigint; z: bigint; records: bigint };
/** Exact truncated independent declared-location MAP decoder envelope.
 * Group equal detector records by final data Pauli stabilizer coset.
 * Missing probability mass becomes an explicit tail, not success. */
export function certifyAbstractCssRepeatedFaultDecoderEnvelope(
  input: AbstractCssRepeatedFaultDecoderEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-repeated-abstract-CSS-independent-location-truncated-MAP-decoder-envelope' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentCensusWork, 1, 100000000) ||
    !safe(r.maximumDecoderWork, 1, 100000000) ||
    !safe(r.maximumDetectorCosetEntries, 1, 100000)
  )
    throw new RangeError('Invalid bounded repeated fault decoder work');
  const census = censusAbstractCssRepeatedRoundFaults(r.census),
    censusReplay = verifyAbstractCssRepeatedRoundFaultCensus(
      r.census,
      census,
      r.maximumIndependentCensusWork,
    );
  if (!census.certificate || !censusReplay.certificate)
    return {
      status: 'repeated-CSS-decoder-original-census-withheld' as const,
      scope,
      certificate: null,
    };
  const model = r.census,
    rounds = model.rounds,
    first = rounds[0]!,
    data = first.dataIds,
    checks = first.checks,
    all = [...data, ...checks.map((x) => x.id)],
    n = data.length,
    k = checks.length,
    R = rounds.length,
    locations = census.certificate.locations,
    L = locations.length,
    w = census.certificate.rows.length;
  const required = BigInt(census.certificate.requiredCombinations) + 1n,
    requiredWork =
      required * BigInt(L * 3 + R * k * 2 + n + k + 20) +
      BigInt(L * (w + 1) * 4) +
      BigInt(
        locations.reduce((s, x) => s + x.alternatives, 0) *
          (rounds.reduce((s, x) => s + x.gateOrder.length, 0) + R * k + 10),
      );
  if (requiredWork > BigInt(r.maximumDecoderWork))
    return { status: 'repeated-CSS-decoder-work-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const overrides = new Map(
    (r.perLocationOverrides ?? []).map((x) => [x.locationId, x.probability]),
  );
  if (
    overrides.size !== (r.perLocationOverrides ?? []).length ||
    [...overrides.keys()].some((id) => !locations.some((x) => x.id === id))
  )
    throw new RangeError('Original decoder probability override identity invalid');
  const rates = locations.map((x) => f(overrides.get(x.id) ?? r.faultProbabilityByKind[x.kind]));
  if (rates.some((p) => p.n < 0n || p.n > p.d))
    throw new RangeError('Original declared location fault probability outside unit interval');
  const bit = (id: string) => 1n << BigInt(all.indexOf(id)),
    dataMask = (1n << BigInt(n)) - 1n,
    checkMap = new Map(checks.map((x) => [x.id, x])),
    h = checks.map((x) => ({ basis: x.basis, mask: x.dataIds.reduce((s, d) => s | bit(d), 0n) }));
  const directed = rounds.map((round) =>
    round.gateOrder.map((g) =>
      checkMap.get(g.checkId)!.basis === 'X'
        ? { control: g.checkId, target: g.dataId }
        : { control: g.dataId, target: g.checkId },
    ),
  );
  const inject = (s: { x: bigint; z: bigint }, loc: (typeof locations)[number], code: number) => {
    for (const [i, id] of loc.qubits.entries()) {
      const mask = bit(id);
      if (code & (1 << (2 * i))) s.x ^= mask;
      if (code & (2 << (2 * i))) s.z ^= mask;
    }
  };
  const response = (loc: (typeof locations)[number], code: number): Response => {
    const state = { x: 0n, z: 0n };
    let records = 0n;
    for (let ri = 0; ri < R; ri++) {
      state.x &= dataMask;
      state.z &= dataMask;
      if (loc.roundIndex === ri && loc.kind === 'prep') inject(state, loc, code);
      for (let i = 0; i <= directed[ri]!.length; i++) {
        if (loc.roundIndex === ri && loc.kind === 'idle' && loc.index === i)
          inject(state, loc, code);
        if (i === directed[ri]!.length) continue;
        const g = directed[ri]![i]!,
          c = bit(g.control),
          t = bit(g.target);
        if (state.x & c) state.x ^= t;
        if (state.z & t) state.z ^= c;
        if (loc.roundIndex === ri && loc.kind === 'gate' && loc.index === i)
          inject(state, loc, code);
      }
      for (const [j, ch] of checks.entries()) {
        const flip =
            ch.basis === 'X' ? (state.z & bit(ch.id)) !== 0n : (state.x & bit(ch.id)) !== 0n,
          measurement = loc.roundIndex === ri && loc.kind === 'measurement' && loc.index === j;
        if (flip !== measurement) records |= 1n << BigInt(ri * k + j);
      }
    }
    return { x: state.x & dataMask, z: state.z & dataMask, records };
  };
  const responses = locations.map((x) =>
    Array.from({ length: x.alternatives }, (_, j) => response(x, j + 1)),
  );
  const basis = (rows: readonly bigint[]) => {
    const pivots = new Map<number, bigint>();
    for (let row of rows) {
      while (row) {
        const pivot = row.toString(2).length - 1,
          old = pivots.get(pivot);
        if (old === undefined) {
          pivots.set(pivot, row);
          break;
        }
        row ^= old;
      }
    }
    return [...pivots.entries()].sort((a, b) => b[0] - a[0]);
  };
  const bx = basis(h.filter((x) => x.basis === 'X').map((x) => x.mask)),
    bz = basis(h.filter((x) => x.basis === 'Z').map((x) => x.mask)),
    reduce = (v: bigint, rows: ReadonlyArray<[number, bigint]>) => {
      for (const [i, b] of rows) if (v & (1n << BigInt(i))) v ^= b;
      return v;
    };
  const detector = (s: Response) => {
    let out = 0n;
    for (let j = 0; j < R * k; j++) {
      const bit = (s.records >> BigInt(j)) & 1n,
        prev = j < k ? 0n : (s.records >> BigInt(j - k)) & 1n;
      out |= (bit ^ prev) << BigInt(j);
    }
    for (const [j, row] of h.entries()) {
      const q = oddParity((row.basis === 'X' ? s.z : s.x) & row.mask) ? 1n : 0n,
        prev = (s.records >> BigInt((R - 1) * k + j)) & 1n;
      out |= (q ^ prev) << BigInt(R * k + j);
    }
    return binaryMaskToRow(out, (R + 1) * k);
  };
  const table = new Map<string, Map<string, SignedRational>>();
  let entries = 0,
    enumerated = 0;
  const noFault = rates.map((v) => a.sub(one, v)),
    eventRates = rates.map((v, i) => a.scale(v, 1n, BigInt(locations[i]!.alternatives)));
  const account = (selected: ReadonlySet<number>, s: Response) => {
    enumerated++;
    let mass = one;
    for (let i = 0; i < L; i++) mass = a.mul(mass, selected.has(i) ? eventRates[i]! : noFault[i]!);
    if (mass.n === 0n) return;
    const d = detector(s),
      key = binaryMaskToRow(reduce(s.x, bx), n) + ':' + binaryMaskToRow(reduce(s.z, bz), n),
      group = table.get(d) ?? new Map<string, SignedRational>(),
      old = group.get(key);
    if (old === undefined && ++entries > r.maximumDetectorCosetEntries)
      throw new Error('repeated-CSS-decoder-table-withheld');
    group.set(key, a.add(old ?? zero, mass));
    table.set(d, group);
  };
  try {
    account(new Set(), { x: 0n, z: 0n, records: 0n });
    for (let q = 1; q <= w; q++) {
      const visit = (at: number, selected: number[], s: Response) => {
        if (selected.length === q) {
          account(new Set(selected), s);
          return;
        }
        for (let i = at; i <= L - (q - selected.length); i++)
          for (const x of responses[i]!)
            visit(i + 1, [...selected, i], {
              x: s.x ^ x.x,
              z: s.z ^ x.z,
              records: s.records ^ x.records,
            });
      };
      visit(0, [], { x: 0n, z: 0n, records: 0n });
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'repeated-CSS-decoder-table-withheld')
      return { status: 'repeated-CSS-decoder-table-withheld' as const, scope, certificate: null };
    throw error;
  }
  if (BigInt(enumerated) !== required)
    throw new Error('Original truncated decoder population incomplete');
  let enumeratedMass = zero,
    correctMass = zero;
  const rows = [...table.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([detector, group]) => {
      const cosets = [...group.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      let best: { key: string; mass: SignedRational } | null = null,
        total = zero;
      for (const [key, mass] of cosets) {
        total = a.add(total, mass);
        if (!best || a.sub(mass, best.mass).n > 0n) best = { key, mass };
      }
      enumeratedMass = a.add(enumeratedMass, total);
      correctMass = a.add(correctMass, best!.mass);
      return {
        detector,
        cosets: cosets.map(([key, mass]) => ({ coset: key, mass: serializeSignedRational(mass) })),
        selectedCoset: best!.key,
        selectedMass: serializeSignedRational(best!.mass),
        totalMass: serializeSignedRational(total),
      };
    });
  if (a.sub(enumeratedMass, one).n > 0n || a.sub(correctMass, enumeratedMass).n > 0n)
    throw new Error('Original declared truncated decoder mass not normalized');
  // A probability-generating-function recurrence independently checks
  // the total probability mass captured by the fault-weight truncation.
  let weightMass = Array.from({ length: w + 1 }, (_, i) => (i === 0 ? one : zero));
  for (const p of rates) {
    const next = weightMass.map((v, i) =>
      a.add(a.mul(v, a.sub(one, p)), i ? a.mul(weightMass[i - 1]!, p) : zero),
    );
    weightMass = next;
  }
  if (
    a.sub(
      weightMass.reduce((s, v) => a.add(s, v), zero),
      enumeratedMass,
    ).n !== 0n
  )
    throw new Error('Independent declared fault count mass disagrees with detector coset table');
  const faultCountProbabilityMass = weightMass.map(serializeSignedRational);
  const tail = a.sub(one, enumeratedMass),
    lower = a.sub(enumeratedMass, correctMass),
    upper = a.sub(one, correctMass),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          censusReplay.certificate.artifactDigest,
          rows,
          enumerated,
          serializeSignedRational(enumeratedMass),
          serializeSignedRational(correctMass),
          faultCountProbabilityMass,
        ]),
      )
      .digest('hex');
  return {
    status: 'certified-declared-repeated-CSS-truncated-MAP-decoder-envelope' as const,
    scope,
    certificate: {
      census,
      censusReplay,
      rows,
      enumeratedFaultCases: enumerated,
      enumeratedMass: serializeSignedRational(enumeratedMass),
      faultCountProbabilityMass,
      unexaminedTailMass: serializeSignedRational(tail),
      truncatedMapCorrectMass: serializeSignedRational(correctMass),
      optimalLogicalFailureLower: serializeSignedRational(lower),
      optimalLogicalFailureUpper: serializeSignedRational(upper),
      requiredDecoderWork: String(requiredWork),
      artifactDigest: digest,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
