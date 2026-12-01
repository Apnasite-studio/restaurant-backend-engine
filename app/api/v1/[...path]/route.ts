import { serverClient, supabaseConfig } from '../../../../lib/supabase';
import { outlets, workflow, WorkflowError, type Action } from '../../../../lib/workflow';

const endpoints: Record<string, Action> = {
  'GET workspace': 'workspace',
  'POST outlets': 'outlet.create',
  'PUT settings/kitchen': 'outlet.kitchen',
  'GET staff': 'staff.list',
  'POST staff': 'staff.grant',
  'DELETE staff/:id': 'staff.revoke',
  'GET menu': 'menu.list',
  'POST menu': 'menu.save',
  'PUT menu/:id': 'menu.save',
  'GET orders': 'orders.list',
  'POST orders': 'orders.create',
  'GET kitchen': 'kitchen.list',
  'POST orders/:orderId/kitchen': 'kitchen.advance',
  'POST orders/:orderId/checkout': 'checkout',
  'GET documents/:id': 'document.read',
  'POST orders/:orderId/reprint': 'document.reprint',
  'POST orders/:orderId/corrections': 'document.correct',
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function payload(request: Request, action: Action) {
  if (!request.body) return {};
  const maxBytes = action === 'menu.save' ? 416 * 1024 : 64 * 1024;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) { await reader.cancel(); throw new WorkflowError(413, 'Request is too large.'); }
      chunks.push(value);
    }
    if (size === 0) return {};
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new WorkflowError(415, 'Expected application/json.');
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch (error) {
    if (error instanceof WorkflowError) throw error;
    throw new WorkflowError(400, 'Expected a JSON object.');
  } finally {
    reader.releaseLock();
  }
}

async function handler(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    if (!supabaseConfig()) throw new WorkflowError(503, 'Supabase is not configured.');
    const auth = request.headers.get('authorization');
    const bearer = auth?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const read = request.method === 'GET';
    if (!bearer && !read) {
      const host = request.headers.get('host');
      const origin = request.headers.get('origin');
      if (!origin || new URL(origin).host !== host) throw new WorkflowError(403, 'Same-origin request required.');
    }
    if (auth && !bearer) throw new WorkflowError(401, 'Invalid authorization header.');
    const client = await serverClient(bearer);
    const { data, error } = await client.auth.getClaims(bearer);
    if (error || !data?.claims.sub) throw new WorkflowError(401, 'Sign in required.');
    const { path } = await context.params;
    if (read && path.length === 1 && path[0] === 'outlets') return json(await outlets(client));
    if (path[0] !== 'outlets' || path.length < 3) throw new WorkflowError(404, 'Route not found.');
    const segments = path.slice(2);
    const params: Record<string, string> = {};
    if (segments[0] === 'orders' && segments.length === 3) {
      params.orderId = segments[1];
      segments[1] = ':orderId';
    } else if (segments.length === 2 && ['menu', 'staff', 'documents'].includes(segments[0])) {
      params.id = segments[1];
      segments[1] = ':id';
    }
    const action = endpoints[`${request.method} ${segments.join('/')}`];
    if (!action) throw new WorkflowError(404, 'Route not found.');
    return json(await workflow(client, path[1], action, { ...(read ? {} : await payload(request, action)), ...params }));
  } catch (error) {
    if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
    if (error instanceof TypeError && request.headers.has('origin')) return json({ error: 'Invalid request.' }, 400);
    console.error('Restaurant API error', error);
    return json({ error: 'The operation could not be completed.' }, 500);
  }
}

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
