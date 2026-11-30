import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { openEngine } from './engine.mjs';

const owner = { id: 'owner', role: 'owner', restaurant: 'sample' };
const cashier = { id: 'cashier', role: 'cashier', restaurant: 'sample', outlets: ['main'] };
const kitchen = { id: 'cook', role: 'kitchen', restaurant: 'sample', outlets: ['main'] };
const manager = { id: 'manager', role: 'manager', restaurant: 'sample', outlets: ['main'] };
const item = { id: 'tea', name: 'Tea', price: 4000 };
const request = { key: 'request-1', items: [{ id: 'tea', quantity: 2 }] };

function readyOrder(engine) {
  engine.setMenuItem(owner, 'main', item);
  const id = engine.createOrder(cashier, 'main', request);
  engine.advanceKitchen(kitchen, 'main', id, 'preparing');
  engine.advanceKitchen(kitchen, 'main', id, 'ready');
  return id;
}

test('keeps trusted roles, outlet assignments and restaurant boundaries', t => {
  const engine = openEngine();
  t.after(() => engine.close());
  const id = readyOrder(engine);
  assert.throws(() => engine.setMenuItem(cashier, 'main', item), /Access denied/);
  assert.throws(() => engine.kitchenQueue(kitchen, 'second'), /Access denied/);
  assert.throws(() => engine.checkout(kitchen, 'main', id, 'cash'), /Access denied/);
  assert.throws(() => engine.checkout({ ...owner, restaurant: 'other' }, 'main', id, 'cash'), /Order not found/);
  assert.deepEqual(engine.kitchenQueue(kitchen, 'main')[0].lines, [{ name: 'Tea', quantity: 2 }]);
});

test('retries keep the original price and receipt, with a linked correction', t => {
  const engine = openEngine();
  t.after(() => engine.close());
  engine.setMenuItem(owner, 'main', item);
  const id = engine.createOrder(cashier, 'main', request);
  assert.throws(() => engine.checkout(cashier, 'main', id, 'cash'), /must be ready/);
  assert.throws(() => engine.advanceKitchen(kitchen, 'main', id, 'ready'), /Invalid kitchen transition/);
  engine.setMenuItem(owner, 'main', { ...item, price: 5000, available: false });
  assert.equal(engine.createOrder(cashier, 'main', request), id);
  assert.throws(() => engine.createOrder(cashier, 'main', { ...request, items: [{ id: 'tea', quantity: 1 }] }), /different items/);
  assert.throws(() => engine.createOrder(cashier, 'main', { ...request, key: 'new' }), /unavailable/);
  engine.advanceKitchen(kitchen, 'main', id, 'preparing');
  engine.advanceKitchen(kitchen, 'main', id, 'ready');
  const receipt = engine.checkout(cashier, 'main', id, 'cash');
  assert.equal(JSON.parse(receipt.snapshot).total, 8000);
  assert.deepEqual(engine.checkout(cashier, 'main', id, 'cash'), receipt);
  assert.throws(() => engine.checkout(cashier, 'main', id, 'upi'), /different tender/);
  assert.throws(() => engine.recordCorrection(cashier, 'main', id, 'Reviewed'), /Access denied/);
  assert.equal(engine.recordCorrection(manager, 'main', id, 'Reviewed'), receipt.number);
  assert.equal(engine.recordCorrection(manager, 'main', id, 'Reviewed'), receipt.number);
  assert.throws(() => engine.recordCorrection(manager, 'main', id, 'Different reason'), /already has/);
  assert.deepEqual(engine.reprint(cashier, 'main', id), receipt);
});

test('two separate connections checking out the same order return one receipt', { timeout: 10000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'apnasite-engine-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'test.sqlite');
  const engine = openEngine(path);
  const id = readyOrder(engine);
  engine.close();

  const start = new SharedArrayBuffer(4);
  const results = [1, 2].map(() => new Promise((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.module).then(({ openEngine }) => {
        const engine = openEngine(workerData.path);
        parentPort.postMessage('ready');
        Atomics.wait(new Int32Array(workerData.start), 0, 0);
        parentPort.postMessage(engine.checkout(workerData.cashier, 'main', workerData.id, 'cash'));
        engine.close();
      });
    `, { eval: true, workerData: { module: new URL('./engine.mjs', import.meta.url).href, path, id, cashier, start } });
    worker.on('error', reject);
    worker.on('exit', code => {
      if (code !== 0) reject(new Error(`Checkout worker exited with code ${code}`));
    });
    t.after(() => worker.terminate());
    worker.on('message', result => {
      if (result === 'ready') {
        if (++ready === 2) {
          Atomics.store(new Int32Array(start), 0, 1);
          Atomics.notify(new Int32Array(start), 0);
        }
      } else resolve(result);
    });
  }));
  let ready = 0;
  const [first, second] = await Promise.all(results);
  assert.deepEqual(first, second);
  assert.equal(first.number, 1);
});
