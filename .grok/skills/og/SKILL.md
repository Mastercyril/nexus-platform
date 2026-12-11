# OG Brand-asset pass

## Brand-asset pass:

Create the share card and banner, then run the brand check.

- **No `wait_tasks`, never `get_task_output`** for this pass.
- Keep the marker at `/workspace/.grok/og-pending`; it is stale after 10 minutes.
- Stage temporary files under `/workspace/.grok/`, never under `public/`.

Examples:

- `node scripts/write-atomic.mjs .grok/og.jpg.tmp public/og.jpg`
- `node scripts/write-atomic.mjs .grok/x-banner.jpg.tmp public/x-banner.jpg`
- `node scripts/write-atomic.mjs .grok/site.json.tmp src/lib/og/site.json`
- `node scripts/brand-check.mjs`
