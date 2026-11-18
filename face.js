/* Nexus · Face to face with Q.
 * Purely additive: adds one small button to the chat composer and a full-screen overlay.
 * Nothing in the existing chat, memory, upload, quantum or warm-ping code is touched.
 * Internal: the video call is the user's own PAL deployment (embed web component),
 * loaded lazily only when the button is pressed; the element is ended and removed on close. */
(function () {
  'use strict';
  if (window.__nexusFace) return;
  window.__nexusFace = true;

  var DEPLOYMENT_ID = 'de209a8d-edd3-4e63-ae29-bcc253309597';
  var EMBED_SRC = 'https://unpkg.com/@tavus/embed@0.26.1';
  var TITLE = 'Face to face with Q';
  var loading = null;
  var overlay = null;
  var el = null;

  function loadEmbed() {
    if (window.customElements && customElements.get('tavus-embed')) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = EMBED_SRC;
      s.async = true;
      s.onload = function () {
        if (customElements.get('tavus-embed')) return resolve();
        customElements.whenDefined('tavus-embed').then(resolve);
      };
      s.onerror = function () { loading = null; reject(new Error('Q could not load. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function css() {
    if (document.getElementById('nx-face-style')) return;
    var st = document.createElement('style');
    st.id = 'nx-face-style';
    st.textContent =
      '#nx-face-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;' +
      'background:radial-gradient(ellipse at 50% 30%,rgba(47,111,120,.18),transparent 60%),#07080c;color:#e6e8f0;' +
      'font-family:inherit;animation:nxFaceIn .18s ease-out}' +
      '@keyframes nxFaceIn{from{opacity:0}to{opacity:1}}' +
      '#nx-face-bar{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;' +
      'border-bottom:1px solid rgba(43,53,80,.6);background:rgba(16,19,27,.7);backdrop-filter:blur(8px)}' +
      '#nx-face-title{font-size:14px;letter-spacing:.04em;color:#9ec4c8}' +
      '#nx-face-close{width:34px;height:34px;border-radius:50%;border:1px solid #2b3550;background:transparent;' +
      'color:#e6e8f0;cursor:pointer;display:flex;align-items:center;justify-content:center}' +
      '#nx-face-close:hover{background:rgba(240,104,104,.15);border-color:#f06868}' +
      '#nx-face-close svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}' +
      '#nx-face-stage{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;padding:12px}' +
      '#nx-face-box{width:100%;height:100%;max-width:1280px;border-radius:14px;overflow:hidden}' +
      '#nx-face-box tavus-embed{display:block;width:100%;height:100%}' +
      '#nx-face-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#848d9f;font-size:14px;pointer-events:none}' +
      '#face.c-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}';
    document.head.appendChild(st);
  }

  function msg(text) {
    var m = overlay && overlay.querySelector('#nx-face-msg');
    if (m) { m.textContent = text || ''; m.style.display = text ? 'flex' : 'none'; }
  }

  function renameMediaSession() {
    try {
      if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: TITLE, artist: 'Nexus · 13th Chamber' });
      }
    } catch (e) {}
  }

  function open() {
    if (overlay) return;
    css();
    overlay = document.createElement('div');
    overlay.id = 'nx-face-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', TITLE);
    overlay.innerHTML =
      '<div id="nx-face-bar"><div id="nx-face-title">' + TITLE + '</div>' +
      '<button type="button" id="nx-face-close" aria-label="Close and return to chat" title="Close and return to chat">' +
      '<svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg></button></div>' +
      '<div id="nx-face-stage"><div id="nx-face-box"></div><div id="nx-face-msg">Connecting to Q…</div></div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#nx-face-close').addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);

    loadEmbed().then(function () {
      if (!overlay) return;
      el = document.createElement('tavus-embed');
      el.setAttribute('deployment-id', DEPLOYMENT_ID);
      el.setAttribute('layout', 'full-screen');
      el.setAttribute('override-config', JSON.stringify({ branding: { hide_tavus_badge: true } }));
      el.addEventListener('tavus:ready', function () { msg(''); });
      el.addEventListener('tavus:conversation-started', function () { msg(''); renameMediaSession(); setTimeout(renameMediaSession, 1500); });
      el.addEventListener('tavus:conversation-ended', function () { renameMediaSession(); });
      el.addEventListener('tavus:error', function (e) {
        var d = (e && e.detail) || {};
        console.warn('[nexus-face]', d.code || '', d.message || '');
      });
      overlay.querySelector('#nx-face-box').appendChild(el);
      setTimeout(function () { msg(''); }, 4000);
    }).catch(function (err) { msg(err.message); });
  }

  function teardown(node) {
    if (!node) return;
    var done = false;
    function finish() {
      if (done) return; done = true;
      try { node.destroy && node.destroy(); } catch (e) {}
      try { node.remove(); } catch (e) {}
    }
    try {
      var p = node.endConversation && node.endConversation();
      if (p && typeof p.then === 'function') { p.then(finish, finish); setTimeout(finish, 2500); }
      else finish();
    } catch (e) { finish(); }
  }

  function close() {
    document.removeEventListener('keydown', onKey, true);
    var node = el, ov = overlay;
    el = null; overlay = null;
    if (ov) ov.style.display = 'none';
    teardown(node);
    setTimeout(function () { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); }, 2600);
    try { if ('mediaSession' in navigator) navigator.mediaSession.metadata = null; } catch (e) {}
    var b = document.getElementById('face');
    if (b) b.focus();
  }

  function onKey(e) { if (e.key === 'Escape' && overlay) { e.stopPropagation(); close(); } }

  // end any live call if the tab is closed or navigated away
  window.addEventListener('pagehide', function () { if (el) { try { el.endConversation && el.endConversation(); } catch (e) {} } });

  function addButton() {
    if (document.getElementById('face')) return;
    var pill = document.querySelector('.composer-area .pill');
    if (!pill) return;
    css();
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'c-btn';
    b.id = 'face';
    b.setAttribute('aria-label', TITLE);
    b.title = TITLE;
    b.innerHTML = '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"></rect><polygon points="22 8 16 12 22 16 22 8"></polygon></svg>';
    b.addEventListener('click', function (e) { e.preventDefault(); open(); });
    var mic = document.getElementById('mic');
    if (mic && mic.parentNode === pill) pill.insertBefore(b, mic); else pill.appendChild(b);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
  else addButton();
  window.NexusFace = { open: open, close: close };
})();
