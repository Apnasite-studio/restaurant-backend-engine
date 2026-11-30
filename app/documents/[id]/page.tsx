import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { serverClient, supabaseConfig } from '../../../lib/supabase';
import { id as uuid, workflow, WorkflowError } from '../../../lib/workflow';
import { money, type Document } from '../../../lib/view';
import { PrintButton } from './print';

const titles = { demo_receipt: 'Demo receipt', demo_correction: 'Demo correction', tax_invoice: 'Tax invoice', credit_note: 'Credit note' };

export const dynamic = 'force-dynamic';

export default async function DocumentPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ outlet?: string }>;
}) {
  const [{ id }, { outlet }] = await Promise.all([params, searchParams]);
  if (!outlet || !uuid.safeParse(outlet).success || !uuid.safeParse(id).success) notFound();
  if (!supabaseConfig()) redirect('/sign-in');
  const client = await serverClient();
  const { data } = await client.auth.getClaims();
  if (!data?.claims.sub) redirect('/sign-in');
  let document: Document;
  try {
    document = await workflow<Document>(client, outlet, 'document.read', { id });
  } catch (error) {
    if (error instanceof WorkflowError && [403,404].includes(error.status)) notFound();
    throw error;
  }
  const s = document.snapshot;
  return <main className="document"><nav className="no-print"><Link href={`/?outlet=${outlet}`}>Back to outlet</Link></nav>
    <article className="panel"><h1>{titles[document.kind]}</h1>
      <p><strong>{document.number}</strong> · <time dateTime={s.issueDate}>{s.issueDate}</time></p>
      <p>{s.merchant.name} · {s.outlet}</p>
      {s.merchant.address && <address>{s.merchant.address}</address>}
      {s.merchant.gstin && <p>GSTIN {s.merchant.gstin} · State code {s.merchant.stateCode} · SAC {s.sac}</p>}
      {s.originalNumber && <p>Original document {s.originalNumber} ({s.originalIssueDate})</p>}
      {s.reason && <p>Reason for correction: {s.reason}</p>}
      <table><caption>Items</caption><thead><tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Amount</th></tr></thead>
        <tbody>{s.lines.map(line => <tr key={line.id}><th scope="row">{line.name}</th><td>{line.quantity}</td><td>{money(line.quantity * line.unitPricePaise)}</td></tr>)}</tbody>
      </table>
      <dl><div><dt>Subtotal</dt><dd>{money(s.subtotalPaise)}</dd></div>
        {s.taxBps !== undefined && <><div><dt>CGST ({s.taxBps / 200}%)</dt><dd>{money(s.cgstPaise ?? 0)}</dd></div>
          <div><dt>SGST ({s.taxBps / 200}%)</dt><dd>{money(s.sgstPaise ?? 0)}</dd></div></>}
        <div><dt>Total</dt><dd>{money(s.totalPaise)}</dd></div>
      </dl>
      {s.tender && <p>Recorded tender {s.tender === 'upi' ? 'UPI' : s.tender}</p>}
    </article><PrintButton />
  </main>;
}
