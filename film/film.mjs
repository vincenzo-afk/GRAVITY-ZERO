// Films the real game at 30 pictures a second, however long each takes, and notes how the camera is turned.
import {game} from './game.mjs'; import fs from 'node:fs';
const [name,w,h,only]=process.argv.slice(2); const T0=Date.now();
const cuts=[['meridian',4.6,3.8],['cathedral',5.4,3.6],['helix',13.4,3.4],['meridian',-3,3.6]];
const b=await game(480,270,'demo&mode=race',{quality:'low',hud:false});
await b.ev(`__gz.settings.quality='high';__gz.settings.banter=false;__gz.renderer.applyQuality();1`);
const dir='film2-'+name;fs.mkdirSync(dir,{recursive:true});const f=(n)=>`${dir}/${String(n).padStart(4,'0')}.jpg`;
const notes=[];let n=0;const size=(a,c)=>b.send('Emulation.setDeviceMetricsOverride',{width:+a,height:+c,deviceScaleFactor:1,mobile:false});
for(const[i,[t,from,len]]of cuts.entries()){if(i!==+only)continue;n=i*1000;await size(480,270);await b.race(t,'kestrel');await b.ev(`document.getElementById('hud').style.visibility='hidden';1`);
 if(from>0)await b.to(from,1);else await b.ev(`__gz.renderer.render=__noop;while(__gz.session.sim.time<${from})__step(1000/60);__gz.renderer.render=__draw;1`);
 await size(w,h);await b.ev(`dispatchEvent(new Event('resize'));1`);
 for(let k=0;k<Math.round(len*30);k++){n++;const have=fs.existsSync(f(n));
  const m=await b.ev(`__gz.renderer.render=__noop;__step(1000/60);${have?'':'__gz.renderer.render=__draw;'}__step(1000/60);__gz.renderer.render=__draw;(()=>{const s=__gz.session,q=s.chase.camera.quaternion;return [s.sim.time,q.x,q.y,q.z,q.w,s.me.car.speed*3.6]})()`);
  notes.push({cut:i,m});if(!have)fs.writeFileSync(f(n),Buffer.from((await b.send('Page.captureScreenshot',{format:'jpeg',quality:95})).data,'base64'));
  if(n%30===0)console.log(t,n,((Date.now()-T0)/1000).toFixed(0)+'s');}}
fs.writeFileSync(`${dir}/notes-${only}.json`,JSON.stringify(notes));console.log('done',n);await b.close();process.exit();
