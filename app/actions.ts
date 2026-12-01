'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { serverClient } from '../lib/supabase';
import { id, workflow, WorkflowError, type Action } from '../lib/workflow';

const field = (form: FormData, name: string) => String(form.get(name) ?? '');

export async function signIn(form: FormData) {
  const client = await serverClient();
  const { error } = await client.auth.signInWithPassword({ email: field(form, 'email'), password: field(form, 'password') });
  if (error) redirect('/sign-in?failed=1');
  redirect('/');
}

export async function signOut() {
  const client = await serverClient();
  await client.auth.signOut({ scope: 'local' });
  redirect('/sign-in');
}

const mutations: Action[] = ['outlet.create','outlet.kitchen','staff.grant','staff.revoke','menu.save','orders.create','kitchen.advance','checkout','document.reprint','document.correct'];

export async function apply(form: FormData) {
  const outlet = field(form, 'outlet');
  if (!id.safeParse(outlet).success) redirect('/');
  const operation = field(form, 'operation');
  const station = operation.startsWith('kitchen.') ? 'kitchen' :
    /^(outlet|staff|menu)\./.test(operation) ? 'settings' : 'counter';
  const returnTo = `/?outlet=${outlet}&station=${station}`;
  const client = await serverClient();
  const { data } = await client.auth.getClaims();
  if (!data?.claims.sub) redirect('/sign-in');
  const action = field(form, 'operation') as Action;
  if (!mutations.includes(action)) redirect(returnTo);
  const value = Object.fromEntries(form);
  let payload: unknown = value;
  if (action === 'menu.save') {
    const decimal = field(form, 'price');
    const [whole, fraction = ''] = decimal.split('.');
    const pricePaise = /^\d{1,7}(\.\d{1,2})?$/.test(decimal) ? Number(whole) * 100 + Number(fraction.padEnd(2,'0')) : 0;
    const upload = form.get('image');
    let photo: string | null | undefined = value.removePhoto === 'on' ? null : undefined;
    if (upload instanceof File && upload.size > 0) {
      if (upload.size > 300 * 1024) redirect(returnTo + '&error=Choose+a+JPEG+under+300+KB');
      const bytes = Buffer.from(await upload.arrayBuffer());
      if (!bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) redirect(returnTo + '&error=Choose+a+JPEG+image');
      photo = bytes.toString('base64');
    }
    payload = { ...value, photo, displayOrder: Number(value.displayOrder ?? 0), id: value.id || undefined, pricePaise, available: value.available === 'on' };
  } else if (action === 'orders.create') {
    payload = { key: value.key || randomUUID(), items: [...form].filter(([name, count]) => name.startsWith('quantity-') && count !== '' && count !== '0')
      .map(([name, count]) => ({ id: name.slice(9), quantity: Number(count) })) };
  } else if (action === 'outlet.kitchen') {
    payload = { enabled: value.enabled === 'on' };
  } else if (action === 'checkout') {
    payload = { ...value, directConsumer: value.directConsumer === 'on' };
  }
  let result: { id?: string };
  try {
    result = await workflow(client, outlet, action, payload);
  } catch (error) {
    const message = error instanceof WorkflowError ? error.message : 'Try again.';
    redirect(returnTo + '&error=' + encodeURIComponent(message));
  }
  if (['checkout','document.reprint','document.correct'].includes(action) && result.id) {
    redirect(`/documents/${result.id}?outlet=${outlet}`);
  }
  if (action === 'outlet.create' && result.id) redirect(`/?outlet=${result.id}`);
  redirect(returnTo);
}
