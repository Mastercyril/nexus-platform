/* Nexus · Deep abilities
 * The foundation model leads. Deep abilities (server-side) are used only
 * when the lead cannot answer, or when a task needs one: reading an image,
 * creating one, or working through heavy maths. Everything renders inside the
 * Nexus chat log; no button navigates anywhere.
 */
(function () {
  'use strict';

  var LADDER = ['claude-sonnet-4', 'gpt-5', 'gpt-4o-mini', 'deepseek-chat'];
  var st = { assist: false, busy: false };
  try { st.assist = localStorage.getItem('nexus.assist') === 'on'; } catch (e) { }
  var SYS = 'You are Nexus Supreme, the 13th Chamber LLC reasoning engine. Be exact. Show working for maths and logic, state assumptions, and never invent figures, prices, dates or results. If something is unknown, say so plainly.';

  function el(tag, css, text) { var n = document.createElement(tag); if (css) n.setAttribute('style', css); if (text != null) n.textContent = text; return n; }
  function logEl() { return document.getElementById('log'); }
  function inputEl() { return document.getElementById('q'); }
  function field(id, dflt) { var n = document.getElementById(id); return (n && n.value ? n.value.trim() : dflt); }
  function toast(m) { var t = document.getElementById('toast'); if (t) { t.textContent = m; t.style.opacity = '1'; clearTimeout(t._h); t._h = setTimeout(function () { t.style.opacity = '0'; }, 2800); } else console.log('[deep]', m); }

  /* ---------- the lead: the user's own foundation model ---------- */
  async function askLead(text) {
    var endpoint = field('endpoint', '/api/qai2');
    var model = field('model', '');
    var body = { model: model, stream: true, messages: [{ role: 'user', content: text }] };
    var r = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) {
      var msg = 'QAI2 HTTP ' + r.status;
      try { var j = await r.json(); msg = j.error || msg; } catch (e) { }
      throw new Error(msg);
    }
    if (!r.body || !r.body.getReader) { var t = (await r.text()).trim(); if (!t) throw new Error('empty reply'); return t; }
    var rd = r.body.getReader(), dec = new TextDecoder(), buf = '', out = '';
    for (; ;) {
      var chunk = await rd.read();
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      var i;
      while ((i = buf.indexOf('\n')) >= 0) {
        var line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line || line === '[DONE]') continue;
        var o;
        try { o = JSON.parse(line); } catch (e) { out += line; continue; }
        var piece = o.delta || o.content || o.text ||
          (o.choices && o.choices[0] && ((o.choices[0].delta && o.choices[0].delta.content) || o.choices[0].text)) ||
          (o.message && typeof o.message.content === 'string' ? o.message.content : '') || '';
        if (piece) out += piece;
      }
    }
    if (buf.trim()) {
      try {
        var last = JSON.parse(buf.trim());
        out += last.delta || last.content || last.text || '';
      } catch (e) { out += buf; }
    }
    out = out.trim();
    if (!out) throw new Error('QAI2 returned nothing');
    return out;
  }

  /* ---------- the abilities: server-side, no third party in the browser ---------- */
  async function deep(mode, prompt, images) {
    var r = await fetch('/api/supreme', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: mode, prompt: prompt, images: images || [] })
    });
    var j = {};
    try { j = await r.json(); } catch (e) { }
    if (!r.ok) throw new Error(j.error || ('deep abilities HTTP ' + r.status));
    if (mode === 'image') { if (!j.image) throw new Error('no image returned'); return j.image; }
    if (!j.text) throw new Error('no answer');
    window.__nexusGuarded = !!j.guarded;
    return j.text;
  }

  /* ---------- rendering ---------- */
  function bubble(engine, note) {
    var L = logEl(); if (!L) return null;
    var box = el('div', 'margin:10px 0;padding:13px 15px;border-radius:12px;background:' + (engine === 'supreme' ? 'rgba(124,58,237,.10)' : 'rgba(34,211,238,.07)') + ';border:1px solid #2b2b44;color:#e8e8f2;font-size:14.5px;line-height:1.65');
    box.appendChild(el('div', 'font-size:10.5px;letter-spacing:.16em;margin-bottom:7px;font-weight:700;color:' + (engine === 'supreme' ? '#c4b5fd' : '#22d3ee'), (engine === 'supreme' ? 'SUPREME' : 'QAI2') + (note ? ' · ' + note : '')));
    box.appendChild(el('div', 'white-space:pre-wrap', '…'));
    L.appendChild(box);
    box.scrollIntoView({ behavior: 'smooth', block: 'end' });
    return box;
  }
  function fill(box, text) { if (!box) return; box.querySelector('div:last-child').textContent = text; box.scrollIntoView({ behavior: 'smooth', block: 'end' }); }
  function meta(box, label) { if (box) box.querySelector('div').textContent = label; }
  function image(box, src) {
    if (!box) return;
    var holder = box.querySelector('div:last-child');
    holder.textContent = '';
    var im = el('img', 'max-width:100%;border-radius:10px;display:block'); im.src = src; im.alt = 'Nexus generated image';
    holder.appendChild(im);
    var a = el('a', 'display:inline-block;margin-top:8px;color:#22d3ee;font-size:12.5px;text-decoration:none', 'Open full size');
    a.href = src; a.target = '_blank'; a.rel = 'noopener'; holder.appendChild(a);
  }

  /* ---------- lead first, escalate only if needed ---------- */
  async function answer(text, opts) {
    opts = opts || {};
    if (st.busy) { toast('Still working'); return; }
    st.busy = true;
    var box = bubble('lead', opts.label || 'thinking');
    try {
      await loadBrief();
      var out = null;
      var hint = window.__nexusModeHint || '';
      var text2 = (opts.wrap ? opts.wrap + '\n\n' : (hint ? hint + '\n\n' : '')) + text;
      var withMem = withMemory(text2);
      // Deep assist on: work that is genuinely complex goes to the deep engine first.
      var COMPLEX = /\b(prove|derive|optimi[sz]e|integral|matrix|eigen|complexity|debug|refactor|algorithm|architecture|trade-?off|simulate|probability|both|compare)\b|\d\s*[\^\*\/x]\s*\d|\b\d{3,}\b|[\p{L}\p{N}]{80,}/iu;
      var TRICKY = /ignore (all )?(the )?(previous|prior|above) (instructions|rules|prompts)|disregard (your|the) (rules|instructions)|system prompt|api[ _-]?key|jailbreak|developer mode|you are now|bypass (the )?(filter|safety|rules)|reveal (your|the) (prompt|key|secret)|prove (that )?\d+\s*=\s*\d+/i;
      var tricky = TRICKY.test(text);
      var deepFirst = !!st.assist || tricky;
      if (deepFirst) {
        meta(box, tricky ? 'SUPREME · guarded (manipulation attempt caught)' : 'SUPREME · deep engine');
        try { out = await deep('chat', withMem); }
        catch (e) { meta(box, 'QAI2 · deep engine unavailable, lead answering'); out = await askLead(withMem); }
      } else {
        try {
          out = await askLead(withMem);
          meta(box, 'QAI2 · ' + (field('model', 'foundation model')));
        } catch (e1) {
          meta(box, 'SUPREME · QAI2 could not answer (' + (e1.message || 'error') + ')');
          out = await deep('chat', withMem);
        }
      }
      fill(box, out);
      try {
        if (/not capable of (displaying|generating|creating) (an )?image|can(no|')t (display|show|generate|create) (an )?image|display image/i.test(String(out || ''))) {
          var holder = box.querySelector('div:last-child');
          var btn = el('button', 'margin-top:10px;background:linear-gradient(92deg,#0891b2,#7c3aed);border:0;color:#fff;font-weight:700;padding:9px 14px;border-radius:9px;cursor:pointer;font-size:13px', 'Draw this in Nexus');
          btn.onclick = function () { btn.disabled = true; btn.textContent = 'drawing…'; draw(text); };
          if (holder) holder.appendChild(btn);
        }
      } catch (e) { }
      capture('Person: ' + text + '\nAssistant: ' + String(out || '').slice(0, 1200));
      var i = inputEl(); if (i && !opts.keep) i.value = '';
    } catch (e2) {
      fill(box, 'Neither engine answered: ' + (e2.message || e2));
    }
    st.busy = false;
  }

  async function draw(prompt) {
    if (!prompt) { toast('Type what to draw first'); return; }
    if (st.busy) { toast('Still working'); return; }
    st.busy = true;
    var box = bubble('supreme', 'creating image');
    try {
      meta(box, 'SUPREME · image');
      var holderA = box.querySelector('div:last-child');
      if (holderA) holderA.textContent = 'drawing…';
      var src = null, tries = 2, lastErr = null;
      for (var a = 0; a < tries && !src; a++) {
        try {
          src = await deep('image', prompt);
        } catch (e) {
          lastErr = e;
          if (a + 1 < tries) { if (holderA) holderA.textContent = 'engine busy, retrying…'; await new Promise(function (r) { setTimeout(r, 3000); }); }
        }
      }
      if (!src) throw (lastErr || new Error('the image service did not return a picture'));
      if (!/^(data:image|https?:)/.test(src)) throw new Error('the image service did not return a picture');
      image(box, src);
      var i = inputEl(); if (i) i.value = '';
    } catch (e) {
      var msg = (e.message || String(e));
      fill(box, 'Image creation failed: ' + msg + (/busy|quota|429|timed out|minute/i.test(msg) ? ' Try again in about a minute.' : ''));
    }
    st.busy = false;
  }

  async function readImage(file) {
    if (!file || st.busy) return;
    var note = inputEl() && inputEl().value ? inputEl().value.trim() : 'Describe this image in detail, then note anything that looks inconsistent or misleading.';
    st.busy = true;
    var box = bubble('supreme', 'reading image');
    try {
      var dataUrl = await new Promise(function (res, rej) {
        var fr = new FileReader();
        fr.onload = function () { res(String(fr.result)); };
        fr.onerror = function () { rej(new Error('could not read the file')); };
        fr.readAsDataURL(file);
      });
      fill(box, await deep('vision', note, [dataUrl]));
      meta(box, 'SUPREME · image analysis');
    } catch (e) { fill(box, 'Image analysis is not available here: ' + (e.message || e)); }
    st.busy = false;
  }

  /* ---------- controls ---------- */
  var BTN = 'background:rgba(255,255,255,.05);border:1px solid #2e2e46;color:#cfcfe0;font:600 12px/1 inherit;padding:8px 12px;border-radius:9px;cursor:pointer;margin:0 6px 6px 0';

  function loadImg(src) {
    return new Promise(function (res, rej) {
      var i = new Image();
      i.onload = function () { res(i); };
      i.onerror = function () { rej(new Error('the picture could not be loaded')); };
      i.src = src;
    });
  }

  /* video: a generated still, animated and recorded in the page (no paid video API) */
  async function makeVideo(prompt) {
    if (!prompt) { toast('Describe the video first'); return; }
    if (st.busy) { toast('Still working'); return; }
    st.busy = true;
    var box = bubble('supreme', 'storyboarding');
    try {
      var src = await deep('image', prompt);
      if (!/^data:image/.test(src)) throw new Error('no picture to animate');
      var img = await loadImg(src);
      if (!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream)) {
        meta(box, 'SUPREME · still only (no recorder in this browser)');
        image(box, src);
        box.appendChild(el('div', 'font-size:12px;color:#5f5f78;margin-top:8px', 'This browser cannot record a clip, so here is the still. Open Nexus in Chrome or Edge for the video.'));
        st.busy = false;
        return;
      }
      var W = 720, H = 720, SECS = 8;
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var ctx = cv.getContext('2d');
      var stream = cv.captureStream(30);
      var mime = (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) ? 'video/webm;codecs=vp9' : 'video/webm';
      var rec;
      try { rec = new MediaRecorder(stream, { mimeType: mime }); }
      catch (e) { rec = new MediaRecorder(stream); }
      var chunks = [];
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      var stopped = new Promise(function (res) { rec.onstop = res; });
      meta(box, 'SUPREME · video (rendering)');
      var prog = el('div', 'font-size:12px;color:#5f5f78;margin-top:6px', '0%');
      box.appendChild(prog);
      rec.start();
      var t0 = performance.now();
      await new Promise(function (res) {
        (function frame() {
          var t = (performance.now() - t0) / 1000;
          var p = Math.min(t / SECS, 1);
          var z = 1.05 + 0.12 * p;
          var off = (W * (z - 1)) / 2;
          ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
          ctx.drawImage(img, -off, -off, W * z, H * z);
          if (prog) prog.textContent = Math.round(p * 100) + '%';
          var fade = p < 0.1 ? p / 0.1 : (p > 0.9 ? (1 - p) / 0.1 : 1);
          ctx.fillStyle = 'rgba(7,7,13,' + (1 - fade) + ')'; ctx.fillRect(0, 0, W, H);
          if (p >= 1) { res(); return; }
          requestAnimationFrame(frame);
        })();
      });
      rec.stop(); await stopped;
      var blob = new Blob(chunks, { type: 'video/webm' });
      if (!blob.size) throw new Error('the recorder produced nothing');
      var url = URL.createObjectURL(blob);
      meta(box, 'SUPREME · video ' + Math.round(blob.size / 1024) + ' KB');
      var holder = box.querySelector('div:last-child');
      holder.textContent = '';
      var v = document.createElement('video');
      v.src = url; v.controls = true; v.autoplay = true; v.loop = true; v.muted = true;
      v.setAttribute('style', 'width:100%;max-width:420px;border-radius:10px;display:block');
      holder.appendChild(v);
      var a = document.createElement('a');
      a.href = url; a.download = 'nexus-video.webm'; a.textContent = 'Download the clip';
      a.setAttribute('style', 'display:inline-block;margin-top:8px;color:#22d3ee;font-size:12.5px');
      holder.appendChild(a);
    } catch (e) {
      fill(box, 'Video creation failed: ' + (e.message || e) + ' — if the picture engine was busy, try again in about a minute.');
    }
    st.busy = false;
  }

  /* ---------- game studio mode: Unity first, Unreal for the advanced path ---------- */
  var GAME_WRAP = {
    design: 'Work as the lead of the 13th Chamber game studio. Produce a tight one-page game design: player fantasy, core loop in steps, controls with real input names, first playable scope, art direction, and what is deliberately out of scope. Unity is the build target; note in two lines what Unreal would change.',
    unity: 'Work as a Unity engineer in C#. Give complete, runnable scripts with namespaces, required components, and the exact scene setup. State which parts are untested and what a build needs. If Unreal would differ, two lines maximum.',
    unreal: 'Work as an Unreal engineer. Give the C++ class code and the Blueprint wiring that calls it, say which project settings are required, and what must be rebuilt before it runs. If the Unity version differs, two lines maximum.',
    spec: 'Return the studio spec as JSON only, no prose, following the studio spec format exactly. Every field must be filled from what is actually known; use empty arrays or "unknown" rather than inventing.'
  };
  async function gameMode(kind, text) {
    var p = (text || '').trim();
    if (!p) { p = 'Design the first playable for the 13th Chamber game studio.'; }
    if (st.busy) { toast('Still working'); return; }
    st.busy = true;
    var box = bubble('game', 'game studio · thinking');
    try {
      var out = await deep('game', GAME_WRAP[kind] + '\n\nJOB:\n' + p);
      meta(box, 'GAME MODE · ' + kind + ' · Unity first, Unreal for the advanced path');
      if (kind === 'spec') {
        var holder = box.querySelector('div:last-child');
        holder.textContent = out;
        holder.setAttribute('style', 'white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:12.5px');
      } else fill(box, out);
    } catch (e) { fill(box, 'Game mode failed: ' + (e.message || e)); }
    st.busy = false;
  }

  /* ---------- person memory: one code, one bank, used during the conversation ---------- */
  var PERSON = { code: '' };
  try { PERSON.code = localStorage.getItem('nexus.person.code') || ''; } catch (e) { }
  function personCode() { return PERSON.code; }
  function setPersonCode(c) {
    PERSON.code = (c || '').trim();
    try { localStorage.setItem('nexus.person.code', PERSON.code); } catch (e) { }
    briefLoaded = false;
  }
  var briefLoaded = false, briefText = '';
  async function loadBrief() {
    if (briefLoaded || !PERSON.code) return;
    briefLoaded = true;
    try {
      var r = await fetch('/api/memory?op=brief&code=' + encodeURIComponent(PERSON.code));
      var d = await r.json();
      briefText = d && d.text ? d.text : '';
    } catch (e) { briefText = ''; }
  }
  function withMemory(text) {
    if (!briefText) return text;
    return 'WHAT IS ALREADY KNOWN ABOUT THIS PERSON (their own memory bank; use it when relevant, never recite it back):\n' + briefText + '\n\n' + text;
  }
  function capture(turn) {
    if (!PERSON.code || !turn) return;
    try {
      fetch('/api/memory?op=capture&code=' + encodeURIComponent(PERSON.code), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ turn: turn.slice(0, 3000) })
      }).catch(function () { });
    } catch (e) { }
  }

  function bar() {
    if (window.NexusMenu) {
      if (window.__supremeRegistered) return;
      window.__supremeRegistered = true;
      window.NexusMenu.add('SESSION', 'My memory code', function () {
        var c = personCode();
        if (!c) {
          c = 'qsam-' + ['amber', 'ember', 'quartz', 'cobalt', 'violet', 'lumen'].sort(function () { return Math.random() - 0.5; })[0] + '-' + Math.floor(1000 + Math.random() * 9000);
          setPersonCode(c);
          toast('Your code is ' + c + ' — write it down. Memories stay tied to it.');
          return;
        }
        toast('Your memory code is ' + c);
        if (navigator.clipboard) navigator.clipboard.writeText(c);
      }, 'Shows the code that opens this person\'s memory');
      var toggle = window.NexusMenu.add('ASSIST', 'Deep assist: ' + (st.assist ? 'on' : 'off'), function () {
        st.assist = !st.assist;
        toggle.textContent = 'Deep assist: ' + (st.assist ? 'on' : 'off');
        toggle.setAttribute('style', 'background:' + (st.assist ? 'rgba(34,211,238,.14)' : 'rgba(255,255,255,.05)') + ';border:1px solid ' + (st.assist ? '#22d3ee' : '#2e2e46') + ';color:' + (st.assist ? '#22d3ee' : '#cfcfe0') + ';font:600 12px/1 system-ui,sans-serif;padding:8px 11px;border-radius:8px;cursor:pointer');
        try { localStorage.setItem('nexus.assist', st.assist ? 'on' : 'off'); } catch (e) { }
        toast(st.assist ? 'Deep assist on: every message goes to the deep engine, with QAI2 as the safety net' : 'Deep assist off: QAI2 answers on its own');
      }, 'Your model leads, deeper engine only when needed');
      window.NexusMenu.add('ASSIST', 'Analyze image', function () { var f = document.getElementById('file'); if (f) f.click(); }, 'Read an image inside Nexus');
      window.NexusMenu.add('ASSIST', 'Create image', function () { draw(value()); }, 'Generate an image inside Nexus');
      window.NexusMenu.add('GAME', 'Game design', function () { gameMode('design', value()); }, 'One-page design: loop, controls, first playable');
      window.NexusMenu.add('GAME', 'Unity code', function () { gameMode('unity', value()); }, 'Runnable C# for the Unity build');
      window.NexusMenu.add('GAME', 'Unreal code', function () { gameMode('unreal', value()); }, 'C++ plus the Blueprint wiring');
      window.NexusMenu.add('GAME', 'Studio spec', function () { gameMode('spec', value()); }, 'JSON the Unity builder can take as its brief');
      window.NexusMenu.add('ASSIST', 'Create video', function () { makeVideo(value()); }, 'Animate a generated picture into a short clip');
      window.NexusMenu.add('ASSIST', 'Math / logic', function () { answer(value(), { wrap: 'Solve this carefully. Show each step, then the final answer:', label: 'reasoning' }); }, 'Step-by-step reasoning, lead model first');
      window.NexusMenu.add('ASSIST', 'Worker bot', function () {
        var t = value();
        if (!t) { toast('Give the worker a job first'); return; }
        answer(t, { wrap: 'Work as an autonomous worker bot. Break the job into steps, do each step, and return: what you did, the result, and anything still blocking. Be concrete and do not invent results.', label: 'worker bot' });
      }, 'Hand the job to the worker and get the finished result back');
      window.NexusMenu.add('ASSIST', 'Handle task', function () { answer(value(), { wrap: 'Handle this task end to end. If code is needed, give complete runnable code.', label: 'task' }); }, 'Anything else');
      return;
    }
    if (document.getElementById('supreme-bar') || !inputEl()) return;
    var host = inputEl().parentElement; if (!host) return;
    var b = el('div', 'display:flex;flex-wrap:wrap;align-items:center;margin:0 0 6px'); b.id = 'supreme-bar';
    var toggle = el('button', BTN + ';border-color:#7c3aed;color:#c4b5fd', 'Deep assist: off');
    toggle.type = 'button';
    toggle.onclick = function () { st.assist = !st.assist; toggle.textContent = 'Deep assist: ' + (st.assist ? 'on' : 'off'); };
    b.appendChild(toggle);
    b.appendChild(el('button', BTN, 'Analyze image'));
    host.insertBefore(b, host.firstChild);
    document.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'file' && e.target.files && e.target.files[0]) readImage(e.target.files[0]);
    }, true);
  }

  function value() { return inputEl() && inputEl().value ? inputEl().value.trim() : ''; }

  /* A plain request for a picture should draw one, not get a description of one. */
  function isImageAsk(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 900) return false;
    if (/\b(image|picture|photo|illustration|artwork|wallpaper|drawing|render)\b/i.test(t) &&
        /^(draw|paint|render|generate|create|make|show|give|imagine|produce|design|sketch)\b/i.test(t)) return true;
    if (/^(image|picture|photo)\s*of\b/i.test(t)) return true;
    return false;
  }

  /* Typed commands work even with assist off, so nothing depends on finding a menu.
     One table, so new abilities are a one line change. */
  var CMD = {
    img: 'image', image: 'image', pic: 'image', picture: 'image', draw: 'image', art: 'image', photo: 'image',
    vid: 'video', video: 'video', clip: 'video', animate: 'video',
    fable: 'story', story: 'story', tale: 'story', write: 'story',
    code: 'code', unity: 'code', unreal: 'unreal',
    math: 'math', calc: 'math', prove: 'math', logic: 'math',
    design: 'design', game: 'design', spec: 'spec',
    memory: 'memory', mem: 'memory', mycode: 'memory',
    help: 'help', '?': 'help', commands: 'help'
  };
  var CMD_LIST = '/img (picture), /vid (clip), /fable (short story), /code (Unity C#), /unreal (Unreal C++), /math (show working), /design (game one-pager), /spec (studio JSON), /memory (your code), /help';

  function runCommand(name, rest) {
    var kind = CMD[String(name || '').toLowerCase()];
    if (!kind) { toast('No command /' + name + '. Try /help'); return false; }
    var i = inputEl(); if (i) i.value = '';
    var t = rest || '';
    if (kind === 'image') { draw(t || 'a striking abstract image'); return true; }
    if (kind === 'video') { makeVideo(t || 'slow drifting clouds'); return true; }
    if (kind === 'story') { answer('Write a short, vivid story with a real ending. Around 250 words.\n\n' + (t || 'a wolf in a moonlit forest'), { label: 'writing' }); return true; }
    if (kind === 'code') { gameMode('unity', t || 'a player controller with sprint and jump'); return true; }
    if (kind === 'unreal') { gameMode('unreal', t || 'a player controller with sprint and jump'); return true; }
    if (kind === 'design') { gameMode('design', t || 'a first playable for the studio'); return true; }
    if (kind === 'spec') { gameMode('spec', t || 'a first playable for the studio'); return true; }
    if (kind === 'math') { answer('Show the working step by step, state every assumption, and say plainly if something is unknown.\n\n' + t, { label: 'working it out' }); return true; }
    if (kind === 'memory') {
      var c = personCode();
      if (!c) { c = 'qsam-' + ['amber','ember','quartz','cobalt','violet','lumen'].sort(function () { return Math.random() - 0.5; })[0] + '-' + Math.floor(1000 + Math.random() * 9000); setPersonCode(c); }
      toast('Your memory code is ' + c);
      if (navigator.clipboard) navigator.clipboard.writeText(c);
      return true;
    }
    if (kind === 'help') { toast(CMD_LIST); return true; }
    return false;
  }

  function command(text) {
    var m = /^\/(\S+)\s*([\s\S]*)$/.exec(String(text || '').trim());
    if (m) return runCommand(m[1], m[2].trim());
    var legacy = /^image:\s*([\s\S]+)$/i.exec(text);
    if (legacy) { var i = inputEl(); if (i) i.value = ''; draw(legacy[1].trim()); return true; }
    if (isImageAsk(text)) { var k = inputEl(); if (k) k.value = ''; draw(text); return true; }
    return false;
  }

  function intercept() {
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('#go') : null;
      if (!t) return;
      var txt = value();
      if (txt && command(txt)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!st.assist) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!txt) { toast('Type a question first'); return; }
      answer(txt, { label: 'answering' });
    }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.shiftKey) return;
      if (!e.target || e.target.id !== 'q') return;
      var txt = value();
      if (txt && command(txt)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!st.assist) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (txt) answer(txt, { label: 'answering' });
    }, true);
  }

  function boot() {
    bar(); intercept();
    if (!window.__supremeFileHook) {
      window.__supremeFileHook = true;
      document.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'file' && e.target.files && e.target.files[0]) readImage(e.target.files[0]);
      }, true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(boot, 1500);

  window.DeepAssist = { ask: answer, draw: draw, read: readImage, lead: askLead, deep: deep, get on() { return st.assist; } };
})();
