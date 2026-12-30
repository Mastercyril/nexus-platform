# QAI2 Continuity

Keep this folder private. The portable edition includes your imported archive
receipts under **memory/approved**. The public repository contains only the
runner and existing public Codex cards. No raw IBM payloads or API keys are
needed for recall.

## Start

Use Python 3.10 or later with SQLite and a running local [Ollama](https://ollama.com/download).
Unzip the whole folder, then open **qai2-codex-evolve**. On Windows double-click
**Start-Q.cmd**. On Linux or macOS use:

```sh
python3 continuity.py --home memory --build --chat
```

The first launch may download the original 2 GB QAI2 base. The launcher creates
the local tag `qai2-codex-evolve:continuity` using [Ollama's create API](https://docs.ollama.com/api/create).
It does not replace the base or upload any model. The tag shares its base weights.
No new API subscription is needed. Local storage, electricity, Internet and any
separate hardware account limits still apply.

## Memory and evidence

- Use the launcher, not bare `ollama run`, for durable retrieval. Ask a question or
  enter `/recall` followed by a topic or full IBM job ID. Use `/bye` to quit.
  Exact archive IDs override keyword matching. An archive readout is the record;
  any generated interpretation is secondary. Source matches are not proof.
- Keep up to four parts of a complex question separate with semicolons. The runner
  searches each part and interleaves up to four distinct excerpts. This bounded
  design draws on [external context decomposition](https://arxiv.org/abs/2512.24601);
  it does not run generated programs or claim the paper's performance.
- To teach Q, put a reviewed UTF-8 JSON file in `memory/approved`. Use a list of
  objects with the strings `topic`, `insight`, `source`, and `claim_ceiling` (what the
  source does not establish). Use the bundled knowledge cards as format references.
  New files are indexed automatically at launch and between questions. Replaced
  or removed files retire their old excerpts from retrieval; this is not secure
  erasure. Only put approved material here. Source labels are not authentication.
  Responses are never automatically promoted to evidence. The SQLite database
  stays in `memory`; preserve the folder across upgrades and use a separate one
  per user. Do not run two writers against the same folder.
- For offline review of another trusted export, run
  `python continuity.py --home memory --audit PATH_TO_RAW_JOB_EXPORTS`.
  Requires single-PUB job-ID result JSON and matching saved count dictionaries.
  Completed backend metadata must agree with the job ID if present. Missing
  metadata stays unconfirmed. It never submits jobs or combines bases.
- In the Nexus website open **Options > Memory bank**, choose **Import receipt JSON**
  and select the archive JSON in `memory/approved`. Enter `/record` and the full
  IBM job ID. Lookup stays local to this browser. A new file must be imported
  manually. The browser does not connect to your computer or run the local model.
