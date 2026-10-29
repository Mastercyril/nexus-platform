// Nexus Kernel — XO ALPHA framework folded in (13th Chamber LLC). Local analog — not a live IBM job.
// 1) Modelife clocks: timed lifecycle for the kernel + each engine. 2) Kernel bus: pub/sub between engines & shard workers.
// 3) SCORE gate: answers are scored before release; HOLD/FAIL are retried through Deep mode. 4) Analog kernel: owned local engine.
(function(){
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*t;
// ---------- Modelife clocks (periods from XO ALPHA kg[]) ----------
const CLOCKS=[['cardiac','Cardiac analog','Soma',860],['neural','Cortical spike','Neural',48],['respire','Coherence breath','Soma',4200],['cell','Mitosis checkpoint','Cellular',16000],['fold','Protein fold','Molecular',2600],['qpcm','QPCM solvent','Molecular',1100],['immune','SCORE scan','Immune',6400],['circadian','Circadian phase','Chronos',864e5],['thermal','Qubit thermal','Neural',180],['aware','Awareness flicker','Neural',3200],['escort','ESCORT timing','Immune',960],['homeo','Homeostasis','Immune',8000]];
const PH=['G1','S','G2','M'];const born=+(localStorage.nexusBorn||(localStorage.nexusBorn=Date.now()));
const life={bornAt:born,bpm:62,coherence:.7,homeostasis:.81,fold:.74,cell:'G1',load:0,passRate:1,functions:CLOCKS.map(([id,name,system,periodMs])=>({id,name,system,periodMs,count:0,lastAt:born,phase:0}))};
// engines have their own lifecycle: born → warm (recent use) → idle → cold (no heartbeat) ; ttl in ms
const engines={};function register(id,meta){engines[id]={id,state:'idle',bornAt:Date.now(),lastAt:0,uses:0,ttl:meta.ttl||300000,layer:meta.layer||'adapter',desc:meta.desc||''};bus.emit('kernel',{type:'register',id})}
function touch(id,ok=true){const e=engines[id];if(!e)return;e.lastAt=Date.now();e.uses++;e.state=ok?'warm':'cold'}
function tick(){const t=Date.now(),r=clamp(life.load,0,1);life.bpm=lerp(58,86,r)+2.4*Math.sin(t/1400);
 life.coherence=clamp(.55*.7+.04*Math.sin(t/3800)+.28+ (life.passRate-.5)*.2,.2,1);life.homeostasis=clamp(.55+life.passRate*.28+.1,.3,.99);life.fold=clamp(.62+.18*life.passRate,.4,.98);life.cell=PH[Math.floor(t/16000%4)];
 life.functions.forEach(f=>{const p=f.id==='cardiac'?6e4/Math.max(48,life.bpm):f.periodMs,d=t-f.lastAt;if(d>=p){f.count+=Math.max(1,Math.floor(d/p));f.lastAt=t}f.phase=(d%p)/p});
 Object.values(engines).forEach(e=>{if(e.state==='warm'&&t-e.lastAt>e.ttl)e.state='idle'});life.load=Math.max(0,life.load-.02);}
function vitals(){const age=Date.now()-life.bornAt;return[`age=${fmt(age)}`,`bpm=${life.bpm.toFixed(1)}`,`coherence=${life.coherence.toFixed(3)}`,`homeostasis=${life.homeostasis.toFixed(3)}`,`cell=${life.cell}`,`fold=${life.fold.toFixed(3)}`,`SCOREpass=${(life.passRate*100).toFixed(0)}%`].join(' · ')}
function fmt(ms){const s=ms/1000|0,d=s/86400|0,h=(s%86400)/3600|0,m=(s%3600)/60|0;return(d?d+'d ':'')+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
// ---------- Kernel bus ----------
const subs={},traces=[];const bus={on(topic,fn){(subs[topic]=subs[topic]||[]).push(fn)},emit(topic,msg){const m={topic,msg,at:Date.now()};traces.push(m);if(traces.length>200)traces.shift();(subs[topic]||[]).concat(subs['*']||[]).forEach(f=>{try{f(m)}catch(e){}});return m},traces};
// ---------- SCORE gate ----------
const NONCLAIM=/(live ibm job (was|has been) (run|submitted)|clay (millennium )?prize (was )?awarded|replaced fermilab|solved muon g-?2|screens? (oncology|cancer) compounds)/i;
function score(q,a,ctx){const checks=[];let s=.5;const al=(a||'').trim();
 if(!al||/^error[: ]/i.test(al)){checks.push('empty/error');return{score:0,gate:'FAIL',checks}}
 const len=al.length;s+=len>40?.12:-.2;if(len>12000)s-=.1;
 const qw=new Set((q.toLowerCase().match(/[a-z0-9]{4,}/g)||[]));const aw=al.toLowerCase();let hit=0;qw.forEach(w=>{if(aw.includes(w))hit++});const rel=qw.size?hit/qw.size:1;s+=.25*rel;if(rel<.2)checks.push('low relevance');
 if(ctx&&ctx.length){const g=ctx.some(n=>n.title.toLowerCase().split(/\W+/).filter(w=>w.length>3).some(w=>aw.includes(w)));s+=g?.08:0}
 if(NONCLAIM.test(al)){s-=.45;checks.push('non-claim violated')}
 if(/as an ai language model|i cannot help with that|i don't have access to/i.test(al)){s-=.15;checks.push('refusal/boilerplate')}
 if(/```/.test(al)&&/(```[^`]*$)/.test(al.replace(/```[\s\S]*?```/g,'')))checks.push('unclosed code');
 s=clamp(s,0,1);const gate=s>=.72?'PASS':s>=.5?'HOLD':'FAIL';life.passRate=life.passRate*.85+(gate==='PASS'?1:0)*.15;return{score:+s.toFixed(3),gate,checks}}
// ---------- Analog kernel (owned engine) ----------
function qsam12(bits){const b=(bits.replace(/[^01]/g,'')||'0'),n=b.length;return Array.from({length:12},(_,i)=>{const bit=+(b[i%n]==='1'),w=(i+1)/n,g=1/(w*w+.1),th=Math.PI/2*bit+Math.PI/8*g,amp=Math.sin(th/2)**2;return{i,bit,theta:+th.toFixed(4),amp:+amp.toFixed(4),ket:amp>.35&&amp<.65?'|+>':bit?'|1>':'|0>'}})}
function analog(q){const s=q.toLowerCase();
 if(/modelife|vitals|bpm|coherence|clock/.test(s))return'Modelife vitals: '+vitals()+'\nClocks: '+life.functions.map(f=>`${f.name} (${f.system}) ×${f.count}`).join(' · ')+'\nEngines: '+Object.values(engines).map(e=>`${e.id}:${e.state}`).join(' · ')+'\nLocal analog — not a live IBM job.';
 if(/score gate|gate|release/.test(s))return`SCORE gate: answers scoring ≥0.72 PASS and are released; 0.50–0.72 HOLD and are retried through Deep mode; <0.50 FAIL and are retried once, then shown with a warning. Current pass rate ${(life.passRate*100).toFixed(0)}%.`;
 if(/bus|trace/.test(s))return'Kernel bus — last events:\n'+traces.slice(-12).map(t=>`${new Date(t.at).toLocaleTimeString()} ${t.topic} ${JSON.stringify(t.msg).slice(0,100)}`).join('\n');
 const src=(q.match(/[01]{2,}/)||[null])[0]||[...new TextEncoder().encode(q.replace(/^.*?(map|qsam)\s*/i,'').slice(0,8)||'XO')].map(x=>x.toString(2).padStart(8,'0')).join('');
 return'Analog QSAM map (12 Q-Gates):\n'+qsam12(src).map(r=>`q${r.i} bit=${r.bit} θ=${r.theta} P1=${r.amp} ${r.ket}`).join('\n')+'\nLocal analog — not a live IBM job.'}
function isAnalog(q){return/\b(modelife|vitals|bpm|coherence|kernel bus|bus trace|score gate|release gate|analog kernel|map .* through qsam|qsam map)\b/i.test(q)}
setInterval(tick,1000);tick();
window.NexusKernel={life,engines,register,touch,bus,score,analog,isAnalog,vitals,traces,qsam12};
})();
