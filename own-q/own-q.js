/* Nexus (old copy) · Face to face with Q — self-hosted.
 * Purely additive: one button in the chat composer + a full-screen overlay.
 * No third-party avatar service: the face is rendered in the browser from Q's own
 * photo-real frames (base + viseme/blink patches), the brain is Nexus itself
 * (window.NexusSend → QAI2 on Modal, backup model if QAI2 is down), voice is the
 * browser's speech recognition + speech synthesis.
 * Learned context is read from /api/memory and passed into the system prompt.
 * The face mode does not add answer limits of its own. */
(function () {
  'use strict';
  if (window.__nexusOwnQ) return;
  window.__nexusOwnQ = true;

  var TITLE = 'Face to face with Q';
  var BASE = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^\/]*$/, '') : 'own-q/';
  })();
  // Face geometry (pixels in the 1280x720 source frame)
  var SRC_W = 1280, SRC_H = 720, FOCUS_X = 655, FOCUS_Y = 360;
  var PATCH = {
    open: { x: 530, y: 290, w: 260, h: 260 },
    ee: { x: 530, y: 290, w: 260, h: 260 },
    oo: { x: 530, y: 290, w: 260, h: 260 },
    blink: { x: 520, y: 190, w: 260, h: 110 }
  };
  var learnedSys = '';

  var overlay = null, canvas = null, ctx = null, raf = 0, imgs = null, imgsReady = null;
  var rec = null, micOn = false, busy = false, ac = null, prevSpeak, lastT = 0, t0 = 0;
  var weights = { open: 0, ee: 0, oo: 0 }, blinkW = 0, nextBlink = 0, blinkStart = -1;
  var speaking = null; // {text, chars, cps, startChar, tStart, end}
  var queue = [], spokenUpTo = 0, finalText = '', streamDone = false, uttActive = false, simTimer = 0;

  // ---------- assets ----------
  function loadImg(src) {
    return new Promise(function (res, rej) {
      var i = new Image(); i.decoding = 'async';
      i.onload = function () { res(i); }; i.onerror = function () { rej(new Error('Could not load ' + src)); };
      i.src = BASE + src;
    });
  }
  function loadAll() {
    if (imgsReady) return imgsReady;
    imgsReady = Promise.all(['q-base.jpg', 'q-open.webp', 'q-ee.webp', 'q-oo.webp', 'q-blink.webp'].map(loadImg))
      .then(function (a) { imgs = { base: a[0], open: a[1], ee: a[2], oo: a[3], blink: a[4] }; return imgs; })
      .catch(function (e) { imgsReady = null; throw e; });
    return imgsReady;
  }

  // ---------- styles ----------
  function css() {
    if (document.getElementById('nx-oq-style')) return;
    var st = document.createElement('style');
    st.id = 'nx-oq-style';
    st.textContent =
      '#nx-oq{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#05060a;color:#e6e8f0;font-family:inherit;animation:nxOqIn .18s ease-out}' +
      '@keyframes nxOqIn{from{opacity:0}to{opacity:1}}' +
      '#nx-oq-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(43,53,80,.6);background:rgba(16,19,27,.75);backdrop-filter:blur(8px)}' +
      '#nx-oq-title{font-size:14px;letter-spacing:.04em;color:#9ec4c8;display:flex;align-items:center;gap:8px}' +
      '#nx-oq-dot{width:8px;height:8px;border-radius:50%;background:#3ecf8e;box-shadow:0 0 8px #3ecf8e}' +
      '#nx-oq-status{font-size:12px;color:#848d9f}' +
      '.nx-oq-ib{width:36px;height:36px;border-radius:50%;border:1px solid #2b3550;background:transparent;color:#e6e8f0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.nx-oq-ib:hover{background:rgba(158,196,200,.12)}' +
      '.nx-oq-ib svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
      '#nx-oq-close:hover{background:rgba(240,104,104,.15);border-color:#f06868}' +
      '#nx-oq-stage{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;padding:12px}' +
      '#nx-oq-video{position:relative;width:100%;height:100%;max-width:1280px;border-radius:14px;overflow:hidden;background:#0b0d12;box-shadow:0 10px 40px rgba(0,0,0,.5)}' +
      '#nx-oq-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}' +
      '#nx-oq-cap{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);max-width:min(92%,820px);text-align:center;font-size:17px;line-height:1.45;padding:8px 14px;border-radius:10px;background:rgba(0,0,0,.55);color:#fff;text-shadow:0 1px 2px #000;display:none}' +
      '#nx-oq-you{position:absolute;left:14px;top:12px;max-width:60%;font-size:13px;color:#cfd6e4;background:rgba(0,0,0,.45);padding:5px 10px;border-radius:8px;display:none}' +
      '#nx-oq-name{position:absolute;left:14px;bottom:14px;font-size:12px;color:#e6e8f0;background:rgba(0,0,0,.45);padding:3px 9px;border-radius:6px}' +
      '#nx-oq-ctl{display:flex;align-items:center;gap:8px;padding:10px 14px 14px;max-width:1280px;width:100%;margin:0 auto;box-sizing:border-box}' +
      '#nx-oq-in{flex:1;min-width:0;height:40px;border-radius:20px;border:1px solid #2b3550;background:#10131b;color:#e6e8f0;padding:0 14px;font:inherit;font-size:15px;outline:none}' +
      '#nx-oq-in:focus{border-color:#9ec4c8}' +
      '#nx-oq-mic[aria-pressed="true"]{background:#9ec4c8;color:#07080c;border-color:#9ec4c8;box-shadow:0 0 0 4px rgba(158,196,200,.18)}' +
      '#face-q.c-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}';
    document.head.appendChild(st);
  }

  function $(id) { return overlay && overlay.querySelector('#' + id); }
  function status(t) { var s = $('nx-oq-status'); if (s) s.textContent = t || ''; }
  function caption(t) { var c = $('nx-oq-cap'); if (!c) return; c.textContent = t || ''; c.style.display = t ? 'block' : 'none'; }
  function youSaid(t) { var c = $('nx-oq-you'); if (!c) return; c.textContent = t ? 'You: ' + t : ''; c.style.display = t ? 'block' : 'none'; }

  // ---------- renderer ----------
  function resize() {
    if (!canvas) return;
    var r = canvas.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(r.width * d)); canvas.height = Math.max(1, Math.round(r.height * d));
  }
  function ease(cur, tgt, dt, tau) { return cur + (tgt - cur) * (1 - Math.exp(-dt / tau)); }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!ctx || !imgs) return;
    var dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016; lastT = now;
    var t = (now - t0) / 1000;

    // mouth target from current speech position
    var tgt = { open: 0, ee: 0, oo: 0 }, amp = 0;
    if (speaking) {
      var pos = speaking.startChar + (now - speaking.tStart) / 1000 * speaking.cps;
      var i = Math.floor(pos);
      if (i < speaking.chars.length) {
        var v = speaking.chars[i];
        var jit = 0.85 + 0.15 * Math.sin(now / 37 + i);
        if (v) { tgt[v[0]] = v[1] * jit; amp = v[1]; }
      }
    }
    // Attack was 0.045s, release was 0.045s. Both are the same exponential ease, only slower.
    var tauOpen = 0.110, tauClose = 0.135;
    function stepMouth(cur, tgt) { return ease(cur, tgt, dt, tgt >= cur ? tauOpen : tauClose); }
    weights.open = stepMouth(weights.open, tgt.open);
    weights.ee = stepMouth(weights.ee, tgt.ee);
    weights.oo = stepMouth(weights.oo, tgt.oo);

    // blinks every 2.5-6s
    if (now > nextBlink && blinkStart < 0) { blinkStart = now; }
    if (blinkStart >= 0) {
      var bt = (now - blinkStart) / 1000;
      blinkW = bt < 0.07 ? bt / 0.07 : bt < 0.13 ? 1 : bt < 0.24 ? 1 - (bt - 0.13) / 0.11 : 0;
      if (bt >= 0.24) { blinkStart = -1; blinkW = 0; nextBlink = now + 2500 + Math.random() * 3500; }
    }

    // camera: cover-fit focused on the face, with idle sway + breathing + speech nods
    var W = canvas.width, H = canvas.height;
    var s = Math.max(W / SRC_W, H / SRC_H);
    if (W / H < 1) s = Math.max(s, (H * 0.95) / SRC_H) * 1.0;
    var breath = 1 + 0.004 * Math.sin(t * 1.6);
    var nod = speaking ? 0.6 * Math.sin(t * 5.3) * amp : 0;
    var sx = 2.2 * Math.sin(t * 0.37) + 1.1 * Math.sin(t * 0.91);
    var sy = 1.6 * Math.sin(t * 0.43 + 1) + nod;
    var rot = (0.35 * Math.sin(t * 0.29) + 0.15 * Math.sin(t * 0.83)) * Math.PI / 180;
    var sc = s * breath * 1.02;
    var dx = W / 2 - FOCUS_X * sc, dy = H / 2 - FOCUS_Y * sc;
    // keep the frame covered
    dx = Math.min(0, Math.max(W - SRC_W * sc, dx)); dy = Math.min(0, Math.max(H - SRC_H * sc, dy));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2); ctx.rotate(rot); ctx.translate(-W / 2 + sx * sc, -H / 2 + sy * sc);
    ctx.translate(dx, dy); ctx.scale(sc, sc);
    ctx.globalAlpha = 1;
    ctx.drawImage(imgs.base, 0, 0);
    // order-independent blend: result = base*(1-Σw) + Σ w_i·patch_i
    var keys = ['ee', 'oo', 'open'], Wsum = 0;
    keys.forEach(function (k) { Wsum += weights[k]; });
    if (Wsum > 1) keys.forEach(function (k) { weights[k] /= Wsum; }), Wsum = 1;
    var T = 1 - Wsum;
    keys.forEach(function (k) {
      var w = weights[k]; if (w < 0.01) return;
      T += w; var p = PATCH[k];
      ctx.globalAlpha = Math.min(1, w / T);
      ctx.drawImage(imgs[k], p.x, p.y, p.w, p.h);
    });
    if (blinkW > 0.01) { var b = PATCH.blink; ctx.globalAlpha = blinkW; ctx.drawImage(imgs.blink, b.x, b.y, b.w, b.h); }
    ctx.globalAlpha = 1;
    // subtle vignette for a camera look
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (window.__nexusOwnQDebug) window.__nexusOwnQDebug.push(+(weights.open + weights.ee + weights.oo).toFixed(3));
  }

  // ---------- text → visemes ----------
  function visemes(text) {
    var out = [], s = text.toLowerCase();
    for (var i = 0; i < s.length; i++) {
      var c = s[i], n = s[i + 1] || '';
      if ('a'.indexOf(c) >= 0) out.push(['open', 1]);
      else if (c === 'o') out.push(['oo', n === 'w' ? 1 : 0.9]);
      else if (c === 'u' || c === 'w' || c === 'q') out.push(['oo', 0.8]);
      else if (c === 'e' || c === 'i' || c === 'y') out.push(['ee', 0.95]);
      else if ('mbp'.indexOf(c) >= 0) out.push(null);
      else if (c === 'f' || c === 'v') out.push(['ee', 0.45]);
      else if (/[a-z0-9]/.test(c)) out.push(['open', 0.35]);
      else if (/[.,!?;:]/.test(c)) { out.push(null); out.push(null); out.push(null); }
      else out.push(null);
    }
    return out;
  }

  // ---------- speech out ----------
  var VOICE = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = speechSynthesis.getVoices() || [];
    if (!vs.length) return null;
    var pref = [/Google UK English Male/i, /Microsoft (Guy|Andrew|Brian|Davis|Christopher|Eric|Roger).*Online/i, /\bDaniel\b/i, /Microsoft (David|Mark)/i, /\bAlex\b/i, /\bFred\b/i, /male/i];
    var en = vs.filter(function (v) { return /^en/i.test(v.lang); });
    for (var i = 0; i < pref.length; i++) { var m = en.filter(function (v) { return pref[i].test(v.name) && !/female/i.test(v.name); })[0]; if (m) return m; }
    return en[0] || vs[0];
  }
  if ('speechSynthesis' in window) { try { speechSynthesis.onvoiceschanged = function () { VOICE = pickVoice(); }; } catch (e) {} }

  function cleanForSpeech(t) {
    return String(t || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[*_#>|~]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function startMouth(text, cps) {
    speaking = { text: text, chars: visemes(text), cps: cps, startChar: 0, tStart: performance.now() };
    caption(text);
  }
  function stopMouth() { speaking = null; }

  function speakNext() {
    if (uttActive || !overlay) return;
    var text = queue.shift();
    if (!text) {
      if (streamDone && !busy) { caption(''); status(micOn ? 'Listening…' : 'Your turn — tap the mic or type'); resumeListening(); }
      return;
    }
    uttActive = true;
    pauseListening();
    status('Q is speaking');
    var finished = false;
    function done() { if (finished) return; finished = true; clearTimeout(simTimer); uttActive = false; stopMouth(); speakNext(); }
    var est = Math.max(900, text.length / 14.5 * 1000);
    var hasTTS = 'speechSynthesis' in window && (VOICE || (VOICE = pickVoice()));
    if (!hasTTS) {
      // no voice available (e.g. headless/unsupported browser): animate + caption only
      startMouth(text, 14.5); simTimer = setTimeout(done, est); return;
    }
    var u = new SpeechSynthesisUtterance(text);
    u.voice = VOICE; u.lang = VOICE.lang || 'en-US'; u.rate = 1.0; u.pitch = 0.95;
    var started = false;
    u.onstart = function () { started = true; startMouth(text, 14.5); clearTimeout(simTimer); simTimer = setTimeout(done, est * 2.5 + 4000); };
    u.onboundary = function (e) {
      if (!speaking || e.name === 'sentence') return;
      var now = performance.now(), el = (now - speaking.tStart) / 1000;
      if (e.charIndex > 4 && el > 0.25) speaking.cps = Math.max(8, Math.min(24, (e.charIndex - speaking.startChar) / el * 0.5 + speaking.cps * 0.5));
      speaking.startChar = e.charIndex; speaking.tStart = now;
    };
    u.onend = done; u.onerror = done;
    try { speechSynthesis.speak(u); } catch (e) { done(); return; }
    // some engines never fire onstart: fall back to timed animation
    simTimer = setTimeout(function () { if (!started) { startMouth(text, 14.5); simTimer = setTimeout(done, est); } }, 1200);
  }

  function feed(full) {
    finalText = full;
    var clean = cleanForSpeech(full);
    var rest = clean.slice(spokenUpTo);
    var re = /[^.!?]+[.!?]+(\s|$)/g, m, used = 0;
    while ((m = re.exec(rest))) { var sen = m[0].trim(); if (sen.length > 1) queue.push(sen); used = re.lastIndex; }
    spokenUpTo += used;
    speakNext();
  }
  function flush() {
    var clean = cleanForSpeech(finalText);
    var rest = clean.slice(spokenUpTo).trim();
    spokenUpTo = clean.length;
    if (rest) queue.push(rest);
    streamDone = true;
    speakNext();
  }

  // ---------- what Q has learned ----------
  function uid() { return (window.NexusUID && /^[a-z0-9-]{3,64}$/.test(window.NexusUID)) ? window.NexusUID : 'q-self'; }
  function refreshLearned() {
    return fetch('/api/memory?action=notebook&user=' + encodeURIComponent(uid()))
      .then(function (r) { return r.json(); })
      .then(function (j) { learnedSys = (j && j.system) || ''; })
      .catch(function () {});
  }
  function remember(q, answer) {
    fetch('/api/memory?action=learn', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: uid(), source: 'own-q', turn: { user: q, assistant: answer } })
    }).then(function () { return refreshLearned(); }).catch(function () {});
  }

  // ---------- brain ----------
  function ask(q) {
    q = String(q || '').trim();
    if (!q || busy) return;
    stopAll(false);
    busy = true; streamDone = false; spokenUpTo = 0; finalText = ''; queue = [];
    youSaid(q); caption(''); status('Q is thinking…');
    pauseListening();
    ac = new AbortController();
    var slow = setTimeout(function () { if (busy && !finalText) status('Waking Q… a cold start can take a minute'); }, 8000);
    var ui = {
      setTyping: function () {},
      setMeta: function (m) { if (busy && !finalText && m && /Waking|Deep/.test(m)) status(m); },
      setMarkdown: function (t) { if (!ac || ac.signal.aborted) return; if (finalText && t.indexOf(finalText.slice(0, 40)) !== 0) { spokenUpTo = 0; queue = []; } feed(t); }
    };
    var send = refreshLearned().then(function () {
      if (typeof window.NexusSend === 'function') {
        return window.NexusSend(q, [], false, ui, ac.signal, learnedSys);
      }
      var msgs = [];
      if (learnedSys) msgs.push({ role: 'system', content: learnedSys });
      msgs.push({ role: 'user', content: q });
      return fetch('/api/chat', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: msgs }) })
        .then(function (r) { return r.json(); }).then(function (j) { ui.setMarkdown(j.content || ''); });
    });
    Promise.resolve(send).then(function () {
      clearTimeout(slow); busy = false;
      if (!finalText) feed('I didn\u2019t get an answer back just then. Please try again.');
      flush();
      remember(q, finalText);
    }, function (e) {
      clearTimeout(slow); busy = false;
      if (ac && ac.signal.aborted) return;
      console.warn('[own-q]', e && e.message);
      feed('Sorry, I couldn\u2019t reach my brain just now. Please try again in a moment.'); flush();
    });
  }

  function stopAll(resetUi) {
    try { ac && ac.abort(); } catch (e) {}
    ac = null; busy = false; queue = []; streamDone = true; clearTimeout(simTimer);
    try { 'speechSynthesis' in window && speechSynthesis.cancel(); } catch (e) {}
    uttActive = false; stopMouth();
    if (resetUi) caption('');
  }

  // ---------- speech in ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var listening = false, wantListen = false;
  function startRec() {
    if (!SR || listening || !overlay) return;
    try {
      rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = function (e) {
        var txt = '', fin = false;
        for (var i = e.resultIndex; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; }
        youSaid(txt);
        if (fin) { wantListen = false; ask(txt); }
      };
      rec.onerror = function (e) { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { setMic(false); status('Microphone blocked — allow mic access or type below'); } };
      rec.onend = function () { listening = false; if (micOn && wantListen && overlay && !uttActive && !busy) setTimeout(startRec, 250); };
      rec.start(); listening = true; wantListen = true; status('Listening…');
    } catch (e) { listening = false; }
  }
  function pauseListening() { wantListen = false; if (rec && listening) { try { rec.abort(); } catch (e) {} } listening = false; }
  function resumeListening() { if (micOn && !busy && !uttActive) { wantListen = true; startRec(); } }
  function setMic(on) {
    micOn = !!on && !!SR;
    var b = $('nx-oq-mic'); if (b) b.setAttribute('aria-pressed', micOn ? 'true' : 'false');
    if (micOn) { if (uttActive) { stopAll(true); } resumeListening(); }
    else { pauseListening(); if (!busy && !uttActive) status('Your turn — tap the mic or type'); }
  }

  // ---------- overlay ----------
  var ICON_MIC = '<svg viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg>';

  function open() {
    if (overlay) return;
    css();
    overlay = document.createElement('div');
    overlay.id = 'nx-oq';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', TITLE);
    overlay.innerHTML =
      '<div id="nx-oq-bar"><div id="nx-oq-title"><span id="nx-oq-dot"></span>' + TITLE + ' <span id="nx-oq-status">Connecting…</span></div>' +
      '<button type="button" class="nx-oq-ib" id="nx-oq-close" aria-label="Close and return to chat" title="Close and return to chat">' + ICON_X + '</button></div>' +
      '<div id="nx-oq-stage"><div id="nx-oq-video"><canvas id="nx-oq-canvas"></canvas><div id="nx-oq-you"></div><div id="nx-oq-name">Q</div><div id="nx-oq-cap" aria-live="polite"></div></div></div>' +
      '<form id="nx-oq-ctl" autocomplete="off">' +
      '<button type="button" class="nx-oq-ib" id="nx-oq-mic" aria-pressed="false" aria-label="Microphone" title="Talk to Q">' + ICON_MIC + '</button>' +
      '<input id="nx-oq-in" type="text" placeholder="Say something to Q…" aria-label="Message Q">' +
      '<button type="submit" class="nx-oq-ib" id="nx-oq-send" aria-label="Send" title="Send">' + ICON_SEND + '</button></form>';
    document.body.appendChild(overlay);
    canvas = $('nx-oq-canvas'); ctx = canvas.getContext('2d');
    resize(); window.addEventListener('resize', resize);
    $('nx-oq-close').addEventListener('click', close);
    $('nx-oq-mic').addEventListener('click', function () { setMic(!micOn); });
    if (!SR) { $('nx-oq-mic').title = 'Voice input is not supported in this browser — type instead'; $('nx-oq-mic').style.opacity = '.45'; }
    $('nx-oq-ctl').addEventListener('submit', function (e) { e.preventDefault(); var i = $('nx-oq-in'); var v = i.value; i.value = ''; ask(v); });
    document.addEventListener('keydown', onKey, true);
    // keep the old chat from also reading replies aloud while the call is open
    try { if (window.NEXUS_SETTINGS) { prevSpeak = window.NEXUS_SETTINGS.speak; window.NEXUS_SETTINGS.speak = false; } } catch (e) {}
    t0 = performance.now(); lastT = 0; nextBlink = t0 + 1500;
    VOICE = pickVoice();
    refreshLearned();
    loadAll().then(function () {
      if (!overlay) return;
      status('Your turn — tap the mic or type');
      if (!raf) raf = requestAnimationFrame(frame);
      // pre-warm QAI2 so the first answer is quicker (scales to zero again when idle)
      try { fetch('/api/qai2', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'josephdougherty483/qai2', stream: true, messages: [{ role: 'user', content: 'hi' }] }) }).then(function (r) { return r.text(); }).catch(function () {}); } catch (e) {}
      setTimeout(function () { if (overlay && !busy && !uttActive) { queue.push('Hey, it\u2019s Q. What would you like to talk about?'); streamDone = true; speakNext(); } }, 600);
    }).catch(function (e) { status(e.message); });
  }

  function close() {
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', resize);
    micOn = false; pauseListening(); stopAll(true);
    cancelAnimationFrame(raf); raf = 0;
    try { if (window.NEXUS_SETTINGS && prevSpeak !== undefined) window.NEXUS_SETTINGS.speak = prevSpeak; } catch (e) {}
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null; canvas = null; ctx = null;
    var b = document.getElementById('face-q'); if (b) b.focus();
  }
  function onKey(e) { if (e.key === 'Escape' && overlay) { e.stopPropagation(); close(); } }
  window.addEventListener('pagehide', function () { if (overlay) close(); });

  function addButton() {
    if (document.getElementById('face-q')) return;
    var pill = document.querySelector('.composer-area .pill');
    if (!pill) return;
    css();
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'c-btn'; b.id = 'face-q';
    b.setAttribute('aria-label', TITLE); b.title = TITLE;
    b.innerHTML = '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"></rect><polygon points="22 8 16 12 22 16 22 8"></polygon></svg>';
    b.addEventListener('click', function (e) { e.preventDefault(); open(); });
    var mic = document.getElementById('mic');
    if (mic && mic.parentNode === pill) pill.insertBefore(b, mic); else pill.appendChild(b);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton); else addButton();
  window.NexusOwnQ = { open: open, close: close, ask: ask, say: function (t) { stopAll(false); queue = [String(t)]; streamDone = true; speakNext(); } };
})();
