import { signIn } from '../actions';
import { supabaseConfig } from '../../lib/supabase';
import { brand } from '../../client/brand';

export const dynamic = 'force-dynamic';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ failed?: string }> }) {
  const { failed } = await searchParams;
  return <main className="sign-in"><p className="brand">{brand.name}</p><section className="panel">
    <h1>Staff sign in</h1>
    {supabaseConfig() ? <form action={signIn} aria-labelledby="signin-fields">
      <fieldset><legend id="signin-fields">Account details</legend>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" spellCheck={false} required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </fieldset>
      {failed && <p role="alert">Sign-in failed. Check your email and password.</p>}
      <button type="submit">Sign in</button>
    </form> : <p>Set the Supabase URL and publishable key to enable sign-in.</p>}
  </section></main>;
}
