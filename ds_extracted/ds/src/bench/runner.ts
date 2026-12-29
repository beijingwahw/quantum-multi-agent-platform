/** Complete, independently replayable seeded solver matrix. A plan digest is
 * an integrity identifier, not authentication or a hardware advantage claim. */
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { makeBenchInstance, recordFamily, type BenchInstanceSpec } from './generator.js';
import { defaultSolvers, type BenchSolver } from './opponents.js';
import { isValidAssignment } from '../core/quantum-optimizer.js';
import { exactQpuWelfareModel, roundedQpuWelfare } from '../core/qpu/exact-assignment-welfare.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
import { BenchReportError } from '../utils/errors.js';
export type BenchStatus = 'ok' | 'skipped' | 'invalid' | 'solver-error';
export interface BenchRow {
  readonly track: string;
  readonly instanceId: string;
  readonly m: number;
  readonly n: number;
  readonly seed: number;
  readonly solver: string;
  readonly kind: 'classical' | 'quantum';
  readonly welfare: number | null;
  readonly optimal: number;
  readonly gap: number | null;
  readonly hit: boolean;
  readonly skipped: boolean;
  readonly status: BenchStatus;
  readonly ms: number;
  readonly assignment: readonly number[] | null;
}
interface BenchSolverDeclaration {
  readonly id: string;
  readonly kind: 'classical' | 'quantum';
  readonly maxQubits?: number;
}
export interface BenchRun {
  readonly rows: readonly BenchRow[];
  readonly expectedCells: number;
  readonly generatedAt: string;
  readonly seed: number;
  readonly solverIds: readonly string[];
  readonly instanceSpecs: readonly BenchInstanceSpec[];
  readonly solverDeclarations: readonly BenchSolverDeclaration[];
  readonly planDigest: string;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const specId = (s: BenchInstanceSpec) => `${s.track}-m${s.m}n${s.n}-s${s.seed}`;
function digest(
  specs: readonly BenchInstanceSpec[],
  solvers: readonly BenchSolverDeclaration[],
  seed: number,
) {
  return createHash('sha256').update(JSON.stringify({ specs, solvers, seed })).digest('hex');
}
function admit(
  specs: readonly BenchInstanceSpec[],
  solvers: readonly BenchSolverDeclaration[],
  seed: number,
) {
  if (
    !Number.isSafeInteger(seed) ||
    !isArray(specs) ||
    specs.length < 1 ||
    specs.length > 1000 ||
    !isArray(solvers) ||
    solvers.length < 1 ||
    solvers.length > 100
  )
    throw new BenchReportError('Invalid benchmark plan');
  const instances = Array.from(specs, (s) => {
    const raw: unknown = s;
    if (raw === null || typeof raw !== 'object')
      throw new BenchReportError('Invalid benchmark instance spec');
    const track: unknown = s.track;
    if (
      (track !== 'linear' && track !== 'np-hard') ||
      !Number.isSafeInteger(s.m) ||
      !Number.isSafeInteger(s.n) ||
      s.m < 1 ||
      s.n < s.m ||
      s.n > 64 ||
      !Number.isSafeInteger(s.seed)
    )
      throw new BenchReportError('Invalid benchmark instance spec');
    return { track: s.track, m: s.m, n: s.n, seed: s.seed };
  });
  let totalWork = 0;
  for (const { m, n } of instances) {
    let work = 1;
    for (let i = 0; i < m; i++) {
      work *= n - i;
      if (work > 200000) throw new BenchReportError('Benchmark referee work budget exceeded');
    }
    totalWork += work;
  }
  if (totalWork > 1000000 || new Set(instances.map(specId)).size !== instances.length)
    throw new BenchReportError('Duplicate benchmark instance or reference budget exceeded');
  const declarations = Array.from(solvers, (s) => {
    const raw: unknown = s;
    if (raw === null || typeof raw !== 'object')
      throw new BenchReportError('Invalid benchmark solver declaration');
    const kind: unknown = s.kind;
    if (
      typeof s.id !== 'string' ||
      !s.id.trim() ||
      /[|\r\n]/.test(s.id) ||
      (kind !== 'classical' && kind !== 'quantum') ||
      (s.maxQubits !== undefined && (!Number.isSafeInteger(s.maxQubits) || s.maxQubits < 0))
    )
      throw new BenchReportError('Invalid benchmark solver declaration');
    return {
      id: s.id,
      kind: s.kind,
      ...(s.maxQubits === undefined ? {} : { maxQubits: s.maxQubits }),
    };
  });
  if (new Set(declarations.map((s) => s.id)).size !== declarations.length)
    throw new BenchReportError('Duplicate benchmark solver declaration');
  return { instances, declarations };
}
function reference(spec: BenchInstanceSpec) {
  const instance = makeBenchInstance(spec),
    model = exactQpuWelfareModel(instance.problem);
  const optimum = model.smallOptimum();
  if (optimum === null || optimum <= 0n)
    throw new BenchReportError('Seeded benchmark reference must have positive feasible optimum');
  return { instance, model, optimum, optimal: roundedQpuWelfare(optimum) };
}
function score(ref: ReturnType<typeof reference>, assignment: number[]) {
  if (!isValidAssignment(ref.instance.problem, assignment)) return null;
  const w = ref.model.score(assignment);
  if (w > ref.optimum)
    throw new BenchReportError('Assignment contradicts exact benchmark reference');
  const gap = roundExactBinary64Units((ref.optimum - w) * (1n << 1074n), ref.optimum);
  if (gap === null) throw new BenchReportError('Benchmark gap not representable');
  return { welfare: roundedQpuWelfare(w), gap, hit: w === ref.optimum };
}
export function defaultSpecs(): BenchInstanceSpec[] {
  return recordFamily();
}
export function runBenchmark(
  specs: readonly BenchInstanceSpec[] = defaultSpecs(),
  solvers: readonly BenchSolver[] = defaultSolvers(42),
  seed = 42,
): BenchRun {
  const { instances, declarations } = admit(specs, solvers, seed);
  const functions = Array.from(solvers, (s) => s.solve.bind(s));
  const refs = instances.map(reference);
  const rows: BenchRow[] = [];
  for (const [i, d] of declarations.entries())
    for (const ref of refs) {
      const spec = ref.instance.spec,
        t0 = performance.now(),
        over = d.maxQubits !== undefined && ref.instance.nqubits > d.maxQubits;
      const base = {
        track: spec.track,
        instanceId: ref.instance.id,
        m: spec.m,
        n: spec.n,
        seed: spec.seed,
        solver: d.id,
        kind: d.kind,
        optimal: ref.optimal,
      };
      const empty = (status: Exclude<BenchStatus, 'ok'>, ms: number): BenchRow => ({
        ...base,
        status,
        ms,
        skipped: status === 'skipped',
        welfare: null,
        gap: null,
        hit: false,
        assignment: null,
      });
      if (over) {
        rows.push(empty('skipped', 0));
        continue;
      }
      let assignment: number[];
      try {
        const result = functions[i]!(structuredClone(ref.instance.problem));
        const raw: unknown = result.assignment;
        if (!Array.isArray(raw) || !Array.from(raw).every(Number.isSafeInteger)) {
          rows.push(empty('invalid', performance.now() - t0));
          continue;
        }
        assignment = Array.from(raw) as number[];
      } catch {
        rows.push(empty('solver-error', performance.now() - t0));
        continue;
      }
      const ms = performance.now() - t0,
        quality = score(ref, assignment);
      rows.push(
        quality === null
          ? empty('invalid', ms)
          : { ...base, ...quality, assignment, ms, status: 'ok', skipped: false },
      );
    }
  return {
    rows,
    expectedCells: instances.length * declarations.length,
    generatedAt: new Date().toISOString(),
    seed,
    solverIds: declarations.map((s) => s.id),
    instanceSpecs: instances,
    solverDeclarations: declarations,
    planDigest: digest(instances, declarations, seed),
  };
}
export function checkRun(run: BenchRun): string[] {
  const problems: string[] = [];
  if (!isArray(run.rows)) return ['Malformed benchmark rows'];
  if (run.rows.length !== run.expectedCells)
    problems.push(
      `row count ${run.rows.length} !== expected cells ${run.expectedCells} — selection suspected`,
    );
  let p: ReturnType<typeof admit>;
  try {
    p = admit(run.instanceSpecs, run.solverDeclarations, run.seed);
  } catch {
    return [...problems, 'Missing or invalid benchmark plan; selection suspected'];
  }
  const { instances, declarations } = p;
  if (
    run.planDigest !== digest(instances, declarations, run.seed) ||
    run.expectedCells !== instances.length * declarations.length ||
    !isArray(run.solverIds) ||
    JSON.stringify(run.solverIds) !== JSON.stringify(declarations.map((s) => s.id))
  )
    problems.push('Benchmark plan digest or matrix size mismatch — selection suspected');
  const refs = new Map(instances.map((s) => [specId(s), reference(s)])),
    solvers = new Map(declarations.map((s) => [s.id, s]));
  const seen = new Set<string>(),
    seenSolvers = new Set<string>();
  for (const r of run.rows) {
    const raw: unknown = r;
    if (raw === null || typeof raw !== 'object') {
      problems.push('Malformed benchmark row');
      continue;
    }
    const key = `${r.instanceId}::${r.solver}`;
    if (seen.has(key)) problems.push('duplicate cell ' + key);
    seen.add(key);
    const d = solvers.get(r.solver),
      ref = refs.get(r.instanceId);
    if (d === undefined) {
      problems.push(
        `row solver '${r.solver}' not among the run's declared solverIds; matrix incomplete`,
      );
      continue;
    }
    seenSolvers.add(r.solver);
    if (r.instanceId !== `${r.track}-m${r.m}n${r.n}-s${r.seed}`)
      problems.push(
        `row instanceId '${r.instanceId}' disagrees with its own spec — doctored identity suspected`,
      );
    if (ref === undefined) {
      problems.push('Undeclared benchmark instance ' + r.instanceId);
      continue;
    }
    const over = d.maxQubits !== undefined && ref.instance.nqubits > d.maxQubits;
    if (
      r.track !== ref.instance.spec.track ||
      r.m !== ref.instance.spec.m ||
      r.n !== ref.instance.spec.n ||
      r.seed !== ref.instance.spec.seed ||
      r.kind !== d.kind ||
      r.optimal !== ref.optimal ||
      !Number.isFinite(r.ms) ||
      r.ms < 0 ||
      r.skipped !== over ||
      (r.status === 'skipped') !== over
    )
      problems.push('Inconsistent benchmark cell ' + key);
    if (r.status === 'ok') {
      const raw: unknown = r.assignment;
      const quality =
        Array.isArray(raw) && Array.from(raw).every(Number.isSafeInteger)
          ? score(ref, Array.from(raw) as number[])
          : null;
      if (quality === null) problems.push('Invalid benchmark assignment ' + key);
      else if (quality.welfare !== r.welfare || quality.gap !== r.gap || quality.hit !== r.hit)
        problems.push('Benchmark assignment evidence mismatch ' + key);
    } else {
      const status: unknown = r.status;
      if (
        (status !== 'skipped' && status !== 'invalid' && status !== 'solver-error') ||
        r.assignment !== null ||
        r.welfare !== null ||
        r.gap !== null ||
        r.hit
      )
        problems.push('Malformed non-result cell ' + key);
    }
  }
  if (seenSolvers.size !== declarations.length)
    problems.push('Solver matrix incomplete; selection suspected');
  for (const d of declarations)
    for (const s of instances)
      if (!seen.has(`${specId(s)}::${d.id}`))
        problems.push('Missing planned cell ' + specId(s) + '::' + d.id);
  return problems;
}
