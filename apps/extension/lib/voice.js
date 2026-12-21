// Nexus Agent voice: "Joseph voice" (free public voice-clone lane using Joseph's own 15 s reference clip hosted on Nexus)
// with "Fast voice" (the browser's built-in speech) as the instant option and automatic fallback.
(function (g) {
  'use strict';
  var CLONE = 'https://resembleai-chatterbox.hf.space';
  var refBlob = null, refPath = '', cache = new Map(), current = null, token = 0;

  function clean(t) {
    return String(t || '').replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g, ' code block ').replace(/https?:\/\/\S+/g, ' ')
      .replace(/[#*_\x60>\[\]|]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function chunks(t, max) {
    var parts = clean(t).split(/(?<=[.!?])\s+/), out = [], cur = '';
    parts.forEach(function (p) {
      while (p.length > max) { out.push(p.slice(0, max)); p = p.slice(max); }
      if ((cur + ' ' + p).trim().length > max) { if (cur) out.push(cur); cur = p; } else cur = (cur + ' ' + p).trim();
    });
    if (cur) out.push(cur);
    return out;
  }
  async function ref(base, signal) {
    if (refBlob) return refBlob;
    var r = await fetch(String(base).replace(/\/+$/, '') + '/face/voice/q-ref.wav', { signal: signal });
    if (!r.ok) throw new Error('voice clip');
    refBlob = await r.blob();
    return refBlob;
  }
  async function upload(blob, signal) {
    if (refPath) return refPath;
    var fd = new FormData(); fd.append('files', blob, 'q-ref.wav');
    var r = await fetch(CLONE + '/gradio_api/upload', { method: 'POST', body: fd, signal: signal });
    var j = await r.json().catch(function () { return null; });
    var p = Array.isArray(j) ? j[0] : '';
    if (!r.ok || !p) throw new Error('voice upload');
    refPath = p; return p;
  }
  async function josephClip(text, base, signal) {
    if (cache.has(text)) return cache.get(text);
    try {
      var sv = await fetch(String(base).replace(/\/+$/, '') + '/api/chat?op=joseph', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text }), signal: signal });
      if (sv.ok && (sv.headers.get('content-type') || '').indexOf('audio') >= 0) {
        var sb = await sv.blob();
        if (sb.size >= 44) { cache.set(text, sb); return sb; }
      }
    } catch (e) { if (signal && signal.aborted) throw e; }
    var path = await upload(await ref(base, signal), signal);
    var file = { path: path, orig_name: 'q-ref.wav', mime_type: 'audio/wav', meta: { _type: 'gradio.FileData' } };
    var r = await fetch(CLONE + '/gradio_api/call/generate_tts_audio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [text, file, 0.5, 0.8, 13, 0.5, false] }), signal: signal });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.event_id) { refPath = ''; throw new Error('voice'); }
    var s = await fetch(CLONE + '/gradio_api/call/generate_tts_audio/' + j.event_id, { signal: signal });
    var sse = await s.text();
    var url = '';
    sse.split('\n').forEach(function (l) {
      if (url || l.indexOf('data:') !== 0) return;
      try { var d = JSON.parse(l.slice(5).trim()); var x = Array.isArray(d) ? d[0] : d; if (x && x.url) url = x.url; } catch (e) {}
    });
    if (!url) { refPath = ''; throw new Error('voice'); }
    var a = await fetch(url, { signal: signal });
    var buf = await a.blob();
    if (!a.ok || buf.size < 44) throw new Error('voice');
    cache.set(text, buf);
    if (cache.size > 30) cache.delete(cache.keys().next().value);
    return buf;
  }
  function pickVoice() {
    var vs = speechSynthesis.getVoices() || [];
    var en = vs.filter(function (v) { return /^en/i.test(v.lang); });
    return en.find(function (v) { return /Google UK English Male|Daniel|David|Guy|Male/i.test(v.name); }) ||
      en.find(function (v) { return /natural|online|premium|enhanced/i.test(v.name); }) || en[0] || null;
  }
  function browserSay(text, my) {
    return new Promise(function (res) {
      if (!('speechSynthesis' in g) || my !== token) return res();
      var u = new SpeechSynthesisUtterance(text);
      var v = pickVoice(); if (v) u.voice = v;
      u.rate = 1.02; u.pitch = 0.95; u.onend = res; u.onerror = res;
      speechSynthesis.speak(u);
    });
  }
  function play(blob, my) {
    return new Promise(function (res) {
      if (my !== token) return res();
      var url = URL.createObjectURL(blob);
      current = new Audio(url);
      current.onended = function () { URL.revokeObjectURL(url); res(); };
      current.onerror = function () { URL.revokeObjectURL(url); res(); };
      current.play().catch(function () { res(); });
    });
  }
  function stop() {
    token++;
    try { if (current) { current.pause(); current = null; } } catch (e) {}
    try { speechSynthesis.cancel(); } catch (e) {}
  }
  // speak(text, {voice:'joseph'|'fast', base, onStatus})
  async function speak(text, opts) {
    opts = opts || {};
    stop();
    var my = token;
    var list = chunks(text, 260).slice(0, 8);
    if (!list.length) return;
    if (opts.voice === 'fast') { for (var i = 0; i < list.length; i++) await browserSay(list[i], my); return; }
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 45000);
    var useClone = true;
    var gen = function (t) { return josephClip(t, opts.base, ctl.signal); };
    var next = gen(list[0]).catch(function () { return null; });
    if (opts.onStatus) opts.onStatus('Joseph voice is warming up...');
    for (var k = 0; k < list.length; k++) {
      if (my !== token) break;
      var blob = useClone ? await next : null;
      if (k + 1 < list.length && useClone) next = gen(list[k + 1]).catch(function () { return null; });
      if (opts.onStatus) opts.onStatus('');
      if (blob) await play(blob, my);
      else { useClone = false; await browserSay(list[k], my); }
    }
    clearTimeout(timer);
  }
  g.NexusVoice = { speak: speak, stop: stop, clean: clean, clip: josephClip };
})(typeof self !== 'undefined' ? self : this);
