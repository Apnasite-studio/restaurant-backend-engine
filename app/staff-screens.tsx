import type { ReactNode } from 'react';
import {QueueRefresh} from './queue-refresh';
import { OrderEntry } from './order-entry';
import { presentMenuItem } from '../client/menu-presentation';
import { apply } from './actions';
import { money, shortOrder, type Menu, type Order, type Staff, type Ticket } from '../lib/view';

function Operation({ outlet, action, label, children }: { outlet: string; action: string; label: string; children: ReactNode }) {
  return <form action={apply} aria-label={label}>
    <input type="hidden" name="outlet" value={outlet} />
    <input type="hidden" name="operation" value={action} />
    {children}
  </form>;
}

function MenuForm({ outlet, item }: { outlet: string; item?: Menu }) {
  const key = item?.id ?? 'new';
  return <Operation outlet={outlet} action="menu.save" label={item ? `Edit ${item.name}` : 'Add menu item'}>
    {item && <input type="hidden" name="id" value={item.id} />}
    <div className="fields">
      <div><label htmlFor={`name-${key}`}>Item name</label><input id={`name-${key}`} name="name" required maxLength={120} defaultValue={item?.name} /></div>
      <div><label htmlFor={`price-${key}`}>Price before tax (₹)</label><input id={`price-${key}`} name="price" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required defaultValue={item ? (item.price_paise / 100).toFixed(2) : ''} /></div>
    </div>
    <div className="fields">
      <div><label htmlFor={`category-${key}`}>Category</label><input id={`category-${key}`} name="category" maxLength={60} defaultValue={item ? presentMenuItem(item).section : ''} /></div>
      <div><label htmlFor={`position-${key}`}>Display order</label><input id={`position-${key}`} name="displayOrder" type="number" min="0" max="9999" defaultValue={item?.display_order ?? 0} required /></div>
    </div>
    <label htmlFor={`image-${key}`}>Menu photo (JPEG, up to 300 KB)</label>
    <input type="file" id={`image-${key}`} name="image" accept="image/jpeg" />
    {item?.has_photo && <label><input type="checkbox" name="removePhoto" /> Remove uploaded photo</label>}
    <div className="checkbox"><input id={`available-${key}`} type="checkbox" name="available" defaultChecked={item?.available ?? true} /><label htmlFor={`available-${key}`}>Available at this outlet</label></div>
    <button type="submit">{item ? 'Save item' : 'Add item'}</button>
  </Operation>;
}

export function OwnerScreen({ outlet, menu, staff, kitchenEnabled }: { outlet: string; menu: Menu[]; staff: Staff[]; kitchenEnabled: boolean }) {
  return <section aria-labelledby="owner-heading"><h2 id="owner-heading">Owner settings</h2>
    <div className="grid">
      <article className="panel"><h3>Menu</h3><MenuForm outlet={outlet} />
        {menu.map(item => <details key={item.id}><summary>{item.name} · {money(item.price_paise)}{item.available ? '' : ' · Unavailable'}</summary>
          <MenuForm outlet={outlet} item={item} /></details>)}
      </article>
      <article className="panel"><h3>Staff access</h3>
        <Operation outlet={outlet} action="staff.grant" label="Grant outlet access">
          <label htmlFor="staff-email">Confirmed Supabase account email</label><input id="staff-email" type="email" name="email" required />
          <fieldset><legend>Role</legend><div className="choices">
            {['manager', 'cashier', 'kitchen'].map(role => <span key={role}><input type="radio" name="role" id={`role-${role}`} value={role} required /><label htmlFor={`role-${role}`}>{role}</label></span>)}
          </div></fieldset>
          <button type="submit">Grant access</button>
        </Operation>
        <ul className="plain">{staff.map(member => <li className="row" key={member.id}><span>{member.email} · {member.role}</span>
          <Operation outlet={outlet} action="staff.revoke" label={`Revoke ${member.role} access for ${member.email}`}>
            <input type="hidden" name="id" value={member.id} /><button className="secondary" type="submit">Revoke</button>
          </Operation></li>)}</ul>
        <h3>Outlet settings</h3>
        <Operation outlet={outlet} action="outlet.kitchen" label="Kitchen queue settings">
          <div className="checkbox"><input id="kitchen-enabled" name="enabled" type="checkbox" defaultChecked={kitchenEnabled} />
            <label htmlFor="kitchen-enabled">Enable kitchen queue</label></div>
          <button type="submit">Save outlet settings</button>
        </Operation>
        <h3>Add outlet</h3><Operation outlet={outlet} action="outlet.create" label="Add outlet">
          <label htmlFor="outlet-name">Outlet name</label><input id="outlet-name" name="name" maxLength={120} required /><button type="submit">Add outlet</button>
        </Operation>
      </article>
    </div>
  </section>;
}

export function CounterScreen({ outlet, menu, orders, requestKey, live, corrections, kitchenEnabled }: {
  outlet: string; menu: Menu[]; orders: Order[]; requestKey: string; live: boolean; corrections: boolean; kitchenEnabled: boolean;
}) {
  const available = menu.filter(item => item.available);
  return <section aria-label="Counter" className="counter-station">
    <div className="grid">
      <div className="order-builder">
        {available.length ? <OrderEntry key={requestKey} items={available} outlet={outlet} requestKey={requestKey} kitchen={kitchenEnabled}/> : <p>No available menu items.</p>}
      </div>
      <article className="panel recent-orders"><h3>Recent orders</h3>
        {!orders.length && <p>No orders yet.</p>}
        {orders.map(order => <section className="ticket" key={order.id}>
          <div className="row"><h4>{shortOrder(order.id)}</h4><span className="status">{order.status}</span></div>
          <p>{order.lines.map(line => `${line.quantity} × ${line.name}`).join(', ')}</p>
          <p><strong>{money(order.subtotal_paise)}</strong>{live && ' before GST'}</p>
          {order.status === 'ready' && <Operation outlet={outlet} action="checkout" label={`Checkout ${shortOrder(order.id)}`}>
            <input type="hidden" name="orderId" value={order.id} />
            <fieldset><legend>Recorded tender</legend><div className="choices">
              {['cash','card','upi'].map(kind => <span key={kind}>
                <input id={`${kind}-${order.id}`} name="tender" type="radio" value={kind} required />
                <label htmlFor={`${kind}-${order.id}`}>{kind === 'upi' ? 'UPI' : kind}</label>
              </span>)}
            </div></fieldset>
            {live && <div className="checkbox"><input id={`consumer-${order.id}`} type="checkbox" name="directConsumer" required />
              <label htmlFor={`consumer-${order.id}`}>Direct in-state sale to an unregistered consumer</label></div>}
            <button type="submit">{live ? 'Record payment and issue invoice' : 'Record payment and issue demo receipt'}</button>
          </Operation>}
          {order.status === 'completed' && <>
            <Operation outlet={outlet} action="document.reprint" label={`Reprint ${shortOrder(order.id)}`}>
              <input type="hidden" name="orderId" value={order.id} /><button className="secondary" type="submit">Open for reprint</button>
            </Operation>
            {corrections && <details><summary>Issue full correction</summary>
              <Operation outlet={outlet} action="document.correct" label={`Correct ${shortOrder(order.id)}`}>
                <input type="hidden" name="orderId" value={order.id} />
                <label htmlFor={`reason-${order.id}`}>Reason for full correction</label>
                <textarea id={`reason-${order.id}`} name="reason" required maxLength={500} />
                <button type="submit">Issue correction</button>
              </Operation>
            </details>}
          </>}
        </section>)}
      </article>
    </div>
  </section>;
}

export function KitchenScreen({ outlet, tickets }: { outlet: string; tickets: Ticket[] }) {
  return <section aria-labelledby="kitchen-heading"><h2 id="kitchen-heading">Kitchen queue</h2>
    <QueueRefresh/>
    <div className="kitchen-board">{(['new','preparing','ready'] as const).map(status=>{
      const lane=tickets.filter(ticket=>ticket.status===status);
      return <section className={'lane lane-'+status} key={status}><header><h3>{status==='new'?'Incoming':status==='preparing'?'Preparing':'Ready'}</h3><b>{lane.length}</b></header>
      {!lane.length && <p className="lane-empty">No {status} tickets</p>}
      {lane.map(ticket => <article className="panel" key={ticket.id}>
        <div className="row"><h3>{shortOrder(ticket.id)}</h3><span className="status">{ticket.status}</span></div>
        <p className="ticket-time">Opened {new Date(ticket.created_at).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"})} IST</p>
        <ul>{ticket.lines.map(line => <li key={line.name}>{line.quantity} × {line.name}</li>)}</ul>
        {ticket.status !== 'ready' && <Operation outlet={outlet} action="kitchen.advance" label={`Update ticket ${shortOrder(ticket.id)}`}>
          <input type="hidden" name="orderId" value={ticket.id} />
          <input type="hidden" name="status" value={ticket.status === 'new' ? 'preparing' : 'ready'} />
          <button type="submit">{ticket.status === 'new' ? 'Start preparing' : 'Mark ready'}</button>
        </Operation>}
      </article>)}
      </section>;})}</div>
  </section>;
}
