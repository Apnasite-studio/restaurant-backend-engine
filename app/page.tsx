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

export default async function Home({ searchParams }: { searchParams: Promise<{ outlet?: string; station?: string; error?: string }> }) {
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
  const stations = [
    ...(workspace.counter ? [['counter','Counter']] : []),
    ...(workspace.kitchen ? [['kitchen','Kitchen']] : []),
    ...(workspace.owner ? [['settings','Owner settings']] : []),
  ];
  const station = stations.find(([key])=>key===query.station)?.[0] ?? (workspace.owner?'settings':stations[0]?.[0]);
  return <main className="workspace">
    <aside className="rail"><div className="wordmark"><i aria-hidden>≋</i>{brand.name}</div>
      <nav aria-label="Stations">{stations.map(([key,title])=><Link key={key} aria-current={station===key?'page':undefined}
        href={`/?outlet=${outlet.id}&station=${key}`}>{title}</Link>)}</nav>
      <form action={signOut}><button className="secondary">Sign out</button></form>
    </aside>
    <div className="workbody"><header className="worktop"><strong>{workspace.restaurant}</strong><span>{workspace.live?'Live billing':'Demo billing'}</span></header>
    <div className="workpad"><div className="row"><div><p className="overline">{outlet.name}</p><h1>{station==='counter'?'Counter service':station==='kitchen'?'Kitchen service':'Outlet settings'}</h1></div>
      <a className="refresh" href={`/?outlet=${outlet.id}&station=${station??''}`}>↻ Refresh orders</a></div>
    {assigned.length>1 && <nav className="outlets" aria-label="Outlets">{assigned.map(item=><Link key={item.id} href={`/?outlet=${item.id}`}>{item.name}</Link>)}</nav>}
    {query.error && <p role="alert">{query.error}</p>}
    {workspace.counter && <div className="metrics service-metrics">{[['Open orders',orders.filter(o=>o.status!=='completed').length],['Ready for checkout',orders.filter(o=>o.status==='ready').length],['Available items',menu.filter(m=>m.available).length]].map(([title,value])=><div key={title}><small>{title}</small><strong>{value}</strong></div>)}</div>}
    {station==='counter' && <CounterScreen outlet={outlet.id} menu={menu} orders={orders} requestKey={randomUUID()} live={workspace.live} corrections={workspace.corrections} kitchenEnabled={workspace.outlet.kitchen_enabled} />}
    {station==='kitchen' && <KitchenScreen outlet={outlet.id} tickets={tickets} />}
    {station==='settings' && <OwnerScreen outlet={outlet.id} menu={menu} staff={staff} kitchenEnabled={workspace.outlet.kitchen_enabled} />}
  </div></div></main>;
}
