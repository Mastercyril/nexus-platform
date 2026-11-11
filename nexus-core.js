// Nexus core: routes a message to local engines or QAI2 (Modal, via /api/qai2), with Deep (Argon chain) mode.
// No Puter. Backup model (optional) = server /api/chat (Vercel AI Gateway, key server-side).
(function(){
const P=window.NEXUS_PROMPTS||{};let KB=[];const hist=[];
const SYS=(P.qai2||'You are QAI2, the Nexus foundation model of 13th Chamber LLC. Be accurate, clear and concise. Use markdown.');
async function loadKB(){try{const j=await (await fetch('knowledge.json')).json();KB=Array.isArray(j)?j:Object.values(j.shards).flatMap(s=>s.pages);
 try{const c=await (await fetch('corpus.json')).json();KB=KB.concat(c.items.map(i=>({title:i.title,url:i.href,text:i.summary,shard:'vault'})))}catch(e){}}catch(e){KB=[]}}
loadKB();
function retrieveKB(q,k=3){const w=q.toLowerCase().match(/[a-z0-9]{4,}/g)||[];return KB.map(n=>{const t=(n.title+' '+n.text).toLowerCase();return{n,s:w.reduce((s,x)=>s+(t.split(x).length-1),0)}}).filter(x=>x.s>1).sort((a,b)=>b.s-a.s).slice(0,k).map(x=>x.n)}
const S=()=>window.NEXUS_SETTINGS||{endpoint:'/api/qai2',model:'josephdougherty483/qai2',fallback:true};
function linkAbort(signal,ms){const ac=new AbortController();const t=setTimeout(()=>ac.abort(new DOMException('timeout','TimeoutError')),ms);
 if(signal){if(signal.aborted)ac.abort(signal.reason);else signal.addEventListener('abort',()=>ac.abort(signal.reason),{once:true})}return{signal:ac.signal,done:()=>clearTimeout(t),abortNow:()=>ac.abort(new DOMException('first-token','TimeoutError'))}}
// QAI2 streaming chat. onChunk(fullText) called as tokens arrive.
async function qai2(messages,{signal,onChunk,images,firstMs,temperature}={}){const st=S();const L=linkAbort(signal,295000);const t0=performance.now();let first=0;
 let ftT=null,ftHit=false;const ftAC=new AbortController();if(firstMs){ftT=setTimeout(()=>{if(!first){ftHit=true;ftAC.abort()}},firstMs);ftAC.signal.addEventListener('abort',()=>{try{L.abortNow&&L.abortNow()}catch(_){}})}
 const msgs=messages.slice();if(images&&images.length){const last=msgs[msgs.length-1];msgs[msgs.length-1]={...last,images}}
 try{let r;try{r=await fetch(st.endpoint||'/api/qai2',{method:'POST',signal:L.signal,headers:{'content-type':'application/json'},body:JSON.stringify({model:st.model,stream:true,messages:msgs,...(temperature?{temperature}:{})})})}
  catch(e){if(signal&&signal.aborted)throw e;if(ftHit)throw Error('QAI2 sent nothing in '+Math.round(firstMs/1000)+'s (Modal cold or down)');throw Error(e.name==='AbortError'||e.name==='TimeoutError'?'QAI2 timed out (Modal cold start or server down)':'Network error reaching QAI2: '+e.message)}
  if(!r.ok){let m='QAI2 HTTP '+r.status;try{const j=await r.json();m=j.error||m}catch(_){}throw Error(m)}
  const rd=r.body.getReader(),dec=new TextDecoder();let buf='',out='',evals=null,cutHit=false;
  for(;;){const {done,value}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});let i;
   while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;let j;try{j=JSON.parse(line)}catch(_){continue}
    if(j.error)throw Error('QAI2: '+j.error);const c=j.message?.content||j.response||'';if(c){if(!first){first=performance.now();ftT&&clearTimeout(ftT)}out+=c;onChunk&&onChunk(out)}
    if(j.cut)cutHit=true;if(j.done){evals={n:j.eval_count,ns:j.eval_duration}}}}
  if(buf.trim()){try{const j=JSON.parse(buf);if(j.error)throw Error('QAI2: '+j.error);const c=j.message?.content||'';if(c){out+=c;onChunk&&onChunk(out)}}catch(e){if(/QAI2/.test(e.message))throw e}}
  if(!out)throw Error('QAI2 returned an empty reply');
  const total=(performance.now()-t0)/1000,ttft=first?(first-t0)/1000:total;const tps=evals&&evals.ns?evals.n/(evals.ns/1e9):null;
  window.NEXUS_LAST={ttft,total,tps,tokens:evals?.n};return{text:out,via:'QAI2 · '+st.model,ttft,total,tps,cut:cutHit}}
 catch(e){if(ftHit&&!(signal&&signal.aborted))throw Error('QAI2 sent nothing in '+Math.round(firstMs/1000)+'s (Modal cold or down)');throw e}
 finally{L.done();ftT&&clearTimeout(ftT)}}
async function backup(messages,{signal,temperature,images}={}){const L=linkAbort(signal,90000);const msgs=messages.slice();if(images&&images.length){const last=msgs[msgs.length-1];msgs[msgs.length-1]={...last,images}}
 try{const r=await fetch('/api/chat',{method:'POST',signal:L.signal,headers:{'content-type':'application/json'},body:JSON.stringify({messages:msgs,...(temperature?{temperature}:{})})});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Error('backup model: '+(j.error||'HTTP '+r.status));return{text:j.content||'',via:'backup model ('+(j.model||'gateway')+')',cut:!!j.cut}}finally{L.done()}}
let qOffUntil=0,qOffWhy='',warming=false;
function warm(){if(warming)return;warming=true;fetch((S().endpoint||'/api/qai2'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:S().model,stream:true,messages:[{role:'user',content:'hi'}]})}).then(r=>r.text()).catch(()=>{}).finally(()=>{warming=false})}
async function chat(messages,opts={}){const fb=S().fallback;
 if(fb&&Date.now()<qOffUntil){opts.ui&&opts.ui.setMeta('QAI2 still waking on Modal — answering with backup model…');warm();
  const b=await backup(messages,{signal:opts.signal,temperature:opts.temperature,images:opts.images});b.via+=' · QAI2 offline: '+qOffWhy;opts.onChunk&&opts.onChunk(b.text);return b}
 try{const r=await qai2(messages,{...opts,firstMs:fb?(S().firstMs||120000):0});qOffUntil=0;return r}catch(e){if(opts.signal&&opts.signal.aborted)throw e;
 if(fb){qOffUntil=Date.now()+120000;qOffWhy=e.message;warm()}
 if(!S().fallback)throw e;opts.ui&&opts.ui.setMeta('QAI2 unavailable ('+e.message+') — using backup model…');
 try{const b=await backup(messages,{signal:opts.signal,temperature:opts.temperature,images:opts.images});b.via+=' · QAI2 offline: '+e.message;opts.onChunk&&opts.onChunk(b.text);return b}catch(e2){throw Error(e.message+' — and '+e2.message)}}}

// ---- Nexus brain hook: per-browser id, memory context before send, ingest after reply, loop guard ----
const UID=(()=>{try{let u=localStorage.getItem('nexus_uid');if(!u||!/^[a-z0-9-]{3,64}$/.test(u)){u='u-'+Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');localStorage.setItem('nexus_uid',u)}return u}catch(_){return 'u-anon-'+Math.random().toString(36).slice(2,10)}})();
async function brain(op,payload,ms=6000){const ac=new AbortController();const t=setTimeout(()=>ac.abort(),ms);
 try{const r=await fetch('/api/runner?op='+op,{method:'POST',signal:ac.signal,headers:{'content-type':'application/json'},body:JSON.stringify({user:UID,...payload})});return r.ok?await r.json():null}catch(_){return null}finally{clearTimeout(t)}}
const tri=s=>{const w=String(s).toLowerCase().replace(/[^a-z0-9\s]/g,' ').split(/\s+/).filter(Boolean);const o=new Set();for(let i=0;i+3<=w.length;i++)o.add(w.slice(i,i+3).join(' '));return o};
function simil(a,b){const A=tri(a),B=tri(b);if(!A.size||!B.size)return 0;let i=0;for(const x of A)if(B.has(x))i++;return i/(A.size+B.size-i)}
function nearDup(t,prev){let best=0;for(const p of prev.slice(-4)){const s=simil(t,p);if(s>best)best=s;const n=Math.min(200,t.length,p.length);if(n>=120&&t.slice(0,n)===p.slice(0,n))best=Math.max(best,0.9)}return best}
function cutLoop(t){const s=String(t);const tail=s.slice(-2400);for(let L=8;L<=Math.min(400,Math.floor(tail.length/3));L++){const u=tail.slice(-L);if(!/[a-z]/i.test(u)||new Set(u.replace(/\s/g,'')).size<4)continue;let k=1,pos=tail.length-L;while(pos-L>=0&&tail.slice(pos-L,pos)===u){k++;pos-=L}if(k>=3&&L*k>=48)return{text:s.slice(0,s.length-tail.length+pos+L).trimEnd()+' …',cut:true}}return{text:s,cut:false}}
const NO_REPEAT='LOOP GUARD: your previous draft repeated an earlier answer. Do NOT repeat earlier wording. If the user asks the same thing again, briefly acknowledge it, then add new detail, a different angle, or ask what is missing.';
window.NexusFeedback=(rating)=>brain('feedback',{rating});
// Keep QAI2 (Modal, scales to zero after 10 min idle) warm ONLY while someone is using Nexus:
// ping on load, then every ~4 min while the tab is visible and the user was active in the last 10 min.
try{const k='nexus_warm_at';let act=Date.now();const warm=()=>{try{const last=+localStorage.getItem(k)||0;if(Date.now()-last<240000)return;localStorage.setItem(k,String(Date.now()));fetch('/api/runner?op=warm').catch(()=>{})}catch(_){}};
 ['keydown','pointerdown','touchstart','focus'].forEach(e=>addEventListener(e,()=>{act=Date.now()},{passive:true}));
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){act=Date.now();warm()}});
 warm();setInterval(()=>{if(document.visibilityState==='visible'&&Date.now()-act<600000)warm()},60000)}catch(_){}window.NexusUID=UID;
const ARG={delegate:'Break the task into a short numbered plan (max 5 steps).',research:'Using the plan and context, gather the key facts, assumptions and unknowns.',reason:'Reason through the plan using the research and reach conclusions.',code:'Write the complete, runnable code the solution needs.',compress:'Merge everything into the final answer for the user: clear, complete, well-formatted markdown, no filler.'};
async function deep(q,extra,ui,signal){const steps=['delegate','research','reason'];if(/code|script|function|build|implement|api|html|python|\bjs\b/i.test(q))steps.push('code');steps.push('compress');
 let acc='',last=null;const t0=performance.now();
 for(const [n,k] of steps.entries()){ui.setMeta('Deep · '+k+' ('+(n+1)+'/'+steps.length+')…');const final=k==='compress';
  last=await chat([{role:'system',content:'You are Argon ('+k+' skill) inside Nexus. '+ARG[k]},{role:'user',content:('TASK: '+q+extra+'\n\nPRIOR STEPS:\n'+acc).slice(0,24000)}],{signal,ui,onChunk:final?t=>{ui.setTyping(false);ui.setMarkdown(t)}:null});
  acc+='\n['+k+']\n'+last.text}
 return{text:last.text,via:'Deep · '+steps.join('→')+' · '+last.via,secs:(performance.now()-t0)/1000}}
window.NexusSend=async function(q,files,deepOn,ui,signal){const K=window.NexusKernel;const t0=performance.now();files=files||[];
 const route=typeof classify==='function'?classify(q):'qai2';
 if(K&&K.isAnalog(q)){const out=K.analog(q);ui.setTyping(false);ui.setMarkdown('```\n'+out+'\n```');ui.setMeta('XO analog kernel (local)');return}
 if(route==='scientist'&&!files.length){const p=q.replace(/^\/?encode\s*/i,'').trim().split(/\s+/).pop();ui.setTyping(false);ui.setMarkdown('```\n'+encode(p)+'\n```');ui.setMeta('QSAM/Codex encoder (local)');return}
 if(route==='cyril'&&!files.length){ui.setTyping(false);ui.setMarkdown(cyril(q));ui.setMeta('Cyril-QAI engine (local analog)');return}
 const ctx=retrieveKB(q);const ctxTxt=ctx.length?'\n\nNEXUS KNOWLEDGE (13th Chamber pages):\n'+ctx.map(n=>'['+n.title+'] '+n.url+'\n'+String(n.text).slice(0,1000)).join('\n---\n'):'';
 const fileTxt=files.filter(f=>f.text).map(f=>'\n\nUPLOADED FILE '+f.name+':\n'+f.text).join('');const images=files.filter(f=>f.img).map(f=>f.img.split(',')[1]);
 const user=(q||'Please review the attached file(s).');const mem=await brain('context',{text:user.slice(0,4000)},9000);
 const extra=fileTxt+ctxTxt+((mem&&mem.recalled_summaries&&mem.recalled_summaries.length)?'\n\nRECALLED MEMORIES ABOUT THIS USER (use naturally, do not recite):\n- '+mem.recalled_summaries.join('\n- '):'');
 const slow=setTimeout(()=>ui.setMeta('Waking QAI2 on Modal… a cold start can take a minute or two'),8000);
 let res;try{
  if(deepOn||(user.length>600&&!images.length)){res=await deep(user,extra,ui,signal)}
  else{const sys=SYS+(mem&&mem.system?'\n\n'+mem.system:'');const msgs=[{role:'system',content:sys},...hist.slice(-10),{role:'user',content:user+extra}];
   const onChunk=t=>{clearTimeout(slow);ui.setTyping(false);ui.setMarkdown(t)};
   res=await chat(msgs,{signal,ui,images,onChunk});
   const prev=[...hist.filter(h=>h.role==='assistant').map(h=>h.content),...((mem&&mem.avoid)||[])];const d=nearDup(res.text,prev);
   if(d>=0.6&&!(signal&&signal.aborted)){ui.setMeta('Loop guard: reply repeated an earlier answer — regenerating…');
    try{const r2=await chat([...msgs.slice(0,-1),{role:'system',content:NO_REPEAT},msgs[msgs.length-1]],{signal,ui,images,onChunk,temperature:1.05});const d2=nearDup(r2.text,prev);r2.via+=' · loop guard regenerated ('+d.toFixed(2)+'→'+d2.toFixed(2)+')';r2.regenerated=true;if(d2>=0.6){r2.text='I just gave you that same answer, so repeating it again would only put us in a loop. Want me to expand on it, explain it another way, or move on to something new?';r2.via+=' · loop broken';ui.setMeta&&ui.setMeta('Loop guard: still repeating — loop broken')}res=r2}catch(_){}}}
 }finally{clearTimeout(slow)}
 {const c=cutLoop(res.text);if(c.cut){res.text=c.text;res.cut=true}}
 ui.setTyping(false);ui.setMarkdown(res.text);
 brain('ingest',{mind:(mem&&mem.mind)||'qgenesis',turn:{user:user.slice(0,4000),assistant:res.text.slice(0,4000)},via:/backup/.test(res.via)?'backup':'qai2',ms:Math.round(performance.now()-t0),regenerated:!!res.regenerated,cut:!!res.cut},20000);hist.push({role:'user',content:user+fileTxt.slice(0,4000)},{role:'assistant',content:res.text});while(hist.length>20)hist.shift();
 const secs=((performance.now()-t0)/1000).toFixed(1);let g='';try{const G=K.score(q,res.text,ctx);g=' · SCORE '+G.gate}catch(_){}
 ui.setMeta(res.via+(mem&&mem.mind?' · mind '+mem.mind:'')+(mem&&mem.recalled&&mem.recalled.length?' · '+mem.recalled.length+' memories':'')+(res.cut?' · loop cut':'')+' · '+secs+'s'+(res.tps?' · '+res.tps.toFixed(1)+' tok/s':'')+g+(ctx.length?' · sources: '+ctx.map(n=>n.title).join(', '):''));
 try{if(window.NEXUS_SETTINGS?.speak&&typeof speak==='function')speak(res.text)}catch(_){}};
window.NexusQAI2=qai2;window.NexusDeep=deep;
})();
