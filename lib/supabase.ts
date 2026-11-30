import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

export async function serverClient(bearer?: string) {
  const config = supabaseConfig();
  if (!config) throw new Error('Supabase is not configured');
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    ...(bearer ? { global: { headers: { Authorization: `Bearer ${bearer}` } } } : {}),
    cookies: {
      getAll: () => bearer ? [] : jar.getAll(),
      setAll: (values) => {
        if (bearer) return;
        try {
          for (const { name, value, options } of values) jar.set(name, value, options);
        } catch {
          // The proxy persists refreshed cookies for Server Components.
        }
      },
    },
  });
}
