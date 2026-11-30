import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { openEngine } from './engine.mjs';
import { createApiServer } from './server.mjs';

test('authenticated staff complete the counter flow over HTTP', async t => {
  const engine = openEngine();
  const tokens = new Map();
  const staff = ['owner', 'cashier', 'kitchen', 'manager'].map(role => {
    const token = randomBytes(32).toString('hex');
    tokens.set(role, token);
    return {
      id: role, role, restaurant: 'sample', outlets: ['main'],
      tokenHash: createHash('sha256').update(token).digest('hex'),
    };
  });
  tokens.set('invalid', randomBytes(32).toString('hex'));
  const server = createApiServer(engine, staff);
  server.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    engine.close();
  });
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  async function request(role, method, path, body, expected = 200) {
    const headers = role ? { Authorization: `Bearer ${tokens.get(role)}` } : {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(url + path, { method, headers, body: JSON.stringify(body) });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  const prefix = '/outlets/main';
  await request(null, 'GET', prefix + '/kitchen', undefined, 401);
  await request('invalid', 'GET', prefix + '/kitchen', undefined, 401);
  await request('kitchen', 'GET', '/outlets/other/kitchen', undefined, 403);
  await request('cashier', 'PUT', prefix + '/menu/tea', { name: 'Tea', price: 5000, role: 'owner' }, 403);
  await request('owner', 'PUT', prefix + '/menu/tea', { name: 'Tea', price: 5000 });
  await request('cashier', 'POST', prefix + '/orders', { key: 'invalid', items: [null] }, 400);
  const { id } = await request('cashier', 'POST', prefix + '/orders', {
    key: 'counter-1', items: [{ id: 'tea', quantity: 2, price: 1 }],
  });
  assert.equal((await request('kitchen', 'GET', prefix + '/kitchen'))[0].id, id);
  const order = prefix + '/orders/' + id;
  await request('kitchen', 'POST', order + '/kitchen', { status: 'preparing' });
  await request('kitchen', 'POST', order + '/kitchen', { status: 'ready' });
  const receipt = await request('cashier', 'POST', order + '/checkout', { tender: 'cash' });
  assert.equal(JSON.parse(receipt.snapshot).total, 10000);
  assert.deepEqual(await request('cashier', 'POST', order + '/checkout', { tender: 'cash' }), receipt);
  assert.deepEqual(await request('cashier', 'POST', order + '/reprint'), receipt);
  await request('cashier', 'POST', order + '/correction', { reason: 'Reviewed' }, 403);
  assert.equal((await request('manager', 'POST', order + '/correction', { reason: 'Reviewed' })).receiptNumber, receipt.number);
});
