// Sandboxed preview page: receives generated HTML from the side panel and renders it (scripts allowed, extension APIs not).
window.addEventListener('message', function (e) {
  var d = e.data;
  if (!d || d.type !== 'nexus-preview' || typeof d.html !== 'string') return;
  document.open();
  document.write(d.html);
  document.close();
});
