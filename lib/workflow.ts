import { z } from 'zod';
import { serverClient } from './supabase';

export const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const order = { orderId: id };
const empty = z.object({});
export const tender = z.enum(['cash', 'card', 'upi']);
export const schemas = {
  workspace: empty,
  'outlet.create': z.object({ name: text(120) }),
  'outlet.kitchen': z.object({ enabled: z.boolean() }),
  'staff.list': empty,
  'staff.grant': z.object({ email: z.email().max(254), role: z.enum(['manager', 'cashier', 'kitchen']) }),
  'staff.revoke': z.object({ id }),
  'menu.list': empty,
  'menu.save': z.object({ id: id.optional(), name: text(120), pricePaise: z.number().int().min(1).max(100_000_000), available: z.boolean(), category: z.string().trim().max(60).optional(), displayOrder: z.number().int().min(0).max(9999).optional(), photo: z.string().max(409600).startsWith('/9j/').base64().nullable().optional() }),
  'orders.list': empty,
  'orders.create': z.object({ key: id, items: z.array(z.object({ id, quantity: z.number().int().min(1).max(100) })).min(1).max(100) }),
  'kitchen.list': empty,
  'kitchen.advance': z.object({ ...order, status: z.enum(['preparing', 'ready']) }),
  checkout: z.object({ ...order, tender, directConsumer: z.boolean().default(false) }),
  'document.read': z.object({ id }),
  'document.reprint': z.object(order),
  'document.correct': z.object({ ...order, reason: text(500) }),
} as const;

export type Action = keyof typeof schemas;
export type Client = Awaited<ReturnType<typeof serverClient>>;

export class WorkflowError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function workflow<T = unknown>(client: Client, outlet: string, action: Action, payload: unknown = {}) {
  const parsed = schemas[action].safeParse(payload);
  if (!id.safeParse(outlet).success || !parsed.success) throw new WorkflowError(400, 'Check the supplied fields and try again.');
  const { data, error } = action === 'menu.save' ? await client.rpc('save_restaurant_menu', { p_outlet: outlet, p_data: parsed.data }) : await client.rpc('restaurant_workflow', { p_outlet: outlet, p_action: action, p_data: parsed.data });
  if (error) {
    if (/^PT(400|401|403|404|409)$/.test(error.code)) throw new WorkflowError(Number(error.code.slice(2)), error.message);
    if (error.code === '23505') throw new WorkflowError(409, 'This record already exists.');
    if (['23502', '23514', '22P02'].includes(error.code)) throw new WorkflowError(400, 'A supplied value is invalid.');
    console.error('Restaurant workflow error', action, error.code);
    throw new WorkflowError(500, 'The operation could not be completed.');
  }
  if (action === 'menu.list' && Array.isArray(data)) {
    // The workflow already sorts by name. Keep that order for equal positions.
    data.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  }
  return data as T;
}

export async function outlets(client: Client) {
  const { data, error } = await client.from('outlets').select('id,name').order('name');
  if (error) throw new WorkflowError(500, 'Could not load outlets.');
  return data as { id: string; name: string }[];
}
