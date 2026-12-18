const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const { attachRealtime } = require('../utils/realtime');

test('authenticated realtime connections answer application heartbeats', async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'realtime-test-secret';
  const server = http.createServer();
  const realtimeServer = attachRealtime(server);
  const clientErrors = [];
  let client;

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    const token = jwt.sign({ id: 'test-owner' }, process.env.JWT_SECRET);
    client = new WebSocket(
      `ws://127.0.0.1:${server.address().port}/ws?token=${encodeURIComponent(token)}`,
    );
    client.on('error', (error) => clientErrors.push(error));
    const messages = [];
    client.on('message', (message) => messages.push(JSON.parse(message.toString())));

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WebSocket open timed out')), 3000);
      client.once('open', () => {
        clearTimeout(timeout);
        resolve();
      });
      client.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });

    const pong = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Heartbeat response timed out')), 3000);
      const checkMessages = () => {
        const response = messages.find((message) => message.type === 'pong');
        if (response) {
          clearTimeout(timeout);
          resolve(response);
        }
      };
      client.on('message', checkMessages);
    });
    client.send(JSON.stringify({ type: 'ping' }));

    assert.deepEqual(await pong, { type: 'pong' });
    assert.deepEqual(clientErrors, []);
  } finally {
    if (client && client.readyState !== WebSocket.CLOSED) {
      await new Promise((resolve) => {
        client.once('close', resolve);
        client.close();
      });
    }
    await new Promise((resolve) => {
      realtimeServer.close(() => server.close(resolve));
    });
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
