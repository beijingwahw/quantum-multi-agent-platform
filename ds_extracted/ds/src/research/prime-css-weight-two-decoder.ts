import { createHash } from 'node:crypto';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
import { certifyPrimeCssSingleSiteLookup } from './prime-css-single-site-lookup.js';
export interface PrimeCssWeightTwoDecoderRequest {
  readonly code: PrimeCssLogicalCode;
  readonly maxErrors: number;
}
const key = (a: readonly number[], b: readonly number[]) => JSON.stringify([a, b]);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Exact uniform weight-two Weyl coset census. Preserve every single-site
 * correction, and on a previously unassigned syndrome choose the most
 * populous stabilizer-equivalent logical class. */
export function certifyPrimeCssWeightTwoDecoder(input: PrimeCssWeightTwoDecoderRequest) {
  const r = structuredClone(input),
    basis = certifyPrimeCssLogicalBasis(r.code),
    n = basis.physicalQudits,
    p = basis.prime,
    types = p * p - 1;
  if (!Number.isSafeInteger(r.maxErrors) || r.maxErrors < 1 || r.maxErrors > 2000000)
    throw new RangeError('Invalid bounded prime CSS weight-two census');
  const total = ((n * (n - 1)) / 2) * types * types,
    scope =
      'exact-uniform-weight-two-css-coset-census-preserving-single-site-lookup-not-circuit-noise' as const;
  if (total > r.maxErrors)
    return { status: 'enumeration-budget-exhausted' as const, scope, certificate: null };
  const single = certifyPrimeCssSingleSiteLookup({ code: r.code, maxErrors: 1 + n * types });
  if (single.certificate === null)
    return { status: 'single-site-correction-unproved' as const, scope, certificate: null };
  const x = Array<number>(n).fill(0),
    z = [...x];
  const novel = new Map<string, Map<string, number>>();
  let existingCorrect = 0,
    existingIncorrect = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let a = 1; a <= types; a++)
        for (let b = 1; b <= types; b++) {
          x[i] = Math.floor(a / p);
          z[i] = a % p;
          x[j] = Math.floor(b / p);
          z[j] = b % p;
          const e = basis.classify(x, z),
            s = key(e.xSyndrome, e.zSyndrome),
            l = key(e.logicalX, e.logicalZ);
          const prior = single.certificate.lookup(e.xSyndrome, e.zSyndrome);
          if (prior) {
            if (l === key(prior.logicalX, prior.logicalZ)) existingCorrect++;
            else existingIncorrect++;
          } else {
            const sector = novel.get(s) ?? new Map<string, number>();
            sector.set(l, (sector.get(l) ?? 0) + 1);
            novel.set(s, sector);
          }
          x[i] = 0;
          z[i] = 0;
          x[j] = 0;
          z[j] = 0;
        }
  let novelCorrect = 0,
    novelCount = 0;
  const added = [];
  for (const [syndrome, sectors] of novel) {
    const ordered = [...sectors].sort(
      ([a, ac], [b, bc]) => bc - ac || (a < b ? -1 : a > b ? 1 : 0),
    );
    const [logical, count] = ordered[0]!;
    novelCorrect += count;
    novelCount += ordered.reduce((s, [, v]) => s + v, 0);
    added.push({
      syndrome,
      logical,
      correctedWeightTwoErrors: count,
      competingClasses: sectors.size,
    });
  }
  if (existingCorrect + existingIncorrect + novelCount !== total)
    throw new Error('Prime CSS weight-two census population mismatch');
  const correct = existingCorrect + novelCorrect,
    failed = total - correct,
    d = BigInt(types * types),
    m = BigInt(failed),
    g = gcd(m, d);
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      codeDigest: basis.digest,
      singleSiteLookupDigest: single.certificate.digest,
      weightTwoErrors: total,
      alreadyCorrectedWeightTwo: existingCorrect,
      novelSyndromeWeightTwoErrors: novelCount,
      novelCorrectedWeightTwo: novelCorrect,
      correctedWeightTwo: correct,
      uncorrectedWeightTwo: failed,
      leadingHomogeneousDepolarizingFailureCoefficient: {
        numerator: (m / g).toString(),
        denominator: (d / g).toString(),
      },
      addedSyndromeClasses: added,
      decoderDigest: createHash('sha256')
        .update(JSON.stringify([basis.digest, single.certificate.digest, added]))
        .digest('hex'),
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
