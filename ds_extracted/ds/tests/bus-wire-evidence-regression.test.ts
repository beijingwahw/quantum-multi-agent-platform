import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { QuantumBus, type WebSocketConnection } from '../src/communication/quantum-bus.js';
import type { QuantumMessage } from '../src/types/quantum-types.js';
function connect(bus: QuantumBus, id: string) {
  const sent: string[] = [];
  const connection: WebSocketConnection = {
    id,
    agentId: id,
    ws: {
      readyState: WebSocket.OPEN,
      bufferedAmount: 0,
      send: (s: string) => sent.push(s),
    } as unknown as WebSocket,
    lastPing: new Date(),
    subscriptions: [],
  };
  const internal = bus as unknown as {
    connections: Map<string, WebSocketConnection>;
    connectionsByAgent: Map<string, WebSocketConnection[]>;
  };
  internal.connections.set(id, connection);
  internal.connectionsByAgent.set(id, [connection]);
  return sent;
}
test('admitted offline wire payload is independent of caller, return value and queue observation', () => {
  const bus = new QuantumBus({ communication: { port: 0 } });
  let observed: QuantumMessage | undefined;
  bus.on('message_queued', ({ message }: { message: QuantumMessage }) => {
    (message.content as { seq: number }).seq = 90;
    message.priority = 'low';
    throw new Error('observer');
  });
  bus.on('message_queued', ({ message }: { message: QuantumMessage }) => {
    observed = message;
  });
  const content = { seq: 1 };
  const returned = bus.createMessage('source', 'request', content, 'fixture', undefined, 'high');
  content.seq = 91;
  returned.priority = 'critical';
  assert.equal((observed?.content as { seq: number }).seq, 1);
  const sent = connect(bus, 'fixture');
  assert.equal(bus.processQueuedMessages('fixture'), 1);
  const decoded = JSON.parse(sent[0]!) as { content: { seq: number }; priority: string };
  assert.equal(decoded.content.seq, 1);
  assert.equal(decoded.priority, 'high');
});
test('one multicast wire payload stays stable across offline and online recipients', () => {
  const bus = new QuantumBus({ communication: { port: 0 } });
  const targetIds = ['first', 'second'],
    content = { seq: 1 };
  const second = connect(bus, 'second');
  bus.on('message_queued', () => {
    content.seq = 99;
    targetIds.length = 0;
  });
  bus.createMessage('source', 'request', content, undefined, targetIds);
  const first = connect(bus, 'first');
  assert.equal(bus.processQueuedMessages('first'), 1);
  assert.equal(first[0], second[0]);
  assert.equal((JSON.parse(first[0]!) as { content: { seq: number } }).content.seq, 1);
});
test('unserializable offline content is rejected at admission without reserving a queue bucket', () => {
  const bus = new QuantumBus({ communication: { port: 0 } });
  const circular: { self?: unknown } = {};
  circular.self = circular;
  assert.throws(
    () => bus.createMessage('source', 'request', circular, 'fixture'),
    /serializ|circular/i,
  );
  assert.equal(bus.getMessageQueueSize(), 0);
  assert.equal(bus.getMetrics().security.queuedAgentBuckets, 0);
});
