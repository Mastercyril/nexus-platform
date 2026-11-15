/* Nexus · Deep assist
 * The foundation model leads. Supreme abilities (Puter browser AI) are used only
 * when the lead cannot answer, or when a task needs one: reading an image,
 * creating one, or working through heavy maths. Everything renders inside the
 * Nexus chat log; no button navigates anywhere.
 */
(function () {
  'use strict';

  var LADDER = ['claude-sonnet-4', 'gpt-5', 'gpt-4o-mini', 'deepseek-chat'];
  var st = { assist: false, busy: false, sdk: false };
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

  /* ---------- the abilities: Puter, signed-in account only ---------- */
  function loadSdk() {
    if (st.sdk || window.puter) { st.sdk = true; return Promise.resolve(); }
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'https://js.puter.com/v2/';
      s.onload = function () { st.sdk = true; res(); };
      s.onerror = function () { rej(new Error('Puter SDK blocked')); };
      document.head.appendChild(s);
    });
  }
  async function auth() {
    await loadSdk();
    try {
      if (await puter.auth.isSignedIn()) return true;
      await puter.auth.signIn();
      return await puter.auth.isSignedIn();
    } catch (e) { return false; }
  }
  function extract(r) {
    if (r == null) return '';
    if (typeof r === 'string') return r;
    if (r.message && r.message.content != null) {
      var c = r.message.content;
      return typeof c === 'string' ? c : (Array.isArray(c) ? c.map(function (p) { return p.text || ''; }).join('') : JSON.stringify(c));
    }
    if (r.text) return r.text;
    if (r.content) return typeof r.content === 'string' ? r.content : '';
    if (r.result) return extract(r.result);
    return JSON.stringify(r).slice(0, 4000);
  }
  async function supreme(messages) {
    if (!(await auth())) throw new Error('not signed in to Puter');
    var order = LADDER.concat([undefined]), last;
    for (var i = 0; i < order.length; i++) {
      try {
        var args = [messages];
        if (order[i]) args.push({ model: order[i] });
        var r = await puter.ai.chat.apply(puter.ai, args);
        var text = extract(r);
        if (text) return { text: text, model: order[i] || 'default' };
      } catch (e) { last = e; }
    }
    throw last || new Error('no Puter model answered');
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
      var out = null;
      try {
        out = await askLead(opts.wrap ? opts.wrap + '\n\n' + text : text);
        meta(box, 'QAI2 · ' + (field('model', 'foundation model')));
      } catch (e1) {
        meta(box, 'SUPREME · QAI2 could not answer (' + (e1.message || 'error') + ')');
        var r = await supreme([{ role: 'system', content: SYS }, { role: 'user', content: text }]);
        out = r.text;
        meta(box, 'SUPREME · ' + r.model);
      }
      fill(box, out);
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
      if (!(await auth())) throw new Error('sign in to Puter to create images');
      var r = await puter.ai.txt2img(prompt);
      var src = (r && (r.src || r.url)) || (typeof r === 'string' ? r : null);
      if (!src) throw new Error('no image returned');
      meta(box, 'SUPREME · image');
      image(box, src);
      var i = inputEl(); if (i) i.value = '';
    } catch (e) { fill(box, 'Image creation failed: ' + (e.message || e)); }
    st.busy = false;
  }

  async function readImage(file) {
    if (!file || st.busy) return;
    var note = inputEl() && inputEl().value ? inputEl().value.trim() : 'Describe this image in detail, then note anything that looks inconsistent or misleading.';
    st.busy = true;
    var box = bubble('supreme', 'reading image');
    try {
      if (!(await auth())) throw new Error('sign in to Puter to read images');
      var target = file;
      try { var up = await puter.fs.upload(file); if (up && up.url) target = up.url; } catch (e) { }
      var r;
      try { r = await puter.ai.chat(note, target); }
      catch (e) { r = await puter.ai.chat([{ role: 'user', content: note + '\n\n(Attached image: ' + file.name + ')' }]); }
      fill(box, extract(r) || '(no answer)');
      meta(box, 'SUPREME · image analysis');
    } catch (e) { fill(box, 'Image analysis failed: ' + (e.message || e)); }
    st.busy = false;
  }

  /* ---------- controls ---------- */
  var BTN = 'background:rgba(255,255,255,.05);border:1px solid #2e2e46;color:#cfcfe0;font:600 12px/1 inherit;padding:8px 12px;border-radius:9px;cursor:pointer;margin:0 6px 6px 0';

  function bar() {
    if (document.getElementById('supreme-bar') || !inputEl()) return;
    var host = inputEl().parentElement; if (!host) return;
    var b = el('div', 'display:flex;flex-wrap:wrap;align-items:center;margin:0 0 6px'); b.id = 'supreme-bar';

    var toggle = el('button', BTN + ';border-color:#7c3aed;color:#c4b5fd', 'Deep assist: off');
    toggle.type = 'button';
    toggle.onclick = function () {
      st.assist = !st.assist;
      toggle.textContent = 'Deep assist: ' + (st.assist ? 'on' : 'off');
      toggle.setAttribute('style', BTN + (st.assist ? ';border-color:#22d3ee;color:#22d3ee;background:rgba(34,211,238,.12)' : ';border-color:#7c3aed;color:#c4b5fd'));
      toast(st.assist ? 'Your foundation model answers first; Supreme steps in only if it cannot' : 'Nexus runs exactly as before');
    };

    function mk(label, fn, title) {
      var x = el('button', BTN, label); x.type = 'button'; x.title = title;
      x.onclick = fn; return x;
    }
    b.appendChild(toggle);
    b.appendChild(mk('Analyze image', function () { var f = document.getElementById('file'); if (f) f.click(); }, 'Read an image inside Nexus'));
    b.appendChild(mk('Create image', function () { draw(inputEl() ? inputEl().value.trim() : ''); }, 'Generate an image inside Nexus'));
    b.appendChild(mk('Math / logic', function () { answer(value(), { wrap: 'Solve this carefully. Show each step, then the final answer:', label: 'reasoning' }); }, 'Step-by-step reasoning, lead model first'));
    b.appendChild(mk('Handle task', function () { answer(value(), { wrap: 'Handle this task end to end. If code is needed, give complete runnable code.', label: 'task' }); }, 'Anything else'));
    host.insertBefore(b, host.firstChild);

    document.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'file' && e.target.files && e.target.files[0]) readImage(e.target.files[0]);
    }, true);
  }
  function value() { return inputEl() && inputEl().value ? inputEl().value.trim() : ''; }

  function intercept() {
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('#go') : null;
      if (!st.assist || !t) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!value()) { toast('Type a question first'); return; }
      answer(value(), { label: 'answering' });
    }, true);
    document.addEventListener('keydown', function (e) {
      if (!st.assist || e.key !== 'Enter' || e.shiftKey) return;
      if (!e.target || e.target.id !== 'q') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (value()) answer(value(), { label: 'answering' });
    }, true);
  }

  function boot() { bar(); intercept(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(boot, 1500);

  window.DeepAssist = { ask: answer, draw: draw, read: readImage, lead: askLead, supreme: supreme, get on() { return st.assist; } };
})();
