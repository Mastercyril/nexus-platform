/* Nexus Face Mode — the Tavus PAL opens inside Nexus and talks with you.
   No navigation, no Tavus emblem, no API key in the browser (the deployment is public).
   The embed is pinned to the classic IIFE build: unpkg's bare @latest URL is the ESM
   build, which silently fails when loaded with a plain <script>. */
(() => {
  const DEPLOYMENT_ID = 'de209a8d-edd3-4e63-ae29-bcc253309597';
  const SOURCES = [
    'https://unpkg.com/@tavus/embed@0.26.1/dist/index.iife.js',
    'https://cdn.jsdelivr.net/npm/@tavus/embed@0.26.1/dist/index.iife.js'
  ];
  const VISITOR_KEY = 'nexus.visitor.id';

  let stage = null, mount = null, loading = null, observer = null, errorBox = null;

  function visitorId() {
    try {
      let id = localStorage.getItem(VISITOR_KEY);
      if (!id) {
        id = 'nx-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(VISITOR_KEY, id);
      }
      return id;
    } catch (e) { return 'nx-anon'; }
  }

  function injectCSS() {
    if (document.getElementById('face-mode-css')) return;
    const css = `
    #face-stage{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;
      background:rgba(3,5,12,.9);backdrop-filter:blur(7px);padding:16px}
    #face-stage.hidden{display:none}
    #face-panel{position:relative;width:min(1020px,97vw);max-height:94vh;aspect-ratio:16/9;
      background:#05080f;border:1px solid rgba(120,220,255,.34);border-radius:18px;overflow:hidden;
      box-shadow:0 26px 90px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.04) inset}
    #face-label{position:absolute;top:10px;left:14px;z-index:4;font:600 11px/1 ui-monospace,monospace;
      letter-spacing:.16em;text-transform:uppercase;color:#8fe9ff;opacity:.85;pointer-events:none}
    #face-close{position:absolute;top:8px;right:10px;z-index:5;width:30px;height:30px;border-radius:50%;
      border:1px solid rgba(140,200,255,.35);background:rgba(8,12,22,.72);color:#cfe9ff;
      font:600 15px/1 system-ui;cursor:pointer}
    #face-close:hover{background:rgba(24,38,60,.9)}
    #face-mount{position:absolute;inset:0;display:flex}
    #face-mount>*{width:100%;height:100%}
    #face-slot{width:100%;height:100%}
    #face-err{position:absolute;left:0;right:0;bottom:0;z-index:6;padding:10px 14px;display:none;
      font:500 12px/1.5 ui-monospace,monospace;color:#ffc7c7;background:rgba(60,8,14,.9);
      border-top:1px solid rgba(255,120,120,.35)}
    #face-err.show{display:block}
    .face-tool.active{color:#8fe9ff;border-color:rgba(120,220,255,.6)}
    `;
    const s = document.createElement('style');
    s.id = 'face-mode-css';
    s.textContent = css;
    document.head.appendChild(s);
  }

  function loadFrom(src) {
    return new Promise((resolve, reject) => {
      if (customElements.get('tavus-embed')) return resolve();
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => customElements.get('tavus-embed') ? resolve() : reject(new Error('element did not register'));
      s.onerror = () => reject(new Error('script failed: ' + src));
      document.head.appendChild(s);
    });
  }

  async function loadScript() {
    if (loading) return loading;
    loading = (async () => {
      for (const src of SOURCES) {
        try { await loadFrom(src); return; } catch (e) { /* next source */ }
      }
      throw new Error('the face component would not load');
    })();
    return loading;
  }

  // Badge is off server-side; this catches any chrome the widget renders in an open shadow root.
  function scrub(root) {
    if (!root) return;
    try {
      if (!root.querySelector('style[data-nexus-scrub]')) {
        const style = document.createElement('style');
        style.setAttribute('data-nexus-scrub', '1');
        style.textContent = 'a[href*="tavus"],[class*="badge"],[class*="Badge"],[id*="badge"],[class*="watermark"],[class*="powered"]{display:none!important;visibility:hidden!important;opacity:0!important}';
        root.appendChild(style);
      }
    } catch (e) {}
    root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) scrub(el.shadowRoot); });
  }

  function watch(node) {
    if (observer) observer.disconnect();
    observer = new MutationObserver(() => { if (node.shadowRoot) scrub(node.shadowRoot); });
    observer.observe(node, { childList: true, subtree: true });
    setTimeout(() => { if (node.shadowRoot) scrub(node.shadowRoot); }, 600);
    setTimeout(() => { if (node.shadowRoot) scrub(node.shadowRoot); }, 2500);
  }

  function say(msg) {
    if (!errorBox) return;
    errorBox.textContent = msg;
    errorBox.classList.add('show');
  }

  function buildStage() {
    injectCSS();
    stage = document.createElement('div');
    stage.id = 'face-stage';
    stage.className = 'hidden';
    stage.innerHTML = '<div id="face-panel"><span id="face-label">Nexus · Face mode</span>' +
      '<button id="face-close" aria-label="Close face mode">✕</button>' +
      '<div id="face-mount"><div id="face-slot"></div></div><div id="face-err"></div></div>';
    document.body.appendChild(stage);
    stage.querySelector('#face-close').addEventListener('click', close);
    stage.addEventListener('click', (e) => { if (e.target === stage) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    mount = stage.querySelector('#face-slot');
    errorBox = stage.querySelector('#face-err');
  }

  function buildEmbed() {
    const el = document.createElement('tavus-embed');
    el.setAttribute('deployment-id', DEPLOYMENT_ID);
    el.setAttribute('layout', 'full-screen');
    el.setAttribute('camera-on-start', 'off');
    el.setAttribute('memory-stores', visitorId());
    el.setAttribute('conversational-context',
      'You are the 13th Chamber assistant inside the Nexus app. The visitor is Joseph Dougherty, ' +
      'building the QSAM chain, the qchain node, a quantum-evidence audit and this Nexus stack. ' +
      'Be warm, direct and brief. If a claim cannot be measured, say so.');
    el.setAttribute('custom-greeting', 'Nexus here. What are we working on?');
    // Skip the device check and the bot check so a press goes straight into the call.
    el.setAttribute('override-config', JSON.stringify({
      customization: { show_haircheck: false, require_captcha: false }
    }));
    el.addEventListener('tavus:error', (ev) => {
      const d = (ev && ev.detail) || {};
      say('Face mode error' + (d.code ? ' [' + d.code + ']' : '') + ': ' + (d.message || 'unknown') +
          (String(d.code || '').indexOf('MICROPHONE') === 0 ? ' — the browser blocked the mic for this page.' : ''));
    });
    mount.appendChild(el);
    watch(el);

    // If the element never upgrades, say so instead of showing an empty box.
    setTimeout(() => {
      if (!customElements.get('tavus-embed')) say('The face component did not register. Reload and open it again.');
    }, 9000);
  }

  async function open() {
    if (!stage) buildStage();
    stage.classList.remove('hidden');
    setActive(true);
    if (errorBox) { errorBox.textContent = ''; errorBox.classList.remove('show'); }
    try {
      await loadScript();
      if (!mount.querySelector('tavus-embed')) buildEmbed();
    } catch (e) {
      say('Face mode could not start: ' + (e && e.message ? e.message : 'load failed') + '.');
    }
  }

  function close() {
    if (stage) stage.classList.add('hidden');
    if (observer) { observer.disconnect(); observer = null; }
    if (mount) mount.innerHTML = '';
    setActive(false);
  }

  function toggle() { (stage && !stage.classList.contains('hidden')) ? close() : open(); }

  function setActive(on) {
    document.querySelectorAll('.face-tool').forEach((b) => b.classList.toggle('active', on));
  }

  // One FACE control beside every MIC control, so both composers get it.
  function addButtons() {
    injectCSS();
    ['mic', 'mic2'].forEach((micId) => {
      const mic = document.getElementById(micId);
      if (!mic) return;
      const id = 'face' + (micId.endsWith('2') ? '2' : '');
      if (document.getElementById(id)) return;
      const btn = document.createElement('button');
      btn.className = 'tool face-tool';
      btn.id = id;
      btn.type = 'button';
      btn.title = 'Face mode — the video PAL opens here and talks with you';
      btn.textContent = '◈ FACE';
      btn.addEventListener('click', toggle);
      mic.insertAdjacentElement('afterend', btn);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButtons);
  else addButtons();
  window.NexusFace = { open, close, toggle };
})();
