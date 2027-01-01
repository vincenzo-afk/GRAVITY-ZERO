// Steps the real game on a clock of its own, so that slow drawing does not matter.
import {open,sleep} from './cdp.mjs';
export async function game(w,h,query,{quality='high',hud=true,touch=false,settings={}}={}){
 const b=await open(w,h);
 await b.before(`{localStorage.setItem('gz.settings',JSON.stringify(${JSON.stringify({quality,fullRes:true,master:0,...settings})}));let t=1000;const q=[];performance.now=()=>t;window.requestAnimationFrame=f=>(q.push(f),q.length);
 window.__step=(ms)=>{t+=ms;const c=q.splice(0);for(const f of c)f(t)};window.__idle=setInterval(()=>{if(!(window.__gz&&__gz.state!=='load'))__step(16)},60)}`);
 await b.go(`http://127.0.0.1:5212/index.html?${query}`);
 await b.until(`window.__gz&&__gz.state==='${/demo/.test(query)&&!/menu/.test(query)?'run':'menu'}'`,150000);
 await b.ev(`clearInterval(__idle);window.__draw=__gz.renderer.render.bind(__gz.renderer);window.__noop=()=>{};${hud?'':`document.getElementById('hud').style.visibility='hidden';`}1`);
 b.to=async(sec,draw=3)=>{ // advance to a moment of the race, drawing only the last frames
  await b.ev(`__gz.renderer.render=__noop;{let n=0;while(__gz.session.sim.time<${sec}-${draw}/60&&n++<9000)__step(1000/60)};__gz.renderer.render=__draw;1`);
  for(let i=0;i<draw;i++)await b.ev(`__step(1000/60);1`);
  return b.ev(`JSON.stringify({t:+__gz.session.sim.time.toFixed(1),kmh:Math.round(__gz.session.me.car.speed*3.6),pos:__gz.session.sim.order().indexOf(__gz.session.me)+1,up:[...Object.values(__gz.session.me.car.up||{})].slice(0,3).map(v=>+(+v).toFixed?.(1))})`)};
 b.race=async(track,vehicle,style)=>{await b.ev(`{const m=__gz.menu;Object.assign(m.choice,{track:'${track}',difficulty:'advanced',mode:'race'${vehicle?`,vehicle:'${vehicle}'`:''}});${style?`Object.assign(__gz.settings.style,${JSON.stringify(style)});`:''}window.__idle=setInterval(()=>__step(16),60);m.hooks.onRestart()}1`);
  await sleep(300);await b.until(`__gz.state==='run'&&__gz.session.choice.track==='${track}'`,150000);await b.ev(`clearInterval(__idle);1`)};
 return b}
