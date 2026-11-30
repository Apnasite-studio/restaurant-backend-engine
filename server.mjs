import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { openEngine } from './engine.mjs';

const roles = new Set(['owner', 'manager', 'cashier', 'kitchen']);
const routes = [
  ['PUT', /^\/outlets\/([^/]+)\/menu\/([^/]+)$/, (engine, actor, [outlet, id], body) =>
    engine.setMenuItem(actor, outlet, { ...body, id })],
  ['POST', /^\/outlets\/([^/]+)\/orders$/, (engine, actor, [outlet], body) =>
    ({ id: engine.createOrder(actor, outlet, body) })],
  ['GET', /^\/outlets\/([^/]+)\/kitchen$/, (engine, actor, [outlet]) =>
    engine.kitchenQueue(actor, outlet)],
  ['POST', /^\/outlets\/([^/]+)\/orders\/([^/]+)\/kitchen$/, (engine, actor, [outlet, id], body) =>
    engine.advanceKitchen(actor, outlet, id, body.status)],
  ['POST', /^\/outlets\/([^/]+)\/orders\/([^/]+)\/checkout$/, (engine, actor, [outlet, id], body) =>
    engine.checkout(actor, outlet, id, body.tender)],
  ['POST', /^\/outlets\/([^/]+)\/orders\/([^/]+)\/reprint$/, (engine, actor, [outlet, id]) =>
    engine.reprint(actor, outlet, id)],
  ['POST', /^\/outlets\/([^/]+)\/orders\/([^/]+)\/correction$/, (engine, actor, [outlet, id], body) =>
    ({ receiptNumber: engine.recordCorrection(actor, outlet, id, body.reason) })],
];

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(request) {
  if (request.headers['content-length'] === '0' ||
      (!request.headers['content-length'] && !request.headers['transfer-encoding'])) return {};
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Expected application/json');
  }
  const chunks = [];
  let bytes = 0;
  // Leave the socket open long enough to send the 413 response.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 64 * 1024) throw new RequestError(413, 'Request body too large');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new RequestError(400, 'Expected a JSON object');
  }
}

function respond(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
  });
  response.end(JSON.stringify(value));
}

function requestStatus(error) {
  if (error instanceof RequestError) return error.status;
  if (error.message === 'Access denied') return 403;
  if (['Order not found', 'Receipt not found'].includes(error.message)) return 404;
  if (/^(Invalid|An order needs)/.test(error.message) || error instanceof URIError) return 400;
  if (/^(Request key|Item unavailable|Order must|Order already|Receipt already)/.test(error.message)) return 409;
  return 500;
}

export function createApiServer(engine, staff) {
  if (!Array.isArray(staff) || !staff.length) throw new Error('At least one staff credential is required');
  const identities = new Map();
  for (const { tokenHash, id, restaurant, role, outlets = [] } of staff) {
    if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(tokenHash) ||
        identities.has(tokenHash) || !roles.has(role) ||
        typeof id !== 'string' || !id.trim() ||
        typeof restaurant !== 'string' || !restaurant.trim() ||
        !Array.isArray(outlets) || outlets.some(outlet => typeof outlet !== 'string' || !outlet.trim())) {
      throw new Error('Invalid staff credential configuration');
    }
    identities.set(tokenHash, { id, restaurant, role, outlets: [...outlets] });
  }

  return createServer(async (request, response) => {
    try {
      const token = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.authorization ?? '')?.[1];
      const actor = token && identities.get(createHash('sha256').update(token).digest('hex'));
      if (!actor) throw new RequestError(401, 'Valid staff credential required');
      const pathname = new URL(request.url, 'http://localhost').pathname;
      for (const [method, pattern, handle] of routes) {
        const match = method === request.method && pattern.exec(pathname);
        if (!match) continue;
        const params = match.slice(1).map(decodeURIComponent);
        const body = method === 'GET' ? {} : await readBody(request);
        const value = handle(engine, actor, params, body);
        return respond(response, 200, value ?? { ok: true });
      }
      throw new RequestError(404, 'Route not found');
    } catch (error) {
      const status = requestStatus(error);
      if (status === 413) response.setHeader('Connection', 'close');
      respond(response, status, { error: status === 500 ? 'Internal server error' : error.message });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const staffPath = process.env.RESTAURANT_STAFF_FILE;
  if (!staffPath) throw new Error('Set RESTAURANT_STAFF_FILE to a staff credential JSON file');
  const staff = JSON.parse(readFileSync(staffPath, 'utf8'));
  const engine = openEngine(process.env.RESTAURANT_DB ?? 'restaurant.sqlite');
  const server = createApiServer(engine, staff);
  server.on('close', () => engine.close());
  server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
    console.log(`Restaurant API listening on http://127.0.0.1:${server.address().port}`);
  });
}
