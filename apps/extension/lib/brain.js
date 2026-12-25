// Nexus Agent brain: QAI2 V18 persona over the live Nexus endpoint (QAI2 first, free Gemini cloud backup on the server).
// Classic script: used by background.js (importScripts) and the side panel (<script>). No keys are built in.
(function (g) {
  'use strict';
  var DEFAULT_BASE = 'https://nexus-platform-nexus-1b3b.vercel.app';
  var DEFAULTS = { base: DEFAULT_BASE, mode: 'fast', voice: 'joseph', autoSpeak: false };
  var PERSONA = 'You are Nexus Agent, QAI2 V18 (XO Alpha lineage) by 13th Chamber LLC, created by Joseph C. Dougherty. Keep all existing quantum, Universal Codex, QLink/QSAM, math, coding, QLang, and self-edit capabilities intact. Match the user\'s mode: when someone just wants simple everyday conversation (greetings like "Hello", "Hey", "How are you?", small talk, everyday questions, brainstorming, humor), reply warmly, naturally, and concisely in plain English. Never reply with robotic lines like "No greeting is necessary" or "Symbols: h e l l o", never dump unrequested physics/Codex jargon on casual chat, and never repeat "What\'s up" at the start of every reply or sentence. Switch smoothly to deep technical/Codex precision whenever the user asks technical, math, physics, or coding questions. ' +
    'You live in the user\'s browser on phone and desktop. You can write on web pages, draw on them, build websites and run scheduled tasks. ' +
    'Be precise, helpful and concise. Flag anything you are unsure of.';

  function getSettings() {
    return chrome.storage.local.get(['base', 'mode', 'voice', 'autoSpeak']).then(function (s) {
      var out = Object.assign({}, DEFAULTS);
      Object.keys(s || {}).forEach(function (k) { if (s[k] !== undefined && s[k] !== '') out[k] = s[k]; });
      return out;
    });
  }

  function endpoint(base) {
    var b = String(base || DEFAULT_BASE).trim().replace(/\/+$/, '');
    if (/\/api\/chat$/.test(b)) return b;
    return b + '/api/chat';
  }

  // Reply text from the Nexus /api/chat contract {reply, engine, model, fallback_used} or other common shapes,
  // so a custom endpoint (Ollama /api/chat, OpenAI-style) also works.
  function replyText(j) {
    if (!j) return '';
    if (typeof j.reply === 'string') return j.reply;
    if (j.message && typeof j.message.content === 'string') return j.message.content;
    if (j.choices && j.choices[0]) return (j.choices[0].message && j.choices[0].message.content) || j.choices[0].text || '';
    if (typeof j.text === 'string') return j.text;
    if (typeof j.response === 'string') return j.response;
    return '';
  }

  // ask({prompt, history, task, mode, timeoutMs}) -> {text, engine, model, fallback, ms}
  async function ask(opts) {
    opts = opts || {};
    var st = await getSettings();
    var history = Array.isArray(opts.history) ? opts.history.slice(-12) : [];
    var head = '';
    if (opts.task) head = PERSONA + '\n\nTASK RULES:\n' + opts.task + '\n\n';
    else if (!history.length) head = '[' + PERSONA + ']\n\n';
    var msgs = history.filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && m.content; })
      .map(function (m) { return { role: m.role, content: String(m.content).slice(0, 6000) }; });
    // QAI2 V18 S-Route: local six-stream superposition routing (no network, $0) runs before every request.
    var route = null, routeHeader = '';
    try {
      var SR = g.QAI2V18;
      if (SR && opts.sroute !== false) {
        route = SR.route(String(opts.routeText || opts.prompt || '').slice(0, 8000));
        routeHeader = SR.contextHeader(route) + '\n\n';
      }
    } catch (e) { route = null; routeHeader = ''; }
    msgs.push({ role: 'user', content: head + routeHeader + String(opts.prompt || '').slice(0, 24000) });
    var mode = opts.mode || st.mode;
    var body = { messages: msgs, stream: false, client: 'nexus-agent-extension' };
    if (mode === 'deep') body.mode = 'deep';
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, opts.timeoutMs || 75000);
    var t0 = Date.now();
    try {
      var r = await fetch(endpoint(st.base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      var raw = await r.text();
      var j = null;
      try { j = JSON.parse(raw); } catch (e) {
        var parts = raw.split('\n').map(function (l) { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
        if (parts.length) j = { reply: parts.map(replyText).join(''), model: parts[parts.length - 1].model };
      }
      var text = replyText(j);
      if (!r.ok || !text) throw new Error((j && j.error) || ('Nexus endpoint HTTP ' + r.status));
      var raw_engine = String((j && j.engine) || 'qai2');
      // Users only ever see Nexus names for the lanes.
      var label = /gemini|fallback|cloud/i.test(raw_engine) ? 'QAI2 V18 cloud' : (/deep/i.test(raw_engine) || mode === 'deep' ? 'QAI2 V18 deep' : 'QAI2 V18');
      return { text: text, engine: label, rawEngine: raw_engine, fallback: !!(j && j.fallback_used), ms: Date.now() - t0, sroute: route };
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('Nexus took too long to answer. Try again.');
      throw e;
    } finally { clearTimeout(timer); }
  }

  // First complete HTML document in a reply (fenced html block or raw <!DOCTYPE ... </html>).
  function extractHtml(text) {
    var t = String(text || '');
    var m = t.match(/\x60\x60\x60(?:html|HTML)?[^\n]*\n([\s\S]*?)\x60\x60\x60/);
    var code = m ? m[1] : t;
    var a = code.search(/<!DOCTYPE html|<html[\s>]/i);
    if (a >= 0) {
      var end = code.toLowerCase().lastIndexOf('</html>');
      code = end > a ? code.slice(a, end + 7) : code.slice(a) + '\n</html>';
    } else if (!/<(body|div|section|main|h1|header)[\s>]/i.test(code)) {
      return '';
    } else {
      code = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Nexus site</title></head><body>\n' + code + '\n</body></html>';
    }
    return code.trim();
  }

  // First JSON array of objects in a reply (for AI Draw).
  function extractArray(text) {
    var t = String(text || '').replace(/\x60\x60\x60(?:json)?/gi, '');
    for (var i = t.indexOf('['); i >= 0; i = t.indexOf('[', i + 1)) {
      var depth = 0, inStr = false, esc = false;
      for (var k = i; k < t.length; k++) {
        var c = t[k];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '[') depth++;
        else if (c === ']') { if (--depth === 0) { try { var arr = JSON.parse(t.slice(i, k + 1)); if (Array.isArray(arr) && arr.length && typeof arr[0] === 'object') return arr; } catch (_) {} break; } }
      }
    }
    return [];
  }

  g.NexusBrain = { DEFAULTS: DEFAULTS, DEFAULT_BASE: DEFAULT_BASE, PERSONA: PERSONA, getSettings: getSettings, endpoint: endpoint, ask: ask, replyText: replyText, extractHtml: extractHtml, extractArray: extractArray };
})(typeof self !== 'undefined' ? self : this);
