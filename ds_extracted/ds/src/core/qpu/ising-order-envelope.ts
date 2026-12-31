import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';

/** Declared uncertainty in a single frozen Ising Hamiltonian. Every listed
 * coefficient shares one unknown value across the compared candidates.
 * Unlisted couplers are assumed exactly zero by this mathematical model,
 * not by a hardware calibration claim. Bounds are in original model units.
 */
export interface IsingCoefficientEnvelope {
  readonly nominal: number;
  readonly min: number;
  readonly max: number;
}
export interface IsingOrderingRequest {
  readonly contextDigest: string;
  readonly linear: readonly IsingCoefficientEnvelope[];
  readonly quadratic: ReadonlyArray<
    IsingCoefficientEnvelope & { readonly left: number; readonly right: number }
  >;
  readonly preferred: readonly number[];
  readonly alternative: readonly number[];
}
const validArray = (x: unknown): boolean => Array.isArray(x);
const validObject = (x: unknown): boolean => x !== null && typeof x === 'object';
const abs = (x: bigint) => (x < 0n ? -x : x);
const unit = exactBinary64Units;
export function certifyIsingPairOrdering(r: IsingOrderingRequest) {
  const { contextDigest, linear, quadratic, preferred, alternative } = r;
  if (!validArray(linear)) throw new RangeError('Invalid Ising coefficient list');
  const n = linear.length;
  if (
    typeof contextDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(contextDigest) ||
    n < 1 ||
    n > 8192 ||
    !validArray(quadratic) ||
    quadratic.length > 32768 ||
    !validArray(preferred) ||
    !validArray(alternative) ||
    preferred.length !== n ||
    alternative.length !== n
  )
    throw new RangeError('Invalid Ising pair envelope context');
  for (let i = 0; i < n; i++)
    if (![-1, 1].includes(preferred[i]!) || ![-1, 1].includes(alternative[i]!))
      throw new RangeError('Invalid Ising candidate spin');
  const encoded: Array<readonly [string, string, string, string]> = [],
    seen = new Set<string>();
  let nominalGap = 0n,
    minGap = 0n,
    maxGap = 0n,
    absoluteUniformError = 0n,
    changedTerms = 0;
  function add(key: string, c: IsingCoefficientEnvelope, delta: number) {
    if (
      !validObject(c) ||
      !Number.isFinite(c.nominal) ||
      !Number.isFinite(c.min) ||
      !Number.isFinite(c.max) ||
      c.min > c.nominal ||
      c.nominal > c.max
    )
      throw new RangeError('Invalid coefficient interval');
    const nom = unit(c.nominal),
      lo = unit(c.min),
      hi = unit(c.max),
      d = BigInt(delta);
    encoded.push([key, nom.toString(), lo.toString(), hi.toString()]);
    absoluteUniformError += 2n * (abs(nom - lo) > abs(hi - nom) ? abs(nom - lo) : abs(hi - nom));
    nominalGap += d * nom;
    if (delta !== 0) changedTerms++;
    minGap += d * (d >= 0n ? lo : hi);
    maxGap += d * (d >= 0n ? hi : lo);
  }
  for (let i = 0; i < n; i++) add('h:' + i, linear[i]!, alternative[i]! - preferred[i]!);
  for (const edge of quadratic) {
    if (
      !validObject(edge) ||
      !Number.isSafeInteger(edge.left) ||
      !Number.isSafeInteger(edge.right) ||
      edge.left < 0 ||
      edge.right < 0 ||
      edge.left >= n ||
      edge.right >= n ||
      edge.left === edge.right
    )
      throw new RangeError('Invalid coefficient edge');
    const i = Math.min(edge.left, edge.right),
      j = Math.max(edge.left, edge.right),
      key = 'j:' + i + ':' + j;
    if (seen.has(key)) throw new RangeError('Duplicate coefficient edge');
    seen.add(key);
    add(key, edge, alternative[i]! * alternative[j]! - preferred[i]! * preferred[j]!);
  }
  const hash = createHash('sha256').update(JSON.stringify({ contextDigest, n }));
  for (const term of encoded.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)))
    hash.update('\n' + JSON.stringify(term));
  const digest = hash.digest('hex');
  // Exact strings are authoritative. Rounded floating outputs are display-only.
  const number = (x: bigint) => roundExactBinary64Units(x, 1n);
  return {
    envelopeDigest: digest,
    preferred: [...preferred],
    alternative: [...alternative],
    coefficientCount: encoded.length,
    changedTerms,
    unitExponent: -1074,
    nominalGapUnits: nominalGap.toString(),
    lowerGapUnits: minGap.toString(),
    upperGapUnits: maxGap.toString(),
    uniformPairErrorUnits: absoluteUniformError.toString(),
    nominalGap: number(nominalGap),
    lowerGap: number(minGap),
    upperGap: number(maxGap),
    uniformPairError: number(absoluteUniformError),
    status:
      minGap > 0n
        ? 'strictly-preferred'
        : maxGap < 0n
          ? 'strictly-alternative'
          : minGap === 0n && maxGap === 0n
            ? 'identical-energy'
            : 'ordering-not-certified',
  };
}
