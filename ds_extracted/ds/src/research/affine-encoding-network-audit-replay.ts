import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyAffineEncodingWalshObstruction } from './affine-encoding-walsh-obstruction-replay.js';
import type {
  AffineEncodingNetworkAuditRequest,
  auditAffineEncodingNetwork,
} from './affine-encoding-network-audit.js';
export type AffineEncodingNetworkAuditReport = ReturnType<typeof auditAffineEncodingNetwork>;
export function verifyAffineEncodingNetworkAudit(
  input: AffineEncodingNetworkAuditRequest,
  claimed: AffineEncodingNetworkAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const t = r.target,
      n = 2 ** t.inputBits,
      d = t.targets[0]?.length ?? 0,
      m = r.inputEncoding[0]?.length ?? 0;
    const safe = (x: number, lo: number, hi: number) =>
      Number.isSafeInteger(x) && x >= lo && x <= hi;
    if (
      !safe(t.inputBits, 1, 12) ||
      !safe(m, 1, 32) ||
      !safe(d, 1, 32) ||
      r.inputEncoding.length !== n ||
      r.inputEncoding.some((x) => x.length !== m) ||
      r.matrix.length !== d ||
      r.matrix.some((x) => x.length !== m) ||
      r.offset.length !== d ||
      !safe(r.maximumAggregateWork, 1, 10000000) ||
      !safe(r.maximumIndependentWork, 1, 100000000)
    )
      return mismatch('Original full affine field manifest invalid');
    const requiredWork = n * (m + d) * (2 * t.inputBits + 8) + n * d * (m + 4),
      requiredIndependentWork = (2 * n * n + 8 * n) * (d + m);
    if (requiredWork > r.maximumAggregateWork || requiredIndependentWork > r.maximumIndependentWork)
      return mismatch('Original aggregate affine audit budget exceeded');
    const source = verifyAffineEncodingWalshObstruction(
        { ...t, targets: r.inputEncoding },
        c.sourceProof,
        r.maximumIndependentWork,
      ),
      target = verifyAffineEncodingWalshObstruction(t, c.targetProof, r.maximumIndependentWork);
    if (
      !source.certificate ||
      !target.certificate ||
      !source.certificate.exactTargetInDegreeClass ||
      JSON.stringify([source, target]) !== JSON.stringify([c.sourceReplay, c.targetReplay])
    )
      return mismatch('Original independent preparation degree or target Walsh evidence differs');
    const a = boundedComplexRational(t.maxRationalBits),
      matrix = r.matrix.map((row) => row.map(a.pc)),
      offset = r.offset.map(a.pc);
    const outputs = r.inputEncoding.map((raw) => {
      const row = raw.map(a.pc);
      return matrix.map((v, j) => {
        let re = offset[j]!.re,
          im = offset[j]!.im;
        for (let i = 0; i < m; i++) {
          const x = row[i]!,
            y = v[i]!;
          re = a.add(re, a.sub(a.mul(x.re, y.re), a.mul(x.im, y.im)));
          im = a.add(im, a.add(a.mul(x.re, y.im), a.mul(x.im, y.re)));
        }
        return { re, im };
      });
    });
    const perWord = outputs.map((row, i) =>
      row.reduce((sum, v, j) => {
        const f = a.pc(t.targets[i]![j]!),
          re = a.sub(v.re, f.re),
          im = a.sub(v.im, f.im);
        return a.add(sum, a.add(a.mul(re, re), a.mul(im, im)));
      }, a.f(0n)),
    );
    const mean = a.scale(perWord.reduce(a.add, a.f(0n)), 1n, BigInt(n)),
      worst = perWord.reduce((x, y) => (a.sub(x, y).n >= 0n ? x : y), a.f(0n)),
      lower = target.certificate.minimumUniformMeanSquaredError,
      bound = a.f(BigInt(lower.numerator), BigInt(lower.denominator));
    if (a.sub(mean, bound).n < 0n)
      return mismatch('Actual original affine error violates proved degree-class lower bound');
    if (
      !Object.is(p.status, 'audited-declared-affine-network') ||
      !Object.is(
        p.scope,
        'declared-complete-classical-field-affine-network-source-degree-and-target-error-audit',
      ) ||
      JSON.stringify([
        c.outputs,
        c.perWordSquaredErrors,
        c.uniformMeanSquaredError,
        c.worstCaseSquaredError,
        c.minimumDegreeClassMeanSquaredError,
        c.excessOverDegreeClassOptimum,
        c.requiredWork,
        c.requiredIndependentWork,
        c.physicalNetworkRealizabilityEstablished,
        c.quantumStateErrorBoundEstablished,
      ]) !==
        JSON.stringify([
          outputs.map((row) => row.map(a.serialize)),
          perWord.map(serializeSignedRational),
          serializeSignedRational(mean),
          serializeSignedRational(worst),
          lower,
          serializeSignedRational(a.sub(mean, bound)),
          requiredWork,
          requiredIndependentWork,
          false,
          false,
        ])
    )
      return mismatch('Original actual fixed affine field output or error ledger differs');
    return {
      status: 'verified-declared-affine-network-error-audit' as const,
      certificate: {
        uniformMeanSquaredError: serializeSignedRational(mean),
        worstCaseSquaredError: serializeSignedRational(worst),
        minimumDegreeClassMeanSquaredError: lower,
        quantumStateErrorBoundEstablished: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
