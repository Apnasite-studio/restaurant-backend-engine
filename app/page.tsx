import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { brand } from '../client/brand';
import { CounterScreen, KitchenScreen, OwnerScreen } from '../client/screens';
import { serverClient, supabaseConfig } from '../lib/supabase';
import type { Menu, Order, Staff, Ticket, Workspace } from '../lib/view';
import { outlets, workflow } from '../lib/workflow';
import { signOut } from './actions';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ outlet?: string; error?: string }> }) {
  if (!supabaseConfig()) redirect('/sign-in');
  const client = await serverClient();
  const { data } = await client.auth.getClaims();
  if (!data?.claims.sub) redirect('/sign-in');
  const query = await searchParams;
  const assigned = await outlets(client);
  const outlet = assigned.find(item => item.id === query.outlet) ?? assigned[0];
  if (!outlet) return <main><h1>No assigned outlets</h1><p>Ask the restaurant owner to grant outlet access.</p><form action={signOut}><button type="submit">Sign out</button></form></main>;

  const workspace = await workflow<Workspace>(client, outlet.id, 'workspace');
  const [menu, orders, tickets, staff] = await Promise.all([
    workspace.counter ? workflow<Menu[]>(client, outlet.id, 'menu.list') : [],
    workspace.counter ? workflow<Order[]>(client, outlet.id, 'orders.list') : [],
    workspace.kitchen ? workflow<Ticket[]>(client, outlet.id, 'kitchen.list') : [],
    workspace.owner ? workflow<Staff[]>(client, outlet.id, 'staff.list') : [],
  ]);
  return <main>
    <header className="masthead"><div><p className="brand">{brand.name}</p><h1>{workspace.restaurant}</h1>
      <p>{outlet.name} · {workspace.live ? 'Live billing' : 'Demo billing'}</p></div>
      <form action={signOut}><button className="secondary" type="submit">Sign out</button></form>
    </header>
    <nav aria-label="Outlets" className="outlets">{assigned.map(item =>
      <Link key={item.id} href={`/?outlet=${item.id}`} aria-current={item.id === outlet.id ? 'page' : undefined}>{item.name}</Link>)}</nav>
    {query.error && <p className="error" role="alert">{query.error}</p>}
    <div className="row"><h2>Outlet operations</h2>
      <form method="get" action="/" aria-label="Refresh orders">
        <input type="hidden" name="outlet" value={outlet.id} />
        <button className="secondary" type="submit">Refresh orders</button>
      </form>
    </div>
    {workspace.counter && <CounterScreen outlet={outlet.id} menu={menu} orders={orders} requestKey={randomUUID()} live={workspace.live} corrections={workspace.corrections} kitchenEnabled={workspace.outlet.kitchen_enabled} />}
    {workspace.kitchen && <KitchenScreen outlet={outlet.id} tickets={tickets} />}
    {workspace.owner && <OwnerScreen outlet={outlet.id} menu={menu} staff={staff} kitchenEnabled={workspace.outlet.kitchen_enabled} />}
  </main>;
}
