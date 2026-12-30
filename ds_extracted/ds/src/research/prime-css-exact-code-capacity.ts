import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
import { certifyPrimeCssSingleSiteLookup } from './prime-css-single-site-lookup.js';
import { certifyPrimeCssWeightTwoDecoder } from './prime-css-weight-two-decoder.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
export interface PrimeCssExactCapacityRequest {
  readonly code: PrimeCssLogicalCode;
  /** Nonnegative integer categorical weights indexed x*prime+z per site. */
  readonly siteWeights: ReadonlyArray<readonly number[]>;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxMassBits: number;
  readonly maxWeightTwoErrors?: number;
}
/** Exact independent site-Weyl code-capacity model. Convolve finite-prime
 * syndrome and logical-sector labels; MAP chooses the largest complete
 * coset mass for each syndrome, not the most likely individual error. */
export function certifyPrimeCssExactCapacity(input: PrimeCssExactCapacityRequest) {
  const r = structuredClone(input),
    basis = certifyPrimeCssLogicalBasis(r.code),
    p = basis.prime,
    n = basis.physicalQudits,
    k = basis.logicalQudits,
    h = basis.xRank + basis.zRank;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    r.siteWeights.length !== n ||
    !safe(r.maxStates, 1, 262144) ||
    !safe(r.maxTransitions, 1, 10000000) ||
    !safe(r.maxMassBits, 1, 16384)
  )
    throw new RangeError('Invalid bounded prime CSS code capacity');
  const scope =
    'exact-declared-independent-site-weyl-css-map-code-capacity-not-circuit-noise' as const;
  const lookup = certifyPrimeCssSingleSiteLookup({ code: r.code, maxErrors: 1 + n * (p * p - 1) });
  const two =
    r.maxWeightTwoErrors === undefined
      ? null
      : certifyPrimeCssWeightTwoDecoder({ code: r.code, maxErrors: r.maxWeightTwoErrors });
  if (two?.certificate === null)
    return { status: 'weight-two-lookup-withheld' as const, scope, certificate: null };
  const added = new Map(
    two?.certificate.addedSyndromeClasses.map((row) => [row.syndrome, row.logical]) ?? [],
  );
  const x = Array<number>(n).fill(0),
    z = [...x],
    initial = Array<number>(h + 2 * k).fill(0);
  const key = (v: readonly number[]) => v.join(',');
  type State = { digits: number[]; mass: bigint };
  let frontier = new Map<string, State>([[key(initial), { digits: initial, mass: 1n }]]),
    total = 1n,
    transitions = 0,
    peakStates = 1;
  for (const [site, weights] of r.siteWeights.entries()) {
    if (weights.length !== p * p || Array.from(weights).some((w) => !safe(w, 0, 1000000)))
      throw new RangeError('Invalid bounded prime CSS Weyl categorical mass');
    const w = Array.from(weights, BigInt),
      den = w.reduce((a, b) => a + b, 0n);
    if (den === 0n) throw new RangeError('Zero prime CSS site mass');
    total *= den;
    if (total.toString(2).length > r.maxMassBits)
      return { status: 'mass-budget-exhausted' as const, scope, certificate: null };
    const effects = w.flatMap((mass, i) => {
      if (mass === 0n) return [];
      x[site] = Math.floor(i / p);
      z[site] = i % p;
      const e = basis.classify(x, z);
      x[site] = 0;
      z[site] = 0;
      return [{ mass, digits: [...e.xSyndrome, ...e.zSyndrome, ...e.logicalX, ...e.logicalZ] }];
    });
    const next = new Map<string, State>();
    for (const s of frontier.values())
      for (const e of effects) {
        if (transitions === r.maxTransitions)
          return { status: 'transition-budget-exhausted' as const, scope, certificate: null };
        transitions++;
        const digits = s.digits.map((v, i) => (v + e.digits[i]!) % p),
          id = key(digits),
          mass = s.mass * e.mass,
          old = next.get(id);
        if (old) old.mass += mass;
        else {
          if (next.size === r.maxStates)
            return { status: 'state-budget-exhausted' as const, scope, certificate: null };
          next.set(id, { digits, mass });
        }
      }
    frontier = next;
    peakStates = Math.max(peakStates, next.size);
  }
  const syndromes = new Map<
    string,
    { best: bigint; total: bigint; known: bigint; expanded: bigint }
  >();
  let observed = 0n;
  for (const s of frontier.values()) {
    observed += s.mass;
    const syndrome = s.digits.slice(0, h),
      logical = s.digits.slice(h),
      id = key(syndrome);
    const row = syndromes.get(id) ?? { best: 0n, total: 0n, known: 0n, expanded: 0n };
    row.total += s.mass;
    if (s.mass > row.best) row.best = s.mass;
    const correction = lookup.certificate?.lookup(
      syndrome.slice(0, basis.xRank),
      syndrome.slice(basis.xRank),
    );
    if (correction && key(logical) === key([...correction.logicalX, ...correction.logicalZ])) {
      row.known += s.mass;
      row.expanded += s.mass;
    } else if (
      !correction &&
      added.get(JSON.stringify([syndrome.slice(0, basis.xRank), syndrome.slice(basis.xRank)])) ===
        JSON.stringify([logical.slice(0, k), logical.slice(k)])
    )
      row.expanded += s.mass;
    syndromes.set(id, row);
  }
  if (observed !== total) throw new Error('Prime CSS capacity mass conservation invariant');
  let best = 0n,
    known = 0n,
    expanded = 0n;
  for (const row of syndromes.values()) {
    best += row.best;
    known += row.known;
    expanded += row.expanded;
  }
  if (known > expanded || expanded > best || best > total)
    throw new Error('Prime CSS coset MAP mass invariant');
  const ratio = (x: bigint) => serializeExactProbability(exactProbability(x, total, r.maxMassBits));
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      codeDigest: basis.digest,
      totalMass: total.toString(),
      stateCount: frontier.size,
      syndromeCount: syndromes.size,
      peakStates,
      transitions,
      exactMapLogicalFailure: ratio(total - best),
      singleSiteLookupFailureUpper: lookup.certificate === null ? null : ratio(total - known),
      singleSiteLookupDigest: lookup.certificate?.digest ?? null,
      weightTwoLookupFailureUpper: two === null ? null : ratio(total - expanded),
      weightTwoLookupDigest: two?.certificate.decoderDigest ?? null,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
