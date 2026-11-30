import { Client } from 'pg';
import { readFile } from 'node:fs/promises';

const [path, flag] = process.argv.slice(2);
if (!path || !process.env.SUPABASE_DB_URL || (flag && flag !== '--enable-reviewed-live')) {
  console.error('Set SUPABASE_DB_URL and run npm run billing-profile -- <profile.json> [--enable-reviewed-live]');
  process.exit(1);
}
const profile = JSON.parse(await readFile(path, 'utf8'));
const { outletId, merchantName, address, stateCode, gstin, sac, taxBps, invoiceSeries, creditSeries, reviewReference } = profile;
const live = flag === '--enable-reviewed-live';
if (live && (profile.supportsDirectIntrastateConsumerSales !== true || profile.requiresEInvoicing !== false)) {
  throw new Error('The reviewed profile must be eligible for direct intrastate unregistered-consumer sales without e-invoicing.');
}

const client = new Client({ connectionString: process.env.SUPABASE_DB_URL });
await client.connect();
try {
  await client.query(`
    insert into public.billing_profiles
      (outlet_id,merchant_name,address,state_code,gstin,sac,tax_bps,invoice_series,credit_series,review_reference,live_enabled)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict (outlet_id) do update set
      merchant_name=excluded.merchant_name,address=excluded.address,state_code=excluded.state_code,gstin=excluded.gstin,
      sac=excluded.sac,tax_bps=excluded.tax_bps,invoice_series=excluded.invoice_series,credit_series=excluded.credit_series,
      review_reference=excluded.review_reference,live_enabled=excluded.live_enabled
  `,[outletId,merchantName,address,stateCode,gstin,sac,taxBps,invoiceSeries,creditSeries,reviewReference,live]);
  console.log(live ? 'Reviewed live profile enabled.' : 'Profile saved in demo mode.');
} finally {
  await client.end();
}
