// Nexus Agent page tools: draw & annotate overlay, AI write into any field, sticky notes, read page, AI draw, save PNG.
(function () {
  'use strict';
  if (window.__nexusAgentPage) return;
  window.__nexusAgentPage = true;

  var Z = 2147483646;
  var state = { tool: 'pointer', color: '#ff3b5c', size: 4, shapes: [], drawing: null, on: false };
  var lastEditable = null, lastContext = null;
  var host = null, root = null, canvas = null, ctx = null, notesLayer = null;

  // ---------- helpers ----------
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (host && (el === host || host.contains(el))) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.disabled;
    if (el.tagName === 'INPUT') {
      var ty = (el.type || 'text').toLowerCase();
      return ['text', 'search', 'email', 'url', 'tel', 'number', ''].indexOf(ty) >= 0 && !el.readOnly && !el.disabled;
    }
    return false;
  }
  function deepActive() { var a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; }
  (function () { var a = deepActive(); if (isEditable(a)) lastEditable = a; })();
  function currentField() { if (lastEditable && lastEditable.isConnected) return lastEditable; var a = deepActive(); return isEditable(a) ? (lastEditable = a) : null; }
  document.addEventListener('focusin', function (e) { var t = e.composedPath ? e.composedPath()[0] : e.target; if (isEditable(t)) lastEditable = t; }, true);
  document.addEventListener('contextmenu', function (e) { lastContext = e.composedPath ? e.composedPath()[0] : e.target; }, true);

  function ask(prompt, task) {
    return new Promise(function (res) {
      try { chrome.runtime.sendMessage({ type: 'ask', prompt: prompt, task: task }, function (r) { res(r || { ok: false, error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'No answer' }); }); }
      catch (e) { res({ ok: false, error: String(e.message || e) }); }
    });
  }
  function pageInfo() {
    var sel = String(window.getSelection ? window.getSelection() : '').trim();
    var main = document.querySelector('main, article, [role=main]') || document.body;
    var text = (main && main.innerText ? main.innerText : '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { title: document.title, url: location.href, selection: sel.slice(0, 8000), text: text.slice(0, 12000) };
  }

  function insertText(el, text, mode) {
    el = el || currentField();
    if (!el || !el.isConnected) return false;
    try { el.focus(); } catch (e) {}
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      var proto = el.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      var cur = el.value || '';
      var next;
      if (mode === 'replace') next = text;
      else if (typeof el.selectionStart === 'number' && el.selectionStart !== null) next = cur.slice(0, el.selectionStart) + text + cur.slice(el.selectionEnd);
      else next = cur + text;
      setter.call(el, next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.isContentEditable) {
      if (mode === 'replace') { try { document.execCommand('selectAll', false, null); } catch (e) {} }
      var ok = false;
      try { ok = document.execCommand('insertText', false, text); } catch (e) {}
      if (!ok) { el.textContent = mode === 'replace' ? text : (el.textContent || '') + text; el.dispatchEvent(new InputEvent('input', { bubbles: true })); }
      return true;
    }
    return false;
  }

  function replaceSelection(text) {
    var a = deepActive();
    if (isEditable(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.selectionStart !== a.selectionEnd) return insertText(a, text);
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (node && node.closest && node.closest('[contenteditable=""],[contenteditable="true"]')) { try { return document.execCommand('insertText', false, text); } catch (e) {} }
    return false;
  }

  // ---------- sticky notes ----------
  function ensureNotes() {
    if (notesLayer && notesLayer.isConnected) return notesLayer;
    notesLayer = document.createElement('div');
    notesLayer.setAttribute('data-nexus-agent', 'notes');
    notesLayer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:' + (Z - 1) + ';';
    document.documentElement.appendChild(notesLayer);
    return notesLayer;
  }
  function addNote(text, x, y, title) {
    var layer = ensureNotes();
    var n = document.createElement('div');
    var left = x != null ? x : window.scrollX + Math.max(16, window.innerWidth / 2 - 150);
    var top = y != null ? y : window.scrollY + 90 + (layer.children.length % 6) * 24;
    n.style.cssText = 'position:absolute;left:' + left + 'px;top:' + top + 'px;width:min(300px,80vw);background:#12141c;color:#eef0f6;border:1px solid #6d5cff;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.45);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';
    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;cursor:move;border-bottom:1px solid #262a38;font-weight:600;font-size:12px;color:#a99cff;touch-action:none;user-select:none;';
    var label = document.createElement('span'); label.textContent = title || 'Nexus note'; label.style.flex = '1';
    function mk(txt, tip, fn) { var b = document.createElement('button'); b.textContent = txt; b.title = tip; b.style.cssText = 'all:unset;cursor:pointer;padding:2px 6px;border-radius:6px;color:#cfd3e0;font-size:12px;'; b.onclick = fn; return b; }
    var body = document.createElement('div');
    body.contentEditable = 'true';
    body.style.cssText = 'padding:8px 10px;max-height:320px;overflow:auto;white-space:pre-wrap;outline:none;';
    body.textContent = text || '';
    bar.appendChild(label);
    bar.appendChild(mk('Copy', 'Copy text', function () { navigator.clipboard && navigator.clipboard.writeText(body.innerText); }));
    bar.appendChild(mk('Insert', 'Insert into the last field you clicked', function () { if (!insertText(lastEditable, body.innerText)) flash('Click a text box on the page first.'); }));
    bar.appendChild(mk('\u00d7', 'Close', function () { n.remove(); }));
    n.appendChild(bar); n.appendChild(body);
    var drag = null;
    bar.addEventListener('pointerdown', function (e) { if (e.target.tagName === 'BUTTON') return; drag = { x: e.pageX - n.offsetLeft, y: e.pageY - n.offsetTop }; bar.setPointerCapture(e.pointerId); });
    bar.addEventListener('pointermove', function (e) { if (!drag) return; n.style.left = (e.pageX - drag.x) + 'px'; n.style.top = (e.pageY - drag.y) + 'px'; });
    bar.addEventListener('pointerup', function () { drag = null; });
    layer.appendChild(n);
    return body;
  }

  function flash(msg) {
    var f = document.createElement('div');
    f.textContent = msg;
    f.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:#12141c;color:#eef0f6;border:1px solid #6d5cff;padding:8px 14px;border-radius:999px;font:13px system-ui,sans-serif;z-index:' + Z + ';box-shadow:0 6px 20px rgba(0,0,0,.4);max-width:86vw;';
    document.documentElement.appendChild(f);
    setTimeout(function () { f.remove(); }, 3200);
  }

  // ---------- drawing overlay ----------
  function docSize() {
    var d = document.documentElement, b = document.body || d;
    var w = Math.max(d.scrollWidth, b.scrollWidth, d.clientWidth);
    var h = Math.max(d.scrollHeight, b.scrollHeight, d.clientHeight);
    return { w: Math.min(w, 8000), h: Math.min(h, 30000) };
  }
  function ensureCanvas() {
    if (canvas && canvas.isConnected) return;
    canvas = document.createElement('canvas');
    canvas.setAttribute('data-nexus-agent', 'canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;z-index:' + (Z - 2) + ';pointer-events:none;touch-action:none;';
    document.documentElement.appendChild(canvas);
    ctx = canvas.getContext('2d');
    sizeCanvas();
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', function () { sizeCanvas(); });
  }
  function sizeCanvas() {
    var s = docSize();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (s.w * s.h * dpr * dpr > 120e6) dpr = 1;
    canvas.width = Math.round(s.w * dpr); canvas.height = Math.round(s.h * dpr);
    canvas.style.width = s.w + 'px'; canvas.style.height = s.h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  }
  function setPointerMode() { if (canvas) canvas.style.pointerEvents = (state.on && state.tool !== 'pointer') ? 'auto' : 'none'; }

  function drawArrowHead(x1, y1, x2, y2, size) {
    var ang = Math.atan2(y2 - y1, x2 - x1), L = 10 + size * 2.5;
    ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - L * Math.cos(ang - 0.45), y2 - L * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - L * Math.cos(ang + 0.45), y2 - L * Math.sin(ang + 0.45));
    ctx.closePath(); ctx.fill();
  }
  function wrapText(s, x, y, size, maxW) {
    var words = String(s.text || '').split(/\s+/), line = '', yy = y, lh = size * 1.25;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (maxW && ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = words[i]; yy += lh; }
      else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
  }
  function paint(s) {
    ctx.save();
    ctx.strokeStyle = s.color || '#ff3b5c'; ctx.fillStyle = s.color || '#ff3b5c';
    ctx.lineWidth = s.size || 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (s.t === 'pen' || s.t === 'hl') {
      if (s.t === 'hl') { ctx.globalAlpha = 0.35; ctx.lineWidth = (s.size || 4) * 4; }
      var p = s.pts || []; if (!p.length) { ctx.restore(); return; }
      ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
      for (var i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
      if (p.length === 1) ctx.lineTo(p[0][0] + 0.1, p[0][1]);
      ctx.stroke();
    } else if (s.t === 'rect') {
      if (s.fill) { ctx.globalAlpha = 0.15; ctx.fillRect(s.x, s.y, s.w, s.h); ctx.globalAlpha = 1; }
      ctx.strokeRect(s.x, s.y, s.w, s.h);
      if (s.label) { ctx.font = '600 ' + (s.labelSize || 16) + 'px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.label, s.x + s.w / 2, s.y + s.h / 2); }
    } else if (s.t === 'circle') {
      ctx.beginPath(); ctx.arc(s.x, s.y, Math.abs(s.r || 10), 0, Math.PI * 2); ctx.stroke();
      if (s.label) { ctx.font = '600 16px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.label, s.x, s.y); }
    } else if (s.t === 'arrow' || s.t === 'line') {
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
      if (s.t === 'arrow') drawArrowHead(s.x1, s.y1, s.x2, s.y2, s.size || 4);
    } else if (s.t === 'text') {
      var size = s.fontSize || s.size_px || Math.max(14, (s.size || 4) * 4);
      ctx.font = '600 ' + size + 'px system-ui,-apple-system,Segoe UI,sans-serif'; ctx.textBaseline = 'top';
      wrapText(s, s.x, s.y, size, s.maxW || 420);
    }
    ctx.restore();
  }
  function redraw() {
    if (!ctx) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    state.shapes.forEach(paint);
    if (state.drawing) paint(state.drawing);
  }
  function pos(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function onDown(e) {
    if (state.tool === 'pointer') return;
    e.preventDefault();
    var p = pos(e);
    if (state.tool === 'text') {
      var t = window.prompt('Text to place on the page:');
      if (t) { state.shapes.push({ t: 'text', x: p[0], y: p[1], text: t, color: state.color, size: state.size }); redraw(); }
      return;
    }
    if (state.tool === 'note') { addNote('', p[0], p[1]); return; }
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    var c = state.color, z = state.size;
    if (state.tool === 'pen' || state.tool === 'hl') state.drawing = { t: state.tool, pts: [p], color: c, size: z };
    else if (state.tool === 'rect') state.drawing = { t: 'rect', x: p[0], y: p[1], w: 0, h: 0, color: c, size: z, o: p };
    else if (state.tool === 'circle') state.drawing = { t: 'circle', x: p[0], y: p[1], r: 0, color: c, size: z };
    else if (state.tool === 'arrow') state.drawing = { t: 'arrow', x1: p[0], y1: p[1], x2: p[0], y2: p[1], color: c, size: z };
    redraw();
  }
  function onMove(e) {
    var d = state.drawing; if (!d) return;
    e.preventDefault();
    var p = pos(e);
    if (d.t === 'pen' || d.t === 'hl') d.pts.push(p);
    else if (d.t === 'rect') { d.x = Math.min(d.o[0], p[0]); d.y = Math.min(d.o[1], p[1]); d.w = Math.abs(p[0] - d.o[0]); d.h = Math.abs(p[1] - d.o[1]); }
    else if (d.t === 'circle') d.r = Math.hypot(p[0] - d.x, p[1] - d.y);
    else if (d.t === 'arrow') { d.x2 = p[0]; d.y2 = p[1]; }
    redraw();
  }
  function onUp() {
    var d = state.drawing; if (!d) return;
    delete d.o; state.shapes.push(d); state.drawing = null; redraw();
  }

  // AI Draw: the model returns shapes in viewport coordinates; we offset them by the scroll position.
  var DRAW_RULES = 'You control a transparent drawing layer over a web page. Reply with ONLY a JSON array, no prose. ' +
    'Coordinates are pixels in the visible area (width W, height H, origin top-left). Shapes: ' +
    '{"t":"rect","x":10,"y":10,"w":120,"h":60,"label":"Text","color":"#ff3b5c"}, ' +
    '{"t":"circle","x":200,"y":200,"r":40,"label":"Text","color":"#ffd166"}, ' +
    '{"t":"arrow","x1":10,"y1":10,"x2":100,"y2":100,"color":"#38e1ff"}, {"t":"line","x1":0,"y1":0,"x2":50,"y2":50}, ' +
    '{"t":"text","x":20,"y":20,"text":"Callout","color":"#ffffff"}. Use 3 to 30 shapes and keep them inside W x H.';
  function fallbackShapes(prompt, reply, W, H) {
    var m = String(prompt).match(/(?:labell?ed|called|named|steps?|boxes?)[:\s]+(.+)$/i);
    var labels = m ? m[1].replace(/^(labell?ed|called|named)\s+/i, '').split(/,|\band\b|->|\u2192/).map(function (s) { return s.replace(/[."']/g, '').trim(); }).filter(Boolean).slice(0, 6) : [];
    var out = [], c = state.color;
    if (labels.length >= 2) {
      var bw = Math.min(180, (W - 60) / labels.length - 40), bh = 70, y = H / 2 - 35, gap = (W - labels.length * bw) / (labels.length + 1);
      labels.forEach(function (l, i) {
        var x = gap + i * (bw + gap);
        out.push({ t: 'rect', x: x, y: y, w: bw, h: bh, label: l, color: c, size: 3, fill: true });
        if (i) out.push({ t: 'arrow', x1: x - gap + 6, y1: y + bh / 2, x2: x - 6, y2: y + bh / 2, color: c, size: 3 });
      });
      return out;
    }
    var note = String(reply || prompt).replace(/\s+/g, ' ').slice(0, 280);
    out.push({ t: 'rect', x: W * 0.1, y: H * 0.2, w: W * 0.8, h: 140, color: c, size: 3, fill: true });
    out.push({ t: 'text', x: W * 0.1 + 14, y: H * 0.2 + 14, text: note, color: '#ffffff', fontSize: 18, maxW: W * 0.8 - 28 });
    return out;
  }
  async function aiDraw(prompt) {
    if (!prompt) return { ok: false, error: 'Nothing to draw' };
    showToolbar(true); ensureCanvas();
    var W = window.innerWidth, H = window.innerHeight;
    flash('Nexus Agent is drawing...');
    var info = pageInfo();
    var r = await ask('W=' + W + ' H=' + H + '. Page: ' + info.title + '.\nDraw: ' + prompt, DRAW_RULES);
    var shapes = r.ok ? self_extract(r.text) : [];
    if (!shapes.length) shapes = fallbackShapes(prompt, r.ok ? r.text : '', W, H);
    var sx = window.scrollX, sy = window.scrollY, n = 0;
    shapes.slice(0, 60).forEach(function (s) {
      if (!s || !s.t) return;
      var o = Object.assign({ color: state.color, size: 3 }, s);
      ['x', 'x1', 'x2'].forEach(function (k) { if (typeof o[k] === 'number') o[k] += sx; });
      ['y', 'y1', 'y2'].forEach(function (k) { if (typeof o[k] === 'number') o[k] += sy; });
      if (o.t === 'text' && o.size && o.size > 8) { o.fontSize = o.size; o.size = 3; }
      state.shapes.push(o); n++;
    });
    redraw();
    return { ok: true, drawn: n };
  }
  function self_extract(text) {
    var t = String(text || '').replace(/\x60\x60\x60(?:json)?/gi, '');
    for (var i = t.indexOf('['); i >= 0; i = t.indexOf('[', i + 1)) {
      var depth = 0, inStr = false, esc = false;
      for (var k = i; k < t.length; k++) {
        var c = t[k];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true; else if (c === '[') depth++;
        else if (c === ']') { if (--depth === 0) { try { var a = JSON.parse(t.slice(i, k + 1)); if (Array.isArray(a) && a.length && typeof a[0] === 'object') return a; } catch (_) {} break; } }
      }
    }
    return [];
  }

  async function savePng() {
    if (host) host.style.display = 'none';
    await new Promise(function (r) { setTimeout(r, 120); });
    var res = await new Promise(function (r) { chrome.runtime.sendMessage({ type: 'capture' }, function (x) { r(x || { ok: false }); }); });
    if (host) host.style.display = '';
    if (!res.ok) { flash('Could not capture: ' + (res.error || 'unknown')); return res; }
    var a = document.createElement('a');
    a.href = res.url; a.download = 'nexus-agent-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    document.documentElement.appendChild(a); a.click(); a.remove();
    flash('Saved PNG snapshot');
    return { ok: true };
  }

  // ---------- AI write / read ----------
  async function aiWrite(target, instruction) {
    target = target || currentField();
    if (!instruction) instruction = window.prompt('What should Nexus Agent write here?');
    if (!instruction) return { ok: false, error: 'cancelled' };
    var info = pageInfo();
    var cur = target ? (target.value != null ? target.value : target.innerText || '') : '';
    var hint = target ? (target.getAttribute('aria-label') || target.getAttribute('placeholder') || target.name || '') : '';
    flash('Nexus Agent is writing...');
    var r = await ask('Instruction: ' + instruction + '\nField: ' + hint + '\nCurrent text in field: ' + String(cur).slice(0, 3000) + '\nPage: ' + info.title + ' (' + info.url + ')' + (info.selection ? '\nSelected text: ' + info.selection.slice(0, 3000) : ''),
      'Write ONLY the text that should go into the field. No preamble, no quotes, no markdown fences.');
    if (!r.ok) { flash(r.error || 'Nexus did not answer'); return r; }
    var text = String(r.text).replace(/^\s*\x60\x60\x60[a-z]*\n?|\x60\x60\x60\s*$/g, '').trim();
    if (target && insertText(target, text, cur && /rewrite|replace|fix|improve/i.test(instruction) ? 'replace' : undefined)) { flash('Written into the field'); return { ok: true, text: text }; }
    addNote(text, null, null, 'Nexus wrote');
    return { ok: true, text: text, note: true };
  }
  async function explain(text) {
    var body = addNote('Thinking...', null, null, 'Nexus explains');
    var r = await ask('Explain clearly and briefly:\n' + String(text).slice(0, 6000));
    body.textContent = r.ok ? r.text : ('Error: ' + r.error);
    return r;
  }
  async function rewriteSelection(text) {
    var r = await ask('Rewrite this text to be clearer and better. Reply with only the rewritten text:\n' + String(text).slice(0, 6000));
    if (!r.ok) { flash(r.error); return r; }
    if (!replaceSelection(r.text.trim())) addNote(r.text.trim(), null, null, 'Rewritten text');
    return r;
  }
  async function readPage() {
    var info = pageInfo();
    var body = addNote('Reading the page...', null, null, 'Nexus read');
    var r = await ask((info.selection ? 'Explain this selected text' : 'Summarize this page in 5 bullet points') + '.\nTitle: ' + info.title + '\nURL: ' + info.url + '\n\n' + (info.selection || info.text).slice(0, 9000));
    body.textContent = r.ok ? r.text : ('Error: ' + r.error);
    return r;
  }

  // ---------- toolbar (shadow DOM) ----------
  var TOOLS = [['pointer', '\u270b', 'Use the page'], ['pen', '\u270f\ufe0f', 'Pen'], ['hl', '\ud83d\udd8d\ufe0f', 'Highlighter'], ['rect', '\u25ad', 'Rectangle'], ['circle', '\u25ef', 'Circle'], ['arrow', '\u2197', 'Arrow'], ['text', 'T', 'Text'], ['note', '\ud83d\udcdd', 'Sticky note (tap where)']];
  function buildToolbar() {
    host = document.createElement('div');
    host.setAttribute('data-nexus-agent', 'toolbar');
    host.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:' + Z + ';';
    root = host.attachShadow({ mode: 'open' });
    var css = ':host{all:initial}.bar{display:flex;flex-wrap:wrap;align-items:center;gap:4px;max-width:min(560px,94vw);padding:6px;background:rgba(7,8,12,.94);border:1px solid #2a2f40;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.5);font:13px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#eef0f6;backdrop-filter:blur(8px)}' +
      '.brand{font-weight:800;letter-spacing:.12em;padding:0 6px;font-size:12px;color:#fff}.brand b{color:#8b7bff}' +
      'button{all:unset;cursor:pointer;min-width:30px;height:30px;padding:0 7px;display:inline-grid;place-items:center;border-radius:9px;color:#dfe3ee;font-size:15px;box-sizing:border-box}button:hover{background:#1d2130}button.on{background:#6d5cff;color:#fff}' +
      'button.txt{font-size:12px;font-weight:600}.sep{width:1px;height:22px;background:#2a2f40;margin:0 2px}input[type=color]{width:28px;height:28px;border:none;background:none;padding:0;cursor:pointer}input[type=range]{width:70px;accent-color:#6d5cff}';
    var st = document.createElement('style'); st.textContent = css; root.appendChild(st);
    var bar = document.createElement('div'); bar.className = 'bar';
    var brand = document.createElement('span'); brand.className = 'brand'; brand.innerHTML = 'NEXUS <b>AGENT</b>'; bar.appendChild(brand);
    TOOLS.forEach(function (t) {
      var b = document.createElement('button'); b.textContent = t[1]; b.title = t[2]; b.dataset.tool = t[0];
      b.onclick = function () { state.tool = t[0]; refresh(); }; bar.appendChild(b);
    });
    var col = document.createElement('input'); col.type = 'color'; col.value = state.color; col.title = 'Color';
    col.oninput = function () { state.color = col.value; }; bar.appendChild(col);
    var sz = document.createElement('input'); sz.type = 'range'; sz.min = '1'; sz.max = '24'; sz.value = String(state.size); sz.title = 'Stroke size';
    sz.oninput = function () { state.size = Number(sz.value); }; bar.appendChild(sz);
    function act(label, tip, fn, cls) { var b = document.createElement('button'); b.textContent = label; b.title = tip; if (cls) b.className = cls; b.onclick = fn; bar.appendChild(b); return b; }
    act('\u21b6', 'Undo', function () { state.shapes.pop(); redraw(); });
    act('\ud83d\uddd1', 'Clear drawing', function () { state.shapes = []; redraw(); });
    var s1 = document.createElement('span'); s1.className = 'sep'; bar.appendChild(s1);
    act('\u2728 Draw', 'AI Draw: describe what Nexus should draw on this page', function () { var p = window.prompt('What should Nexus Agent draw on this page?'); if (p) aiDraw(p); }, 'txt');
    act('\u270d Write', 'AI Write into the last text box you clicked', function () { aiWrite(lastEditable); }, 'txt');
    act('\ud83d\udcd6 Read', 'Summarize the page or explain your selection', function () { readPage(); }, 'txt');
    act('\ud83d\udcbe PNG', 'Save a PNG snapshot of this view', function () { savePng(); }, 'txt');
    act('\u2715', 'Close Nexus tools', function () { showToolbar(false); });
    root.appendChild(bar);
    document.documentElement.appendChild(host);
  }
  function refresh() {
    if (!root) return;
    root.querySelectorAll('button[data-tool]').forEach(function (b) { b.classList.toggle('on', b.dataset.tool === state.tool); });
    setPointerMode();
  }
  function showToolbar(on) {
    state.on = on;
    if (on) {
      ensureCanvas();
      if (!host || !host.isConnected) buildToolbar();
      host.style.display = '';
      if (state.tool === 'pointer') state.tool = 'pen';
      sizeCanvas();
    } else if (host) { host.style.display = 'none'; }
    if (canvas) canvas.style.display = (on || state.shapes.length) ? '' : 'none';
    refresh();
  }

  // ---------- messages from the side panel / service worker ----------
  chrome.runtime.onMessage.addListener(function (msg, sender, send) {
    if (!msg || !msg.type) return;
    var done = function (p) { Promise.resolve(p).then(function (r) { send(r || { ok: true }); }, function (e) { send({ ok: false, error: String(e && e.message || e) }); }); };
    switch (msg.type) {
      case 'ping': send({ ok: true }); return;
      case 'toolbar': showToolbar(msg.toggle ? !state.on : msg.on !== false); send({ ok: true, on: state.on }); return;
      case 'get-page': send(Object.assign({ ok: true, hasField: !!currentField() }, pageInfo())); return;
      case 'insert': {
        var ok = insertText(currentField(), String(msg.text || ''), msg.mode);
        if (!ok) addNote(String(msg.text || ''), null, null, 'From Nexus Agent');
        send({ ok: true, inserted: ok, note: !ok }); return;
      }
      case 'note': addNote(String(msg.text || ''), null, null, msg.title); send({ ok: true }); return;
      case 'ai-draw': done(aiDraw(msg.prompt)); return true;
      case 'ai-write': done(aiWrite(lastEditable, msg.instruction)); return true;
      case 'save-png': done(savePng()); return true;
      case 'clear': state.shapes = []; redraw(); send({ ok: true }); return;
      case 'explain': done(explain(msg.text)); return true;
      case 'rewrite-selection': done(rewriteSelection(msg.text)); return true;
      case 'write-here': {
        var t = isEditable(lastContext) ? lastContext : (lastContext && lastContext.closest ? lastContext.closest('[contenteditable=""],[contenteditable="true"]') : null);
        done(aiWrite(t || lastEditable)); return true;
      }
      case 'read-page': done(readPage()); return true;
    }
  });
})();
