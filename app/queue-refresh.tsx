'use client';
import {useEffect} from 'react';
import {useRouter} from 'next/navigation';
export function QueueRefresh(){
  const router=useRouter();
  useEffect(()=>{
    const update=()=>{if(document.visibilityState==='visible') router.refresh();};
    const timer=window.setInterval(update,15000);
    document.addEventListener('visibilitychange',update);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[router]);
  return null;
}
