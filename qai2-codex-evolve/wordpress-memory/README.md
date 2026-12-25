# WordPress Codex Memory Bank (source backup)

Block-markup source of the public 13th Chamber Codex Memory Bank on 13thchamberllc.com, kept here so the repository backs the WordPress pages.

| Page | Live URL | Cards |
| --- | --- | --- |
| codex-memory-bank.html | https://13thchamberllc.com/codex-memory-bank/ | index (42 total) |
| codex-memory-core-framework.html | https://13thchamberllc.com/codex-memory-core-framework/ | 6 (bc-01..bc-05, bc-22) |
| codex-memory-muon-navier-stokes.html | https://13thchamberllc.com/codex-memory-muon-navier-stokes/ | 5 (bc-06..bc-09, bc-12) |
| codex-memory-ibm-hardware-qbinary.html | https://13thchamberllc.com/codex-memory-ibm-hardware-qbinary/ | 9 (bc-10, bc-13..bc-17, bc-19, bc-20, bc-23) |
| codex-memory-protocols-boundaries.html | https://13thchamberllc.com/codex-memory-protocols-boundaries/ | 8 (bc-11, bc-18, bc-21, bc-24..bc-28) |
| codex-memory-perplexity-archive.html | https://13thchamberllc.com/codex-memory-perplexity-archive/ | 14 (px-01..px-14) |

manifest.json lists the page slugs, titles, URLs, and card IDs. The pages are generated from ../knowledge/breakthrough_codex_cards.json by build_wordpress_memory.py in this folder.

## Machine-readable blocks
- The index page embeds a pre block with id "qai2-codex-index" listing the shard URLs and total card count.
- Each shard page embeds a pre block with class "qai2-codex-cards qai2-codex-cards-json" holding its cards (id, title, topic, topics, insight, claim_ceiling, source, shard).
- A pre block is used because WordPress.com keeps it verbatim on the public page. JSON is HTML-escaped inside it, and the characters <, >, & are written as JSON unicode escapes.

## Sync into local memory
    python evolve_codex.py --sync-wp-codex --strict-ceiling
    python evolve_codex.py --sync-web-memory https://13thchamberllc.com/codex-memory-core-framework/ --strict-ceiling

Every synced card passes the same claim-ceiling gate as --ingest-cards. In strict mode, if any web card lacks a claim ceiling, the sync stops before writing anything. Re-syncing is idempotent: existing cards count as duplicates.
