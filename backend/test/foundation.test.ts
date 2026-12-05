import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

test('liveness contract and security headers', async () => {
  const response = await request(createApp('http://127.0.0.1:5173')).get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: 'ok' });
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.ok(response.headers['x-request-id']);
  assert.equal(response.headers['x-powered-by'], undefined);
});
test('unknown and malformed requests use safe error envelopes', async () => {
  const app = createApp('http://127.0.0.1:5173');
  const unknown = await request(app).get('/api/projects');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'NOT_FOUND');
  const malformed = await request(app).post('/api/projects').set('Content-Type', 'application/json').send('{');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'INVALID_JSON');
  assert.equal(malformed.body.error.stack, undefined);
});
test('startup rejects missing credentials', () => {
  assert.throws(() => readConfig({}), /Configure JWT_SECRET/);
});
