'use client';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { signIn } from '../actions';

const roles = [
  ['owner','Owner','Menu & team'], ['manager','Manager','Shift operations'],
  ['cashier','Cashier','Counter orders'], ['kitchen','Kitchen','Prep tickets'],
];
function Submit() {
  const { pending } = useFormStatus();
  return <button className="enter" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'} <span aria-hidden>→</span></button>;
}
export default function Entry({ demo, failed }: { demo:boolean; failed:boolean }) {
  const [email,setEmail]=useState(''), [password,setPassword]=useState(''), [selected,select]=useState('');
  return <>
    {demo && <fieldset className="role-picker"><legend>Choose a demo role</legend><div>{roles.map(([role,title,detail]) =>
      <button key={role} type="button" aria-pressed={selected===role} onClick={()=>{
        select(role);setEmail(role+'@restaurant-demo.example');setPassword('Demo-'+role+'-2026!');
      }}><strong>{title}</strong><small>{detail}</small></button>)}</div></fieldset>}
    <form action={signIn}><label htmlFor="email">Email</label>
      <input id="email" type="email" name="email" autoComplete="username" required value={email} onChange={e=>{setEmail(e.target.value);select('')}}/>
      <label htmlFor="password">Password</label><input id="password" type="password" name="password" autoComplete="current-password" required value={password} onChange={e=>{setPassword(e.target.value);select('')}}/>
      {failed && <p role="alert">Sign-in failed. Check your email and password.</p>}<Submit/>
    </form></>;
}
