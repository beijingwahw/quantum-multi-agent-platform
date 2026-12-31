import { BackendError } from '../../utils/errors.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
import { decodeCouplingKey } from '../quantum-optimizer.js';
import {
  serializeSapiSpinBqm,
  planSapiBqmMultipart,
  decodeSapiSpinBqmAnswer,
} from './sapi-bqm-codec.js';
import type {
  QuantumBackend,
  QpuSampleSet,
  QpuSolveOptions,
  QpuExecutionOrigin,
} from './quantum-backend.js';
export interface SapiHybridBqmConfig {
  readonly solverName: string;
  /** Provider computation-time budget, not a requested number of reads. */
  readonly timeLimitSeconds: number;
  readonly token?: string;
  readonly endpoint?: string;
  readonly fetch?: typeof fetch;
}
const jsonType = 'application/json';
const pluralAccept = 'application/vnd.dwave.sapi.problems+json; version=3';
const singleAccept = 'application/vnd.dwave.sapi.problem+json; version=3';
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const record = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw new BackendError('Malformed SAPI hybrid response');
  return v as Record<string, unknown>;
};
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Explicit opt-in hybrid BQM backend using the official multipart/ref
 * protocol. Hybrid result attribution is not a guarantee of quantum hardware
 * contribution; the caller must choose this backend explicitly. No implicit
 * matching of num_reads to the hybrid time_limit.
 */
export class SapiHybridBqmBackend implements QuantumBackend {
  readonly name: string;
  readonly realHardware = false;
  private readonly solverName: string;
  private readonly timeLimitSeconds: number;
  private readonly token: string;
  private readonly endpoint: string;
  private readonly transport: typeof fetch;
  private readonly executionOrigin: QpuExecutionOrigin;
  private readonly clock: () => number;
  constructor(c: SapiHybridBqmConfig, clock = monotonicQpuClock) {
    this.clock = clock;
    if (
      typeof c.solverName !== 'string' ||
      !c.solverName.startsWith('hybrid') ||
      c.solverName.length > 256 ||
      !Number.isSafeInteger(c.timeLimitSeconds) ||
      c.timeLimitSeconds < 1 ||
      c.timeLimitSeconds > 3600
    )
      throw new BackendError(
        'An explicit hybrid solver and bounded integer time_limit are required',
      );
    let p: URL;
    try {
      p = new URL(
        c.endpoint ?? process.env.DWAVE_API_ENDPOINT ?? 'https://cloud.dwavesys.com/sapi/v2',
      );
    } catch {
      throw new BackendError('Invalid SAPI hybrid endpoint URL');
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(p.hostname);
    if (
      (p.protocol !== 'https:' && !(p.protocol === 'http:' && local)) ||
      p.username ||
      p.password ||
      p.search ||
      p.hash
    )
      throw new BackendError(
        'SAPI hybrid endpoint must be HTTPS (or exact loopback HTTP) without credentials, query or fragment',
      );
    this.solverName = c.solverName;
    this.name = 'dwave-hybrid:' + c.solverName;
    this.timeLimitSeconds = c.timeLimitSeconds;
    this.token = c.token ?? process.env.DWAVE_API_TOKEN ?? process.env.D_WAVE_API_TOKEN ?? '';
    this.endpoint = p.toString().replace(/\/+$/, '');
    this.transport = c.fetch ?? ((input, init) => fetch(input, init));
    const officialHost =
      p.hostname === 'cloud.dwavesys.com' || p.hostname.endsWith('.cloud.dwavesys.com');
    this.executionOrigin =
      c.fetch !== undefined || local
        ? 'injected-transport'
        : officialHost
          ? 'remote-hybrid-unattributed'
          : 'custom-gateway-unattributed';
  }
  isAvailable() {
    return this.token.length > 0;
  }
  private async waitForPoll(interval: number, deadline: QpuElapsedDeadline) {
    // Never shorten the provider throttle interval to fit a nearly expired budget.
    // A timer may complete slightly early; a truncated wait must not start a request.
    if (deadline.remaining() <= interval)
      throw new BackendError('SAPI hybrid execution timed out before the next poll');
    await delay(interval);
  }
  private async request(
    method: string,
    path: string,
    deadline: QpuElapsedDeadline,
    headers: Record<string, string>,
    body?: string | Uint8Array<ArrayBuffer>,
    retainLateSubmission = false,
  ) {
    const r = await this.transport(this.endpoint + '/' + path, {
      method,
      headers: { 'X-Auth-Token': this.token, ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(deadline.remaining()),
      ...(body === undefined ? {} : { body }),
    });
    if (!retainLateSubmission) deadline.remaining();
    if (!r.ok)
      throw new BackendError(
        'SAPI hybrid ' + method + ' ' + path + ' failed with HTTP ' + r.status,
      );
    return r;
  }
  private async json(
    method: string,
    path: string,
    deadline: QpuElapsedDeadline,
    accept: string,
    body?: unknown,
    retainLateSubmission = false,
  ) {
    const r = await this.request(
      method,
      path,
      deadline,
      { Accept: accept, ...(body === undefined ? {} : { 'Content-Type': jsonType }) },
      body === undefined ? undefined : JSON.stringify(body),
      retainLateSubmission,
    );
    let result: unknown;
    try {
      result = await r.json();
    } catch {
      throw new BackendError('SAPI hybrid returned a malformed JSON response');
    }
    if (!retainLateSubmission) deadline.remaining();
    return result;
  }
  private problem(raw: unknown, expected?: string) {
    const p = record(raw),
      s = record(p.solver);
    if (
      !uuid(p.id) ||
      (expected !== undefined && p.id !== expected) ||
      p.type !== 'bqm' ||
      s.name !== this.solverName ||
      typeof p.status !== 'string'
    )
      throw new BackendError('SAPI hybrid problem/solver identity mismatch');
    return { id: p.id, status: p.status, answer: p.answer };
  }
  async solveIsing(
    h: number[],
    j: Map<number, number>,
    nqubits: number,
    options: QpuSolveOptions = {},
  ): Promise<QpuSampleSet> {
    if (!this.isAvailable()) throw new BackendError('SAPI hybrid requires a configured token');
    if (options.numReads !== undefined)
      throw new BackendError('SAPI hybrid uses explicit time_limit, not numReads');
    const timeout = options.timeoutMs ?? 60000;
    if (
      !Number.isSafeInteger(timeout) ||
      timeout <= this.timeLimitSeconds * 1000 ||
      timeout > 2_147_483_647
    )
      throw new BackendError('SAPI hybrid timeout must exceed configured time_limit');
    if (h.length !== nqubits) throw new BackendError('SAPI hybrid logical dimension mismatch');
    const file = serializeSapiSpinBqm({
      linear: h,
      quadratic: [...j].map(([key, coefficient]) => {
        const { q1, q2 } = decodeCouplingKey(key, nqubits);
        return { left: q1, right: q2, coefficient };
      }),
    });
    const plan = planSapiBqmMultipart(file.bytes),
      deadline = new QpuElapsedDeadline(timeout, this.clock, 'SAPI hybrid execution');
    const created = record(
      await this.json(
        'POST',
        'bqm/multipart',
        deadline,
        'application/vnd.dwave.sapi.multipart-initiate+json; version=2',
        { size: plan.size },
      ),
    );
    if (!uuid(created.id))
      throw new BackendError('SAPI hybrid upload identity missing or malformed');
    const root = 'bqm/multipart/' + encodeURIComponent(created.id);
    for (const part of plan.parts) {
      await this.request(
        'PUT',
        root + '/part/' + part.partNumber,
        deadline,
        {
          'Content-Type': 'application/octet-stream',
          'Content-MD5': part.contentMd5,
          Accept: 'application/vnd.dwave.sapi.multipart-upload+json; version=2',
        },
        Uint8Array.from(part.bytes),
      );
    }
    await this.request(
      'POST',
      root + '/combine',
      deadline,
      {
        'Content-Type': jsonType,
        Accept: 'application/vnd.dwave.sapi.multipart-combine+json; version=2',
      },
      JSON.stringify({ checksum: plan.combineChecksum }),
    );
    for (;;) {
      const status = record(
        await this.json(
          'GET',
          root + '/status',
          deadline,
          'application/vnd.dwave.sapi.multipart-status+json; version=2',
        ),
      );
      if (status.status === 'UPLOAD_COMPLETED') break;
      if (status.status !== 'UPLOAD_IN_PROGRESS')
        throw new BackendError('SAPI hybrid upload did not complete');
      await this.waitForPoll(250, deadline);
    }
    if (deadline.remaining() <= this.timeLimitSeconds * 1000)
      throw new BackendError('SAPI hybrid upload consumed the available solver time budget');
    // Keep a valid late submission identity solely for cancellation; do not admit it.
    const submitted = await this.json(
      'POST',
      'problems',
      deadline,
      pluralAccept,
      [
        {
          solver: { name: this.solverName },
          type: 'bqm',
          label: 'quantum-multi-agent-scheduler',
          data: { format: 'ref', data: created.id },
          params: { time_limit: this.timeLimitSeconds },
        },
      ],
      true,
    );
    if (!Array.isArray(submitted) || submitted.length !== 1)
      throw new BackendError('SAPI hybrid submit must return exactly one problem');
    const initial = this.problem(submitted[0]),
      id = initial.id;
    let p = initial,
      pollInterval = 500;
    try {
      deadline.remaining();
      while (p.status !== 'COMPLETED') {
        if (!['PENDING', 'SUBMITTED', 'IN_PROGRESS'].includes(p.status))
          throw new BackendError('SAPI hybrid terminal/unknown status ' + p.status);
        await this.waitForPoll(pollInterval, deadline);
        p = this.problem(
          await this.json('GET', 'problems/' + encodeURIComponent(id), deadline, singleAccept),
          id,
        );
        pollInterval = Math.min(5000, pollInterval * 2);
      }
      const a = decodeSapiSpinBqmAnswer(p.answer, nqubits);
      deadline.remaining();
      return {
        spins: a.solutions,
        energies: a.energies,
        occurrences: a.occurrences,
        solver: this.solverName,
        realHardware: false,
        executionOrigin: this.executionOrigin,
      };
    } catch (error) {
      if (p.status !== 'COMPLETED')
        try {
          await this.request(
            'DELETE',
            'problems/' + encodeURIComponent(id),
            new QpuElapsedDeadline(5000, this.clock, 'SAPI hybrid cancellation'),
            {
              Accept: singleAccept,
            },
          );
        } catch {
          /* best-effort cleanup */
        }
      throw error;
    }
  }
}
