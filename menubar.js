/* Nexus · controls menu
 * Puts every control directly under the NEXUS header, grouped and compact,
 * instead of scattering bars around the composer. Other modules register their
 * buttons here with NexusMenu.add().
 */
(function () {
  'use strict';
  var panel = null, body = null, groups = {};

  function el(t, s, x) { var n = document.createElement(t); if (s) n.setAttribute('style', s); if (x != null) n.textContent = x; return n; }
  var BTN = 'background:rgba(255,255,255,.05);border:1px solid #2e2e46;color:#cfcfe0;font:600 12px/1 system-ui,sans-serif;padding:8px 11px;border-radius:8px;cursor:pointer';
  var LBL = 'color:#5f5f78;font-size:9.5px;letter-spacing:.16em;font-weight:700;margin:0 6px 0 0;min-width:34px';

  function mount() {
    if (panel) return panel;
    var gear = document.getElementById('gear');
    var row = gear ? (gear.closest('header') || gear.parentElement.parentElement || gear.parentElement) : null;

    panel = el('div', 'margin:8px 12px 0;padding:9px 11px;background:rgba(15,15,24,.92);border:1px solid #242438;border-radius:12px;font-family:ui-sans-serif,system-ui,sans-serif');
    panel.id = 'nexus-menu';

    var head = el('div', 'display:flex;align-items:center;justify-content:space-between;cursor:pointer');
    head.appendChild(el('div', 'color:#22d3ee;font-size:10px;letter-spacing:.18em;font-weight:800', 'NEXUS · CONTROLS'));
    var caret = el('div', 'color:#5f5f78;font-size:11px', '▾');
    head.appendChild(caret);
    body = el('div', 'display:flex;flex-direction:column;gap:5px;margin-top:8px');
    head.onclick = function () {
      var open = body.style.display !== 'none';
      body.style.display = open ? 'none' : 'flex';
      caret.textContent = open ? '▸' : '▾';
    };
    panel.appendChild(head);
    panel.appendChild(body);

    if (row && row.parentElement) row.insertAdjacentElement('afterend', panel);
    else document.body.insertBefore(panel, document.body.firstChild);
    return panel;
  }

  function add(group, label, fn, title) {
    mount();
    var key = group || 'ACTIONS';
    var line = groups[key];
    if (!line) {
      line = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px');
      line.appendChild(el('span', LBL, key));
      groups[key] = line;
      body.appendChild(line);
    }
    var b = el('button', BTN, label);
    b.type = 'button';
    if (title) b.title = title;
    b.onclick = function (e) { e.preventDefault(); fn(); };
    line.appendChild(b);
    return b;
  }

  window.NexusMenu = { add: add, mount: mount, get panel() { return panel; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  setTimeout(mount, 900);
  setTimeout(mount, 2200);
})();
