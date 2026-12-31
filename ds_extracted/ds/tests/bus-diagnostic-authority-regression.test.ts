import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket, { type RawData } from 'ws';
import { QuantumBus } from '../src/communication/quantum-bus.js';
const textOf = (raw: RawData): string =>
  Buffer.isBuffer(raw)
    ? raw.toString('utf8')
    : Array.isArray(raw)
      ? Buffer.concat(raw).toString('utf8')
      : Buffer.from(raw).toString('utf8');
const timeout = () => ({ signal: AbortSignal.timeout(2000) });
test('diagnostic listener failure cannot interrupt a successful local authentication and queued delivery', async () => {
  const bus = new QuantumBus({ communication: { port: 0, authToken: 'local-fixture' } });
  bus.createMessage('source', 'request', { seq: 1 }, 'fixture');
  let observed: string | undefined;
  bus.on('agent_authenticated', (e: { agentId: string }) => {
    e.agentId = 'other';
    throw new Error('observer');
  });
  bus.on('agent_authenticated', (e: { agentId: string }) => {
    observed = e.agentId;
  });
  await bus.start();
  const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`);
  try {
    const frames: unknown[] = [];
    ws.on('message', (raw) => frames.push(JSON.parse(textOf(raw))));
    await once(ws, 'open', timeout());
    const received = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('queued fixture delivery timeout')), 1000);
      ws.on('message', (raw) => {
        const m = JSON.parse(textOf(raw)) as { content?: { seq?: number } };
        if (m.content?.seq === 1) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    ws.send(JSON.stringify({ type: 'authenticate', agentId: 'fixture', token: 'local-fixture' }));
    await received;
    assert.equal(observed, 'fixture');
    assert.equal(bus.getMessageQueueSize(), 0);
    assert.ok(frames.length >= 2);
  } finally {
    ws.terminate();
    bus.shutdown();
  }
});
test('local protocol diagnostic failure cannot interrupt the rejection outcome', async () => {
  const bus = new QuantumBus({ communication: { port: 0, authToken: 'local-fixture' } });
  let observed = 0;
  bus.on('authentication_failed', () => {
    throw new Error('observer');
  });
  bus.on('authentication_failed', () => {
    observed++;
  });
  await bus.start();
  const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`);
  try {
    await once(ws, 'open', timeout());
    const closed = once(ws, 'close', timeout());
    ws.send(JSON.stringify({ type: 'authenticate', agentId: 'fixture', token: 'invalid-fixture' }));
    const [code] = await closed;
    assert.equal(code, 4001);
    assert.equal(observed, 1);
  } finally {
    ws.terminate();
    bus.shutdown();
  }
});
test('metrics count connections without materializing public metadata snapshots', async () => {
  const bus = new QuantumBus({ communication: { port: 0 } });
  await bus.start();
  const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`);
  try {
    await once(ws, 'open', timeout());
    const before = bus.getMetrics().activeConnections;
    bus.getActiveConnections = () => {
      throw new Error('snapshot materialization');
    };
    assert.equal(before, 1);
    assert.equal(bus.getMetrics().activeConnections, 1);
  } finally {
    ws.terminate();
    bus.shutdown();
  }
});

test('non-object JSON fixture is classified as a malformed frame by the existing circuit breaker', async () => {
  const bus = new QuantumBus({ communication: { port: 0 } });
  await bus.start();
  const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`);
  try {
    await once(ws, 'open', timeout());
    const closed = once(ws, 'close', timeout());
    for (let i = 0; i < 32; i++) ws.send('null');
    const [code] = await closed;
    assert.equal(code, 1008);
    assert.equal(bus.getMetrics().security.malformedDisconnects, 1);
  } finally {
    ws.terminate();
    bus.shutdown();
  }
});
