import { Client } from 'pg';

const [user, restaurant, outlet] = process.argv.slice(2);
if (!process.env.SUPABASE_DB_URL || !/^[0-9a-f-]{36}$/i.test(user ?? '') || !restaurant?.trim() || !outlet?.trim()) {
  console.error('Set SUPABASE_DB_URL and run npm run bootstrap -- <confirmed-auth-user-uuid> <restaurant-name> <outlet-name>');
  process.exit(1);
}

const client = new Client({ connectionString: process.env.SUPABASE_DB_URL });
await client.connect();
try {
  await client.query('begin');
  await client.query("select pg_advisory_xact_lock(hashtextextended('restaurant-bootstrap:' || $1, 0))", [user]);
  const { rowCount } = await client.query('select 1 from auth.users where id=$1 and email_confirmed_at is not null', [user]);
  if (!rowCount) throw new Error('Create and confirm this user in Supabase Auth first.');
  const existing = await client.query(
    'select r.id as restaurant, o.id as outlet from public.staff s join public.restaurants r on r.id=s.restaurant_id join public.outlets o on o.restaurant_id=r.id where s.user_id=$1 and s.role=\'owner\' and r.name=$2 and o.name=$3 limit 1',
    [user, restaurant.trim(), outlet.trim()],
  );
  let ids = existing.rows[0];
  if (!ids) {
    const { rows: [r] } = await client.query('insert into public.restaurants(name) values($1) returning id', [restaurant.trim()]);
    const { rows: [o] } = await client.query('insert into public.outlets(restaurant_id,name) values($1,$2) returning id', [r.id,outlet.trim()]);
    await client.query('insert into public.staff(restaurant_id,user_id,role) values($1,$2,\'owner\')', [r.id,user]);
    ids = { restaurant: r.id, outlet: o.id };
  }
  await client.query('commit');
  console.log(JSON.stringify(ids));
} catch (error) {
  await client.query('rollback');
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
