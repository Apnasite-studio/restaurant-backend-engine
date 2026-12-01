import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../supabase/migrations/', import.meta.url);
async function setup(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);
  for (const name of (await readdir(dir)).sort()) await db.exec(await readFile(new URL(name, dir), 'utf8'));
  const owner = randomUUID(), cashier = randomUUID(), kitchen = randomUUID(), manager = randomUUID(), unassigned = randomUUID();
  for (const [role, user] of Object.entries({ owner, cashier, kitchen, manager, unassigned })) {
    await db.query('insert into auth.users values ($1,$2,now())', [user,`${role}@example.test`]);
  }
  const { rows: [restaurant] } = await db.query("insert into restaurants(name) values ('Sample') returning id");
  const { rows: [a,b] } = await db.query("insert into outlets(restaurant_id,name) values ($1,'Main'),($1,'Second') returning id",[restaurant.id]);
  const { rows: [other] } = await db.query("with r as (insert into restaurants(name) values ('Other') returning id) insert into outlets(restaurant_id,name) select id,'Other' from r returning id");
  await db.query("insert into staff(restaurant_id,outlet_id,user_id,role) values ($1,null,$3,'owner'),($1,$2,$4,'cashier'),($1,$2,$5,'kitchen'),($1,$2,$6,'manager')",
    [restaurant.id,a.id,owner,cashier,kitchen,manager]);
  async function as(user, fn, role = 'authenticated') {
    return db.transaction(async tx => {
      await tx.exec(`set local role ${role}`);
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user??'']);
      return fn(tx);
    });
  }
  const rpc = (user, action, data = {}, outlet = a.id) => as(user, async tx =>
    (await tx.query('select restaurant_workflow($1,$2,$3) as result',[outlet,action,JSON.stringify(data)])).rows[0].result);
  return { db, owner, cashier, kitchen, manager, unassigned, a: a.id, b: b.id, other: other.id, as, rpc };
}
const hasCode = code => error => error.code === code;

async function ready(f) {
  const item = await f.rpc(f.owner,'menu.save',{ name:'Tea',pricePaise:4000,available:true });
  const payload = { key: randomUUID(), items:[{ id:item.id,quantity:2,price:1 }] };
  const { id } = await f.rpc(f.cashier,'orders.create',payload);
  const order = { orderId:id };
  return { item,payload,order };
}

test('Postgres guards role writes, raw data, outlet scope and revoked assignments', async t => {
  const f = await setup(t);
  await assert.rejects(f.as(null,tx => tx.query("select restaurant_workflow($1,'workspace','{}')",[f.a]),'anon'),hasCode('42501'));
  await assert.rejects(f.rpc(f.unassigned,'workspace'),hasCode('PT403'));
  await assert.rejects(f.rpc(f.cashier,'workspace',{},f.b),hasCode('PT403'));
  await assert.rejects(f.rpc(f.owner,'workspace',{},f.other),hasCode('PT403'));
  await assert.rejects(f.rpc(f.cashier,'staff.grant',{ email:'unassigned@example.test',role:'cashier' }),hasCode('PT403'));
  assert.deepEqual(await f.as(f.cashier,tx => tx.query('select id from outlets')).then(x => x.rows),[{ id:f.a }]);
  await assert.rejects(f.as(f.kitchen,tx => tx.query('select * from orders')),hasCode('42501'));
  await assert.rejects(f.as(f.cashier,tx => tx.query('delete from menu')),hasCode('42501'));
  await f.rpc(f.owner,'staff.grant',{ email:'unassigned@example.test',role:'cashier' });
  assert.equal((await f.rpc(f.unassigned,'workspace')).counter,true);
  const member = (await f.rpc(f.owner,'staff.list')).find(s=>s.email==='unassigned@example.test');
  await f.rpc(f.owner,'staff.revoke',{ id:member.id });
  await assert.rejects(f.rpc(f.unassigned,'workspace'),hasCode('PT403'));
  const newOutlet = await f.rpc(f.owner,'outlet.create',{ name:'Third' });
  assert.equal((await f.rpc(f.owner,'workspace',{},newOutlet.id)).outlet.name,'Third');
});

test('counter flow snapshots price and returns one receipt for retries', async t => {
  const f = await setup(t);
  const { item,payload,order } = await ready(f);
  await assert.rejects(f.rpc(f.cashier,'checkout',{ ...order,tender:'cash' }),hasCode('PT409'));
  await f.rpc(f.owner,'menu.save',{ id:item.id,name:'New tea',pricePaise:5000,available:false });
  assert.equal((await f.rpc(f.cashier,'orders.create',payload)).id,order.orderId);
  await assert.rejects(f.rpc(f.cashier,'orders.create',{ ...payload,items:[{ id:item.id,quantity:1 }] }),hasCode('PT409'));
  assert.deepEqual((await f.rpc(f.kitchen,'kitchen.list'))[0].lines,[{ name:'Tea',quantity:2 }]);
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'preparing' });
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'ready' });
  const request = { ...order,tender:'cash' };
  const first = await f.rpc(f.cashier,'checkout',request);
  assert.equal(first.kind,'demo_receipt');
  assert.equal(first.snapshot.totalPaise,8000);
  assert.deepEqual(await f.rpc(f.cashier,'checkout',request),first);
  await assert.rejects(f.rpc(f.cashier,'checkout',{ ...request,tender:'card' }),hasCode('PT409'));
  await assert.rejects(f.rpc(f.cashier,'document.correct',{ ...order,reason:'test' }),hasCode('PT403'));
  const correction = await f.rpc(f.manager,'document.correct',{ ...order,reason:'test' });
  assert.equal(correction.original_id,first.id);
  assert.deepEqual(await f.rpc(f.cashier,'document.reprint',order),first);
});

test('approved profile applies split GST, stable numbering, and a linked full credit note', async t => {
  const f = await setup(t);
  const { order } = await ready(f);
  await f.db.query(`insert into billing_profiles values ($1,'Sample','Sample address','27','27ABCDE1234F1Z5','996331',500,'INV','CR','fixture',true)`,[f.a]);
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'preparing' });
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'ready' });
  await assert.rejects(f.rpc(f.cashier,'checkout',{ ...order,tender:'cash' }),hasCode('PT400'));
  const invoice = await f.rpc(f.cashier,'checkout',{ ...order,tender:'cash',directConsumer:true });
  assert.equal(invoice.kind,'tax_invoice');
  assert.match(invoice.number,/^INV\/\d{4}\/000001$/);
  assert.equal(invoice.snapshot.cgstPaise,200);
  assert.equal(invoice.snapshot.sgstPaise,200);
  assert.equal(invoice.snapshot.totalPaise,8400);
  await f.db.query("update billing_profiles set merchant_name='Renamed', tax_bps=1000 where outlet_id=$1",[f.a]);
  const credit = await f.rpc(f.manager,'document.correct',{ ...order,reason:'Full reversal' });
  assert.equal(credit.kind,'credit_note');
  assert.match(credit.number,/^CR\/\d{4}\/000001$/);
  assert.equal(credit.snapshot.originalNumber,invoice.number);
  assert.equal(credit.snapshot.totalPaise,8400);
  assert.deepEqual(await f.rpc(f.cashier,'document.reprint',order),invoice);
  await assert.rejects(f.rpc(f.manager,'document.correct',{ ...order,reason:'another reversal' }),hasCode('PT409'));
});

test('an outlet can disable the kitchen module after draining active tickets', async t => {
  const f = await setup(t);
  const { item,order } = await ready(f);
  await assert.rejects(f.rpc(f.owner,'outlet.kitchen',{ enabled:false }),hasCode('PT409'));
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'preparing' });
  await f.rpc(f.kitchen,'kitchen.advance',{ ...order,status:'ready' });
  await f.rpc(f.owner,'outlet.kitchen',{ enabled:false });
  await assert.rejects(f.rpc(f.kitchen,'kitchen.list'),hasCode('PT404'));
  const { id } = await f.rpc(f.cashier,'orders.create',{ key:randomUUID(),items:[{ id:item.id,quantity:1 }] });
  assert.equal((await f.rpc(f.cashier,'checkout',{ orderId:id,tender:'cash' })).kind,'demo_receipt');
});

test('owner menu presentation survives renames and scopes photos to outlet staff', async t => {
  const f = await setup(t);
  const save = (user, data) => f.as(user, async tx =>
    (await tx.query('select save_restaurant_menu($1,$2) as item', [f.a, JSON.stringify(data)])).rows[0].item);
  const fields = { name: 'Tea', pricePaise: 500, available: true };
  const photo = '/9j/2Q==';
  const item = await save(f.owner, { ...fields, category: 'Drinks', displayOrder: 3, photo });
  await assert.rejects(save(f.cashier, { ...fields, id: item.id }), hasCode('PT403'));
  const renamed = await save(f.owner, { ...fields, id: item.id, name: 'Chai' });
  assert.deepEqual([renamed.category, renamed.display_order, renamed.presentation_key, renamed.has_photo], ['Drinks', 3, 'tea', true]);
  const photos = user => f.as(user, tx => tx.query('select jpeg from menu_photos where item_id=$1', [item.id]));
  assert.deepEqual((await photos(f.cashier)).rows, [{ jpeg: photo }]);
  assert.deepEqual((await photos(f.unassigned)).rows, []);
  await save(f.owner, { ...fields, id: item.id, photo: null });
  assert.deepEqual((await photos(f.cashier)).rows, []);
});
