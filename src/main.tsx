import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App from './App';
import ReleasePage from './ReleasePage';
import EyeBlink, { type BlinkControl } from './components/EyeBlink';
import { registerRouteTravel, startsAtFinal, viewFromHash } from './lib/navigation';
import './style.css';
history.scrollRestoration='manual';
// #/final opens the landing page at its last section; everything else starts at the top.
if(!startsAtFinal())window.scrollTo({top:0,left:0,behavior:'instant'});
window.addEventListener('pageshow',()=>{if(!startsAtFinal())window.scrollTo({top:0,left:0,behavior:'instant'});});

function Root(){
  const [view,setView]=useState(viewFromHash);
  const blink=useRef<BlinkControl|null>(null);
  const travelling=useRef(false);
  useEffect(()=>{
    const change=()=>setView(viewFromHash());
    addEventListener('hashchange',change);
    return()=>removeEventListener('hashchange',change);
  },[]);
  useEffect(()=>{
    registerRouteTravel((hash)=>{
      if(travelling.current)return;
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
      const from=document.querySelector<HTMLElement>('.release')??document.querySelector<HTMLElement>('.stage');
      const eye=blink.current;
      const swap=()=>{
        location.hash=hash;
        flushSync(()=>setView(viewFromHash()));
      };
      if(!eye||!from||reduced){swap();return;}
      travelling.current=true;
      window.dispatchEvent(new Event('route-leave'));
      eye.play({from,onClosed:swap,reduced:false}).finally(()=>{travelling.current=false;});
    });
    return()=>registerRouteTravel(null);
  },[]);
  return <>
    {view==='release'?<ReleasePage/>:<App/>}
    <EyeBlink control={blink} className="route-blink"/>
  </>;
}
createRoot(document.getElementById('root')!).render(<Root />);
