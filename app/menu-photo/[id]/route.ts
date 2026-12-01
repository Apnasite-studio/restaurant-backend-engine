import { serverClient } from '../../../lib/supabase';
import { id } from '../../../lib/workflow';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  if (!id.safeParse(params.id).success) return new Response(null, { status: 404 });
  const client = await serverClient();
  const { data, error } = await client.from('menu_photos').select('jpeg').eq('item_id', params.id).maybeSingle();
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (error || !data) return new Response(null, { status: error ? 503 : 404, headers });
  return new Response(Buffer.from(data.jpeg, 'base64'), { headers: { ...headers, 'Content-Type': 'image/jpeg' } });
}
