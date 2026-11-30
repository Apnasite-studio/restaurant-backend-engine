import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const permissions = {
  menu: ['owner'],
  order: ['owner', 'manager', 'cashier'],
  kitchen: ['owner', 'manager', 'kitchen'],
  correction: ['owner', 'manager'],
};

function requireText(value, label, limit = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error(`Invalid ${label}`);
  }
  return value.trim();
}

export function openEngine(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(schema);

  function scope(actor, outlet, permission) {
    if (!actor || !permissions[permission].includes(actor.role) ||
        (actor.role !== 'owner' && !actor.outlets?.includes(outlet))) {
      throw new Error('Access denied');
    }
    requireText(actor.id, 'actor ID');
    requireText(actor.restaurant, 'restaurant ID');
    requireText(outlet, 'outlet ID');
    return [actor.restaurant, outlet];
  }

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function audit(location, actor, action, subject, detail) {
    db.prepare('INSERT INTO audit VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)')
      .run(...location, actor.id, action, subject, JSON.stringify(detail), new Date().toISOString());
  }

  function orderAt(location, id) {
    const order = db.prepare('SELECT * FROM orders WHERE restaurant = ? AND outlet = ? AND id = ?')
      .get(...location, id);
    if (!order) throw new Error('Order not found');
    return order;
  }

  function receiptAt(location, orderId) {
    return db.prepare('SELECT number, snapshot, issued_at FROM receipts WHERE restaurant = ? AND outlet = ? AND order_id = ?')
      .get(...location, orderId);
  }

  return {
    close() { db.close(); },

    setMenuItem(actor, outlet, { id, name, price, available = true }) {
      const location = scope(actor, outlet, 'menu');
      id = requireText(id, 'menu item ID');
      name = requireText(name, 'menu item name');
      if (!Number.isInteger(price) || price < 1 || price > 100_000_000 ||
          typeof available !== 'boolean') throw new Error('Invalid menu price or availability');
      transaction(() => {
        db.prepare(`INSERT INTO menu VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (restaurant, outlet, id) DO UPDATE SET
          name = excluded.name, price = excluded.price, available = excluded.available`)
          .run(...location, id, name, price, Number(available));
        audit(location, actor, 'menu.updated', id, { name, price, available });
      });
    },

    createOrder(actor, outlet, { key, items }) {
      const location = scope(actor, outlet, 'order');
      key = requireText(key, 'request key');
      if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
        throw new Error('An order needs 1 to 100 distinct items');
      }
      const quantities = new Map();
      for (const item of items) {
        if (!item || typeof item !== 'object') throw new Error('Invalid order item');
        const { id: itemId, quantity } = item;
        const id = requireText(itemId, 'menu item ID');
        if (quantities.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
          throw new Error('Invalid item or quantity');
        }
        quantities.set(id, quantity);
      }
      const request = JSON.stringify([...quantities.keys()].sort().map(id => [id, quantities.get(id)]));
      return transaction(() => {
        const existing = db.prepare('SELECT id, request_items FROM orders WHERE restaurant = ? AND outlet = ? AND request_key = ?')
          .get(...location, key);
        if (existing) {
          if (existing.request_items !== request) throw new Error('Request key already used for different items');
          return existing.id;
        }
        const menu = db.prepare('SELECT name, price FROM menu WHERE restaurant = ? AND outlet = ? AND id = ? AND available = 1');
        const lines = [...quantities].map(([id, quantity]) => {
          const item = menu.get(...location, id);
          if (!item) throw new Error(`Item unavailable: ${id}`);
          return { id, name: item.name, unitPrice: item.price, quantity };
        });
        const total = lines.reduce((amount, line) => amount + line.unitPrice * line.quantity, 0);
        const id = randomUUID();
        db.prepare("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, 'new', NULL)")
          .run(...location, id, key, request, JSON.stringify(lines), total);
        audit(location, actor, 'order.created', id, { total });
        return id;
      });
    },

    kitchenQueue(actor, outlet) {
      const location = scope(actor, outlet, 'kitchen');
      return db.prepare(`SELECT id, lines, status FROM orders
        WHERE restaurant = ? AND outlet = ? AND status IN ('new', 'preparing', 'ready')
        ORDER BY rowid`).all(...location).map(ticket => ({
          ...ticket,
          lines: JSON.parse(ticket.lines).map(({ name, quantity }) => ({ name, quantity })),
        }));
    },

    advanceKitchen(actor, outlet, id, status) {
      const location = scope(actor, outlet, 'kitchen');
      transaction(() => {
        const order = orderAt(location, id);
        if (status !== ({ new: 'preparing', preparing: 'ready' })[order.status] || !status) {
          throw new Error('Invalid kitchen transition');
        }
        db.prepare('UPDATE orders SET status = ? WHERE restaurant = ? AND outlet = ? AND id = ?')
          .run(status, ...location, id);
        audit(location, actor, 'kitchen.advanced', id, { status });
      });
    },

    checkout(actor, outlet, id, tender) {
      const location = scope(actor, outlet, 'order');
      if (!['cash', 'card', 'upi'].includes(tender)) throw new Error('Invalid counter tender');
      return transaction(() => {
        const order = orderAt(location, id);
        const existing = receiptAt(location, id);
        if (existing) {
          if (order.tender !== tender) throw new Error('Order already checked out with different tender');
          return existing;
        }
        if (order.status !== 'ready') throw new Error('Order must be ready');
        const snapshot = JSON.stringify({
          orderId: id, outlet, currency: 'INR', lines: JSON.parse(order.lines), total: order.total, tender,
        });
        db.prepare('INSERT INTO receipts VALUES (NULL, ?, ?, ?, ?, ?)')
          .run(...location, id, snapshot, new Date().toISOString());
        db.prepare("UPDATE orders SET status = 'completed', tender = ? WHERE restaurant = ? AND outlet = ? AND id = ?")
          .run(tender, ...location, id);
        const receipt = receiptAt(location, id);
        audit(location, actor, 'receipt.issued', id, { number: receipt.number });
        return receipt;
      });
    },

    reprint(actor, outlet, id) {
      const location = scope(actor, outlet, 'order');
      return transaction(() => {
        const receipt = receiptAt(location, id);
        if (!receipt) throw new Error('Receipt not found');
        audit(location, actor, 'receipt.reprinted', id, { number: receipt.number });
        return receipt;
      });
    },

    recordCorrection(actor, outlet, id, reason) {
      const location = scope(actor, outlet, 'correction');
      reason = requireText(reason, 'correction reason', 500);
      return transaction(() => {
        const receipt = receiptAt(location, id);
        if (!receipt) throw new Error('Receipt not found');
        const existing = db.prepare('SELECT reason FROM corrections WHERE receipt_number = ?').get(receipt.number);
        if (existing) {
          if (existing.reason !== reason) throw new Error('Receipt already has a correction');
          return receipt.number;
        }
        db.prepare('INSERT INTO corrections VALUES (?, ?, ?, ?)')
          .run(receipt.number, actor.id, reason, new Date().toISOString());
        audit(location, actor, 'receipt.correction_recorded', id, { number: receipt.number, reason });
        return receipt.number;
      });
    },
  };
}
