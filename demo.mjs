import { openEngine } from './engine.mjs';

const engine = openEngine();
const restaurant = 'sample-restaurant';
const outlet = 'main';
const owner = { id: 'owner-1', restaurant, role: 'owner' };
const cashier = { id: 'cashier-1', restaurant, role: 'cashier', outlets: [outlet] };
const kitchen = { id: 'kitchen-1', restaurant, role: 'kitchen', outlets: [outlet] };
const manager = { id: 'manager-1', restaurant, role: 'manager', outlets: [outlet] };

try {
  engine.setMenuItem(owner, outlet, { id: 'masala-dosa', name: 'Masala dosa', price: 14_000 });
  const order = engine.createOrder(cashier, outlet, {
    key: 'counter-001',
    items: [{ id: 'masala-dosa', quantity: 2 }],
  });
  console.log('Kitchen queue', engine.kitchenQueue(kitchen, outlet));
  engine.advanceKitchen(kitchen, outlet, order, 'preparing');
  engine.advanceKitchen(kitchen, outlet, order, 'ready');
  console.log('Demo receipt', engine.checkout(cashier, outlet, order, 'cash'));
  console.log('Reprint', engine.reprint(cashier, outlet, order));
  console.log('Correction recorded for receipt', engine.recordCorrection(manager, outlet, order, 'Counter entry reviewed'));
} finally {
  engine.close();
}
