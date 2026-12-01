import { brand } from '../../client/brand';
import { supabaseConfig } from '../../lib/supabase';
import Entry from './entry';
export const dynamic = 'force-dynamic';
export default async function SignIn({ searchParams }: { searchParams:Promise<{failed?:string}> }) {
  const {failed}=await searchParams;
  return <main className="entry-layout">
    <aside className="entry-photo"><div className="wordmark"><i aria-hidden>≋</i>{brand.name}</div>
      <div className="photo-caption"><p>Restaurant operations</p><h2>Service desk<span>.</span></h2></div>
    </aside>
    <section className="entry-content"><div><h1>Staff sign in</h1>
      <p className="intro">Open your station to start service.</p>
      {supabaseConfig()?<Entry demo={process.env.RESTAURANT_DEMO_SIGN_IN==='true'} failed={!!failed}/>:<p>Configure Supabase to enable sign-in.</p>}
    </div></section></main>;
}
