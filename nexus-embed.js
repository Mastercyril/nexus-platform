/* Nexus embed — drop on any page (WordPress Custom HTML block):
   <script src="https://nexus-13thchamber.puter.site/nexus-embed.js" data-relay="https://nexus-relay.puter.work" data-channel="global" data-from="my-page"></script>
   API: Nexus.send(data, type) · Nexus.read() · Nexus.onMessage(fn) (polls every 10s) */
(function(){var s=document.currentScript||{dataset:{}};var R=(s.dataset.relay||'').replace(/\/$/,''),C=s.dataset.channel||'global',F=s.dataset.from||location.hostname,seen=0,subs=[];
function send(data,type){return fetch(R+'/relay',{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({channel:C,from:F,type:type||'context',data:data})}).then(function(r){return r.json()})}
function read(){return fetch(R+'/relay?channel='+encodeURIComponent(C)).then(function(r){return r.json()}).then(function(j){return j.messages||[]})}
function poll(){read().then(function(m){m.filter(function(x){return x.ts>seen}).forEach(function(x){seen=Math.max(seen,x.ts);subs.forEach(function(f){f(x)})})}).catch(function(){})}
window.Nexus={send:send,read:read,onMessage:function(f){subs.push(f);if(subs.length===1){poll();setInterval(poll,10000)}},channel:C,relay:R};
if(s.dataset.autosend!=='false'&&R)send({title:document.title,url:location.href,excerpt:(document.querySelector('meta[name=description]')||{}).content||''},'page-visit').catch(function(){});})();
