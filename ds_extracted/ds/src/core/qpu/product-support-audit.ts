import { BackendError } from '../../utils/errors.js';
import { certifyProductSubspaceMass } from '../../research/product-subspace-mass.js';
import {
  certifyProductSupportUniformConfidence,
  type ProductSupportUniformConfidenceRequest,
} from '../../research/product-support-uniform-confidence.js';
import { parseExactProbabilityFraction } from '../../research/exact-probability.js';
export interface QpuProductSupportAuditOptions {
  /** Nonempty proper subset of task IDs in the submitted assignment problem.
   * The second factor consists of the remaining tasks. */
  readonly firstTaskIds: readonly string[];
  readonly rowLimit: number;
  readonly columnLimit: number;
  readonly maxNodes: number;
  /** Explicit caller-declared IID model only; never inferred from a backend. */
  readonly iidConfidence?: Pick<
    ProductSupportUniformConfidenceRequest,
    'assumptions' | 'radius' | 'failureTarget'
  >;
}
interface PreparedProductSupportAudit {
  readonly agentIds: readonly string[];
  readonly firstTaskIds: readonly string[];
  readonly secondTaskIds: readonly string[];
  readonly firstIndices: readonly number[];
  readonly secondIndices: readonly number[];
  readonly rowLimit: number;
  readonly columnLimit: number;
  readonly maxNodes: number;
  readonly iidConfidence?: QpuProductSupportAuditOptions['iidConfidence'];
}
interface BaseEvidence {
  readonly agentIds: readonly string[];
  readonly firstTaskIds: readonly string[];
  readonly secondTaskIds: readonly string[];
  readonly totalReads: number;
  readonly validReads: number;
  readonly invalidReads: number;
}
export type QpuProductSupportEvidence = BaseEvidence &
  (
    | { readonly status: 'unavailable-local-histogram' }
    | {
        readonly status: 'unavailable-cardinality-cap';
        readonly rowDistinctAtLeast: number;
        readonly columnDistinctAtLeast: number;
      }
    | {
        readonly status: 'available';
        readonly effectiveRowLimit: number;
        readonly effectiveColumnLimit: number;
        readonly rowAssignments: ReadonlyArray<readonly number[]>;
        readonly columnAssignments: ReadonlyArray<readonly number[]>;
        readonly certificate: ReturnType<typeof certifyProductSubspaceMass>;
        readonly rawProductMassLower: { readonly numerator: string; readonly denominator: string };
        readonly rawProductMassUpper: { readonly numerator: string; readonly denominator: string };
        readonly uniformConfidence?: ReturnType<typeof certifyProductSupportUniformConfidence>;
      }
  );
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
/** Validate the local-only option before any possible backend dispatch. */
export function prepareProductSupportAudit(
  taskIds: readonly string[],
  agentIds: readonly string[],
  options: QpuProductSupportAuditOptions,
): PreparedProductSupportAudit {
  if (agentIds.length === 0 || new Set(agentIds).size !== agentIds.length)
    throw new BackendError('Invalid product support agent index map');
  const raw: unknown = options;
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    !Array.isArray(options.firstTaskIds) ||
    options.firstTaskIds.length === 0 ||
    options.firstTaskIds.length >= taskIds.length ||
    new Set(options.firstTaskIds).size !== options.firstTaskIds.length ||
    !int(options.rowLimit, 1, 64) ||
    !int(options.columnLimit, 1, 64) ||
    !int(options.maxNodes, 1, 100_000)
  )
    throw new BackendError('Invalid assignment product support audit');
  const confidence = options.iidConfidence;
  if (confidence !== undefined) {
    const rawConfidence: unknown = confidence;
    if (typeof rawConfidence !== 'object' || rawConfidence === null || Array.isArray(rawConfidence))
      throw new BackendError('Invalid declared IID product-support confidence option');
    const rawAssumptions: unknown = confidence.assumptions;
    if (rawAssumptions !== 'iid-raw-shots-fixed-declared-assignment-universe')
      throw new BackendError('Invalid declared IID product-support confidence option');
    try {
      const radius = parseExactProbabilityFraction(
        confidence.radius.numerator,
        confidence.radius.denominator,
        256,
      );
      const target = parseExactProbabilityFraction(
        confidence.failureTarget.numerator,
        confidence.failureTarget.denominator,
        256,
      );
      if (radius.p === 0n || target.p === 0n || target.p === target.q)
        throw new RangeError('Invalid strict confidence probability');
    } catch (e) {
      throw new BackendError('Invalid declared IID product-support confidence option', {
        cause: e,
      });
    }
  }
  const selected = new Set<string>();
  const ids: readonly unknown[] = options.firstTaskIds;
  for (const id of ids) {
    if (typeof id !== 'string' || !taskIds.includes(id))
      throw new BackendError(
        'Product support audit references a task outside the submitted problem',
      );
    selected.add(id);
  }
  const firstIndices = taskIds.flatMap((id, i) => (selected.has(id) ? [i] : []));
  const secondIndices = taskIds.flatMap((id, i) => (selected.has(id) ? [] : [i]));
  return {
    agentIds: [...agentIds],
    firstIndices,
    secondIndices,
    firstTaskIds: firstIndices.map((i) => taskIds[i]!),
    secondTaskIds: secondIndices.map((i) => taskIds[i]!),
    rowLimit: options.rowLimit,
    columnLimit: options.columnLimit,
    maxNodes: options.maxNodes,
    ...(confidence === undefined ? {} : { iidConfidence: structuredClone(confidence) }),
  };
}
function base(
  prepared: PreparedProductSupportAudit,
  totalReads: number,
  invalidReads: number,
): BaseEvidence {
  if (!int(totalReads, 1, Number.MAX_SAFE_INTEGER) || !int(invalidReads, 0, totalReads))
    throw new BackendError('Invalid product support read denominator');
  return {
    agentIds: prepared.agentIds,
    firstTaskIds: prepared.firstTaskIds,
    secondTaskIds: prepared.secondTaskIds,
    totalReads,
    validReads: totalReads - invalidReads,
    invalidReads,
  };
}
export function unavailableLocalProductSupport(
  prepared: PreparedProductSupportAudit,
  totalReads: number,
): QpuProductSupportEvidence {
  return { ...base(prepared, totalReads, 0), status: 'unavailable-local-histogram' };
}
/** Consume the solve bridge's already-validated, aggregate legal assignments.
 * Observed counts only: not a physical fidelity or independence certificate.
 * No synthetic combinations enter the returned histogram, and invalid reads
 * stay in the raw denominator. */
export function auditObservedProductSupport(
  prepared: PreparedProductSupportAudit,
  histogram: Iterable<{ readonly assignment: readonly number[]; readonly occurrences: number }>,
  totalReads: number,
  invalidReads: number,
): QpuProductSupportEvidence {
  const evidence = base(prepared, totalReads, invalidReads);
  const rows = new Map<string, number[]>(),
    cols = new Map<string, number[]>(),
    pairs = new Map<string, Map<string, number>>();
  let counted = 0;
  const project = (assignment: readonly number[], indices: readonly number[]) =>
    indices.map((i) => assignment[i]!);
  for (const item of histogram) {
    if (
      item.assignment.length !== prepared.firstIndices.length + prepared.secondIndices.length ||
      new Set(item.assignment).size !== item.assignment.length ||
      item.assignment.some((a) => !int(a, 0, prepared.agentIds.length - 1))
    )
      throw new BackendError('Invalid aggregated assignment index map');
    if (!int(item.occurrences, 1, totalReads))
      throw new BackendError('Invalid aggregated assignment count');
    counted += item.occurrences;
    if (!int(counted, 1, evidence.validReads))
      throw new BackendError('Aggregated product support exceeds valid reads');
    const row = project(item.assignment, prepared.firstIndices),
      col = project(item.assignment, prepared.secondIndices);
    const rk = row.join(','),
      ck = col.join(',');
    rows.set(rk, row);
    cols.set(ck, col);
    if (rows.size > 64 || cols.size > 64)
      return {
        ...evidence,
        status: 'unavailable-cardinality-cap',
        rowDistinctAtLeast: rows.size,
        columnDistinctAtLeast: cols.size,
      };
    let rowMap = pairs.get(rk);
    if (rowMap === undefined) {
      rowMap = new Map<string, number>();
      pairs.set(rk, rowMap);
    }
    rowMap.set(ck, (rowMap.get(ck) ?? 0) + item.occurrences);
  }
  if (counted !== evidence.validReads || counted === 0)
    throw new BackendError('Product support histogram does not replay valid reads');
  const rowKeys = [...rows.keys()].sort(),
    colKeys = [...cols.keys()].sort();
  const weights = rowKeys.map((rk) => colKeys.map((ck) => pairs.get(rk)?.get(ck) ?? 0));
  const effectiveRowLimit = Math.min(prepared.rowLimit, rows.size),
    effectiveColumnLimit = Math.min(prepared.columnLimit, cols.size);
  const certificate = certifyProductSubspaceMass({
    weights,
    rowLimit: effectiveRowLimit,
    columnLimit: effectiveColumnLimit,
    maxNodes: prepared.maxNodes,
    maxIntegerBits: 64,
    mode: 'empirical-counts',
  });
  const uniformConfidence =
    prepared.iidConfidence === undefined
      ? undefined
      : certifyProductSupportUniformConfidence({
          ...prepared.iidConfidence,
          agentCount: prepared.agentIds.length,
          firstTaskCount: prepared.firstIndices.length,
          secondTaskCount: prepared.secondIndices.length,
          rowLimit: prepared.rowLimit,
          columnLimit: prepared.columnLimit,
          totalReads,
          empiricalLowerCount: Number(certificate.product.lower.numerator),
          empiricalUpperCount: Number(certificate.product.upper.numerator),
          maxRationalBits: 256,
        });
  return {
    ...evidence,
    status: 'available',
    ...(uniformConfidence === undefined ? {} : { uniformConfidence }),
    effectiveRowLimit,
    effectiveColumnLimit,
    rowAssignments: rowKeys.map((k) => rows.get(k)!),
    columnAssignments: colKeys.map((k) => cols.get(k)!),
    certificate,
    rawProductMassLower: {
      numerator: certificate.product.lower.numerator,
      denominator: String(totalReads),
    },
    rawProductMassUpper: {
      numerator: certificate.product.upper.numerator,
      denominator: String(totalReads),
    },
  };
}
