// Nexus Agent service worker: side panel / app tab, page tools injection, context menus, scheduled tasks.
importScripts('lib/qai2-v18-sroute.js', 'lib/brain.js');
var B = self.NexusBrain;
var HAS_PANEL = !!(chrome.sidePanel && chrome.sidePanel.setPanelBehavior);

function setup() {
  if (HAS_PANEL) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
  if (chrome.contextMenus) {
    chrome.contextMenus.removeAll(function () {
      chrome.contextMenus.create({ id: 'nx-draw', title: 'Nexus Agent: Draw & write on this page', contexts: ['page', 'image', 'link'] });
      chrome.contextMenus.create({ id: 'nx-ask', title: 'Nexus Agent: Explain "%s"', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'nx-rewrite', title: 'Nexus Agent: Rewrite selection', contexts: ['selection'] });
      chrome.contextMenus.create({ id: 'nx-write', title: 'Nexus Agent: Write here...', contexts: ['editable'] });
    });
  }
  syncAlarms();
}
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
if (HAS_PANEL) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});

// Browsers without a side panel (Kiwi, Mises, other mobile Chromium): the icon opens Nexus Agent in a tab.
chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html?view=tab') });
});

async function ensurePageTools(tabId) {
  try {
    var pong = await chrome.tabs.sendMessage(tabId, { type: 'ping' });
    if (pong && pong.ok) return true;
  } catch (e) {}
  await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content.js'] });
  return true;
}

async function toPage(tabId, msg) {
  await ensurePageTools(tabId);
  return chrome.tabs.sendMessage(tabId, msg);
}

chrome.contextMenus && chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (!tab || tab.id == null) return;
  var msg = null;
  if (info.menuItemId === 'nx-draw') msg = { type: 'toolbar', on: true };
  else if (info.menuItemId === 'nx-ask') msg = { type: 'explain', text: info.selectionText || '' };
  else if (info.menuItemId === 'nx-rewrite') msg = { type: 'rewrite-selection', text: info.selectionText || '' };
  else if (info.menuItemId === 'nx-write') msg = { type: 'write-here' };
  if (msg) toPage(tab.id, msg).catch(function () {});
});

chrome.commands && chrome.commands.onCommand.addListener(function (cmd, tab) {
  if (cmd !== 'toggle-draw') return;
  var go = function (t) { if (t && t.id != null) toPage(t.id, { type: 'toolbar', toggle: true }).catch(function () {}); };
  if (tab) go(tab); else chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(function (r) { go(r[0]); });
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.type) return;
  if (msg.type === 'ask') {
    B.ask({ prompt: msg.prompt, history: msg.history, task: msg.task, mode: msg.mode })
      .then(function (r) { sendResponse({ ok: true, text: r.text, engine: r.engine, ms: r.ms, sroute: r.sroute || null }); })
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true;
  }
  if (msg.type === 'capture') {
    var win = sender.tab ? sender.tab.windowId : chrome.windows.WINDOW_ID_CURRENT;
    chrome.tabs.captureVisibleTab(win, { format: 'png' })
      .then(function (url) { sendResponse({ ok: true, url: url }); })
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true;
  }
  if (msg.type === 'to-page') {
    toPage(msg.tabId, msg.msg).then(function (r) { sendResponse(r || { ok: true }); })
      .catch(function (e) { sendResponse({ ok: false, error: 'Nexus Agent cannot reach this page (' + String((e && e.message) || e) + '). Browser pages like the settings and the extension store are off-limits.' }); });
    return true;
  }
  if (msg.type === 'tasks-changed') { syncAlarms().then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === 'run-task') { runTask(msg.id, true).then(function (r) { sendResponse(r); }); return true; }
});

// ---------- Scheduled tasks (chrome.alarms + chrome.storage.local) ----------
var PREFIX = 'nxtask:';
async function loadTasks() { var s = await chrome.storage.local.get('tasks'); return Array.isArray(s.tasks) ? s.tasks : []; }
async function saveTasks(t) { await chrome.storage.local.set({ tasks: t }); }

async function syncAlarms() {
  var tasks = await loadTasks();
  var all = await chrome.alarms.getAll();
  for (var a of all) if (a.name.indexOf(PREFIX) === 0) await chrome.alarms.clear(a.name);
  var now = Date.now();
  for (var t of tasks) {
    if (t.paused) continue;
    var every = Math.max(1, Number(t.every) || 60);
    var next = t.lastRun ? t.lastRun + every * 60000 : now + 60000;
    var delay = Math.max(0.5, (next - now) / 60000);
    chrome.alarms.create(PREFIX + t.id, { delayInMinutes: delay, periodInMinutes: every });
  }
}

chrome.alarms.onAlarm.addListener(function (alarm) {
  if (alarm.name.indexOf(PREFIX) === 0) runTask(alarm.name.slice(PREFIX.length), false);
});

function pageText(html) {
  return String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

var running = {};
async function runTask(id, manual) {
  if (running[id]) return { ok: false, error: 'Already running' };
  running[id] = true;
  try {
    var tasks = await loadTasks();
    var t = tasks.find(function (x) { return x.id === id; });
    if (!t) { await chrome.alarms.clear(PREFIX + id); return { ok: false, error: 'Task not found' }; }
    if (t.paused && !manual) return { ok: false, error: 'Paused' };
    var started = Date.now();
    var prompt = t.prompt;
    if (t.url) {
      try {
        var r = await fetch(t.url, { redirect: 'follow' });
        var txt = pageText(await r.text()).slice(0, 7000);
        prompt += '\n\nPAGE ' + t.url + ' (fetched ' + new Date().toISOString() + '):\n' + txt;
      } catch (e) { prompt += '\n\n(Could not read ' + t.url + ': ' + String((e && e.message) || e) + ')'; }
    }
    var last = (t.runs || [])[0];
    if (last && last.ok && t.compare) prompt += '\n\nPREVIOUS RESULT (say what changed):\n' + String(last.output).slice(0, 2500);
    var run = { at: started, ok: false, output: '', ms: 0, manual: !!manual };
    try {
      var res = await B.ask({ prompt: prompt, mode: t.mode, task: 'Scheduled Nexus Agent task "' + t.name + '". Do the task below right now and reply with the actual result itself (the content the user asked for), not a status message. Be clear and useful.' });
      run.ok = true; run.output = res.text.slice(0, 8000); run.engine = res.engine; run.ms = res.ms;
    } catch (e) { run.output = String((e && e.message) || e); run.ms = Date.now() - started; }
    tasks = await loadTasks();
    t = tasks.find(function (x) { return x.id === id; });
    if (!t) return { ok: false, error: 'Task deleted' };
    t.lastRun = started; t.runs = [run].concat(t.runs || []).slice(0, 20); t.unread = (t.unread || 0) + 1;
    await saveTasks(tasks);
    try {
      var unread = tasks.reduce(function (n, x) { return n + (x.unread || 0); }, 0);
      chrome.action.setBadgeBackgroundColor({ color: run.ok ? '#1f8f5f' : '#c0392b' });
      chrome.action.setBadgeText({ text: unread ? String(Math.min(unread, 99)) : '' });
    } catch (e) {}
    if (t.notify !== false && chrome.notifications) {
      try {
        chrome.notifications.create('nxrun-' + id + '-' + started, { type: 'basic', iconUrl: 'icons/icon128.png', title: 'Nexus Agent: ' + t.name + (run.ok ? ' done' : ' failed'), message: run.output.replace(/\s+/g, ' ').slice(0, 180) || 'Finished.' });
      } catch (e) {}
    }
    return { ok: run.ok, run: run };
  } finally { delete running[id]; }
}
