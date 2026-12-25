#!/usr/bin/env python3
"""Generate WordPress block-markup source for the 13th Chamber Codex Memory Bank pages."""
import html, json, re
from pathlib import Path

SRC = Path("/workspace/qai2-codex-evolve-pkg/nexus-platform/qai2-codex-evolve/knowledge/breakthrough_codex_cards.json")
OUT = Path("/workspace/qai2-codex-evolve-pkg/nexus-platform/qai2-codex-evolve/wordpress-memory")
BASE = "https://13thchamberllc.com/"
OUT.mkdir(parents=True, exist_ok=True)
cards = json.loads(SRC.read_text(encoding="utf-8"))["cards"]
by_id = {c["id"]: c for c in cards}

SHARDS = [
    ("codex-memory-core-framework", "Codex Memory: Core Framework, Pi-Phase Field, Fibonacci/Phi & Codex Lagrangian",
     "Core Framework, Pi-Phase Field, Fibonacci/Phi & Codex Lagrangian",
     "The proposed Universal Codex framework: figure-eight knot topology, the pi-phase field, Fibonacci / golden-ratio scaling, the Codex Number, the Codex Lagrangian, the UC constant, and pi representations.",
     ["bc-01", "bc-02", "bc-03", "bc-04", "bc-05", "bc-22"]),
    ("codex-memory-muon-navier-stokes", "Codex Memory: Muon g-2, Neutron Lifetime & Navier-Stokes Tests",
     "Muon g-2, Neutron Lifetime & Navier-Stokes Tests",
     "Reference values, Codex forecasts, source inconsistencies, the neutron lifetime proposal, and the reported Navier-Stokes circuit test.",
     ["bc-06", "bc-07", "bc-08", "bc-09", "bc-12"]),
    ("codex-memory-ibm-hardware-qbinary", "Codex Memory: IBM Quantum Hardware Evidence, Qbinary / QSAM & Defensive Concepts",
     "IBM Quantum Hardware Evidence, Qbinary / QSAM & Defensive Concepts",
     "Reported and logged IBM Quantum hardware runs, job records, the February 2026 test suite, and the Qbinary / QSAM / Ghost Qubit defensive concepts.",
     ["bc-10", "bc-13", "bc-14", "bc-15", "bc-16", "bc-17", "bc-19", "bc-20", "bc-23"]),
    ("codex-memory-protocols-boundaries", "Codex Memory: Open Protocols (LIGO/Voyager), Validation Boundaries & Audit Notes",
     "Open Protocols (LIGO/Voyager), Validation Boundaries & Audit Notes",
     "Proposed open-data validation tracks (LIGO, Voyager, black-hole entropy), the validation boundary and guardrails, explicit non-claims, and audit caveats.",
     ["bc-11", "bc-18", "bc-21", "bc-24", "bc-25", "bc-26", "bc-27", "bc-28"]),
    ("codex-memory-perplexity-archive", "Codex Memory: Research Archive (Evolution Runs, Evidence Addendum, IBM Job Audits & QAI Bridge)",
     "Research Archive: Evolution Runs, Evidence Addendum, IBM Job Audits & QAI Bridge",
     "Knowledge distilled from the 13th Chamber quantum data breakthrough research archive: Page-Wootters and QSAM encoding audits, evidence-addendum inventories, transcribed IBM Torino job counts with corrections, source inconsistencies, and non-clinical status records.",
     ["px-%02d" % i for i in range(1, 15)]),
]
used = [i for s in SHARDS for i in s[4]]
assert sorted(used) == sorted(by_id) and len(used) == len(set(used)), (len(used), set(by_id) - set(used))

LEVELS = [
    ("Scope / validation rule", r"methodological rule|scope statement|validation criteria|governs how"),
    ("Audit note / caveat", r"inconsisten|conflicting|caveat|never be repeated|must never"),
    ("Proposed protocol", r"proposed protocol|protocol"),
    ("Reported hardware run", r"hardware|logged|ibm|job"),
    ("Reference values", r"reference|published experimental"),
    ("Proposal / conjecture", r"proposal|conjecture|speculative|definition|asserted|claimed|architecture|framework|alternative"),
]
def level(ceiling):
    t = ceiling.lower()
    for name, pat in LEVELS:
        if re.search(pat, t):
            return name
    return "Unverified claim"

E = lambda s: html.escape(str(s), quote=True)

def p(text, **kw):
    return f"<!-- wp:paragraph -->\n<p>{text}</p>\n<!-- /wp:paragraph -->"

def h(text, lvl=2):
    attr = "" if lvl == 2 else f' {{"level":{lvl}}}'
    tag = f"h{lvl}"
    return f'<!-- wp:heading{attr} -->\n<{tag} class="wp-block-heading">{text}</{tag}>\n<!-- /wp:heading -->'

def lst(items):
    li = "\n".join(f"<!-- wp:list-item -->\n<li>{i}</li>\n<!-- /wp:list-item -->" for i in items)
    return f"<!-- wp:list -->\n<ul class=\"wp-block-list\">{li}</ul>\n<!-- /wp:list -->"

def group_open(bg, fg, extra_class=""):
    cls = (" " + extra_class) if extra_class else ""
    return (f'<!-- wp:group {{"style":{{"color":{{"background":"{bg}","text":"{fg}"}},"spacing":{{"padding":{{"top":"1.25rem","bottom":"1.25rem","left":"1.25rem","right":"1.25rem"}}}},"border":{{"radius":"10px"}}}},"layout":{{"type":"constrained"}}}} -->\n'
            f'<div class="wp-block-group has-text-color has-background{cls}" style="border-radius:10px;color:{fg};background-color:{bg};padding-top:1.25rem;padding-right:1.25rem;padding-bottom:1.25rem;padding-left:1.25rem">')
GROUP_CLOSE = "</div>\n<!-- /wp:group -->"

def json_pre(cls, obj, elem_id=None):
    payload = json.dumps(obj, ensure_ascii=False, indent=1).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    idattr = f' id="{elem_id}"' if elem_id else ""
    return f'<!-- wp:html -->\n<pre{idattr} class="{cls}" style="white-space:pre-wrap;word-break:break-word;font-size:0.75rem;opacity:0.85">{E(payload)}</pre>\n<!-- /wp:html -->'

LEGEND = [
    "<strong>Proposal / conjecture</strong>: a mathematical or physical idea. Not derived or independently confirmed.",
    "<strong>Reported hardware run</strong>: an IBM Quantum circuit outcome as reported by the author. It tests circuits, not physical theories, unless stated otherwise.",
    "<strong>Reference values</strong>: published experimental or theory values quoted for benchmarking. Not Codex results.",
    "<strong>Proposed protocol</strong>: a test plan. No Codex result has passed it yet.",
    "<strong>Audit note / caveat</strong>: a documented inconsistency or a warning about how a claim may be repeated.",
    "<strong>Scope / validation rule</strong>: a limit on how every other card may be interpreted.",
]

def card_block(c):
    lvl = level(c["claim_ceiling"])
    parts = [group_open("#111827", "#e5e7eb", "qai2-codex-card")]
    parts.append(h(f'{E(c["id"])} &middot; {E(c["title"])}', 3))
    parts.append(p(f'<strong>Card ID:</strong> <code>{E(c["id"])}</code> &nbsp;|&nbsp; <strong>Topic:</strong> {E(c["topic"])}'))
    parts.append(p(f'<strong>Claim ceiling ({E(lvl)}):</strong> <mark style="background-color:#fde68a;color:#111827" class="has-inline-color">{E(c["claim_ceiling"])}</mark>'))
    parts.append(p(f'<strong>Insight (read only within the claim ceiling above):</strong> {E(c["insight"])}'))
    parts.append(p(f'<strong>Related topics:</strong> {E(", ".join(c.get("topics", [])))}'))
    parts.append(p(f'<strong>Source:</strong> {E(c["source"])}'))
    parts.append(GROUP_CLOSE)
    return "\n\n".join(parts)

manifest = {"index": None, "shards": []}
for slug, title, short, desc, ids in SHARDS:
    scards = [dict(by_id[i], shard=slug) for i in ids]
    body = [group_open("#0b1020", "#e5e7eb", "qai2-codex-shard")]
    body.append(p(f'<a href="{BASE}codex-memory-bank/">&larr; 13th Chamber Codex Memory Bank (index)</a>'))
    body.append(h(E(short), 2))
    body.append(p(E(desc)))
    body.append(p(f'<strong>{len(scards)} knowledge cards.</strong> Every card carries its own <strong>claim ceiling</strong>. Hypotheses, proposals, and author-reported runs are <strong>not</strong> proven facts; read each insight only within the limit stated in its claim ceiling.'))
    body.append(GROUP_CLOSE)
    for c in scards:
        body.append(card_block(c))
    body.append(h("Machine-readable card data", 3))
    body.append(p("The block below holds the same cards as JSON for the local qai2-codex-evolve memory sync. Cards synced from it still pass the claim-ceiling gate."))
    body.append(json_pre("qai2-codex-cards qai2-codex-cards-json", {"schema": "qai2-codex-evolve knowledge cards v1", "shard": slug, "card_count": len(scards), "cards": scards}))
    body.append(p(f'<a href="{BASE}codex-memory-bank/">&larr; Back to the Codex Memory Bank index</a>'))
    content = "\n\n".join(body)
    (OUT / f"{slug}.html").write_text(content, encoding="utf-8")
    manifest["shards"].append({"slug": slug, "title": title, "short": short, "url": f"{BASE}{slug}/", "card_ids": ids, "card_count": len(ids)})

# index
idx = [group_open("#0b1020", "#e5e7eb", "qai2-codex-index-intro")]
idx.append(h("13th Chamber Codex Memory Bank", 2))
idx.append(p("This memory bank publishes the 13th Chamber Quantum Breakthrough Codex as structured, claim-ceiling-labelled knowledge cards. It is a public, readable copy of the memory that the local qai2-codex-evolve system can sync with <code>python evolve_codex.py --sync-wp-codex --strict-ceiling</code>."))
idx.append(p(f"<strong>Total cards: {len(cards)}</strong>, split across {len(SHARDS)} topic shard pages."))
idx.append(GROUP_CLOSE)
idx.append(h("How the memory bank is organized", 2))
idx.append(lst([
    "<strong>Index page (this page):</strong> describes the layout, links every shard, and carries a machine-readable list of shard URLs.",
    "<strong>Topic shards:</strong> each shard page shows its cards for human readers (card ID, title, topic, claim ceiling, insight, source) and embeds the same cards as JSON.",
    "<strong>Sync:</strong> the local sync reads this index, follows shard links on 13thchamberllc.com only, parses each embedded card block, and ingests every card through the claim-ceiling gate. Cards without a claim ceiling are quarantined, never promoted.",
    "<strong>Source backup:</strong> the block source of every page here is kept in the nexus-platform repository under <code>qai2-codex-evolve/wordpress-memory/</code>.",
]))
idx.append(h("Claim ceiling legend", 2))
idx.append(p("Each card states the strongest claim its sources support. The short label in each card is a reading aid; the full claim-ceiling text on the card is authoritative."))
idx.append(lst(LEGEND))
idx.append(h("How to read these claims", 2))
idx.append(lst([
    "Mathematical proposal or conjecture: the Codex Number, Chainmail Model, Codex Lagrangian, UC constant, Trinity identity, 23-Operator, Ghost Qubit.",
    "Classical computation or simulation: encoding formulas, circuit designs, reported speedups without baselines.",
    "Logged IBM Quantum hardware run: circuit output statistics for specific job IDs, which test circuits, not physical theories.",
]))
idx.append(p("The Pi Universal Codex is a proposed architecture, not a validated physical theory. A finished IBM job or a concentrated histogram is not evidence for black-hole physics, particle anomalies, fluid regularity, or a universal law."))
idx.append(h("Topic shards", 2))
rows = []
for s in manifest["shards"]:
    rows.append(f'<strong><a href="{s["url"]}">{E(s["short"])}</a></strong> ({s["card_count"]} cards: {", ".join(s["card_ids"])})')
idx.append(lst(rows))
idx.append(h("Machine-readable shard index", 3))
index_json = {"schema": "qai2-codex-memory-bank index v1", "title": "13th Chamber Codex Memory Bank",
              "total_cards": len(cards), "shards": [{"slug": s["slug"], "title": s["short"], "url": s["url"], "card_count": s["card_count"], "card_ids": s["card_ids"]} for s in manifest["shards"]]}
idx.append(json_pre("qai2-codex-index", index_json, "qai2-codex-index"))
content = "\n\n".join(idx)
(OUT / "codex-memory-bank.html").write_text(content, encoding="utf-8")
manifest["index"] = {"slug": "codex-memory-bank", "title": "13th Chamber Codex Memory Bank", "url": f"{BASE}codex-memory-bank/"}
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
print("ok", len(cards))
