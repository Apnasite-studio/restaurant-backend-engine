'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {money,type Menu} from '../lib/view';
import {apply} from './actions';
function Send({total,kitchen}:{total:number;kitchen:boolean}) {
  const {pending}=useFormStatus();
  return <button className="enter" aria-label={kitchen?"Send to kitchen":"Create order"} disabled={pending || !total}>{pending?'Sending…':kitchen?'Send to kitchen':'Create order'} <span>{money(total)}</span></button>;
}
export function OrderEntry({items,outlet,requestKey,kitchen}:{items:Menu[];outlet:string;requestKey:string;kitchen:boolean}) {
  const [counts,setCounts]=useState<Record<string,number>>({});
  function count(id:string,n:number){setCounts(prev=>({...prev,[id]:Math.max(0,Math.min(100,n))}));}
  const total=items.reduce((sum,item)=>sum+item.price_paise*(counts[item.id]||0),0);
  return <form action={apply} aria-label="Create counter order">
    <input type="hidden" name="operation" value="orders.create"/><input type="hidden" name="outlet" value={outlet}/><input type="hidden" name="key" value={requestKey}/>
    {items.map(item=><div className="menu-tile" key={item.id}><label htmlFor={'qty-'+item.id}>{item.name}<small>{money(item.price_paise)}</small></label>
      <div className="stepper"><button type="button" aria-label={'Remove one '+item.name} onClick={()=>count(item.id,(counts[item.id]||0)-1)}>−</button>
      <input id={'qty-'+item.id} type="number" min={0} max={100} name={'quantity-'+item.id} value={counts[item.id]||0} onChange={e=>count(item.id,Math.trunc(Number(e.target.value)||0))}/>
      <button type="button" aria-label={'Add one '+item.name} onClick={()=>count(item.id,(counts[item.id]||0)+1)}>+</button></div></div>)}
    <Send total={total} kitchen={kitchen}/></form>;
}
