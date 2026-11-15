/* Nexus · options menu
 * A small "Options" control sitting under the NEXUS title at the top left. Closed
 * by default, it opens a compact grouped panel. The chat box and composer stay
 * exactly where they are.
 */
(function () {
  'use strict';
  var wrap = null, panel = null, list = null, toggle = null, groups = {};

  function el(t, s, x) { var n = document.createElement(t); if (s) n.setAttribute('style', s); if (x != null) n.textContent = x; return n; }
  var BTN = 'background:rgba(255,255,255,.05);border:1px solid #2e2e46;color:#cfcfe0;font:600 12px/1 system-ui,sans-serif;padding:8px 10px;border-radius:8px;cursor:pointer;text-align:left';
  var LBL = 'color:#5f5f78;font-size:9.5px;letter-spacing:.16em;font-weight:700;margin:6px 0 2px';

  function open(state) {
    if (!panel) return;
    panel.style.display = state ? 'block' : 'none';
    if (toggle) toggle.textContent = state ? 'Options ▴' : 'Options ▾';
    try { localStorage.setItem('nexus.menu', state ? 'open' : 'closed'); } catch (e) { }
  }

  function mount() {
    if (wrap) return wrap;
    var gear = document.getElementById('gear');
    var row = gear ? (gear.closest('header') || gear.parentElement.parentElement || gear.parentElement) : null;

    wrap = el('div', 'position:relative;margin:6px 14px 0;display:flex;justify-content:flex-start;z-index:60');
    wrap.id = 'nexus-menu-wrap';

    toggle = el('button', 'background:rgba(34,211,238,.10);border:1px solid #22d3ee;color:#22d3ee;font:700 11.5px/1 system-ui,sans-serif;letter-spacing:.1em;padding:7px 11px;border-radius:8px;cursor:pointer', 'Options ▾');
    toggle.type = 'button';
    toggle.id = 'nexus-menu-toggle';
    toggle.onclick = function (e) { e.preventDefault(); open(panel.style.display === 'none'); };

    panel = el('div', 'display:none;position:absolute;top:34px;left:0;width:min(320px,calc(100vw - 28px));max-height:60vh;overflow:auto;background:#0f0f18;border:1px solid #242438;border-radius:12px;padding:10px 11px;box-shadow:0 16px 40px rgba(0,0,0,.55)');
    panel.id = 'nexus-menu';
    list = el('div', 'display:flex;flex-direction:column;gap:5px');
    panel.appendChild(list);

    wrap.appendChild(toggle);
    wrap.appendChild(panel);

    if (row && row.parentElement) row.insertAdjacentElement('afterend', wrap);
    else document.body.insertBefore(wrap, document.body.firstChild);

    try { if (localStorage.getItem('nexus.menu') === 'open') open(true); } catch (e) { }
    return wrap;
  }

  function add(group, label, fn, title) {
    mount();
    var key = group || 'ACTIONS';
    var line = groups[key];
    if (!line) {
      line = el('div', 'display:flex;flex-direction:column;gap:5px');
      line.appendChild(el('div', LBL, key));
      groups[key] = line;
      list.appendChild(line);
    }
    var b = el('button', BTN, label);
    b.type = 'button';
    if (title) b.title = title;
    b.onclick = function (e) {
      e.preventDefault(); e.stopPropagation();
      fn();
      if (window.innerWidth < 640) open(false);
    };
    line.appendChild(b);
    return b;
  }

  window.NexusMenu = { add: add, mount: mount, open: open, get panel() { return panel; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  setTimeout(mount, 900);
  setTimeout(mount, 2200);
})();
