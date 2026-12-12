function escapeHTML(str: string) {
  return str
    .replace(/&/g, "\u0026amp;")
    .replace(/</g, "\u0026lt;")
    .replace(/>/g, "\u0026gt;")
    .replace(/"/g, "\u0026quot;");
}

function formatInline(s: string) {
  const codes: string[] = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => {
    codes.push(`<code class="rounded bg-white/10 px-1 py-0.5 text-[0.88em] text-accent">${c}</code>`);
    return `\uE000C${codes.length - 1}\uE001`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
    `<a href="${url}" target="_blank" rel="noopener noreferrer" class="text-accent underline underline-offset-2">${label}</a>`,
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(/\uE000C(\d+)\uE001/g, (_, idx) => codes[Number(idx)]);
  return s;
}

export function renderMarkdown(md: string) {
  if (!md) return "";
  let safe = escapeHTML(String(md).replace(/\r\n/g, "\n"));
  const blocks: string[] = [];
  safe = safe.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)(```|$)/g, (_, lang, code) => {
    const idx = blocks.length;
    blocks.push(
      `<div class="my-3 overflow-hidden rounded-xl border border-line bg-bg"><div class="flex items-center justify-between border-b border-line/80 px-3 py-1.5 text-[11px] text-muted"><span>${lang || "code"}</span></div><pre class="overflow-x-auto p-3 text-[13px] leading-relaxed"><code>${code.replace(/\n$/, "")}</code></pre></div>`,
    );
    return `\n\uE000B${idx}\uE001\n`;
  });
  const lines = safe.split("\n");
  let html = "";
  let inUl = false;
  let inOl = false;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      html += `<p class="mb-3 last:mb-0">${formatInline(para.join("<br>"))}</p>`;
      para = [];
    }
  };
  const closeLists = () => {
    if (inUl) {
      html += "</ul>";
      inUl = false;
    }
    if (inOl) {
      html += "</ol>";
      inOl = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      closeLists();
      continue;
    }
    const bMatch = line.match(/^\uE000B(\d+)\uE001$/);
    if (bMatch) {
      flushPara();
      closeLists();
      html += blocks[Number(bMatch[1])];
      continue;
    }
    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      flushPara();
      closeLists();
      const lvl = hMatch[1].length;
      const cls = lvl === 1 ? "text-xl" : lvl === 2 ? "text-lg" : "text-base";
      html += `<h${lvl} class="mb-2 mt-4 font-semibold text-fg ${cls}">${formatInline(hMatch[2])}</h${lvl}>`;
      continue;
    }
    const ulMatch = line.match(/^[-*]\s+(.*)$/);
    if (ulMatch) {
      flushPara();
      if (inOl) {
        html += "</ol>";
        inOl = false;
      }
      if (!inUl) {
        html += '<ul class="mb-3 list-disc pl-5">';
        inUl = true;
      }
      html += `<li class="mb-1">${formatInline(ulMatch[1])}</li>`;
      continue;
    }
    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      flushPara();
      if (inUl) {
        html += "</ul>";
        inUl = false;
      }
      if (!inOl) {
        html += '<ol class="mb-3 list-decimal pl-5">';
        inOl = true;
      }
      html += `<li class="mb-1">${formatInline(olMatch[1])}</li>`;
      continue;
    }
    closeLists();
    para.push(raw);
  }
  flushPara();
  closeLists();
  return html;
}
