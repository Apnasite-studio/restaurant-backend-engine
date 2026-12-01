'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {menuPresentation} from '../client/menu-presentation';
import {money,type Menu} from '../lib/view';
import {apply} from './actions';

function Send({total,kitchen}:{total:number;kitchen:boolean}) {
  const {pending}=useFormStatus();
  const label=kitchen?'Send to kitchen':'Create order';
  return <button className="enter" disabled={pending || !total}>{pending?'Sending…':label}<span aria-hidden>→</span></button>;
}

export function OrderEntry({items,outlet,requestKey,kitchen}:{items:Menu[];outlet:string;requestKey:string;kitchen:boolean}) {
  const [counts,setCounts]=useState<Record<string,number>>({});
  const [search,setSearch]=useState('');
  const [section,setSection]=useState('');
  const catalog=items.map(item=>({...item,...(menuPresentation[item.name.trim().toLowerCase()] ?? {image:'',section:'Menu'})}));
  const sections=[...new Set(catalog.map(item=>item.section))];
  const visible=catalog.filter(item=>(!section || section===item.section) && item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const lines=items.filter(item=>counts[item.id]>0);
  const total=lines.reduce((sum,item)=>sum+item.price_paise*counts[item.id],0);
  function setQuantity(id:string,value:number){
    setCounts(prev=>({...prev,[id]:Math.max(0,Math.min(100,Math.trunc(value)||0))}));
  }
  return <form action={apply} aria-label="Create counter order" className="register">
    <input type="hidden" name="operation" value="orders.create"/><input type="hidden" name="outlet" value={outlet}/><input type="hidden" name="key" value={requestKey}/>
    {lines.map(item=><input key={item.id} type="hidden" name={'quantity-'+item.id} value={counts[item.id]}/>)}
    <div className="catalog"><div className="catalog-head"><h2>Menu</h2><input type="search" aria-label="Search menu" placeholder="Search menu…" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/></div>
      <div className="menu-filters">{['',...sections].map(s=><button key={s} type="button" aria-pressed={section===s} onClick={()=>setSection(s)}>{s||'All items'}</button>)}</div>
      <div className="dish-grid">{visible.map(item=><article className="dish" key={item.id}>
        <button type="button" className="dish-photo" aria-label={'Add one '+item.name} onClick={()=>setQuantity(item.id,(counts[item.id]||0)+1)}>
          {item.image?<img src={item.image} alt=""/>:<span>{item.name.slice(0,1)}</span>}<b aria-hidden>+</b></button>
        <div className="dish-body"><small>{item.section}</small><h3>{item.name}</h3><div className="row"><strong>{money(item.price_paise)}</strong>
          <input type="number" aria-label={item.name+' quantity'} min={0} max={100} value={counts[item.id]||0} onChange={e=>setQuantity(item.id,Number(e.target.value))}/></div></div>
      </article>)}</div>{!visible.length && <p>No items match this search.</p>}
    </div>
    <aside className="order-slip"><header><span>Counter order</span><h2>Current ticket</h2></header>
      <div className="slip-lines">{lines.length?lines.map(item=><div className="slip-line" key={item.id}>
        <strong>{item.name}</strong><b>{money(item.price_paise*counts[item.id])}</b>
        <div className="slip-step"><button type="button" aria-label={'Subtract '+item.name} onClick={()=>setQuantity(item.id,counts[item.id]-1)}>−</button><span>{counts[item.id]}</span><button type="button" aria-label={'Increase '+item.name} onClick={()=>setQuantity(item.id,counts[item.id]+1)}>+</button></div></div>):
        <div className="empty-slip"><strong>Your ticket is empty</strong><p>Tap a menu item to add it.</p></div>}</div>
      <div className="slip-total"><span>Subtotal</span><b>{money(total)}</b></div><Send total={total} kitchen={kitchen}/>
    </aside>
  </form>;
}
