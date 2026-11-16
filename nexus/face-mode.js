/* Nexus Face Mode — the Tavus video PAL opens inside the Nexus screen.
   No navigation, no Tavus emblem, no keys in the browser (the deployment is public). */
(() => {
  const DEPLOYMENT_ID = 'de209a8d-edd3-4e63-ae29-bcc253309597';
  const SCRIPT_SRC = 'https://unpkg.com/@tavus/embed@latest';
  let stage = null, mount = null, scriptPromise = null, observer = null;

  function injectCSS() {
    if (document.getElementById('face-mode-css')) return;
    const css = `
    #face-stage{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;
      background:rgba(4,6,14,.82);backdrop-filter:blur(6px);padding:18px}
    #face-stage.hidden{display:none}
    #face-panel{position:relative;width:min(980px,96vw);max-height:92vh;aspect-ratio:16/9;
      background:#070a12;border:1px solid rgba(120,220,255,.32);border-radius:18px;overflow:hidden;
      box-shadow:0 24px 80px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.04) inset}
    #face-label{position:absolute;top:10px;left:14px;z-index:3;font:600 11px/1 ui-monospace,monospace;
      letter-spacing:.16em;text-transform:uppercase;color:#8fe9ff;opacity:.85;pointer-events:none}
    #face-close{position:absolute;top:8px;right:10px;z-index:3;width:30px;height:30px;border-radius:50%;
      border:1px solid rgba(140,200,255,.35);background:rgba(8,12,22,.72);color:#cfe9ff;
      font:600 15px/1 system-ui;cursor:pointer}
    #face-close:hover{background:rgba(24,38,60,.9)}
    #face-mount{position:absolute;inset:0}
    #face-mount tavus-embed{width:100%;height:100%;display:block}
    .face-tool.active{color:#8fe9ff;border-color:rgba(120,220,255,.6)}
    `;
    const s = document.createElement('style');
    s.id = 'face-mode-css';
    s.textContent = css;
    document.head.appendChild(s);
  }

  function loadScript() {
    if (scriptPromise) return scriptPromise;
    scriptPromise = new Promise((resolve, reject) => {
      if (customElements.get('tavus-embed')) return resolve();
      const existing = document.querySelector(`script[src="${SCRIPT_SRC}"]`);
      if (existing) { existing.addEventListener('load', () => resolve()); return; }
      const s = document.createElement('script');
      s.src = SCRIPT_SRC; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('tavus embed failed to load'));
      document.head.appendChild(s);
    });
    return scriptPromise;
  }

  // The badge is disabled server-side; this is a second line of defence for any
  // "powered by" chrome the widget renders inside an open shadow root.
  function scrub(root) {
    if (!root) return;
    const kill = 'a[href*="tavus"],a[href*="tavus.io"],[class*="badge"],[class*="Badge"],[id*="badge"],[class*="watermark"],[class*="powered"]';
    try {
      const style = document.createElement('style');
      style.textContent = `${kill}{display:none!important;visibility:hidden!important;opacity:0!important}`;
      root.appendChild(style);
    } catch (e) {}
    root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) scrub(el.shadowRoot); });
  }

  function watch(node) {
    if (observer) observer.disconnect();
    observer = new MutationObserver(() => {
      if (node.shadowRoot) scrub(node.shadowRoot);
    });
    observer.observe(node, { childList: true, subtree: true });
  }

  function buildStage() {
    injectCSS();
    stage = document.createElement('div');
    stage.id = 'face-stage';
    stage.className = 'hidden';
    stage.innerHTML = `<div id="face-panel"><span id="face-label">Nexus · Face mode</span>
      <button id="face-close" aria-label="Close face mode">✕</button><div id="face-mount"></div></div>`;
    stage.addEventListener('click', (e) => { if (e.target === stage) close(); });
    document.body.appendChild(stage);
    stage.querySelector('#face-close').addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    mount = stage.querySelector('#face-mount');
  }

  async function open() {
    if (!stage) buildStage();
    stage.classList.remove('hidden');
    setActive(true);
    try {
      await loadScript();
      if (!mount.querySelector('tavus-embed')) {
        const embed = document.createElement('tavus-embed');
        embed.setAttribute('deployment-id', DEPLOYMENT_ID);
        mount.appendChild(embed);
        watch(embed);
      }
    } catch (e) {
      mount.innerHTML = '<p style="color:#ffb4b4;font:14px system-ui;padding:24px">Face mode could not start. Check the connection and open it again.</p>';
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
      if (!mic || document.getElementById('face' + (micId.endsWith('2') ? '2' : ''))) return;
      const btn = document.createElement('button');
      btn.className = 'tool face-tool';
      btn.id = 'face' + (micId.endsWith('2') ? '2' : '');
      btn.type = 'button';
      btn.title = 'Face mode — the 13th Chamber video PAL appears here and talks with you';
      btn.innerHTML = '◈ FACE';
      btn.addEventListener('click', toggle);
      mic.insertAdjacentElement('afterend', btn);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButtons);
  else addButtons();
  window.NexusFace = { open, close, toggle };
})();
