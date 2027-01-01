// A small driver for a headless Chrome of its own, with an empty profile.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
export const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
export async function open(w,h,{scale=1}={}){
 const dir=fs.mkdtempSync(path.join(process.cwd(),'prof-'));
 const p=spawn(process.env.CHROME??'google-chrome',['--headless=new','--no-sandbox','--remote-debugging-port=0',`--user-data-dir=${dir}`,`--window-size=${w},${h}`,'--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','--mute-audio','about:blank'],{stdio:'ignore'});
 let port;for(let i=0;i<150&&!port;i++){await sleep(100);try{port=fs.readFileSync(path.join(dir,'DevToolsActivePort'),'utf8').split('\n')[0]}catch{}}
 const t=(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page');
 const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 let n=0;const wait=new Map();const log=[];
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const[a,b]=wait.get(m.id);wait.delete(m.id);m.error?b(new Error(m.error.message)):a(m.result)}
  else if(m.method==='Runtime.consoleAPICalled')log.push([m.params.type,m.params.args.map(a=>a.value??a.description??'').join(' ')]);
  else if(m.method==='Runtime.exceptionThrown')log.push(['exception',m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text]);
  else if(m.method==='Log.entryAdded')log.push([m.params.entry.level,m.params.entry.text+' '+(m.params.entry.url??'')])};
 const send=(method,params={})=>new Promise((a,b)=>{wait.set(++n,[a,b]);ws.send(JSON.stringify({id:n,method,params}))});
 await send('Page.enable');await send('Runtime.enable');await send('Log.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:scale,mobile:false});
 return {send,log,
  go:(url)=>send('Page.navigate',{url}),
  before:(source)=>send('Page.addScriptToEvaluateOnNewDocument',{source}),
  ev:async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description);return r.result.value},
  until:async function(x,ms=40000){const t=Date.now();while(Date.now()-t<ms){if(await this.ev(x).catch(()=>0))return Date.now()-t;await sleep(100)}throw new Error('timeout '+x)},
  key:async(code,key=code,vk=0)=>{await send('Input.dispatchKeyEvent',{type:'rawKeyDown',code,key,windowsVirtualKeyCode:vk});await send('Input.dispatchKeyEvent',{type:'keyUp',code,key,windowsVirtualKeyCode:vk})},
  click:async(x,y)=>{for(const type of['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1})},
  shot:async(f,o={})=>{const r=await send('Page.captureScreenshot',{format:'png',...o});fs.writeFileSync(f,Buffer.from(r.data,'base64'))},
  close:async()=>{await send('Browser.close').catch(()=>{});await sleep(800);try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}catch{}}};
}
