import { createHash } from 'node:crypto';
import {
  certifyGoldilocksCurrentIslands,
  type GoldilocksIslandRequest,
} from './goldilocks-current-islands.js';
export interface GoldilocksLayerUpdate {
  readonly site: number;
  readonly rule: 'goldilocks' | 'pxp';
  /** Conditional exp(-i theta X/2), rational unit-circle entries. */
  readonly cosHalfNumerator: number;
  readonly sinHalfNumerator: number;
  readonly denominator: number;
}
export interface GoldilocksLayerSymmetryRequest extends GoldilocksIslandRequest {
  readonly layers: ReadonlyArray<readonly GoldilocksLayerUpdate[]>;
}
/** Sufficient exact symmetry certificate for homogeneous alternating-parity
 * layers. Same-parity controlled gates commute because their controls are
 * never targets. A missing orbit is not a proof of asymmetry. */
const isArray = (x: unknown): boolean => Array.isArray(x);
export function verifyGoldilocksLayerSymmetry(input: GoldilocksLayerSymmetryRequest) {
  const r = structuredClone(input),
    theory = certifyGoldilocksCurrentIslands(r),
    n = r.ringQubits;
  if (!isArray(r.layers) || r.layers.length > 10000)
    throw new RangeError('Invalid bounded QCA layer list');
  let globalDomainWall = true,
    total = 0;
  const records = r.layers.map((layer, index) => {
    if (!isArray(layer) || layer.length > n || total + layer.length > 200000)
      throw new RangeError('Invalid bounded QCA layer size');
    total += layer.length;
    const ids = new Set<number>();
    let parity: number | null = null,
      signature: string | null = null,
      homogeneous = true,
      layerDomainWall = true,
      active = 0;
    for (const u of layer) {
      const raw: unknown = u;
      if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid QCA update');
      const rule: unknown = u.rule;
      if (
        !Number.isSafeInteger(u.site) ||
        u.site < 0 ||
        u.site >= n ||
        ids.has(u.site) ||
        (rule !== 'goldilocks' && rule !== 'pxp') ||
        !Number.isSafeInteger(u.cosHalfNumerator) ||
        !Number.isSafeInteger(u.sinHalfNumerator) ||
        !Number.isSafeInteger(u.denominator) ||
        u.denominator <= 0
      )
        throw new RangeError('Invalid QCA update');
      ids.add(u.site);
      const c = BigInt(u.cosHalfNumerator),
        s = BigInt(u.sinHalfNumerator),
        d = BigInt(u.denominator);
      if (c * c + s * s !== d * d) throw new RangeError('QCA rotation is not exactly unitary');
      if (c === d && s === 0n) continue; // conditional +I is exactly trivial.
      active++;
      if (u.rule === 'pxp' && s !== 0n) layerDomainWall = false;
      if (parity === null) parity = u.site % 2;
      else if (parity !== u.site % 2)
        throw new RangeError('QCA layer mixes active target/control parities');
      function gcd(a: bigint, b: bigint) {
        a = a < 0n ? -a : a;
        while (b !== 0n) [a, b] = [b, a % b];
        return a;
      }
      const g = gcd(gcd(c, s < 0n ? -s : s), d),
        key = JSON.stringify([u.rule, String(c / g), String(s / g), String(d / g)]);
      if (signature === null) signature = key;
      else if (signature !== key) homogeneous = false;
    }
    const orbitComplete = active === 0 || active === n / 2;
    globalDomainWall &&= layerDomainWall;
    return {
      layer: index,
      activeUpdates: active,
      targetParity: parity,
      completeTranslationOrbit: orbitComplete,
      homogeneous,
      translationByTwoProved: orbitComplete && homogeneous,
      domainWallInvariant: layerDomainWall,
    };
  });
  const symmetry = records.every((l) => l.translationByTwoProved),
    islandsCertified = symmetry && theory.status === 'translation-islands-certified';
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    records,
    totalUpdates: total,
    twoSiteTranslationProved: symmetry,
    domainWallInvariant: globalDomainWall,
    currentIslandsCertified: islandsCertified,
    translationCertificate: theory,
    scope: 'declared-parity-layer-symmetry-sufficient-certificate' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
