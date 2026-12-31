import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyExactSmallCatalystReturn,
  type ExactSmallCatalystReturnRequest,
} from './exact-small-catalyst-return.js';
import { verifyExactSmallCatalystReturn } from './exact-small-catalyst-return-replay.js';
export interface ThetaCacheRationalBound {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface FiniteThetaCacheResourceMenuRequest {
  readonly groups: ReadonlyArray<{
    readonly id: string;
    readonly uses: number;
    readonly scratchTCountPerUse: number;
    readonly scratchDeclaredApproximationUpperPerUse: ThetaCacheRationalBound;
    readonly cache: {
      readonly exactReturn: ExactSmallCatalystReturnRequest;
      readonly declaredOfflinePreparationTCount: number;
      readonly declaredPreparationInfidelityUpper: ThetaCacheRationalBound;
      readonly declaredPerUseTargetApproximationUpper: ThetaCacheRationalBound;
    } | null;
  }>;
  readonly maximumResidentCatalystQubits: number;
  readonly maximumDeclaredTotalError: ThetaCacheRationalBound;
  readonly maximumSearchAssignments: number;
  readonly maxRationalBits: number;
}
/** Exact finite declared choice menu. Each chosen cache pays its declared
 * preparation cost and infidelity once, verified online T count per use,
 * and declared target approximation per use. All catalysts are resident;
 * no measured synthesis, physical noise or arbitrary-angle guarantee. */
export function selectFiniteThetaCacheResourceMenu(input: FiniteThetaCacheResourceMenuRequest) {
  const r = structuredClone(input),
    scope = 'finite-declared-theta-cache-resident-memory-offline-online-T-error-menu' as const,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    n = r.groups.length;
  if (
    !safe(n, 1, 20) ||
    !safe(r.maximumResidentCatalystQubits, 0, 1000) ||
    !safe(r.maximumSearchAssignments, 1, 1048576) ||
    new Set(r.groups.map((x) => x.id)).size !== n ||
    r.groups.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.uses, 1) ||
        !safe(x.scratchTCountPerUse, 0) ||
        (x.cache !== null && !safe(x.cache.declaredOfflinePreparationTCount, 0)),
    )
  )
    throw new RangeError('Original theta cache group or finite menu cap invalid');
  const count = 2 ** n;
  if (count > r.maximumSearchAssignments)
    return { status: 'theta-cache-menu-search-work-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    cap = (x: ThetaCacheRationalBound) => {
      const f = a.pc({
        realNumerator: x.numerator,
        imaginaryNumerator: 0,
        denominator: x.denominator,
      }).re;
      if (f.n < 0n || f.n > f.d)
        throw new RangeError('Original declared theta-cache error must be between zero and one');
      return f;
    },
    errorCap = cap(r.maximumDeclaredTotalError),
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  type Option = { T: bigint; error: SignedRational; qubits: number };
  const rows = [],
    options: Array<{ scratch: Option; cache: Option | null }> = [];
  for (const g of r.groups) {
    const uses = BigInt(g.uses),
      scratch: Option = {
        T: uses * BigInt(g.scratchTCountPerUse),
        error: a.scale(cap(g.scratchDeclaredApproximationUpperPerUse), uses),
        qubits: 0,
      };
    let cache: Option | null = null,
      proof: ReturnType<typeof certifyExactSmallCatalystReturn> | null = null,
      replay: ReturnType<typeof verifyExactSmallCatalystReturn> | null = null;
    if (g.cache) {
      const prep = cap(g.cache.declaredPreparationInfidelityUpper),
        per = cap(g.cache.declaredPerUseTargetApproximationUpper);
      proof = certifyExactSmallCatalystReturn(g.cache.exactReturn);
      replay = verifyExactSmallCatalystReturn(g.cache.exactReturn, proof);
      if (!replay.certificate)
        return {
          status: 'theta-cache-original-factor-return-withheld' as const,
          scope,
          certificate: null,
        };
      cache = {
        T:
          BigInt(g.cache.declaredOfflinePreparationTCount) +
          uses * BigInt(replay.certificate.onlineTCount),
        error: a.add(prep, a.scale(per, uses)),
        qubits: replay.certificate.catalystQubits,
      };
    }
    const show = (x: Option) => ({
      totalDeclaredTGates: String(x.T),
      declaredTotalErrorUpper: serializeSignedRational(x.error),
      residentCatalystQubits: x.qubits,
    });
    rows.push({
      id: g.id,
      uses: g.uses,
      scratch: show(scratch),
      cache: cache ? show(cache) : null,
      cacheReturnProof: proof,
      cacheReturnReplay: replay,
    });
    options.push({ scratch, cache });
  }
  let best: { mask: number; T: bigint; error: SignedRational; qubits: number } | null = null,
    feasible = 0;
  for (let mask = 0; mask < count; mask++) {
    let T = 0n,
      error = zero,
      qubits = 0,
      valid = true;
    for (const [i, o] of options.entries()) {
      const selected = (mask & (1 << i)) !== 0 ? o.cache : o.scratch;
      if (!selected) {
        valid = false;
        break;
      }
      T += selected.T;
      error = a.add(error, selected.error);
      qubits += selected.qubits;
    }
    if (!valid || qubits > r.maximumResidentCatalystQubits || cmp(error, errorCap) > 0n) continue;
    feasible++;
    if (
      !best ||
      T < best.T ||
      (T === best.T &&
        (cmp(error, best.error) < 0n ||
          (cmp(error, best.error) === 0n &&
            (qubits < best.qubits || (qubits === best.qubits && mask < best.mask)))))
    )
      best = { mask, T, error, qubits };
  }
  const selected = best
      ? {
          cacheGroupIds: r.groups.filter((_, i) => (best.mask & (1 << i)) !== 0).map((x) => x.id),
          totalDeclaredTGates: String(best.T),
          declaredTotalErrorUpper: serializeSignedRational(best.error),
          residentCatalystQubits: best.qubits,
        }
      : null,
    certificate = {
      rows,
      examinedAssignments: count,
      feasibleAssignments: feasible,
      selected,
      exactFiniteDeclaredMenuSearchComplete: true as const,
      offlinePreparationAndTargetApproximationCostsDeclaredOnly: true as const,
      arbitraryAngleSynthesisEstablished: false as const,
      physicalNoiseOrHardwareExecuted: false as const,
    };
  return {
    status: 'certified-finite-declared-theta-cache-resource-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
