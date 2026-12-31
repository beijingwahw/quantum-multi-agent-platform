import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactSmallCatalystReturn } from './exact-small-catalyst-return-replay.js';
import type {
  FiniteThetaCacheResourceMenuRequest,
  ThetaCacheRationalBound,
  selectFiniteThetaCacheResourceMenu,
} from './finite-theta-cache-resource-menu.js';
export type FiniteThetaCacheResourceMenuReport = ReturnType<
  typeof selectFiniteThetaCacheResourceMenu
>;
/** Original caches must all replay; never accept an omitted candidate
 * as an exclusion proof. Independent depth-first choice enumeration. */
export function verifyFiniteThetaCacheResourceMenu(
  input: FiniteThetaCacheResourceMenuRequest,
  claimed: FiniteThetaCacheResourceMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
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
      ) ||
      c.rows.length !== n
    )
      return mismatch('Original declared theta cache population invalid');
    const count = 2 ** n;
    if (count > r.maximumSearchAssignments)
      return mismatch('Original theta cache exhaustive assignment cap exceeded');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      parse = (x: ThetaCacheRationalBound) => {
        const f = a.pc({
          realNumerator: x.numerator,
          imaginaryNumerator: 0,
          denominator: x.denominator,
        }).re;
        if (f.n < 0n || f.n > f.d)
          throw new RangeError('Original theta cache error outside unit interval');
        return f;
      },
      cap = parse(r.maximumDeclaredTotalError),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    type Opt = { t: bigint; e: SignedRational; q: number };
    const options: Array<{ scratch: Opt; cache: Opt | null }> = [],
      rows = [];
    for (const [i, g] of r.groups.entries()) {
      const row = c.rows[i]!,
        uses = BigInt(g.uses),
        scratch = {
          t: uses * BigInt(g.scratchTCountPerUse),
          e: a.mul(parse(g.scratchDeclaredApproximationUpperPerUse), a.f(uses)),
          q: 0,
        };
      let cache: Opt | null = null,
        replay: ReturnType<typeof verifyExactSmallCatalystReturn> | null = null;
      if (g.cache !== null) {
        if (row.cacheReturnProof === null || Object.is(row.cacheReturnProof, undefined))
          return mismatch('Original declared cache proof omitted');
        replay = verifyExactSmallCatalystReturn(g.cache.exactReturn, row.cacheReturnProof);
        if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(row.cacheReturnReplay))
          return mismatch('Original declared cache exact factor-return proof invalid');
        cache = {
          t:
            BigInt(g.cache.declaredOfflinePreparationTCount) +
            uses * BigInt(replay.certificate.onlineTCount),
          e: a.add(
            parse(g.cache.declaredPreparationInfidelityUpper),
            a.mul(parse(g.cache.declaredPerUseTargetApproximationUpper), a.f(uses)),
          ),
          q: replay.certificate.catalystQubits,
        };
      } else if (row.cacheReturnProof !== null || row.cacheReturnReplay !== null)
        return mismatch('Unexpected cache proof for absent declared option');
      const show = (x: Opt) => ({
        totalDeclaredTGates: String(x.t),
        declaredTotalErrorUpper: serializeSignedRational(x.e),
        residentCatalystQubits: x.q,
      });
      rows.push({
        id: g.id,
        uses: g.uses,
        scratch: show(scratch),
        cache: cache ? show(cache) : null,
        cacheReturnProof: row.cacheReturnProof,
        cacheReturnReplay: replay,
      });
      options.push({ scratch, cache });
    }
    const accumulator: {
      best: { mask: number; t: bigint; e: SignedRational; q: number } | null;
      feasible: number;
    } = { best: null, feasible: 0 };
    function visit(i: number, mask: number, t: bigint, e: SignedRational, q: number): void {
      if (i === n) {
        if (q > r.maximumResidentCatalystQubits || cmp(e, cap) > 0n) return;
        accumulator.feasible++;
        const old = accumulator.best;
        if (
          !old ||
          t < old.t ||
          (t === old.t &&
            (cmp(e, old.e) < 0n ||
              (cmp(e, old.e) === 0n && (q < old.q || (q === old.q && mask < old.mask)))))
        )
          accumulator.best = { mask, t, e, q };
        return;
      }
      const opt = options[i]!;
      visit(i + 1, mask, t + opt.scratch.t, a.add(e, opt.scratch.e), q);
      if (opt.cache)
        visit(i + 1, mask + 2 ** i, t + opt.cache.t, a.add(e, opt.cache.e), q + opt.cache.q);
    }
    visit(0, 0, 0n, zero, 0);
    const best = accumulator.best,
      selected = best
        ? {
            cacheGroupIds: r.groups
              .filter((_, i) => Math.floor(best.mask / 2 ** i) % 2 === 1)
              .map((x) => x.id),
            totalDeclaredTGates: String(best.t),
            declaredTotalErrorUpper: serializeSignedRational(best.e),
            residentCatalystQubits: best.q,
          }
        : null,
      expected = {
        rows,
        examinedAssignments: count,
        feasibleAssignments: accumulator.feasible,
        selected,
        exactFiniteDeclaredMenuSearchComplete: true as const,
        offlinePreparationAndTargetApproximationCostsDeclaredOnly: true as const,
        arbitraryAngleSynthesisEstablished: false as const,
        physicalNoiseOrHardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-finite-declared-theta-cache-resource-menu') ||
      !Object.is(
        p.scope,
        'finite-declared-theta-cache-resident-memory-offline-online-T-error-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact finite theta cache menu selection differs');
    return {
      status: 'verified-finite-declared-theta-cache-resource-menu' as const,
      certificate: {
        artifactDigest: digest,
        selected,
        feasibleAssignments: accumulator.feasible,
        exactFiniteDeclaredMenuSearchComplete: true as const,
        offlinePreparationAndTargetApproximationCostsDeclaredOnly: true as const,
        arbitraryAngleSynthesisEstablished: false as const,
        physicalNoiseOrHardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
