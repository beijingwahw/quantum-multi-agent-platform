import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyCzzdRationalTarget,
  type CzzdRationalTargetCertificateRequest,
} from './czzd-rational-target-certificate.js';
import { verifyCzzdRationalTarget } from './czzd-rational-target-certificate-replay.js';
/** A direct exact SU(8) audit for a declared Gaussian-rational matrix.
 * Unitarity and determinant one are separate, phase-sensitive conditions. */
export function auditCzzdExactRationalSU8(
  input: ReadonlyArray<readonly GaussianRationalInput[]>,
  maxRationalBits: number,
) {
  const r = structuredClone(input);
  if (r.length !== 8 || r.some((x) => x.length !== 8))
    throw new RangeError('Exact CZZD target must be 8 by 8');
  const a = boundedComplexRational(maxRationalBits),
    M = r.map((row) => row.map(a.pc)),
    eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d,
    isZero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n;
  let gram = true;
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const v = a.dot(
        M.map((row) => row[i]!),
        M.map((row) => row[j]!),
      );
      if (!eq(v.re, a.f(i === j ? 1n : 0n)) || v.im.n !== 0n) gram = false;
    }
  const div = (x: GaussianRational, y: GaussianRational) => {
    const t = a.norm(y);
    if (t.n === 0n) throw new Error('Zero determinant pivot');
    return a.cscale(a.cmul(x, a.conj(y)), t.d, t.n);
  };
  const E = M.map((row) => [...row]);
  let determinant = a.one;
  for (let k = 0; k < 8; k++) {
    const pivot = E.findIndex((row, i) => i >= k && !isZero(row[k]!));
    if (pivot < 0) {
      determinant = a.zero;
      break;
    }
    if (pivot !== k) {
      [E[k], E[pivot]] = [E[pivot]!, E[k]!];
      determinant = a.cscale(determinant, -1n);
    }
    const p = E[k]![k]!;
    determinant = a.cmul(determinant, p);
    for (let i = k + 1; i < 8; i++) {
      if (isZero(E[i]![k]!)) continue;
      const f = div(E[i]![k]!, p);
      for (let j = k + 1; j < 8; j++)
        E[i]![j] = a.cadd(E[i]![j]!, a.cscale(a.cmul(f, E[k]![j]!), -1n));
      E[i]![k] = a.zero;
    }
  }
  const special = eq(determinant.re, a.f(1n)) && determinant.im.n === 0n;
  return {
    status: gram && special ? ('certified-exact-SU8' as const) : ('not-exact-SU8' as const),
    certificate: {
      targetDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      exactGramIdentity: gram,
      determinant: a.serialize(determinant),
      determinantExactlyOne: special,
      exactSpecialUnitary: gram && special,
      globalPhaseChecked: true as const,
    },
  };
}
export type CzzdExactRationalTargetRequest = Omit<
  CzzdRationalTargetCertificateRequest,
  'targetApproximation' | 'externalTargetOperatorErrorUpper'
> & { readonly exactTarget: ReadonlyArray<readonly GaussianRationalInput[]> };
/** Use an exact declared SU(8) matrix as the target, not an approximate
 * matrix with an unaudited external error premise. */
export function certifyCzzdExactRationalTarget(input: CzzdExactRationalTargetRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-Gaussian-rational-SU8-target-CZZD-error-admission' as const,
    su = auditCzzdExactRationalSU8(r.exactTarget, r.circuit.template.maxRationalBits);
  if (su.status !== 'certified-exact-SU8')
    return { status: 'exact-target-not-SU8' as const, scope, certificate: null, targetAudit: su };
  const t = {
      circuit: r.circuit,
      targetApproximation: r.exactTarget,
      externalTargetOperatorErrorUpper: { numerator: '0', denominator: '1' },
      precisionBits: r.precisionBits,
      roundingBits: r.roundingBits,
      maxRationalizedReplayProducts: r.maxRationalizedReplayProducts,
    },
    p = certifyCzzdRationalTarget(t);
  if (p.certificate === null)
    return { status: 'target-certificate-withheld' as const, scope, certificate: null };
  const replay = verifyCzzdRationalTarget(t, p);
  if (replay.certificate === null)
    return { status: 'target-replay-withheld' as const, scope, certificate: null };
  return {
    status:
      p.status === 'strict-target-error-admitted'
        ? ('strict-exact-target-error-admitted' as const)
        : ('exact-target-error-bound-not-admitted' as const),
    scope,
    certificate: {
      targetAudit: su,
      targetProof: p,
      independentErrorReplay: replay,
      exactDeclaredTargetEstablished: true as const,
      externalApproximationPremiseNeeded: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
