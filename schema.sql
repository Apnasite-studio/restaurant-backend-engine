CREATE TABLE IF NOT EXISTS menu (
  restaurant TEXT NOT NULL,
  outlet TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  available INTEGER NOT NULL CHECK (available IN (0, 1)),
  PRIMARY KEY (restaurant, outlet, id)
) STRICT;

CREATE TABLE IF NOT EXISTS orders (
  restaurant TEXT NOT NULL,
  outlet TEXT NOT NULL,
  id TEXT NOT NULL,
  request_key TEXT NOT NULL,
  request_items TEXT NOT NULL,
  lines TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total > 0),
  status TEXT NOT NULL CHECK (status IN ('new', 'preparing', 'ready', 'completed')),
  tender TEXT CHECK (tender IN ('cash', 'card', 'upi')),
  PRIMARY KEY (restaurant, outlet, id),
  UNIQUE (restaurant, outlet, request_key)
) STRICT;

CREATE TABLE IF NOT EXISTS receipts (
  number INTEGER PRIMARY KEY,
  restaurant TEXT NOT NULL,
  outlet TEXT NOT NULL,
  order_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  UNIQUE (restaurant, outlet, order_id),
  FOREIGN KEY (restaurant, outlet, order_id) REFERENCES orders (restaurant, outlet, id)
) STRICT;

CREATE TABLE IF NOT EXISTS corrections (
  receipt_number INTEGER PRIMARY KEY REFERENCES receipts (number),
  actor TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  restaurant TEXT NOT NULL,
  outlet TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
