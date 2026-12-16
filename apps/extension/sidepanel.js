// Nexus Agent side panel (also opens as a full tab on browsers without a side panel, e.g. Android).
(function () {
  'use strict';
  var B = window.NexusBrain, V = window.NexusVoice;
  var $ = function (id) { return document.getElementById(id); };
  var IS_TAB = /view=tab/.test(location.search);
  if (IS_TAB) document.body.classList.add('tabview');
  var history = [];
  var settings = null;

  function status(t, busy) { $('status').innerHTML = busy ? '<span class="spin"></span>' + esc(t) : esc(t || ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  async function loadSettings() { settings = await B.getSettings(); return settings; }

  // ---------- tabs ----------
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach(function (x) { x.classList.toggle('on', x.dataset.tab === name); });
    document.querySelectorAll('.tab').forEach(function (x) { x.classList.toggle('on', x.id === 'tab-' + name); });
    if (name === 'tasks') { renderTasks(); clearUnread(); }
  }

  // ---------- page target ----------
  async function targetTab() {
    var act = (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (act && /^(https?|file):/.test(act.url || '')) return act;
    var all = await chrome.tabs.query({});
    var c = all.filter(function (t) { return /^(https?|file):/.test(t.url || ''); }).sort(function (a, b) { return (b.lastAccessed || 0) - (a.lastAccessed || 0); });
    return c[0] || null;
  }
  async function toPage(msg, focus) {
    var t = await targetTab();
    if (!t) throw new Error('Open a website in another tab first.');
    if (focus && IS_TAB) await chrome.tabs.update(t.id, { active: true });
    var r = await chrome.runtime.sendMessage({ type: 'to-page', tabId: t.id, msg: msg });
    if (r && r.ok === false && r.error) throw new Error(r.error);
    return r;
  }

  // ---------- chat ----------
  function addMsg(role, text, extra) {
    var d = document.createElement('div');
    d.className = 'msg ' + (role === 'user' ? 'user' : 'ai') + (extra && extra.err ? ' err' : '');
    d.textContent = text;
    if (role !== 'user' && !(extra && extra.err) && !(extra && extra.pending)) {
      var m = document.createElement('div'); m.className = 'meta';
      var mk = function (label, fn) { var b = document.createElement('button'); b.textContent = label; b.onclick = fn; m.appendChild(b); };
      mk('Speak', function () { speak(text); });
      mk('Copy', function () { navigator.clipboard.writeText(text); status('Copied'); });
      mk('Write into page', function () { toPage({ type: 'insert', text: text }, true).then(function (r) { status(r && r.inserted ? 'Written into the page' : 'Added as a note on the page'); }).catch(function (e) { status(e.message); }); });
      mk('Note on page', function () { toPage({ type: 'note', text: text, title: 'Nexus Agent' }, true).catch(function (e) { status(e.message); }); });
      if (extra && extra.engine) { var s = document.createElement('span'); s.className = 'eng'; s.textContent = extra.engine + ' \u00b7 ' + (extra.ms / 1000).toFixed(1) + 's'; m.appendChild(s); }
      d.appendChild(m);
      if (extra && extra.sroute) d.appendChild(srouteBadge(extra.sroute));
    }
    $('log').appendChild(d); $('log').scrollTop = $('log').scrollHeight;
    return d;
  }
  // QAI2 V18 S-Route badge: dominant stream(s) + R18, expandable six-stream bar.
  function srouteBadge(sr) {
    var SR = window.QAI2V18;
    var det = document.createElement('details'); det.className = 'sroute';
    var sum = document.createElement('summary');
    sum.textContent = SR ? SR.badgeText(sr) : ('QAI2 V18 S-Route \u00b7 ' + sr.winner + ' \u00b7 R18 ' + Number(sr.R18).toFixed(3));
    det.appendChild(sum);
    var bars = document.createElement('div'); bars.className = 'sbars';
    (SR ? SR.STREAMS : Object.keys(sr.probs)).forEach(function (e) {
      var p = Number(sr.probs[e]) || 0;
      var row = document.createElement('div'); row.className = 'sbar' + (e === sr.winner ? ' win' : '');
      row.innerHTML = '<span class="sn"></span><span class="st"><i></i></span><span class="sp"></span>';
      row.querySelector('.sn').textContent = e;
      row.querySelector('i').style.width = Math.max(1, Math.round(p * 100)) + '%';
      row.querySelector('.sp').textContent = (p * 100).toFixed(1) + '%';
      bars.appendChild(row);
    });
    det.appendChild(bars);
    var info = document.createElement('div'); info.className = 'sinfo';
    info.textContent = 'R ' + Number(sr.R).toFixed(3) + ' \u00b7 R17 ' + Number(sr.R17).toFixed(3) + ' \u00b7 R18 ' + Number(sr.R18).toFixed(3) +
      ' \u00b7 H(p) ' + Number(sr.entropy).toFixed(3) + ' \u00b7 job ' + sr.job + ' \u00b7 ' + sr.q_tokens + ' Q-Tokens \u00b7 local, instant';
    det.appendChild(info);
    return det;
  }
  async function send() {
    var q = $('input').value.trim(); if (!q) return;
    $('input').value = ''; addMsg('user', q);
    var pending = addMsg('ai', '...', { pending: true });
    $('send').disabled = true; status('Thinking', true);
    var prompt = q;
    if ($('usePage').checked) {
      try {
        var p = await toPage({ type: 'get-page' });
        prompt = q + '\n\nCURRENT PAGE: ' + p.title + ' (' + p.url + ')\n' + (p.selection ? 'SELECTED TEXT:\n' + p.selection + '\n' : '') + 'PAGE TEXT:\n' + String(p.text || '').slice(0, 9000);
      } catch (e) { status(e.message); }
    }
    try {
      var r = await B.ask({ prompt: prompt, history: history });
      pending.remove();
      addMsg('ai', r.text, { engine: r.engine, ms: r.ms, sroute: r.sroute });
      history.push({ role: 'user', content: q }, { role: 'assistant', content: r.text });
      if (history.length > 24) history = history.slice(-24);
      status('');
      if ($('autoSpeak').checked) speak(r.text);
    } catch (e) {
      pending.remove(); addMsg('ai', 'Error: ' + e.message, { err: true }); status('');
    } finally { $('send').disabled = false; }
  }
  $('send').onclick = send;
  $('input').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  $('autoSpeak').onchange = function () { chrome.storage.local.set({ autoSpeak: $('autoSpeak').checked }); };

  function speak(text) {
    loadSettings().then(function (s) { V.speak(text, { voice: s.voice, base: s.base, onStatus: function (t) { status(t, !!t); } }); });
  }

  // ---------- write & draw ----------
  function wrap(btn, fn) {
    return async function () {
      btn.disabled = true;
      try { await fn(); } catch (e) { status(e.message); } finally { btn.disabled = false; }
    };
  }
  $('pgToolbar').onclick = wrap($('pgToolbar'), async function () { await toPage({ type: 'toolbar', on: true }, true); status('Tools are open on the page'); });
  $('pgClear').onclick = wrap($('pgClear'), async function () { await toPage({ type: 'clear' }); status('Drawing cleared'); });
  $('pgPng').onclick = wrap($('pgPng'), async function () { await toPage({ type: 'save-png' }, true); status('PNG saved'); });
  $('pgDraw').onclick = wrap($('pgDraw'), async function () {
    var p = $('drawPrompt').value.trim(); if (!p) return status('Describe what to draw');
    status('Drawing on the page', true);
    var r = await toPage({ type: 'ai-draw', prompt: p }, true);
    status(r && r.ok ? 'Drew ' + r.drawn + ' shapes on the page' : ((r && r.error) || 'Could not draw'));
  });
  $('pgWrite').onclick = wrap($('pgWrite'), async function () {
    var p = $('writePrompt').value.trim(); if (!p) return status('Tell Nexus what to write');
    status('Writing', true);
    var r = await toPage({ type: 'ai-write', instruction: p }, true);
    status(r && r.ok ? (r.note ? 'No text box selected, so I added a note on the page' : 'Written into the page') : ((r && r.error) || 'Could not write'));
  });
  $('pgNote').onclick = wrap($('pgNote'), async function () {
    var p = $('writePrompt').value.trim(); if (!p) return status('Tell Nexus what to write');
    status('Writing', true);
    var info = await toPage({ type: 'get-page' });
    var r = await B.ask({ prompt: p + '\n\nPage: ' + info.title + ' (' + info.url + ')' + (info.selection ? '\nSelected: ' + info.selection.slice(0, 3000) : ''), task: 'Write ONLY the requested text, no preamble.' });
    await toPage({ type: 'note', text: r.text, title: 'Nexus wrote' }, true);
    status('Note added to the page');
  });
  async function readInto(kind) {
    var out = $('pgOut'); out.hidden = false; out.textContent = 'Reading...';
    var info = await toPage({ type: 'get-page' });
    var src = kind === 'sel' ? info.selection : info.text;
    if (!src) { out.textContent = kind === 'sel' ? 'Select some text on the page first.' : 'This page has no readable text.'; return; }
    var r = await B.ask({ prompt: (kind === 'sel' ? 'Explain this selected text clearly' : 'Summarize this page in 5 bullet points, then list any key numbers or dates') + '.\nTitle: ' + info.title + '\nURL: ' + info.url + '\n\n' + src.slice(0, 10000) });
    out.textContent = r.text;
  }
  $('pgSum').onclick = wrap($('pgSum'), function () { return readInto('page'); });
  $('pgSel').onclick = wrap($('pgSel'), function () { return readInto('sel'); });

  // ---------- website builder ----------
  var SITE_RULES = 'You are the Nexus Agent website builder. Output ONLY one complete, modern, responsive single-file HTML document ' +
    '(<!DOCTYPE html> ... </html>) with all CSS in a <style> tag and all JS in a <script> tag, inside ONE html code block. ' +
    'Keep it compact (short CSS without comments, concise markup) so the whole file fits in one reply. Use semantic HTML, a polished modern design, real placeholder copy, and accessible contrast. No commentary.';
  var site = '';
  function renderPreview(htmlStr) {
    var f = $('preview');
    f.onload = function () { f.onload = null; f.contentWindow.postMessage({ type: 'nexus-preview', html: htmlStr }, '*'); };
    f.src = 'preview.html?t=' + Date.now();
  }
  async function generate(refine) {
    var spec = $('siteSpec').value.trim();
    if (!spec) return status('Describe the website first');
    status(refine ? 'Updating the site' : 'Building your site', true);
    var prompt = refine && site ? 'Here is the current website:\n' + '\x60\x60\x60html\n' + site.slice(0, 20000) + '\n\x60\x60\x60\n\nChange it like this: ' + spec + '\nReturn the full updated document.' : 'Website request: ' + spec;
    var r = await B.ask({ prompt: prompt, task: SITE_RULES, timeoutMs: 90000 });
    var full = r.text, rounds = 0;
    // Free lanes cap reply length: keep asking for the rest until the document closes.
    while (!/<\/html>/i.test(full) && /<html|<!DOCTYPE/i.test(full) && rounds < 6) {
      rounds++;
      status('Building your site (part ' + (rounds + 1) + ')', true);
      var c = await B.ask({ history: [{ role: 'user', content: 'Write the HTML file for: ' + spec }, { role: 'assistant', content: full.slice(-6000) }],
        prompt: 'Your reply was cut off. Continue the HTML exactly from the last character. Output only the remaining code, no fences, no repeats, until </html>.', timeoutMs: 90000 });
      full += String(c.text).replace(/^\s*\x60\x60\x60[a-zA-Z]*\n?/, '').replace(/\x60\x60\x60\s*$/, '');
    }
    var code = B.extractHtml(full);
    if (!code) throw new Error('Nexus did not return a website. Try describing it again.');
    site = code; $('code').value = code; renderPreview(code);
    chrome.storage.local.set({ lastSite: code, lastSpec: spec });
    status('Site ready (' + Math.round(code.length / 1024) + ' KB) via ' + r.engine);
  }
  $('buildGo').onclick = wrap($('buildGo'), function () { return generate(false); });
  $('buildRefine').onclick = wrap($('buildRefine'), function () { return generate(true); });
  $('buildNew').onclick = function () { site = ''; $('code').value = ''; $('siteSpec').value = ''; renderPreview('<p style="font:14px system-ui;padding:20px;color:#555">New site. Describe it above.</p>'); };
  $('buildApply').onclick = function () { site = $('code').value; renderPreview(site); chrome.storage.local.set({ lastSite: site }); };
  $('buildCopy').onclick = function () { navigator.clipboard.writeText($('code').value || site); status('Code copied'); };
  $('buildDl').onclick = function () {
    var code = $('code').value || site; if (!code) return status('Generate a site first');
    var name = (($('siteSpec').value || 'nexus-site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'nexus-site') + '.html';
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([code], { type: 'text/html' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    status('Downloaded ' + name);
  };
  $('buildFull').onclick = function () {
    var w = document.querySelector('.previewWrap'); w.classList.toggle('full');
    $('buildFull').textContent = w.classList.contains('full') ? 'Exit full screen' : 'Full screen';
    if (w.classList.contains('full')) { $('buildFull').style.cssText = 'position:fixed;top:8px;right:8px;z-index:11'; } else $('buildFull').style.cssText = '';
  };

  // ---------- tasks ----------
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function everyLabel(m) { m = Number(m); if (m === 15) return 'every 15 min'; if (m === 60) return 'hourly'; if (m === 360) return 'every 6 h'; if (m === 1440) return 'daily'; if (m === 10080) return 'weekly'; return 'every ' + m + ' min'; }
  async function getTasks() { var s = await chrome.storage.local.get('tasks'); return Array.isArray(s.tasks) ? s.tasks : []; }
  async function setTasks(t) { await chrome.storage.local.set({ tasks: t }); await chrome.runtime.sendMessage({ type: 'tasks-changed' }); renderTasks(); }
  $('tEvery').onchange = function () { $('tCustomWrap').hidden = $('tEvery').value !== 'custom'; };
  $('tAdd').onclick = async function () {
    var name = $('tName').value.trim(), prompt = $('tPrompt').value.trim();
    if (!prompt) return status('Tell the task what to do');
    var every = $('tEvery').value === 'custom' ? Math.max(1, Number($('tCustom').value) || 30) : Number($('tEvery').value);
    var url = $('tUrl').value.trim();
    if (url && !/^https?:\/\//.test(url)) return status('The page must start with https://');
    var t = await getTasks();
    t.push({ id: uid(), name: name || prompt.slice(0, 40), prompt: prompt, url: url, every: every, mode: $('tMode').value, notify: $('tNotify').checked, compare: $('tCompare').checked, paused: false, created: Date.now(), runs: [] });
    await setTasks(t);
    $('tName').value = ''; $('tPrompt').value = ''; $('tUrl').value = '';
    status('Task saved: ' + everyLabel(every));
  };
  function fmt(ts) { return ts ? new Date(ts).toLocaleString() : 'never'; }
  async function renderTasks() {
    var tasks = await getTasks();
    var list = $('taskList'); list.innerHTML = '';
    if (!tasks.length) { list.innerHTML = '<p class="hint">No tasks yet.</p>'; }
    var alarms = await chrome.alarms.getAll();
    tasks.forEach(function (t) {
      var al = alarms.find(function (a) { return a.name === 'nxtask:' + t.id; });
      var d = document.createElement('div'); d.className = 'task';
      d.innerHTML = '<div class="top"><div><div class="name"></div><div class="sub"></div></div></div><div class="btns"></div><details><summary></summary><div class="runs"></div></details>';
      d.querySelector('.name').textContent = t.name;
      d.querySelector('.sub').innerHTML = esc(everyLabel(t.every)) + (t.paused ? ' \u00b7 <span class="paused">paused</span>' : ' \u00b7 next ' + esc(al ? new Date(al.scheduledTime).toLocaleTimeString() : 'soon')) + ' \u00b7 last ' + esc(fmt(t.lastRun)) + (t.url ? '<br>reads ' + esc(t.url) : '');
      var bb = d.querySelector('.btns');
      var mk = function (label, fn, cls) { var b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = function () { b.disabled = true; Promise.resolve(fn()).finally(function () { b.disabled = false; }); }; bb.appendChild(b); return b; };
      mk('Run now', async function () { status('Running ' + t.name, true); var r = await chrome.runtime.sendMessage({ type: 'run-task', id: t.id }); status(r && r.ok ? 'Run finished' : 'Run failed: ' + ((r && (r.error || (r.run && r.run.output))) || '')); renderTasks(); }, 'primary');
      mk(t.paused ? 'Resume' : 'Pause', async function () { var all = await getTasks(); var x = all.find(function (y) { return y.id === t.id; }); if (x) x.paused = !x.paused; await setTasks(all); });
      mk('Delete', async function () { if (!confirm('Delete task "' + t.name + '"?')) return; var all = (await getTasks()).filter(function (y) { return y.id !== t.id; }); await setTasks(all); });
      var runs = t.runs || [];
      d.querySelector('summary').textContent = 'Run history (' + runs.length + ')';
      var rd = d.querySelector('.runs');
      runs.forEach(function (r) {
        var x = document.createElement('div'); x.className = 'run' + (r.ok ? '' : ' bad');
        x.innerHTML = '<div class="when"></div><div class="txt"></div>';
        x.querySelector('.when').textContent = fmt(r.at) + (r.manual ? ' \u00b7 manual' : '') + ' \u00b7 ' + (r.ok ? 'ok' : 'failed') + (r.ms ? ' \u00b7 ' + (r.ms / 1000).toFixed(1) + 's' : '');
        x.querySelector('.txt').textContent = r.output;
        rd.appendChild(x);
      });
      if (runs.length && t.unread) d.querySelector('details').open = true;
      list.appendChild(d);
    });
    var unread = tasks.reduce(function (n, x) { return n + (x.unread || 0); }, 0);
    $('taskBadge').hidden = !unread; $('taskBadge').textContent = unread;
  }
  async function clearUnread() {
    var t = await getTasks(); var any = false;
    t.forEach(function (x) { if (x.unread) { x.unread = 0; any = true; } });
    if (any) { await chrome.storage.local.set({ tasks: t }); try { chrome.action.setBadgeText({ text: '' }); } catch (e) {} }
    $('taskBadge').hidden = true;
  }
  chrome.storage.onChanged.addListener(function (ch) { if (ch.tasks && $('tab-tasks').classList.contains('on')) renderTasks(); else if (ch.tasks) renderTasks(); });

  // ---------- settings ----------
  async function fillSettings() {
    var s = await loadSettings();
    $('sBase').value = s.base === B.DEFAULT_BASE ? '' : s.base;
    $('sMode').value = s.mode; $('sVoice').value = s.voice; $('autoSpeak').checked = !!s.autoSpeak;
  }
  $('sBase').onchange = function () { var v = $('sBase').value.trim(); if (v && !/^https:\/\//.test(v)) { status('Endpoint must start with https://'); return; } chrome.storage.local.set({ base: v }); };
  $('sMode').onchange = function () { chrome.storage.local.set({ mode: $('sMode').value }); };
  $('sVoice').onchange = function () { chrome.storage.local.set({ voice: $('sVoice').value }); };
  $('sReset').onclick = async function () { await chrome.storage.local.remove(['base', 'mode', 'voice']); fillSettings(); status('Settings reset'); };
  $('sTest').onclick = wrap($('sTest'), async function () {
    var out = $('sOut'); out.hidden = false; out.textContent = 'Testing ' + B.endpoint((await loadSettings()).base) + ' ...';
    var r = await B.ask({ prompt: 'Reply with exactly: Nexus Agent online.' });
    out.textContent = 'Connected \u2714  (' + r.engine + ', ' + (r.ms / 1000).toFixed(1) + 's)\n' + r.text.slice(0, 300);
  });
  $('sHear').onclick = function () { chrome.storage.local.set({ voice: $('sVoice').value }).then(function () { speak("What's up. This is Nexus Agent, ready to work for you."); }); };
  $('sStop').onclick = function () { V.stop(); status(''); };

  // ---------- init ----------
  (async function init() {
    await fillSettings();
    var s = await chrome.storage.local.get(['lastSite', 'lastSpec']);
    if (s.lastSite) { site = s.lastSite; $('code').value = site; $('siteSpec').value = s.lastSpec || ''; setTimeout(function () { renderPreview(site); }, 50); }
    renderTasks();
  })();
})();
