import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url ?? '')) throw new Error('Expected a disposable local Supabase project.');
const admin = createClient(url, process.env.SUPABASE_TEST_ADMIN_KEY, { auth: { persistSession: false } });
const caller = createClient(url, key, { auth: { persistSession: false } });
const run = randomUUID();
const password = randomUUID();
const credentials = new Map();
for (const role of ['owner','cashier','kitchen','manager']) {
  const email = `${role}-${run}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const signedIn = await caller.auth.signInWithPassword({ email, password });
  assert.ifError(signedIn.error);
  credentials.set(role,{ email, id:created.data.user.id, token:signedIn.data.session.access_token });
}
const { outlet } = JSON.parse(execFileSync(process.execPath,['scripts/bootstrap.mjs',credentials.get('owner').id,`Smoke ${run}`,'Main'],{ encoding:'utf8' }));
const base = 'http://127.0.0.1:3101/api/v1';
async function request(role, method, path, body, expected = 200) {
  const headers = role ? { Authorization:`Bearer ${credentials.get(role).token}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path,{ method,headers,body:JSON.stringify(body) });
  const response = await res.json();
  assert.equal(res.status,expected,JSON.stringify(response));
  return response;
}
const prefix = `/outlets/${outlet}`;
await request(null,'GET','/outlets',undefined,401);
await request('cashier','GET',prefix+'/workspace',undefined,403);
for (const role of ['cashier','kitchen','manager']) {
  await request('owner','POST',prefix+'/staff',{ email:credentials.get(role).email,role });
}
const item = await request('owner','POST',prefix+'/menu',{ name:'Masala dosa',pricePaise:14000,available:true });
const orderInput = { key:randomUUID(),items:[{ id:item.id,quantity:2 }] };
const inputResults = await Promise.all([1,2].map(() => request('cashier','POST',prefix+'/orders',orderInput)));
assert.deepEqual(...inputResults);
const order = prefix + '/orders/' + inputResults[0].id;
assert.equal((await request('kitchen','GET',prefix+'/kitchen'))[0].lines[0].name,'Masala dosa');
await request('kitchen','POST',order+'/kitchen',{ status:'preparing' });
await request('kitchen','POST',order+'/kitchen',{ status:'ready' });
const receipts = await Promise.all([1,2].map(() => request('cashier','POST',order+'/checkout',{ tender:'cash' })));
assert.deepEqual(...receipts);
assert.equal(receipts[0].snapshot.totalPaise,28000);
const correction = await request('manager','POST',order+'/corrections',{ reason:'Full reversal' });
assert.equal(correction.original_id,receipts[0].id);
assert.deepEqual(await request('cashier','POST',order+'/reprint'),receipts[0]);
console.log('Supabase Auth, API access, migrations, and concurrent order and checkout passed.');


const browser = await chromium.launch();
try {
  async function station(role) {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:3101/sign-in');
    await page.getByLabel('Email', { exact: true }).fill(credentials.get(role).email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { level: 1, exact: true, name: role === 'owner' ? 'Outlet settings' : role === 'kitchen' ? 'Kitchen service' : 'Counter service' }).waitFor();
    return page;
  }
  const cashier = await station('cashier');
  await cashier.getByRole('spinbutton', { name: /Masala dosa/ }).fill('1');
  await cashier.getByRole('button', { name: 'Send to kitchen' }).click();
  await cashier.getByText('new', { exact: true }).waitFor();

  const kitchen = await station('kitchen');
  await kitchen.getByRole('button', { name: 'Start preparing' }).click();
  await kitchen.getByRole('button', { name: 'Mark ready' }).click();
  await kitchen.getByText('ready', { exact: true }).waitFor();

  await cashier.reload();
  const checkout = cashier.getByRole('form', { name: /^Checkout / });
  await checkout.getByRole('radio', { name: 'cash', exact: true }).check();
  await checkout.getByRole('button', { name: 'Record payment and issue demo receipt' }).click();
  await cashier.getByRole('heading', { name: 'Demo receipt' }).waitFor();
  assert.match(await cashier.getByRole('row', { name: /Masala dosa/ }).innerText(), /140/);
  await cashier.getByRole('link', { name: 'Back to outlet' }).click();
  await cashier.getByRole('button', { name: 'Open for reprint' }).first().click();
  await cashier.getByRole('heading', { name: 'Demo receipt' }).waitFor();

  const owner = await station('owner');
  await owner.getByRole('heading', { name: 'Owner settings' }).waitFor();
  await owner.getByRole('form', { name: 'Grant outlet access' }).getByRole('button', { name: 'Grant access' }).waitFor();
  const addItem = owner.getByRole('form', { name: 'Add menu item' });
  await addItem.getByLabel('Item name').fill('Iced tea');
  await addItem.getByLabel(/Price before tax/).fill('45');
  await addItem.getByLabel('Category').fill('Cold drinks');
  await addItem.getByLabel('Display order').fill('2');
  await addItem.getByLabel(/Menu photo/).setInputFiles('public/menu/coffee.jpg');
  await addItem.getByRole('button', { name: 'Add item' }).click();
  await owner.getByText(/Iced tea ·/).waitFor();
  await cashier.getByRole('link', { name: 'Back to outlet' }).click();
  await cashier.getByRole('button', { name: 'Cold drinks', exact: true }).click();
  const dish = cashier.getByRole('button', { name: 'Add one Iced tea' });
  await dish.waitFor();
  assert.ok(await dish.locator('img').evaluate(async image => {
    await image.decode();
    return image.naturalWidth > 0;
  }));
  console.log('Chromium confirmed the staff sign-in, order, kitchen, checkout, and document screens.');
} finally {
  await browser.close();
}
