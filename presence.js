/* Nexus · Presence
 * Brings the Q.Genesis capabilities into Nexus, driven by the user's own
 * foundation model: session archive, read-aloud, dictation, route modes and an
 * optional live face panel. No third-party account, no external sign-in, and
 * nothing here leaves the page.
 */
(function () {
  'use strict';
  var KEY = 'nexus.sessions.v1', SET = 'nexus.presence.v1';
  var cfg = { speak: false, face: false };
  try { cfg = Object.assign(cfg, JSON.parse(localStorage.getItem(SET) || '{}')); } catch (e) { }
  function saveCfg() { try { localStorage.setItem(SET, JSON.stringify(cfg)); } catch (e) { } }

  function el(t, s, x) { var n = document.createElement(t); if (s) n.setAttribute('style', s); if (x != null) n.textContent = x; return n; }
  function logEl() { return document.getElementById('log'); }
  function inputEl() { return document.getElementById('q'); }
  function toast(m) { var t = document.getElementById('toast'); if (t) { t.textContent = m; t.style.opacity = '1'; clearTimeout(t._h); t._h = setTimeout(function () { t.style.opacity = '0'; }, 2600); } }
  var BTN = 'background:rgba(255,255,255,.05);border:1px solid #2e2e46;color:#cfcfe0;font:600 12px/1 inherit;padding:8px 12px;border-radius:9px;cursor:pointer;margin:0 6px 6px 0';

  /* ---------- session archive ---------- */
  function sessions() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function store(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-60))); } catch (e) { } }
  var live = { id: Date.now(), title: 'session · ' + new Date().toLocaleString(), turns: [] };
  function record(role, text) {
    if (!text) return;
    live.turns.push({ role: role, text: String(text).slice(0, 6000), at: Date.now() });
    var all = sessions().filter(function (s) { return s.id !== live.id; });
    all.push(live); store(all);
  }
  function archivePanel() {
    var old = document.getElementById('presence-archive'); if (old) old.remove();
    var box = el('div', 'position:fixed;right:16px;bottom:16px;width:320px;max-height:60vh;overflow:auto;background:#0f0f18;border:1px solid #2b2b44;border-radius:14px;padding:14px;z-index:9999;color:#e8e8f2;font:13px/1.5 system-ui,sans-serif');
    box.id = 'presence-archive';
    box.appendChild(el('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px', 'Archive'));
    var close = el('button', BTN + ';padding:4px 8px', 'close');
    close.onclick = function () { box.remove(); };
    box.firstChild.appendChild(close);
    var list = sessions().slice().reverse();
    if (!list.length) box.appendChild(el('div', 'color:#8a8a9e', 'No saved sessions yet.'));
    list.forEach(function (s) {
      var row = el('div', 'border-top:1px solid #1e1e30;padding:8px 0');
      row.appendChild(el('div', 'color:#c4b5fd;font-weight:600', s.title));
      row.appendChild(el('div', 'color:#7d7d95;font-size:11.5px;margin:2px 0 6px', s.turns.length + ' turns'));
      var load = el('button', BTN + ';padding:5px 9px', 'Load');
      load.onclick = function () {
        var L = logEl(); if (!L) return;
        L.innerHTML = '';
        s.turns.forEach(function (t) {
          var b = el('div', 'margin:10px 0;padding:12px 14px;border-radius:12px;background:' + (t.role === 'user' ? 'rgba(255,255,255,.04)' : 'rgba(34,211,238,.07)') + ';border:1px solid #2b2b44;color:#e8e8f2;font-size:14px;white-space:pre-wrap');
          b.appendChild(el('div', 'font-size:10px;letter-spacing:.14em;color:#22d3ee;margin-bottom:5px;font-weight:700', t.role === 'user' ? 'YOU' : 'NEXUS'));
          b.appendChild(el('div', null, t.text));
          L.appendChild(b);
        });
        box.remove(); toast('Session restored');
      };
      row.appendChild(load);
      box.appendChild(row);
    });
    document.body.appendChild(box);
  }

  /* ---------- read aloud ---------- */
  function speak(text) {
    if (!cfg.speak || !text || !window.speechSynthesis) return;
    try {
      var u = new SpeechSynthesisUtterance(String(text).replace(/```[\s\S]*?```/g, 'code block').slice(0, 1200));
      u.rate = 1.02; speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) { }
  }
  function watchLog() {
    var L = logEl(); if (!L || L._presence) return;
    L._presence = true;
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes || [], function (n) {
          if (!n || n.nodeType !== 1) return;
          var txt = (n.innerText || '').trim();
          if (txt && !n.querySelector('img')) { record('assistant', txt); speak(txt); }
        });
      });
    }).observe(L, { childList: true });
  }

  /* ---------- dictation ---------- */
  function talk() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('This browser cannot listen'); return; }
    var r = new SR(); r.lang = navigator.language || 'en-US'; r.interimResults = false; r.maxAlternatives = 1;
    toast('Listening…');
    r.onresult = function (e) {
      var t = e.results[0][0].transcript;
      var i = inputEl(); if (i) i.value = ((i.value || '') + ' ' + t).trim();
      record('user', t);
      toast('Heard: ' + t.slice(0, 60));
    };
    r.onerror = function (e) { toast('Mic error: ' + (e.error || 'unknown')); };
    try { r.start(); } catch (e) { toast('Mic is busy'); }
  }

  /* ---------- live face panel (only when a replica is configured) ---------- */
  async function face() {
    if (window.NexusFace && typeof window.NexusFace.open === 'function') { var oldp = document.getElementById('presence-face'); if (oldp) oldp.remove(); window.NexusFace.open(); return; }
    var old = document.getElementById('presence-face'); if (old) { old.remove(); return; }
    var panel = el('div', 'position:fixed;right:16px;bottom:16px;width:360px;background:#0f0f18;border:1px solid #2b2b44;border-radius:14px;padding:12px;z-index:9999;color:#e8e8f2;font:13px/1.5 system-ui,sans-serif');
    panel.id = 'presence-face';
    panel.appendChild(el('div', 'color:#c4b5fd;font-weight:700;margin-bottom:8px', 'Nexus · face to face'));
    var body = el('div', 'color:#8a8a9e', 'Opening…'); panel.appendChild(body);
    document.body.appendChild(panel);
    try {
      var r = await fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      var j = await r.json().catch(function () { return {}; });
      body.textContent = '';
      if (!r.ok || !j.conversation_url) {
        body.appendChild(el('div', null, 'Live face is not configured on this deployment. Set a replica and it appears here, still inside Nexus.'));
        return;
      }
      var f = el('iframe', 'width:100%;height:280px;border:0;border-radius:10px');
      f.src = j.conversation_url; f.allow = 'camera; microphone; autoplay; display-capture';
      body.appendChild(f);
    } catch (e) { body.textContent = 'Could not open the face panel: ' + (e.message || e); }
  }

  /* ---------- route modes for the lead model ---------- */
  var MODES = {
    fast: '',
    deep: 'Think carefully before answering. Give the short answer first, then the reasoning.',
    math: 'Show every step of the working, then the final answer with units.',
    research: 'Give findings with sources to check, and name what is unverified.'
  };
  function applyMode(mode) {
    cfg.mode = mode; saveCfg();
    var prompt = MODES[mode] || '';
    var i = inputEl();
    if (i && prompt) { i.placeholder = 'Ask Nexus… (' + mode + ' mode)'; }
    else if (i) { i.placeholder = 'Ask Nexus…'; }
    window.__nexusModeHint = prompt;
    toast('Route: ' + mode);
  }

  /* ---------- bar ---------- */
  function bar() {
    if (window.NexusMenu) {
      if (window.__presenceRegistered) return;
      window.__presenceRegistered = true;
      var sp = window.NexusMenu.add('VOICE', 'Read aloud: ' + (cfg.speak ? 'on' : 'off'), function () {
        cfg.speak = !cfg.speak; saveCfg();
        sp.textContent = 'Read aloud: ' + (cfg.speak ? 'on' : 'off');
        sp.setAttribute('style', 'background:' + (cfg.speak ? 'rgba(34,211,238,.14)' : 'rgba(255,255,255,.05)') + ';border:1px solid ' + (cfg.speak ? '#22d3ee' : '#2e2e46') + ';color:' + (cfg.speak ? '#22d3ee' : '#cfcfe0') + ';font:600 12px/1 system-ui,sans-serif;padding:8px 11px;border-radius:8px;cursor:pointer');
        if (!cfg.speak && window.speechSynthesis) speechSynthesis.cancel();
      }, 'Speak answers out loud');
      window.NexusMenu.add('VOICE', 'Talk', function () { talk(); }, 'Dictate your question');
      window.NexusMenu.add('SESSION', 'Archive', function () { archivePanel(); }, 'Saved sessions');
      window.NexusMenu.add('SESSION', 'Face to face with Q', function () { face(); }, 'Live face panel');
      var mode = window.NexusMenu.add('ROUTE', 'Route: ' + (cfg.mode || 'fast'), function () {
        var order = ['fast', 'deep', 'math', 'research'];
        var next = order[(order.indexOf(cfg.mode || 'fast') + 1) % order.length];
        applyMode(next); mode.textContent = 'Route: ' + next;
      }, 'How the lead model should answer');
      if (cfg.mode) applyMode(cfg.mode);
      return;
    }
    if (document.getElementById('presence-bar') || !inputEl()) return;
    var host = inputEl().parentElement; if (!host) return;
    var b = el('div', 'display:flex;flex-wrap:wrap;margin:0 0 6px'); b.id = 'presence-bar';
    host.insertBefore(b, host.firstChild);
    if (cfg.mode) applyMode(cfg.mode);
  }

  function boot() { bar(); watchLog(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(boot, 1500);

  window.NexusPresence = { sessions: sessions, speak: speak, talk: talk, face: face, mode: applyMode, record: record };
})();
