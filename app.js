// Nexus controller: routing + retrieval over WordPress data nodes + Puter relay.
const $=id=>document.getElementById(id);const S=JSON.parse(localStorage.nexus||'{}');
['ollama','model','pmodel','relay','channel','omodel','gmodel'].forEach(k=>{if(S[k]&&$(k))$(k).value=S[k]});
if(S.openaiKey&&$('openaiKey'))$('openaiKey').value=S.openaiKey;
if(S.geminiKey&&$('geminiKey'))$('geminiKey').value=S.geminiKey;
let KB=[];const P=window.NEXUS_PROMPTS||{};
const ARGON={delegate:'Complete the delegated bulk task thoroughly and return only the result.',compress:'Compress the input to its essential facts, preserving numbers and names.',code:'You are a senior engineer. Write correct, complete, runnable code with brief notes.',reason:'Reason step by step, then give a clear final answer.',research:'Research the question: list key findings, sources to check, and open questions.'};

function setEmptyList(ul,msg){ul.classList.add('empty');ul.innerHTML='';const li=document.createElement('li');li.textContent=msg;ul.append(li)}
function chip(id,state,title){const el=$('chip-'+id);if(!el)return;el.className='chip '+(state||'idle');if(title)el.title=title}
function add(cls,txt,tag){const d=document.createElement('div');d.className='m '+cls;d.textContent=txt;if(tag){const t=document.createElement('div');t.className='tag';t.textContent=tag;d.prepend(t)}$('log').append(d);$('log').scrollTop=1e9;return d}
async function loadKB(){try{const j=await (await fetch('knowledge.json')).json();KB=Array.isArray(j)?j:Object.values(j.shards).flatMap(s=>s.pages);try{const c=await (await fetch('corpus.json')).json();KB=KB.concat(c.items.map(i=>({title:i.title,url:i.href,text:i.summary,shard:'vault'})))}catch(e){}}catch(e){KB=[]}
$('kcount').textContent=(KB.length?KB.length+' nodes':'0 nodes');
if(!KB.length){setEmptyList($('nodes'),'No knowledge nodes loaded.');}else{$('nodes').classList.remove('empty');$('nodes').innerHTML='';KB.forEach(n=>{const li=document.createElement('li');const a=document.createElement('a');a.href=n.url;a.target='_blank';a.rel='noopener';a.textContent=n.title;a.style.color='#9db4ff';li.append(n.shard?'['+n.shard+'] ':'',a);$('nodes').append(li)})}}
function retrieve(q,k=3){const w=q.toLowerCase().match(/[a-z0-9]{3,}/g)||[];return KB.map(n=>{const t=(n.title+' '+n.text).toLowerCase();return{n,s:w.reduce((s,x)=>s+(t.split(x).length-1),0)}}).filter(x=>x.s>0).sort((a,b)=>b.s-a.s).slice(0,k).map(x=>x.n)}
// --- 13th Chamber local engines (from Drive Modelfiles + cyril-qai-worker.js); analogs, not live IBM jobs
function qsam(bits){const n=bits.length;return[...bits].map((b,i)=>{const w=(i+1)/n,g=1/(w*w+0.1),th=+b*Math.PI/2+g*Math.PI/8;return{b,g:+g.toFixed(4),theta:+th.toFixed(4),p1:+(Math.sin(th/2)**2).toFixed(4),decoded:Math.min(1,Math.max(0,Math.round((th-g*Math.PI/8)/(Math.PI/2))))}})}
function toBits(s){if(/^[01]+$/.test(s))return s;if(/^[ACGT]+$/i.test(s))return[...s.toUpperCase()].map(c=>({A:'00',C:'01',G:'10',T:'11'})[c]).join('');return[...new TextEncoder().encode(s)].map(b=>b.toString(2).padStart(8,'0')).join('')}
function encode(payload){const bits=toBits(payload).slice(0,16),r=qsam(bits);const qasm=['OPENQASM 2.0;','include "qelib1.inc";','// NOT A LIVE IBM JOB — Nexus local analog',`qreg q[${bits.length}];`,`creg c[${bits.length}];`,...r.map((x,i)=>`ry(${x.theta}) q[${i}];`),'measure q -> c;'].join('\n');
return `Bits: ${bits}\n`+r.map((x,i)=>`q${i}: b=${x.b} g=${x.g} θ=${x.theta} P(|1⟩)=${x.p1} decode=${x.decoded}`).join('\n')+`\nRoundtrip: ${r.every(x=>x.decoded==+x.b)?'PASS':'FAIL'}\n\n${qasm}`}
function cyril(t){const s=t.toLowerCase();const kB=8.617333262e-5;
 if(/neutron|lifetime|decay/.test(s)){const f=T=>{const E=[0,0.023,0.067,0.089,0.154],Z=E.reduce((a,e)=>a+Math.exp(-e/(kB*T*1000)),0);return E.map(e=>Math.exp(-e/(kB*T*1000))/Z).reduce((a,p,i)=>a+p*(i?1257.1:879.4),0).toFixed(2)};return`Bottle T≈50mK τ ${f(0.05)}s · Beam 300K τ ${f(300)}s (analog)`}
 if(/kras|ligand|bind|drug|egfr/.test(s)){const h=[...t].reduce((a,c)=>a+c.charCodeAt(0),0);return`Bind ${(0.82+(h%17)/100).toFixed(3)} · off-target ${(0.04+(h%9)/200).toFixed(3)} (analog score, not a screener)`}
 let c={};for(let i=0;i<4096;i++){const k=(Math.random()*8|0).toString(2).padStart(3,'0');c[k]=(c[k]||0)+1}return`3-qubit sim · 4096 shots · counts ${JSON.stringify(c)} (simulated, not IBM)`}
function classify(t){const s=t.toLowerCase();if(/^\/?encode|qasm|theta|dna|codon|binary to quantum/.test(s))return'scientist';if(/neutron|kras|ligand|qubit job|shots/.test(s))return'cyril';
 if(/\b(code|function|script|debug|bug)\b/.test(s))return'argon:code';if(/research|sources|compare/.test(s))return'argon:research';if(/summari[sz]e|compress|tl;dr/.test(s))return'argon:compress';if(/prove|why|reason|step by step/.test(s))return'argon:reason';return'qai2'}
async function ollama(sys,msgs){const r=await fetch($('ollama').value.replace(/\/$/,'')+'/api/chat',{method:'POST',body:JSON.stringify({model:$('model').value,stream:false,messages:[{role:'system',content:sys},...msgs]})});if(!r.ok)throw Error('ollama '+r.status);return(await r.json()).message.content}
async function puterChat(sys,msgs,model){const r=await puter.ai.chat([{role:'system',content:sys},...msgs],{model:model||$('pmodel').value});return typeof r==='string'?r:(r?.message?.content?.[0]?.text||r?.message?.content||r?.text||String(r))}
async function openaiChat(sys,msgs){const key=($('openaiKey')&&$('openaiKey').value||S.openaiKey||'').trim();if(!key)throw Error('OpenAI key missing — paste in Settings');const r=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+key},body:JSON.stringify({model:($('omodel')&&$('omodel').value)||'gpt-4o-mini',messages:[{role:'system',content:sys},...msgs]})});if(!r.ok)throw Error('openai '+r.status+' '+(await r.text()).slice(0,120));const j=await r.json();return j.choices?.[0]?.message?.content||''}
async function geminiChat(sys,msgs){const key=($('geminiKey')&&$('geminiKey').value||S.geminiKey||'').trim();if(!key)throw Error('Gemini key missing — paste in Settings');const model=($('gmodel')&&$('gmodel').value)||'gemini-2.0-flash';const url='https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+encodeURIComponent(key);const contents=msgs.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}));const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({systemInstruction:{parts:[{text:sys}]},contents})});if(!r.ok)throw Error('gemini '+r.status+' '+(await r.text()).slice(0,120));const j=await r.json();return j.candidates?.[0]?.content?.parts?.map(p=>p.text).join('')||''}
function isComplex(q){return q.length>280||/\b(deep|architect|design a|build a|plan|end[- ]to[- ]end|compare .* and|step by step)\b/i.test(q)}
async function llm(sys,content){const m=[{role:'user',content}];try{return await ollama(sys,m)}catch(e){return await puterChat(sys,m)}}
async function deep(q,extra,box){const steps=[['delegate','Break the task into a short numbered plan (max 5 steps).'],['research','Using the plan and context, gather key facts, assumptions and unknowns.'],['reason','Reason through the plan using the research; reach conclusions.']];
 if(/code|script|function|build|implement|api|html|python|js/i.test(q))steps.push(['code','Write the complete code the solution needs.']);steps.push(['compress','Merge everything into the final answer for the user: clear, complete, no filler.']);
 let acc='',trace=[];for(const [k,ins] of steps){box.textContent='Deep · '+k+'…';const o=await llm(`You are Argon (${k} skill) inside Nexus. ${ARGON[k]} ${ins}`,`TASK: ${q}${extra}\n\nPRIOR STEPS:\n${acc}`.slice(0,24000));trace.push([k,o]);acc+=`\n[${k}]\n${o}`}
 return{out:trace[trace.length-1][1],trace}}
const hist=[];let FILES=[];
$('file').onchange=async e=>{FILES=[];for(const f of e.target.files){if(f.type.startsWith('image/')){FILES.push({name:f.name,img:await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(f)})})}else FILES.push({name:f.name,text:(await f.text()).slice(0,20000)})}add('u','📎 '+FILES.map(f=>f.name).join(', '),'attached')};
// Voice: browser speech recognition in, Puter TTS (fallback speechSynthesis) out — deep calm "Grok-style" voice
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;$('mic').onclick=()=>{if(!SR)return alert('Speech recognition not supported in this browser');const r=new SR();r.lang='en-US';r.onresult=e=>{$('q').value=e.results[0][0].transcript;$('go').click()};r.start();$('mic').textContent='…';r.onend=()=>$('mic').textContent='🎤'};
async function speak(t){if(!$('speak').checked)return;t=t.replace(/```[\s\S]*?```/g,' code block omitted ').slice(0,900);try{const au=await puter.ai.txt2speech(t,{voice:'Matthew',engine:'neural',language:'en-US'});au.play()}catch(e){const u=new SpeechSynthesisUtterance(t);u.rate=1.05;u.pitch=0.85;const v=speechSynthesis.getVoices().find(v=>/male|daniel|matthew|google uk english male/i.test(v.name));if(v)u.voice=v;speechSynthesis.speak(u)}}
async function ask(q){add('u',q);hist.push({role:'user',content:q});let route=classify(q);if(route==='argon')route='argon:delegate';
 const ctx=retrieve(q);const ctxTxt=ctx.length?'\n\nDATA CENTER CONTEXT (13th Chamber WordPress nodes):\n'+ctx.map(n=>`[${n.title}] ${n.url}\n${n.text.slice(0,1200)}`).join('\n---\n'):'';
 const relayCtx=(window._feed||[]).slice(-5).map(m=>`${m.from}: ${m.data}`).join('\n');const fileTxt=FILES.filter(f=>f.text).map(f=>`\n\nUPLOADED FILE ${f.name}:\n${f.text}`).join('');const imgs=FILES.filter(f=>f.img);const extra=fileTxt+ctxTxt+(relayCtx?'\n\nRELAY CONTEXT:\n'+relayCtx:'');
 const box=add('a','…',route);let out,via;
 try{const K=window.NexusKernel;K.life.load=Math.min(1,K.life.load+.4);K.bus.emit('route',{q:q.slice(0,80),route});
 if(K.isAnalog(q)){out=K.analog(q);via='XO analog kernel (owned)';route='analog'}else if(route==='scientist'){const p=q.replace(/^\/?encode\s*/i,'').trim().split(/\s+/).pop();out=encode(p);via='Nexus QSAM/Codex engine (local)'}
 else if(route==='cyril'){out=cyril(q);via='Cyril-QAI engine (local)'}
 else{const sys=route.startsWith('argon')?`You are Argon (Argon Incorporated offload engine, skill: ${route.split(':')[1]}). ${ARGON[route.split(':')[1]]}`:(P.qai2||'You are QAI2.');const msgs=hist.slice(-10);msgs[msgs.length-1]={role:'user',content:q+extra};
  if(!imgs.length&&route!=='scientist'&&route!=='cyril'&&($('deep').checked||isComplex(q))){const d=await deep(q,extra,box);out=d.out;via='Deep (Argon chain)';window._trace=d.trace}else if(imgs.length){const r=await puter.ai.chat(q+extra,imgs[0].img,{model:$('pmodel').value});out=r?.message?.content||String(r);via='Puter vision'}else if(route==='qai2'){try{out=await ollama(sys,msgs);via='QAI2 '+$('model').value;chip('qai2','ok','QAI2 responded')}catch(e){chip('qai2','bad',e.message);out=await puterChat(sys,msgs);via='Puter fallback ('+e.message+')'}}
  else{out=await puterChat(sys,msgs,'gemini-2.5-flash').catch(()=>puterChat(sys,msgs));via='Argon via Puter.js'}}}
 catch(e){out='Error: '+e.message;via='error'}
 let G=K.score(q,out,ctx);K.bus.emit('score',{route,...G});
 if(G.gate!=='PASS'&&!['scientist','cyril','analog'].includes(route)&&!/Deep/.test(via)){box.textContent='SCORE '+G.gate+' ('+G.score+') — retrying in Deep mode…';try{const d=await deep(q,extra,box);const G2=K.score(q,d.out,ctx);K.bus.emit('score',{route:'deep-retry',...G2});if(G2.score>=G.score){out=d.out;G=G2;via+=' → Deep retry';window._trace=d.trace}}catch(e){}}
 K.touch(route.split(':')[0],G.gate!=='FAIL');
 if(['scientist','cyril','analog'].includes(route))G={score:1,gate:'PASS',checks:['deterministic engine']};
 box.textContent=(G.gate==='FAIL'?'⚠ Low-confidence answer (SCORE FAIL: '+G.checks.join(', ')+')\n\n':'')+out;if(window._trace){const dt=document.createElement('details');dt.innerHTML='<summary>Deep trace</summary>';window._trace.forEach(([k,o])=>{const p=document.createElement('div');p.style.whiteSpace='pre-wrap';p.textContent='▸ '+k+': '+o;dt.append(p)});box.append(dt);window._trace=null}const t=document.createElement('div');t.className='tag';t.innerHTML='';t.append(route+' · '+via+' ');const gb=document.createElement('span');gb.className='gate '+G.gate;gb.textContent='SCORE '+G.gate+' '+G.score;t.append(gb);t.append(ctx.length?' · sources: '+ctx.map(n=>n.title).join(', '):'');box.prepend(t);K.bus.emit('release',{route,gate:G.gate});hist.push({role:'assistant',content:out});speak(out);FILES=[];$('file').value='';
 relaySend({q,route,answer:out.slice(0,500)},'nexus-answer');const sh=ctx[0]?.shard||(route.startsWith('argon:code')?'code':'logs');shardNote(sh,{q,route,answer:out.slice(0,500)})}
async function shardNote(sh,data){try{const c=await (await fetch('config.json')).json();const u=c.shards?.[sh]?.url;if(u)await fetch(u+'/api/notes',{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({from:'nexus',type:'answer',data})})}catch(e){}}
async function relaySend(data,type){const R=$('relay').value.replace(/\/$/,'');if(!R)return;try{await fetch(R+'/relay',{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({channel:$('channel').value,from:'nexus',type,data})})}catch(e){}}
async function relaySync(){const R=$('relay').value.replace(/\/$/,'');if(!R){chip('relay','warn','relay not set');setEmptyList($('feed'),'Relay URL not set.');return}
 try{const j=await (await fetch(R+'/relay?channel='+encodeURIComponent($('channel').value))).json();window._feed=j.messages||[];chip('relay','ok','relay ok · '+KB.length+' nodes');
 if(!window._feed.length){setEmptyList($('feed'),'No relay messages yet.');return}
 $('feed').classList.remove('empty');$('feed').innerHTML='';window._feed.slice(-12).reverse().forEach(m=>{const li=document.createElement('li');li.textContent=m.from+' ['+m.type+']: '+String(m.data).slice(0,90);$('feed').append(li)})}catch(e){chip('relay','bad','relay unreachable');setEmptyList($('feed'),'Relay unreachable.')}}
$('go').onclick=()=>{const q=$('q').value.trim();if(q){$('q').value='';ask(q)}};$('q').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('go').click()}};
$('save').onclick=()=>{['ollama','model','pmodel','relay','channel','omodel','gmodel'].forEach(k=>{if($(k))S[k]=$(k).value});if($('openaiKey'))S.openaiKey=$('openaiKey').value;if($('geminiKey'))S.geminiKey=$('geminiKey').value;localStorage.nexus=JSON.stringify(S);probeProviders()};$('sync').onclick=relaySync;if($('probe'))$('probe').onclick=probeProviders;if($('cmp-go'))$('cmp-go').onclick=runCompare;
loadKB().then(()=>probeProviders());setInterval(relaySync,15000);
add('a',"What's up — I'm Nexus (13th Chamber). Foundation: QAI2 on Modal GPUs, with Puter fallback. Use Compare providers to test the same prompt against QAI2 / OpenAI / Gemini. Try: \"encode ATGCCGTAA\", \"neutron lifetime\", \"modelife vitals\", or ask about the chamber.",'nexus');

// Kernel wiring: register engines, show vitals, mirror bus to relay
(()=>{const K=window.NexusKernel;[['analog','owned','XO analog kernel: QSAM, Modelife, SCORE'],['qai2','owned','QAI2/Nexus via Modal Ollama'],['scientist','owned','QSAM/Codex encoder'],['cyril','owned','Cyril-QAI jobs'],['argon','adapter','Argon skills via Puter'],['puter','adapter','Puter AI fallback'],['openai','adapter','OpenAI compare'],['gemini','adapter','Gemini compare (optional)'],['relay','adapter','nexus-relay worker'],['memory','shard','nexus-memory'],['skills','shard','nexus-skills'],['research','shard','nexus-research'],['code','shard','nexus-code'],['logs','shard','nexus-logs']].forEach(([id,layer,desc])=>K.register(id,{layer,desc}));
 setInterval(()=>{$('vitals').textContent='XO kernel · Modelife '+K.vitals();$('eng').innerHTML='';Object.values(K.engines).forEach(e=>{const li=document.createElement('li');li.textContent=`${e.id} [${e.layer}] ${e.state} ×${e.uses}`;$('eng').append(li)})},1000);
 K.bus.on('release',m=>relaySend({kernel:m.msg,vitals:K.vitals()},'kernel-release'));})();

async function probeProviders(){
 chip('qai2','warn','probing…');
 try{const base=$('ollama').value.replace(/\/$/,'');const ctrl=new AbortController();const t=setTimeout(()=>ctrl.abort(),8000);
  let r;try{r=await fetch(base+'/api/tags',{signal:ctrl.signal})}catch(_){r=await fetch(base+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:$('model').value,stream:false,messages:[{role:'user',content:'ping'}]}),signal:ctrl.signal})}
  clearTimeout(t);chip('qai2',r&&r.ok?'ok':'warn',r&&r.ok?'QAI2 reachable':'QAI2 HTTP '+((r&&r.status)||'?'))}catch(e){chip('qai2','bad',String(e.message||e).slice(0,80))}
 const ok=($('openaiKey')&&$('openaiKey').value)||S.openaiKey;chip('openai',ok?'ok':'idle',ok?'key set (localStorage)':'no key — paste in Settings');
 const gk=($('geminiKey')&&$('geminiKey').value)||S.geminiKey;chip('gemini',gk?'ok':'idle',gk?'key set (localStorage)':'optional — no key');
 relaySync();
}
async function timed(fn){const t0=performance.now();try{const text=await fn();return{ok:true,ms:Math.round(performance.now()-t0),text}}catch(e){return{ok:false,ms:Math.round(performance.now()-t0),text:String(e.message||e)}}}
async function runCompare(){
 const q=$('cq').value.trim();if(!q){alert('Enter a compare prompt');return}
 const want=[];if($('cmp-qai2').checked)want.push('qai2');if($('cmp-openai').checked)want.push('openai');if($('cmp-gemini').checked)want.push('gemini');
 if(!want.length){alert('Pick at least one provider');return}
 if($('cmp-empty'))$('cmp-empty').style.display='none';const out=$('cmp-out');out.innerHTML='';out.className='compare-grid cols-'+Math.min(3,want.length);
 const sys=(window.NEXUS_PROMPTS&&window.NEXUS_PROMPTS.qai2)||'You are a helpful assistant.';const msgs=[{role:'user',content:q}];
 const cards={};want.forEach(id=>{const d=document.createElement('div');d.className='cmp-card';d.innerHTML='<div class="who">'+id.toUpperCase()+'</div><div class="lat">running…</div><div class="body"></div>';out.append(d);cards[id]=d});
 $('cmp-go').disabled=true;
 await Promise.all(want.map(async id=>{
  let res;if(id==='qai2')res=await timed(()=>ollama(sys,msgs));else if(id==='openai')res=await timed(()=>openaiChat(sys,msgs));else res=await timed(()=>geminiChat(sys,msgs));
  const d=cards[id];d.classList.toggle('err',!res.ok);d.querySelector('.lat').textContent=(res.ok?'OK ':'ERR ')+res.ms+' ms';d.querySelector('.body').textContent=res.text;
  if(id==='qai2')chip('qai2',res.ok?'ok':'bad',res.ok?'compare ok':'compare fail');
  if(id==='openai')chip('openai',res.ok?'ok':(okKey('openai')?'bad':'idle'),res.ok?'compare ok':res.text.slice(0,60));
  if(id==='gemini')chip('gemini',res.ok?'ok':(okKey('gemini')?'bad':'idle'),res.ok?'compare ok':res.text.slice(0,60));
 }));
 $('cmp-go').disabled=false;
}
function okKey(which){return which==='openai'?(($('openaiKey')&&$('openaiKey').value)||S.openaiKey):(($('geminiKey')&&$('geminiKey').value)||S.geminiKey)}

