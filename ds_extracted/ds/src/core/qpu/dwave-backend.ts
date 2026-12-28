/**
 * D-Wave transport. The explicit structuredTarget path follows the documented
 * SAPI v3 structured Ising protocol using caller-supplied working-graph order
 * and direct logical placement. It does not automatically minor-embed.
 *
 * The historical JSON triple/dictionary adapter remains for compatible mocks
 * and gateways; it is not the official hybrid BQM multipart upload protocol.
 * Token presence, injected transports and adapter replies do not establish
 * physical QPU origin. The default registry therefore retains local fallback.
 */

import type {
  QuantumBackend,
  QpuSampleSet,
  QpuSolveOptions,
  QpuExecutionOrigin,
} from './quantum-backend.js';
import { registerBackend, DEFAULT_NUM_READS_DWAVE } from './quantum-backend.js';
import { decodeCouplingKey } from '../quantum-optimizer.js';
import { BackendError } from '../../utils/errors.js';
import {
  encodeSapiQpIsing,
  decodeSapiQpIsingAnswer,
  type SapiQpTopology,
} from './sapi-qp-codec.js';
import { prepareExactSapiRange, type SapiIsingRangeRequest } from './sapi-ising-range.js';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';

export interface DWaveStructuredTarget {
  readonly topology: SapiQpTopology;
  readonly logicalToPhysical: readonly number[];
  /** Explicit measured/declarative solver range profile for exact rescaling. */
  readonly programmingRange?: Omit<SapiIsingRangeRequest, 'model'>;
}

export interface DWaveConfig {
  /** Explicit, declared solver working graph and direct physical placement.
   * Without it the historical custom-adapter wire protocol remains available,
   * but is not an official SAPI structured hardware path. */
  structuredTarget?: DWaveStructuredTarget;
  token?: string;
  endpoint?: string;
  /** Leap 混合求解器名（默认）或结构化 QPU 求解器名 */
  solver?: string;
  /**
   * 可注入传输函数（默认全局 fetch）。测试注入 mock 可去除真实
   * TCP 握手/端口分配/关闭挂起等网络时序（受限网络 CI 间歇红的主因），
   * 生产路径不受影响。
   */
  fetch?: typeof fetch;
}

const DEFAULT_ENDPOINT = 'https://cloud.dwavesys.com/sapi/v2';
const DEFAULT_SOLVER = 'hybrid_binary_quadratic_model_version2p';

/** SAPI 问题对象的最小形状（轮询与答案提取实际消费的字段） */
interface DWaveProblemResponse {
  id?: string;
  status?: string;
  answer?: unknown;
  error_message?: unknown;
  num_occurrences_sum?: number;
}

/** 可继续轮询的进行中状态；其余未知状态（EXCEPTION 等）立即失败 */
const PENDING_STATUSES = new Set(['PENDING', 'IN_PROGRESS', 'SUBMITTED']);

/**
 * Q3 自适应轮询节流：固定 500ms 对分钟级的混合求解是每分钟 ~120 次
 * 的无效轰炸。轮询间隔从 500ms 起几何翻倍至 5000ms 封顶；间隔是
 * solveIsing 的局部状态，每次提交（即每个终态）自然重置。POST 与
 * 轮询共享同一 timeoutMs 预算（deadline 在 POST 之前起算，sleep 前
 * 完整退避必须容纳于剩余预算，POST 的 AbortSignal 也只拿剩余时间）。
 */
const POLL_INTERVAL_BASE_MS = 500;
const POLL_INTERVAL_GROWTH = 2;
const POLL_INTERVAL_MAX_MS = 5000;

/** 解析后的答案（内部统一格式） */
interface DWaveAnswer {
  solutions: number[][];
  energies: number[];
  occurrences: number[];
}

export class DWaveBackend implements QuantumBackend {
  readonly name: string;
  readonly realHardware: boolean;
  private readonly executionOrigin: QpuExecutionOrigin;
  readonly wireProtocol: 'sapi-qp-v3' | 'legacy-adapter';
  private readonly structuredTarget: DWaveStructuredTarget | undefined;
  private readonly legacyTransportAllowed: boolean;

  private readonly token: string;
  private readonly endpoint: string;
  private readonly solverName: string;
  private readonly transport: typeof fetch;

  constructor(config: DWaveConfig = {}) {
    this.token = config.token ?? process.env.DWAVE_API_TOKEN ?? process.env.D_WAVE_API_TOKEN ?? '';
    const rawEndpoint = config.endpoint ?? process.env.DWAVE_API_ENDPOINT ?? DEFAULT_ENDPOINT;
    let parsed: URL;
    try {
      parsed = new URL(rawEndpoint);
    } catch {
      throw new BackendError('DWaveBackend: invalid endpoint URL');
    }
    const local =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';
    // Check the parsed protocol/hostname, never a permissive textual prefix.
    // No credentials, query or fragment can be embedded in the API base.
    if (
      (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    )
      throw new BackendError(
        'DWaveBackend: endpoint must be https (or exact loopback http), without URL credentials, query or fragment',
      );
    this.endpoint = parsed.toString().replace(/\/+$/, '');
    this.structuredTarget =
      config.structuredTarget === undefined ? undefined : structuredClone(config.structuredTarget);
    this.solverName =
      config.solver ??
      this.structuredTarget?.topology.solverName ??
      process.env.DWAVE_SOLVER ??
      DEFAULT_SOLVER;
    if (this.structuredTarget !== undefined) {
      if (
        this.solverName !== this.structuredTarget.topology.solverName ||
        this.solverName.startsWith('hybrid')
      )
        throw new BackendError('DWave structured target solver identity mismatch');
      const model = {
        topology: this.structuredTarget.topology,
        logicalToPhysical: this.structuredTarget.logicalToPhysical,
        linear: this.structuredTarget.logicalToPhysical.map(() => 0),
        quadratic: [],
      };
      encodeSapiQpIsing(model);
      if (this.structuredTarget.programmingRange !== undefined)
        prepareExactSapiRange({ ...this.structuredTarget.programmingRange, model });
    }
    this.wireProtocol = this.structuredTarget === undefined ? 'legacy-adapter' : 'sapi-qp-v3';
    // Injected transports and the historical non-SAPI wire are not physical
    // evidence. Only the official structured network path declares hardware
    // capability; even that does not prove quantum advantage.
    const officialHost =
      parsed.hostname === 'cloud.dwavesys.com' || parsed.hostname.endsWith('.cloud.dwavesys.com');
    this.legacyTransportAllowed = config.fetch !== undefined || !officialHost;
    this.realHardware =
      this.structuredTarget !== undefined &&
      config.fetch === undefined &&
      parsed.protocol === 'https:' &&
      officialHost;
    this.executionOrigin =
      config.fetch !== undefined
        ? 'injected-transport'
        : this.realHardware
          ? 'structured-provider-declared'
          : this.structuredTarget === undefined
            ? 'legacy-adapter'
            : 'custom-gateway-unattributed';
    this.transport = config.fetch ?? ((input, init) => fetch(input, init));
    this.name = `dwave:${this.solverName}`;
  }

  isAvailable(): boolean {
    return (
      this.token.length > 0 && (this.structuredTarget !== undefined || this.legacyTransportAllowed)
    );
  }

  async solveIsing(
    h: number[],
    j: Map<number, number>,
    nqubits: number,
    options: QpuSolveOptions = {},
  ): Promise<QpuSampleSet> {
    if (this.token.length === 0) {
      throw new BackendError(
        'DWaveBackend: missing credentials. Set the DWAVE_API_TOKEN environment ' +
          'variable or pass a token to the constructor.',
      );
    }
    if (!this.isAvailable())
      throw new BackendError(
        'DWave official endpoint requires explicit structuredTarget (or SapiHybridBqmBackend for hybrid BQM); legacy adapter is only supported with an injected transport or compatible custom gateway',
      );
    const numReads = options.numReads ?? DEFAULT_NUM_READS_DWAVE; // Q8
    const timeoutMs = options.timeoutMs ?? 60_000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
      throw new BackendError('DWave timeoutMs must be a positive bounded integer');
    if (!Number.isSafeInteger(numReads) || numReads < 1)
      throw new BackendError('DWave numReads must be a positive safe integer');

    // 混合求解器 → bqm 三元组格式；结构化求解器 → 经典 ising 字典格式
    const structured = this.structuredTarget;
    if (
      structured !== undefined &&
      (h.length !== nqubits || structured.logicalToPhysical.length !== nqubits)
    )
      throw new BackendError('DWave structured placement must match logical model dimension');
    const model =
      structured === undefined
        ? undefined
        : {
            topology: structured.topology,
            logicalToPhysical: structured.logicalToPhysical,
            linear: [...h],
            quadratic: [...j].map(([key, coefficient]) => {
              const { q1, q2 } = decodeCouplingKey(key, nqubits);
              return { left: q1, right: q2, coefficient };
            }),
          };
    const rangePlan =
      model === undefined || structured?.programmingRange === undefined
        ? undefined
        : prepareExactSapiRange({ ...structured.programmingRange, model });
    if (rangePlan !== undefined && numReads * (nqubits + j.size) > 5_000_000)
      throw new BackendError('Original-energy reporting work budget exceeded');
    const official =
      model === undefined ? undefined : (rangePlan?.encoded ?? encodeSapiQpIsing(model));
    const isHybrid = this.solverName.startsWith('hybrid');
    const body: Record<string, unknown> = isHybrid
      ? {
          solver: this.solverName,
          type: 'bqm',
          data: {
            linear: denseLinear(h),
            quadratic: sparseQuadratic(j, nqubits),
          },
          params: { num_reads: numReads, label: 'quantum-multi-agent-scheduler' },
        }
      : {
          solver: this.solverName,
          type: 'ising',
          data: {
            h: Object.fromEntries(h.map((value, q) => [String(q), value])),
            J: Object.fromEntries(
              [...j.entries()].map(([key, value]) => [couplingLabel(key, nqubits), value]),
            ),
          },
          params: { num_reads: numReads, label: 'quantum-multi-agent-scheduler' },
        };

    // 提交（异步任务可能返回 PENDING → 轮询直到 COMPLETED）。
    // 提交成功后的任何失败路径都会触发已付费问题的孤儿化——finally 兜底
    // best-effort 取消，不让它继续烧 QPU 配额。
    // R15：deadline 在 POST **之前**起算，POST 与轮询共享同一 timeoutMs
    // 预算（原实现 POST 独享整份 timeoutMs、完成后再起算 deadline，
    // 总墙钟可逼近 2×timeoutMs）。
    const deadline = Date.now() + timeoutMs;
    const rawSubmitted = await this.post<unknown>(
      official === undefined ? 'problems/' : 'problems',
      official === undefined
        ? body
        : [
            {
              solver: official.solver,
              type: 'ising',
              label: 'quantum-multi-agent-scheduler',
              data: official.data,
              params: {
                num_reads: numReads,
                ...(rangePlan === undefined ? {} : { auto_scale: rangePlan.requestedAutoScale }),
              },
            },
          ],
      this.remainingBeforeDeadline(deadline),
    );
    const submitted =
      official === undefined
        ? (rawSubmitted as DWaveProblemResponse)
        : this.readStructuredSubmission(rawSubmitted);
    const submittedId = submitted.id;
    let problem = submitted;
    try {
      this.remainingBeforeDeadline(deadline);
      // Q3：首次轮询等基础间隔，之后每轮仍在跑则几何退避（封顶 5000ms）；
      // 间隔随本次 solveIsing 调用重置——终态即出循环，无需显式复位
      let pollIntervalMs = POLL_INTERVAL_BASE_MS;
      while (problem.status !== 'COMPLETED') {
        if (problem.status === 'FAILED' || problem.status === 'CANCELLED') {
          throw new BackendError(
            `DWave problem ${problem.status}: ${JSON.stringify(problem.error_message ?? {})}`,
          );
        }
        // 未知状态（EXCEPTION 等）不可重试：立即失败而不是空转到超时
        if (problem.status === undefined || !PENDING_STATUSES.has(problem.status)) {
          throw new BackendError(
            `DWave problem entered unknown status '${problem.status}' (id=${problem.id ?? 'none'})`,
          );
        }
        if (!submittedId) {
          throw new BackendError('DWave submit response is missing the problem id; cannot poll');
        }
        const remaining = deadline - Date.now();
        if (remaining <= pollIntervalMs) {
          // A truncated wait can wake a millisecond early and accidentally poll.
          // If the complete throttle interval cannot fit, cancel immediately.
          throw new BackendError(
            `DWave polling timed out (${timeoutMs}ms), problem id ${problem.id}`,
          );
        }
        await sleep(pollIntervalMs);
        // 每次请求只消耗「退避之后」的剩余预算，总墙钟时间不超过
        // timeoutMs——继承 sleep 前的旧预算会让总时长超限一个退避间隔。
        // 瞬态轮询失败（网络抖动/5xx）重试一次而不是抛弃已提交的问题。
        problem = await this.pollWithRetry(submittedId, deadline);
        if (structured !== undefined) this.assertStructuredIdentity(problem, submittedId);
        // Q3：非终态 → 下一次轮询退避一档（COMPLETED 时循环条件已兜住）
        pollIntervalMs = Math.min(pollIntervalMs * POLL_INTERVAL_GROWTH, POLL_INTERVAL_MAX_MS);
      }
    } catch (error) {
      if (submittedId) await this.cancelQuietly(submittedId);
      throw error;
    }

    const answer =
      structured === undefined
        ? parseAnswer(problem.answer, nqubits)
        : decodeSapiQpIsingAnswer(
            problem.answer,
            structured.logicalToPhysical,
            structured.topology.numVariables,
          );
    const energies =
      rangePlan === undefined || model === undefined
        ? answer.energies
        : (() => {
            // Re-evaluate in original Ising units, rather than trusting a reverse
            // floating-point scaling of provider energies. Retain provider values.
            if (
              answer.solutions.length * (model.linear.length + model.quadratic.length) >
              5_000_000
            )
              throw new BackendError('Original-energy reporting work budget exceeded');
            const fields = model.linear.map(exactBinary64Units);
            const couplings = model.quadratic.map((e) => ({
              ...e,
              units: exactBinary64Units(e.coefficient),
            }));
            return answer.solutions.map((spins) => {
              let value = fields.reduce((sum, h, i) => sum + h * BigInt(spins[i]!), 0n);
              for (const e of couplings)
                value += e.units * BigInt(spins[e.left]! * spins[e.right]!);
              const rounded = roundExactBinary64Units(value, 1n);
              if (rounded === null)
                throw new BackendError('Original Ising energy outside finite reporting domain');
              return rounded;
            });
          })();
    this.remainingBeforeDeadline(deadline);
    return {
      spins: answer.solutions,
      energies,
      ...(rangePlan === undefined
        ? {}
        : {
            programmingEvidence: {
              rangeDigest: rangePlan.rangeDigest,
              downscaleExponent: rangePlan.downscaleExponent,
              providerReportedEnergies: answer.energies,
            },
          }),
      occurrences: answer.occurrences,
      solver: this.solverName,
      realHardware: this.realHardware,
      executionOrigin: this.executionOrigin,
    };
  }

  private readStructuredSubmission(raw: unknown): DWaveProblemResponse {
    if (!Array.isArray(raw) || raw.length !== 1)
      throw new BackendError('DWave SAPI submission must return exactly one problem');
    const problem: unknown = raw[0];
    this.assertStructuredIdentity(problem);
    return problem;
  }

  private assertStructuredIdentity(
    raw: unknown,
    expectedId?: string,
  ): asserts raw is DWaveProblemResponse {
    const target = this.structuredTarget;
    if (target === undefined || typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new BackendError('Malformed structured SAPI problem response');
    const problem = raw as Record<string, unknown>,
      solver = problem.solver;
    if (
      typeof problem.id !== 'string' ||
      !problem.id.trim() ||
      (expectedId !== undefined && problem.id !== expectedId) ||
      problem.type !== 'ising' ||
      typeof solver !== 'object' ||
      solver === null ||
      !('name' in solver) ||
      solver.name !== target.topology.solverName ||
      !('version' in solver) ||
      typeof solver.version !== 'object' ||
      solver.version === null ||
      !('graph_id' in solver.version) ||
      solver.version.graph_id !== target.topology.graphId
    )
      throw new BackendError('DWave SAPI problem, solver or working graph identity mismatch');
  }

  private remainingBeforeDeadline(deadline: number): number {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new BackendError('DWave problem timed out');
    return remaining;
  }

  /** Every attempt and reply uses the same absolute deadline. Retry-After
   * cannot reopen an expired budget; cancellation is separate cleanup. */
  private async pollWithRetry(problemId: string, deadline: number): Promise<DWaveProblemResponse> {
    let retried = false;
    for (;;) {
      const remaining = this.remainingBeforeDeadline(deadline);
      try {
        const reply = await this.get<DWaveProblemResponse>(
          `problems/${encodeURIComponent(problemId)}`,
          remaining,
        );
        this.remainingBeforeDeadline(deadline);
        return reply;
      } catch (error) {
        const after = this.remainingBeforeDeadline(deadline);
        if (!retried && after > 500) {
          retried = true;
          const retryAfterMs = (error as { retryAfterMs?: number }).retryAfterMs;
          const backoff = Math.ceil(retryAfterMs ?? (String(error).includes('429') ? 1000 : 500));
          if (!Number.isFinite(backoff) || backoff >= after)
            throw new BackendError('DWave problem timed out before the required retry backoff');
          await sleep(backoff);
          continue;
        }
        throw error;
      }
    }
  }

  /** best-effort 取消远端问题（失败静默——取消本身不应掩盖原始错误） */
  private async cancelQuietly(problemId: string): Promise<void> {
    try {
      await this.del(`problems/${encodeURIComponent(problemId)}`, 5_000);
    } catch {
      // 忽略：问题可能已结束，或网络已不可用
    }
  }

  private async post<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
    let response: Response;
    try {
      response = await this.transport(`${this.endpoint}/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Auth-Token': this.token,
          ...(this.structuredTarget === undefined
            ? {}
            : { Accept: 'application/vnd.dwave.sapi.problems+json; version=3' }),
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new BackendError(
        `DWave POST ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new BackendError(
        `DWave POST ${path} → HTTP ${response.status}: ${await safeText(response)}`,
      );
    }
    return parseJson<T>(response, path);
  }

  private async get<T>(path: string, timeoutMs: number): Promise<T> {
    let response: Response;
    try {
      response = await this.transport(`${this.endpoint}/${path}`, {
        headers: {
          'X-Auth-Token': this.token,
          ...(this.structuredTarget === undefined
            ? {}
            : { Accept: 'application/vnd.dwave.sapi.problem+json; version=3' }),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new BackendError(
        `DWave GET ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    if (!response.ok) {
      const error = new BackendError(
        `DWave GET ${path} → HTTP ${response.status}: ${await safeText(response)}`,
      );
      // 429 携带 Retry-After：透传给重试方（Q3），避免限流窗口内盲重试
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after'));
        if (Number.isFinite(retryAfter) && retryAfter > 0) {
          (error as BackendError & { retryAfterMs?: number }).retryAfterMs = retryAfter * 1000;
        }
      }
      throw error;
    }
    return parseJson<T>(response, path);
  }

  private async del(path: string, timeoutMs: number): Promise<void> {
    const response = await this.transport(`${this.endpoint}/${path}`, {
      method: 'DELETE',
      headers: {
        'X-Auth-Token': this.token,
        ...(this.structuredTarget === undefined
          ? {}
          : { Accept: 'application/vnd.dwave.sapi.problem+json; version=3' }),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok && response.status !== 404) {
      throw new BackendError(`DWave DELETE ${path} → HTTP ${response.status}`);
    }
  }
}

/** 2xx 但非 JSON 的响应体给出带上下文的错误，而不是裸 SyntaxError */
async function parseJson<T>(response: Response, path: string): Promise<T> {
  const text = await response.text().catch(() => '');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BackendError(
      `DWave ${path} returned a non-JSON body: ${text.slice(0, 200) || '<empty>'}`,
    );
  }
}

// ----------------------------------------------------------------------------
// 编码辅助
// ----------------------------------------------------------------------------

/** 稠密线性项 → [[q, h_q], ...]（bqm 三元组格式，跳过零项） */
function denseLinear(h: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let q = 0; q < h.length; q++) {
    if (h[q] !== 0) out.push([q, h[q]!]);
  }
  return out;
}

/** 耦合 Map（键 q1*nq+q2）→ [[q1, q2, J], ...] */
function sparseQuadratic(j: Map<number, number>, nqubits: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const [key, value] of j) {
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    out.push([q1, q2, value]);
  }
  return out;
}

/** 耦合 Map 键 → "q1,q2"（经典 ising 字典格式） */
function couplingLabel(key: number, nqubits: number): string {
  const { q1, q2 } = decodeCouplingKey(key, nqubits);
  return `${q1},${q2}`;
}

// ----------------------------------------------------------------------------
// 响应解析：经典格式 + qp 压缩格式
// ----------------------------------------------------------------------------

function parseAnswer(rawAnswer: unknown, nqubits: number): DWaveAnswer {
  if (typeof rawAnswer !== 'object' || rawAnswer === null) {
    throw new BackendError('DWave response is missing the answer field');
  }
  const answer = rawAnswer as Record<string, unknown>;

  // 经典格式：solutions 为 ±1 自旋数组（逐元素验证，不盲信外部 JSON 形状）
  if (Array.isArray(answer.solutions)) {
    const solutions = answer.solutions.map((row) => {
      if (!Array.isArray(row) || row.length !== nqubits || !row.every((v) => v === 1 || v === -1)) {
        throw new BackendError(
          `DWave classic answer contains a malformed solution row (expected ±1 × ${nqubits})`,
        );
      }
      return row as number[];
    });
    return {
      solutions,
      energies: asNumberArray(answer.energies) ?? [],
      occurrences: occurrencesOrPerSample1(
        validatedOccurrences(answer.num_occurrences),
        solutions.length,
      ),
    };
  }

  // qp 压缩格式：answer.data.vector 为 16 位字流（每字小端 16 位），
  // 位值 0 → 自旋 +1，1 → 自旋 −1；每个解占 nqubits 位
  const data = answer.data as Record<string, unknown> | undefined;
  if (answer.format === 'qp' && Array.isArray(data?.vector)) {
    const words = data.vector;
    // 与经典格式同口径「不盲信外部 JSON」：非数值/NaN 字会被 (w>>b)&1
    // 静默解成全 +1 自旋（幻影样本歪曲频率统计）——显式拒绝
    if (!words.every(isFiniteNumber)) {
      throw new BackendError(
        `DWave qp answer contains non-numeric vector words: ${JSON.stringify(
          words.filter((w) => !isFiniteNumber(w)).slice(0, 3),
        ).slice(0, 120)}`,
      );
    }
    // 预分配位流（R13：原逐位 push 触发数组的对数级增长重分配——
    // 大 num_reads 轮次的位流是字数×16，写索引顺序与原 push 序一致）
    const bits = new Array<number>(words.length * 16);
    let bitIndex = 0;
    for (const word of words) {
      for (let b = 0; b < 16; b++) {
        bits[bitIndex++] = (word >> b) & 1;
      }
    }
    // 位流按 16 位字对齐填充：解数不得越过实际可用位（否则解码出
    // 幻影样本，歪曲 invalidSamples 与频率统计）
    const maxSolutions = Math.floor(bits.length / nqubits);
    // 缺 num_solutions 时的解数推断（Q9）：优先用 energies/occurrences 的
    // 数组长度做次级信号——直接全长解码会把位对齐 padding 解成幻影样本，
    // 歪曲 invalidSamples 与频率统计
    const energiesLen = (asNumberArray(answer.energies) ?? []).length;
    // R15：num_occurrences 垃圾在推断前具名拒绝——放行会让垃圾先被 Q9 的
    // 「无可用长度」口径吞掉（垃圾被误报为「信号缺席」，形态失真）
    const occurrencesParsed = validatedOccurrences(answer.num_occurrences);
    const occurrencesLen = occurrencesParsed?.length ?? 0;
    // num_solutions 是解数：非负整数。小数计数（1.5）此前作为循环上界
    // `s < numSolutions` 静默解出 ceil 个解——多出一个幻影样本，歪曲频率
    // 统计。与 vector 字校验同款「不盲信外部 JSON」。
    const rawNumSolutions = asNumber(answer.num_solutions);
    if (
      rawNumSolutions !== undefined &&
      (!Number.isInteger(rawNumSolutions) || rawNumSolutions < 0)
    ) {
      throw new BackendError(
        `DWave qp answer has a malformed num_solutions: ${rawNumSolutions} (expected a non-negative integer)`,
      );
    }
    // Q9 收尾：缺 num_solutions 且 energies/occurrences 均无可用长度时，
    // 次级信号全部缺席——全长解码只会把位对齐 padding 解成 maxSolutions
    // 个幻影样本。此时显式拒绝而不是猜测解数（显式 num_solutions: 0
    // 仍然合法——那是「零个解」，不是「不知道多少个解」）。
    if (rawNumSolutions === undefined && energiesLen === 0 && occurrencesLen === 0) {
      throw new BackendError(
        'DWave qp answer is missing num_solutions and has no usable energies/num_occurrences ' +
          'length to infer the solution count; refusing to full-length decode (alignment ' +
          'padding would become phantom samples)',
      );
    }
    // 到这里两者必有其一可用（推断信号非空或显式计数）
    const fallbackCount = energiesLen > 0 ? energiesLen : occurrencesLen;
    const numSolutions = Math.min(rawNumSolutions ?? fallbackCount, maxSolutions);
    const solutions: number[][] = [];
    for (let s = 0; s < numSolutions; s++) {
      // 预分配解向量（每解恰 nqubits 位，按索引写替代逐位 push）
      const sol = new Array<number>(nqubits);
      for (let q = 0; q < nqubits; q++) {
        sol[q] = bits[s * nqubits + q] === 1 ? -1 : 1;
      }
      solutions.push(sol);
    }
    return {
      solutions,
      energies: asNumberArray(answer.energies) ?? [],
      occurrences: occurrencesOrPerSample1(occurrencesParsed, solutions.length),
    };
  }

  throw new BackendError(`DWave unknown answer format: ${JSON.stringify(Object.keys(answer))}`);
}

/**
 * num_occurrences 形状校验（R15）：垃圾（非数组/含非有限数）此前经
 * `?? solutions.map(() => 1)` 静默回退——频率分母被无痕改写为逐样本 1。
 * 与 solutions/vector 同款「不盲信外部 JSON」：垃圾具名拒绝（消息点名
 * 垃圾形态）。完全缺席（undefined）返回 undefined，由调用侧保留逐样本 1
 * 的既有约定（缺席≠垃圾：Q9 已把「信号缺席」与「显式零值」区分对待，
 * 逐样本 1 是不伪造数据的中性默认；经典分支无长度推断信号，不采推断）。
 */
function validatedOccurrences(raw: unknown): number[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new BackendError(
      `DWave answer has a malformed num_occurrences: not an array (${typeof raw})`,
    );
  }
  if (!raw.every(isFiniteNumber)) {
    throw new BackendError(
      `DWave answer num_occurrences contains non-finite values: ${JSON.stringify(
        raw.filter((v) => !isFiniteNumber(v)).slice(0, 3),
      ).slice(0, 120)}`,
    );
  }
  let total = 0;
  for (const value of raw) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new BackendError('DWave answer num_occurrences must contain nonnegative safe integers');
    total += value;
    if (!Number.isSafeInteger(total))
      throw new BackendError('DWave answer num_occurrences total exceeds safe integer range');
  }
  return raw;
}

/**
 * num_occurrences 长度对齐收口（R15）：合法数组必须与解数等长——失配的
 * 频次会错位对到别的解上（频率统计歪曲）。缺席（undefined）→ 逐样本 1。
 */
function occurrencesOrPerSample1(parsed: number[] | undefined, solutionCount: number): number[] {
  if (parsed === undefined) {
    return new Array<number>(solutionCount).fill(1);
  }
  if (parsed.length !== solutionCount) {
    throw new BackendError(
      `DWave answer num_occurrences length ${parsed.length} does not match solution count ${solutionCount}`,
    );
  }
  return parsed;
}

function asNumber(value: unknown): number | undefined {
  return isFiniteNumber(value) ? value : undefined;
}

/** 数组形式的外部数值字段：全元素有限数值才算数（NaN 能穿透 typeof 检查，
 * 再以 NaN 污染 invalidSamples/频率统计——静默垃圾显式拒绝） */
function asNumberArray(value: unknown): number[] | undefined {
  return Array.isArray(value) && value.every(isFiniteNumber) ? value : undefined;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '<no body>';
  }
}

// ----------------------------------------------------------------------------
// 按需注册：导入零副作用，凭据/配置在首次求解时才解析
// ----------------------------------------------------------------------------

/**
 * 懒注册代理：替代旧的模块顶层 `new DWaveBackend()`（import 时抛错可击穿
 * 整个应用；token 在 import 之后才注入的环境变量永远拿不到）。凭据存在
 * 时可按名称显式调用 legacy adapter；构造错误推迟到 solveIsing 调用点，包装为
 * BackendError 而不是原生异常。
 */
class LazyDWaveRegistration implements QuantumBackend {
  readonly name = 'dwave';
  // Legacy adapter is opt-in by name; token presence alone cannot turn an
  // unverified request format into a physical hardware backend.
  readonly realHardware = false;
  private cached: DWaveBackend | null = null;

  private envToken(): string {
    return process.env.DWAVE_API_TOKEN ?? process.env.D_WAVE_API_TOKEN ?? '';
  }

  isAvailable(): boolean {
    if (this.envToken().length === 0) return false;
    try {
      return new DWaveBackend().isAvailable();
    } catch {
      return false;
    }
  }

  solveIsing(
    h: number[],
    j: Map<number, number>,
    nqubits: number,
    options?: QpuSolveOptions,
  ): Promise<QpuSampleSet> {
    if (!this.cached) {
      try {
        this.cached = new DWaveBackend();
      } catch (error) {
        return Promise.reject(
          new BackendError(
            `DWave backend construction failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { cause: error },
          ),
        );
      }
    }
    return this.cached.solveIsing(h, j, nqubits, options);
  }
}

/**
 * 注册默认 D-Wave 懒代理（Q6：从模块顶层移入此函数——导入必须零副作用）。
 * 唯一刻意调用点是 qpu/index.ts 桶；直接导入本模块不会隐式注册。
 */
export function registerDWaveDefaults(): void {
  registerBackend(new LazyDWaveRegistration());
}
