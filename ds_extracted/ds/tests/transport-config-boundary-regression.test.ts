import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { QuantumBus, type QuantumBusConfig } from '../src/communication/quantum-bus.js';
import { DWaveBackend } from '../src/core/qpu/dwave-backend.js';
import { reviveDate, reviveDateRequired, type DateLike } from '../src/types/quantum-types.js';
async function syntheticAuth(bus: QuantumBus, agentId: string, token?: string) {
  const ws = await new Promise<WebSocket>((resolve, reject) => {
    const sock = new WebSocket('ws://127.0.0.1:' + bus.getPort()! + '/quantum-bus');
    sock.once('open', () => resolve(sock));
    sock.once('error', reject);
  });
  try {
    return await new Promise<'accepted' | 'rejected'>((resolve, reject) => {
      const clear = () => {
        clearTimeout(timer);
        bus.off('agent_authenticated', accept);
        bus.off('authentication_failed', deny);
      };
      const accept = () => {
          clear();
          resolve('accepted');
        },
        deny = () => {
          clear();
          resolve('rejected');
        };
      const timer = setTimeout(() => {
        clear();
        reject(new Error('authentication event timed out'));
      }, 3000);
      bus.on('agent_authenticated', accept);
      bus.on('authentication_failed', deny);
      ws.send(JSON.stringify({ type: 'authenticate', agentId, token }));
    });
  } finally {
    ws.terminate();
  }
}
test('unsafe public bind and out-of-range timer/port/limits are refused before socket creation', () => {
  assert.throws(() => new QuantumBus({ communication: { host: '0.0.0.0' } }), /auth|loopback/i);
  assert.throws(() => new QuantumBus({ communication: { host: '::' } }), /auth|loopback/i);
  for (const communication of [
    { authToken: '' },
    { heartbeatIntervalMs: 2 ** 31 },
    { port: 65536 },
    { maxConnections: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(
      () => new QuantumBus({ communication }),
      /authToken|heartbeatIntervalMs|port|maxConnections/i,
    );
  assert.doesNotThrow(() => new QuantumBus({ communication: { host: '127.0.0.1', port: 0 } }));
});
test('caller configuration mutation cannot alter authentication or queue admission after validation', async () => {
  const config: QuantumBusConfig = {
    communication: { port: 0, authToken: 'synthetic-token', maxQueuedMessages: 1 },
  };
  const bus = new QuantumBus(config);
  try {
    delete config.communication!.authToken;
    config.communication!.maxQueuedMessages = 100;
    bus.createMessage('source', 'request', {}, 'offline');
    bus.createMessage('source', 'request', {}, 'offline');
    assert.equal(bus.getMessageQueueSize(), 1);
    await bus.start();
    assert.equal(await syntheticAuth(bus, 'synthetic-agent'), 'rejected');
  } finally {
    bus.shutdown();
  }
});
test('token-to-agent allowlist is copied rather than sharing caller-owned arrays', async () => {
  const allowed = ['synthetic-1'];
  const bus = new QuantumBus({
    communication: {
      port: 0,
      authToken: 'synthetic-token',
      tokenAgents: { 'synthetic-token': allowed },
    },
  });
  try {
    allowed.push('synthetic-2');
    await bus.start();
    assert.equal(await syntheticAuth(bus, 'synthetic-2', 'synthetic-token'), 'rejected');
    assert.equal(await syntheticAuth(bus, 'synthetic-1', 'synthetic-token'), 'accepted');
  } finally {
    bus.shutdown();
  }
});
test('QPU endpoint validates parsed hostname, TLS scheme and credential-free URL', () => {
  for (const endpoint of [
    'http://localhost.example.invalid',
    'http://127.0.0.1.example.invalid',
    'https://user:secret@example.invalid',
    'https://example.invalid/base?query=1',
  ])
    assert.throws(() => new DWaveBackend({ token: 'synthetic-token', endpoint }), /endpoint/i);
  assert.doesNotThrow(
    () => new DWaveBackend({ token: 'synthetic-token', endpoint: 'http://127.0.0.1:9' }),
  );
});
test('token-bearing QPU requests require redirect refusal at transport boundary', async () => {
  const observed: Array<RequestInit['redirect']> = [];
  const backend = new DWaveBackend({
    token: 'synthetic-token',
    endpoint: 'https://example.invalid/api',
    fetch: async (_url, init) => {
      observed.push(init?.redirect);
      return new Response(
        JSON.stringify({
          id: 'synthetic-problem',
          status: 'COMPLETED',
          answer: { solutions: [[-1]], energies: [-1], num_occurrences: [1] },
        }),
      );
    },
  });
  await backend.solveIsing([1], new Map(), 1, { numReads: 1, timeoutMs: 1000 });
  assert.deepEqual(observed, ['error']);
});
test('invalid Date instances and non-date runtime types cannot become timestamp evidence', () => {
  assert.equal(reviveDate(new Date(NaN)), undefined);
  assert.equal(reviveDate(true as unknown as DateLike), undefined);
  assert.throws(() => reviveDateRequired(new Date(NaN), 'timestamp'), /Invalid date/);
});

test('validated authentication remains enabled independently of caller deletion', async () => {
  const config: QuantumBusConfig = { communication: { port: 0, authToken: 'synthetic-token' } };
  const bus = new QuantumBus(config);
  try {
    delete config.communication!.authToken;
    await bus.start();
    assert.equal(await syntheticAuth(bus, 'synthetic-agent'), 'rejected');
  } finally {
    bus.shutdown();
  }
});
test('all QPU submit, polling and cancellation transports retain redirect refusal', async () => {
  const observed: Array<{ method: string; redirect: RequestInit['redirect'] }> = [];
  const backend = new DWaveBackend({
    token: 'synthetic-token',
    endpoint: 'https://example.invalid/api',
    fetch: async (_url, init) => {
      const method = init?.method ?? 'GET';
      observed.push({ method, redirect: init?.redirect });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(
        JSON.stringify({
          id: 'synthetic-problem',
          status: method === 'POST' ? 'PENDING' : 'FAILED',
        }),
      );
    },
  });
  await assert.rejects(
    backend.solveIsing([1], new Map(), 1, { numReads: 1, timeoutMs: 3000 }),
    /FAILED/,
  );
  assert.deepEqual(observed, [
    { method: 'POST', redirect: 'error' },
    { method: 'GET', redirect: 'error' },
    { method: 'DELETE', redirect: 'error' },
  ]);
});
