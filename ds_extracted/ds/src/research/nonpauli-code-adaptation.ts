import { boundedComplexRational, type GaussianRationalInput } from './bounded-complex-rational.js';
import {
  certifyNonpauliKnillLaflamme,
  type NonpauliKnillLaflammeRequest,
} from './nonpauli-knill-laflamme.js';
type Matrix = ReadonlyArray<readonly GaussianRationalInput[]>;
type ErrorSpec = NonpauliKnillLaflammeRequest['errors'][number];
export interface NonpauliCodeAdaptationRequest {
  readonly originalCode: NonpauliKnillLaflammeRequest['codeVectors'];
  readonly combinedErrors: readonly ErrorSpec[];
  /** One common ancillary error manifest per candidate register size.
   * The actual declared enlarged error span is all E⊗F products. */
  readonly ancillaryErrorModels: ReadonlyArray<{
    readonly addedQubits: number;
    readonly errors: ReadonlyArray<{ readonly id: string; readonly matrix: Matrix }>;
  }>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly addedQubits: number;
    readonly codeVectors: NonpauliKnillLaflammeRequest['codeVectors'];
  }>;
  readonly maxWork: number;
  readonly maxRationalBits: number;
}
/** Rank a finite supplied candidate family by added qubits, not an
 * exhaustive search over all possible codes. Verify old/new tensor-product
 * error span—including declared ancillary errors—on every candidate. */
export function selectNonpauliCodeAdaptation(r: NonpauliCodeAdaptationRequest) {
  const k = r.originalCode.length,
    base = r.originalCode[0]?.length ?? 0;
  if (
    base < 2 ||
    base > 64 ||
    (base & (base - 1)) !== 0 ||
    k < 1 ||
    k > base ||
    r.candidates.length > 24 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20_000_000
  )
    throw new RangeError('Invalid bounded non-Pauli adaptation request');
  const a = boundedComplexRational(r.maxRationalBits);
  const existing = r.combinedErrors.filter((e) => e.family === 'existing');
  if (
    existing.length === 0 ||
    !r.combinedErrors.some((e) => e.family === 'new') ||
    r.combinedErrors.length > 16
  )
    throw new RangeError('Adaptation requires old and new error manifests');
  const models = new Map<
    number,
    NonpauliCodeAdaptationRequest['ancillaryErrorModels'][number]['errors']
  >();
  for (const model of r.ancillaryErrorModels) {
    if (
      !Number.isSafeInteger(model.addedQubits) ||
      model.addedQubits < 1 ||
      model.addedQubits > 5 ||
      models.has(model.addedQubits) ||
      base * 2 ** model.addedQubits > 64 ||
      model.errors.length < 1 ||
      model.errors.length * r.combinedErrors.length > 32
    )
      throw new RangeError('Invalid common ancillary error manifest');
    const dim = 2 ** model.addedQubits,
      seen = new Set<string>();
    let hasIdentity = false;
    for (const e of model.errors) {
      if (
        !e.id ||
        seen.has(e.id) ||
        e.matrix.length !== dim ||
        e.matrix.some((row) => row.length !== dim)
      )
        throw new RangeError('Invalid ancillary error');
      seen.add(e.id);
      if (
        e.matrix.every((row, i) =>
          row.every((v, j) => {
            const x = a.pc(v);
            return x.im.n === 0n && x.re.n === (i === j ? x.re.d : 0n);
          }),
        )
      )
        hasIdentity = true;
    }
    if (!hasIdentity)
      throw new RangeError('Ancillary error manifest must explicitly include identity');
    models.set(model.addedQubits, model.errors);
  }
  const candidateIds = new Set(['original']);
  const choices = [
    { id: 'original', addedQubits: 0, codeVectors: r.originalCode },
    ...r.candidates.map((c) => {
      if (
        !c.id ||
        candidateIds.has(c.id) ||
        !Number.isSafeInteger(c.addedQubits) ||
        c.addedQubits < 0 ||
        c.addedQubits > 5 ||
        base * 2 ** c.addedQubits > 64 ||
        (c.addedQubits > 0 && !models.has(c.addedQubits)) ||
        c.codeVectors.length !== k ||
        c.codeVectors.some((v) => v.length !== base * 2 ** c.addedQubits)
      )
        throw new RangeError('Invalid code adaptation candidate');
      candidateIds.add(c.id);
      return c;
    }),
  ].sort((a, b) => a.addedQubits - b.addedQubits);
  // Validate every combined base error once before any Kronecker lift.
  const allIds = new Set<string>();
  for (const e of r.combinedErrors) {
    const family: unknown = e.family;
    if (
      !e.id ||
      allIds.has(e.id) ||
      (family !== 'existing' && family !== 'new') ||
      e.matrix.length !== base ||
      e.matrix.some((row) => row.length !== base)
    )
      throw new RangeError('Invalid old/new base error manifest');
    allIds.add(e.id);
  }
  let remaining = r.maxWork;
  const original = certifyNonpauliKnillLaflamme({
    codeVectors: r.originalCode,
    errors: existing,
    maxRationalBits: r.maxRationalBits,
    maxWork: remaining,
  });
  const common = {
    original,
    scope:
      'finite-supplied-code-family-explicit-tensor-error-span-not-global-code-optimality-or-device' as const,
  };
  if (original.status !== 'exact-correctable-combined-span')
    return {
      ...common,
      status: 'original-code-not-certified' as const,
      usedWork: original.status === 'work-budget-exhausted' ? 0 : original.requiredWork,
      selected: null,
      examined: [],
    };
  remaining -= original.requiredWork;
  const cache = new Map<number, readonly ErrorSpec[]>();
  cache.set(0, r.combinedErrors);
  type Report = ReturnType<typeof certifyNonpauliKnillLaflamme>;
  const examined: Array<{ id: string; addedQubits: number; report: Report }> = [];
  let uncertainMinimum: number | null = null;
  for (const c of choices) {
    let errors = cache.get(c.addedQubits);
    if (errors === undefined) {
      const ancillary = models.get(c.addedQubits)!;
      // Charge every materialized tensor-product entry before constructing it.
      const dim = base * 2 ** c.addedQubits,
        liftWork = dim * dim * r.combinedErrors.length * ancillary.length;
      if (liftWork >= remaining)
        return {
          ...common,
          status: 'adaptation-work-exhausted' as const,
          usedWork: r.maxWork - remaining,
          selected: null,
          examined,
        };
      remaining -= liftWork;
      errors = r.combinedErrors.flatMap((e) =>
        ancillary.map((f, j) => {
          const em = e.matrix.map((row) => row.map(a.pc)),
            fm = f.matrix.map((row) => row.map(a.pc)),
            ad = f.matrix.length;
          return {
            id: e.id.length + ':' + e.id + ':' + j,
            family: e.family,
            matrix: Array.from({ length: dim }, (_, i) =>
              Array.from({ length: dim }, (_, j2) =>
                a.serialize(
                  a.cmul(em[Math.floor(i / ad)]![Math.floor(j2 / ad)]!, fm[i % ad]![j2 % ad]!),
                ),
              ),
            ),
          };
        }),
      );
      cache.set(c.addedQubits, errors);
    }
    if (remaining < 1)
      return {
        ...common,
        status: 'adaptation-work-exhausted' as const,
        usedWork: r.maxWork - remaining,
        selected: null,
        examined,
      };
    const report = certifyNonpauliKnillLaflamme({
      codeVectors: c.codeVectors,
      errors,
      maxRationalBits: r.maxRationalBits,
      maxWork: remaining,
    });
    examined.push({ id: c.id, addedQubits: c.addedQubits, report });
    if (report.status === 'work-budget-exhausted') {
      if (uncertainMinimum === null || c.addedQubits < uncertainMinimum)
        uncertainMinimum = c.addedQubits;
      continue;
    }
    remaining -= report.requiredWork;
    if (report.status === 'exact-correctable-combined-span')
      return {
        ...common,
        status:
          uncertainMinimum !== null && uncertainMinimum < c.addedQubits
            ? ('certified-candidate-minimality-not-resolved' as const)
            : ('minimum-added-qubits-in-declared-candidates' as const),
        usedWork: r.maxWork - remaining,
        selected: { id: c.id, addedQubits: c.addedQubits, report },
        examined,
      };
  }
  return {
    ...common,
    status:
      uncertainMinimum !== null
        ? ('adaptation-work-exhausted' as const)
        : ('no-correctable-declared-candidate' as const),
    usedWork: r.maxWork - remaining,
    selected: null,
    examined,
  };
}
