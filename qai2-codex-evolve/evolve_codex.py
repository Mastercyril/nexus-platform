#!/usr/bin/env python3
"""qai2-codex-evolve learning loop (pure Python stdlib, $0, fully local).

Ollama model weights are frozen during chat, so "evolving" here means:
  1. ingest local notes (.md/.txt/.json) into candidate facts,
  2. quiz-verify each candidate against its source before it is retained,
  3. recall only the top-K verified facts relevant to the current prompt
     (topic-triggered; never a full memory dump) and inject them,
  4. export verified facts and Codex Q&A as instruction JSONL for periodic
     free local fine-tuning into a new Ollama tag.

Environment:
  OLLAMA_HOST      default http://localhost:11434
  QAI2_MODEL       default qai2-codex-evolve
  CODEX_MEMORY_DB  default ./codex_memory.db (next to this script)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import codex_math  # noqa: E402
from runtime_v22.claim_ceiling_memory import ClaimCeilingMemory, MemoryEntry, _sha256_id  # noqa: E402
from runtime_v22.negentropy_router import normalized_negentropy  # noqa: E402

DEFAULT_CLAIM_CEILING = (
    "Quiz-verified as grounded in its source text only; does not prove anything beyond that source."
)

DEFAULT_DB = os.environ.get("CODEX_MEMORY_DB", str(HERE / "codex_memory.db"))
OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://localhost:11434").rstrip("/")
QAI2_MODEL = os.environ.get("QAI2_MODEL", "qai2-codex-evolve")

STOPWORDS = set("""a an the and or but if then than of to in on at by for with from as is are was were be been being
it its this that these those i you he she we they me my your our their what which who whom whose how why when where
do does did done can could should would will shall may might must not no yes so such about into over under again
please tell explain show give say said there here also just very more most some any all each""".split())

SECRET_PATTERNS = [
    re.compile(r"\b(?:xai-|hf_)[A-Za-z0-9_-]{16,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"\b(sk|pk|rk)-[A-Za-z0-9_\-]{16,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"),
    re.compile(r"(?i)\b(api[_\- ]?key|secret|password|passwd|token|private[_\- ]?key|seed phrase|mnemonic)\b\s*[:=]\s*\S{6,}"),
]


def looks_secret(text: str) -> bool:
    return any(p.search(text) for p in SECRET_PATTERNS)


def normalize(text: str) -> str:
    text = text.replace("\u2212", "-").replace("\u00d7", "*").replace("\u00b7", "*")
    text = re.sub(r"\s+", " ", text)
    return text.strip().lower()


def stem(word: str) -> str:
    for suf in ("ing", "ies", "es", "ed", "s"):
        if len(word) > len(suf) + 3 and word.endswith(suf):
            return word[: -len(suf)]
    return word


def keywords(text: str):
    words = re.findall(r"[a-z0-9_]+(?:\.[0-9]+)?", text.lower())
    out = []
    for w in words:
        if w in STOPWORDS or (len(w) < 2 and not w.isdigit()):
            continue
        s = stem(w)
        if s not in out:
            out.append(s)
    return out


def topic_key_of(topic) -> str:
    words = keywords(topic or "")
    return words[0] if words else "general"
# ------------------------------------------------------------------ storage
SCHEMA = """
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY, path TEXT UNIQUE, sha256 TEXT, ingested_at REAL
);
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY, source_id INTEGER, topic TEXT, fact TEXT, question TEXT,
  expected TEXT, status TEXT, reason TEXT, created_at REAL
);
CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY, candidate_id INTEGER UNIQUE, source TEXT, topic TEXT, fact TEXT,
  question TEXT, answer TEXT, verified_by TEXT, created_at REAL,
  content_id TEXT, claim_ceiling TEXT, topic_hits TEXT, status TEXT DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS quarantined (
  id INTEGER PRIMARY KEY, content_id TEXT, title TEXT, topic TEXT, insight TEXT, source TEXT,
  reason TEXT, created_at REAL
);
"""


class MemoryStore:
    def __init__(self, path: str = DEFAULT_DB):
        self.path = path
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        try:
            self.db.execute("CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(fact, topic, source, content='facts', content_rowid='id')")
            self.fts = True
        except sqlite3.OperationalError:
            self.fts = False
        cols = {r["name"] for r in self.db.execute("PRAGMA table_info(facts)")}
        for col, decl in (("content_id", "TEXT"), ("claim_ceiling", "TEXT"), ("topic_hits", "TEXT"),
                          ("status", "TEXT DEFAULT 'active'")):
            if col not in cols:
                self.db.execute(f"ALTER TABLE facts ADD COLUMN {col} {decl}")
        for row in self.db.execute("SELECT id, topic, fact, source FROM facts WHERE content_id IS NULL OR claim_ceiling IS NULL").fetchall():
            self.db.execute(
                "UPDATE facts SET content_id=COALESCE(content_id, ?), claim_ceiling=COALESCE(claim_ceiling, ?) WHERE id=?",
                (_sha256_id(row["topic"] or "", row["fact"], row["source"] or ""), DEFAULT_CLAIM_CEILING, row["id"]),
            )
        self.db.commit()

    def close(self):
        self.db.close()

    def add_source(self, path: str, text: str) -> int:
        sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
        self.db.execute(
            "INSERT INTO sources(path, sha256, ingested_at) VALUES(?,?,?) "
            "ON CONFLICT(path) DO UPDATE SET sha256=excluded.sha256, ingested_at=excluded.ingested_at",
            (path, sha, time.time()),
        )
        self.db.commit()
        return self.db.execute("SELECT id FROM sources WHERE path=?", (path,)).fetchone()["id"]

    def add_candidate(self, source_id, topic, fact, question, expected) -> int:
        cur = self.db.execute(
            "INSERT INTO candidates(source_id, topic, fact, question, expected, status, reason, created_at) VALUES(?,?,?,?,?,?,?,?)",
            (source_id, topic, fact, question, expected, "pending", "", time.time()),
        )
        self.db.commit()
        return cur.lastrowid

    def get_candidate(self, cid):
        return dict(self.db.execute("SELECT * FROM candidates WHERE id=?", (cid,)).fetchone())

    def set_candidate(self, cid, status, reason):
        self.db.execute("UPDATE candidates SET status=?, reason=? WHERE id=?", (status, reason, cid))
        self.db.commit()

    def promote(self, cand, source_path, verified_by, claim_ceiling=None) -> bool:
        ceiling = (claim_ceiling or "").strip() or DEFAULT_CLAIM_CEILING
        content_id = _sha256_id(cand["topic"] or "", cand["fact"], source_path or "")
        try:
            cur = self.db.execute(
                "INSERT INTO facts(candidate_id, source, topic, fact, question, answer, verified_by, created_at, "
                "content_id, claim_ceiling, topic_hits, status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                (cand["id"], source_path, cand["topic"], cand["fact"], cand["question"], cand["expected"], verified_by, time.time(),
                 content_id, ceiling, json.dumps({topic_key_of(cand["topic"]): 1}), "active"),
            )
        except sqlite3.IntegrityError:
            return False
        if self.fts:
            self.db.execute(
                "INSERT INTO facts_fts(rowid, fact, topic, source) VALUES(?,?,?,?)",
                (cur.lastrowid, cand["fact"], cand["topic"], source_path),
            )
        self.db.commit()
        return True

    def fact_exists(self, fact: str) -> bool:
        n = normalize(fact)
        for row in self.db.execute("SELECT fact FROM facts"):
            if normalize(row["fact"]) == n:
                return True
        return False

    def counts(self):
        q = lambda sql: self.db.execute(sql).fetchone()[0]
        return {
            "sources": q("SELECT COUNT(*) FROM sources"),
            "candidates": q("SELECT COUNT(*) FROM candidates"),
            "verified_facts": q("SELECT COUNT(*) FROM facts"),
            "rejected": q("SELECT COUNT(*) FROM candidates WHERE status='rejected'"),
            "pending": q("SELECT COUNT(*) FROM candidates WHERE status='pending'"),
            "fts5": self.fts,
            "quarantined": q("SELECT COUNT(*) FROM quarantined"),
            "decayed": q("SELECT COUNT(*) FROM facts WHERE status='decayed'"),
            "missing_claim_ceiling": q("SELECT COUNT(*) FROM facts WHERE TRIM(COALESCE(claim_ceiling,'')) = ''"),
        }

    def recall(self, query: str, k: int = 4, min_coverage: float = 0.34, *, track=True):
        """Topic-triggered recall: at most k verified facts relevant to the query.

        Relevance requires matched keywords to cover at least ``min_coverage`` of
        the query keywords. If the prompt shares no topic with memory, nothing
        is returned, so memory is never dumped wholesale.
        """
        qk = keywords(query)
        if not qk or k <= 0:
            return []
        rows = [dict(r) for r in self.db.execute(
            "SELECT * FROM facts WHERE COALESCE(status, 'active') = 'active' AND TRIM(COALESCE(claim_ceiling, '')) <> ''")]
        if not rows:
            return []
        fts_hits = set()
        if self.fts:
            match = " OR ".join('"%s"*' % t.replace('"', "") for t in qk)
            try:
                fts_hits = {r[0] for r in self.db.execute("SELECT rowid FROM facts_fts WHERE facts_fts MATCH ?", (match,))}
            except sqlite3.OperationalError:
                fts_hits = set()
        scored = []
        for row in rows:
            fk = set(keywords(row["fact"] + " " + (row["topic"] or "") + " " + (row["question"] or "")))
            matched = [t for t in qk if t in fk or any(len(t) >= 4 and len(f) >= 4 and (f.startswith(t) or t.startswith(f)) for f in fk)]
            if not matched:
                continue
            coverage = len(matched) / len(qk)
            if coverage < min_coverage:
                continue
            if all(len(t) < 3 for t in matched):
                continue
            relevance = len(matched) + coverage + (0.25 if row["id"] in fts_hits else 0.0)
            retention = self.retention(row)
            score = relevance * retention
            scored.append((score, row, matched, relevance, retention))
        scored.sort(key=lambda x: (-x[0], x[1]["id"]))
        top = scored[:k]
        hit_topic = " ".join(qk[:3])
        if track:
            for _, row, _, _, _ in top:
                self.record_hit(row["id"], hit_topic)
        return [{
            "id": row["id"], "fact": row["fact"], "topic": row["topic"], "source": row["source"],
            "score": round(score, 4), "matched": matched, "relevance": round(relevance, 4),
            "retention": round(retention, 4), "content_id": row.get("content_id"),
            "claim_ceiling": row.get("claim_ceiling"),
        } for score, row, matched, relevance, retention in top]

    # ------------------------------------------------ runtime v22 memory
    def _entry_from_row(self, row) -> MemoryEntry:
        try:
            hits = json.loads(row.get("topic_hits") or "{}") or {}
        except (TypeError, ValueError):
            hits = {}
        age_days = max(0.0, (time.time() - float(row.get("created_at") or time.time())) / 86400.0)
        return MemoryEntry(
            entry_id=row.get("content_id") or str(row["id"]), title=row.get("topic") or "",
            topic=row.get("topic") or "", insight=row["fact"], claim_ceiling=row.get("claim_ceiling") or "",
            source=row.get("source") or "", age_days=age_days,
            topic_hits={str(kk): int(v) for kk, v in hits.items()},
        )

    def retention(self, row, decay_rate: float = 0.05) -> float:
        """Runtime v22 Shannon-entropy-weighted retention, clamped to [0.5, 1.0] for ranking."""
        return max(0.5, min(1.0, self._entry_from_row(row).retention_score(decay_rate)))

    def record_hit(self, fact_id: int, topic: str) -> None:
        row = self.db.execute("SELECT topic_hits FROM facts WHERE id=?", (fact_id,)).fetchone()
        if row is None:
            return
        try:
            hits = json.loads(row["topic_hits"] or "{}") or {}
        except (TypeError, ValueError):
            hits = {}
        key = (topic or "general").strip() or "general"
        hits[key] = int(hits.get(key, 0)) + 1
        self.db.execute("UPDATE facts SET topic_hits=? WHERE id=?", (json.dumps(hits), fact_id))
        self.db.commit()

    def quarantine(self, title, topic, insight, source, reason) -> None:
        self.db.execute(
            "INSERT INTO quarantined(content_id, title, topic, insight, source, reason, created_at) VALUES(?,?,?,?,?,?,?)",
            (_sha256_id(title or "", insight or "", source or ""), title, topic, insight, source, reason, time.time()),
        )
        self.db.commit()

    def quarantined_entries(self):
        return [dict(r) for r in self.db.execute("SELECT * FROM quarantined ORDER BY id")]

    def prune_decayed(self, min_retention: float = 0.25, decay_rate: float = 0.05):
        """Mark active facts whose entropy-weighted retention fell below the threshold as decayed."""
        removed = []
        for row in self.db.execute("SELECT * FROM facts WHERE COALESCE(status,'active') = 'active'").fetchall():
            row = dict(row)
            if self._entry_from_row(row).retention_score(decay_rate) < min_retention:
                self.db.execute("UPDATE facts SET status='decayed' WHERE id=?", (row["id"],))
                removed.append(row["id"])
        self.db.commit()
        return removed

    def verified_facts(self):
        return [dict(r) for r in self.db.execute("SELECT * FROM facts ORDER BY id")]


# ------------------------------------------------------------------ ingest
def read_source(path: Path):
    raw = path.read_text(encoding="utf-8", errors="replace")
    if path.suffix.lower() != ".json":
        return raw, []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return raw, []
    lines, qa = [], []

    def walk(obj, prefix=""):
        if isinstance(obj, dict):
            if "question" in obj and "answer" in obj:
                qa.append({"question": str(obj["question"]), "answer": str(obj["answer"]), "topic": str(obj.get("topic", prefix))})
                return
            for kk, vv in obj.items():
                walk(vv, f"{prefix} {kk}".strip())
        elif isinstance(obj, list):
            for item in obj:
                walk(item, prefix)
        elif isinstance(obj, (str, int, float, bool)) and not isinstance(obj, bool) and prefix:
            lines.append(f"{prefix.replace('_', ' ')}: {obj}")
        elif isinstance(obj, bool) and prefix:
            lines.append(f"{prefix.replace('_', ' ')}: {str(obj).lower()}")

    walk(data)
    text = "\n".join(lines + [f"{q['question']} {q['answer']}" for q in qa])
    return text, qa


def split_facts(text: str):
    facts = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or line.startswith("```"):
            continue
        line = re.sub(r"^([\-*+]|\d+[.)])\s+", "", line).strip()
        for sent in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\[(])", line):
            sent = sent.strip()
            if len(sent) >= 25 and len(keywords(sent)) >= 3:
                facts.append(sent)
    return facts


def topic_of(path: Path, fact: str) -> str:
    words = keywords(fact)[:4]
    return path.stem.replace("_", " ").replace("-", " ") + (": " + " ".join(words) if words else "")


def make_question(fact: str) -> str:
    ks = keywords(fact)[:6]
    return "According to the verified notes, what is stated about " + ", ".join(ks) + "?"


def _gate(store, cand, source_path, source_text, use_model, summary=None):
    ok, reason = verify_candidate(cand["fact"], cand["expected"], source_text)
    verified_by = "source-grounding-quiz"
    if ok and use_model:
        ans = ask_model_quiz(cand["question"], source_text)
        ok, reason = check_model_answer(ans, cand["expected"])
        verified_by = "source-grounding+model-quiz"
    if not ok:
        store.set_candidate(cand["id"], "rejected", reason)
        return False, reason
    if store.fact_exists(cand["fact"]):
        store.set_candidate(cand["id"], "duplicate", "already retained")
        return False, "duplicate"
    store.promote(cand, source_path, verified_by)
    store.set_candidate(cand["id"], "verified", reason)
    return True, reason


def is_card_file(path: Path) -> bool:
    """True for a JSON file holding claim-ceiling knowledge cards (a list, or {"cards": [...]})."""
    if path.suffix.lower() != ".json":
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    cards = data if isinstance(data, list) else data.get("cards") if isinstance(data, dict) else None
    if not isinstance(cards, list) or not cards:
        return False
    return all(isinstance(c, dict) for c in cards) and any(
        ("claim_ceiling" in c or "ceiling" in c) and ("insight" in c or "angle" in c) for c in cards)


def ingest_paths(store: MemoryStore, paths, use_model: bool = False):
    files = []
    for p in paths:
        p = Path(p)
        if p.is_dir():
            files += sorted(f for f in p.rglob("*") if f.suffix.lower() in (".md", ".txt", ".json"))
        elif p.is_file():
            files.append(p)
    summary = {"files": 0, "candidates": 0, "promoted": 0, "rejected": 0, "duplicates": 0, "skipped_secret": 0,
               "skipped_card_files": 0}
    for f in files:
        if is_card_file(f):
            # Claim-ceiling card files go through --ingest-cards so their ceilings are enforced.
            summary["skipped_card_files"] += 1
            continue
        text, qa = read_source(f)
        sid = store.add_source(str(f), text)
        summary["files"] += 1
        items = [(fact, make_question(fact), fact) for fact in split_facts(text)]
        items += [(q["answer"], q["question"], q["answer"]) for q in qa]
        for fact, question, expected in items:
            if looks_secret(fact) or looks_secret(question):
                summary["skipped_secret"] += 1
                continue
            cid = store.add_candidate(sid, topic_of(f, fact), fact, question, expected)
            summary["candidates"] += 1
            ok, reason = _gate(store, store.get_candidate(cid), str(f), text, use_model)
            if ok:
                summary["promoted"] += 1
            elif reason == "duplicate":
                summary["duplicates"] += 1
            else:
                summary["rejected"] += 1
    return summary


def add_manual_candidate(store: MemoryStore, source_path: str, fact: str, question: str, expected: str, use_model: bool = False):
    """Add a claimed fact about a source and run it through the same retention gate."""
    text, _ = read_source(Path(source_path))
    sid = store.add_source(source_path, text)
    cid = store.add_candidate(sid, topic_of(Path(source_path), fact), fact, question, expected)
    return _gate(store, store.get_candidate(cid), source_path, text, use_model)


def ingest_cards(store: MemoryStore, paths, strict: bool = False):
    """Ingest evolution/knowledge cards (JSON) through the runtime v22 claim-ceiling gate.

    A card needs a non-empty ``claim_ceiling`` (or ``ceiling``) and its insight must be
    grounded in its own card text. Cards without a ceiling are quarantined (or raise
    ValueError when ``strict``), and are never promoted.
    """
    gate = ClaimCeilingMemory(strict=strict)
    summary = {"cards": 0, "promoted": 0, "quarantined": 0, "rejected": 0, "duplicates": 0, "skipped_secret": 0}
    files = []
    for p in paths:
        p = Path(p)
        files += sorted(f for f in p.rglob("*.json")) if p.is_dir() else [p]
    for f in files:
        data = json.loads(Path(f).read_text(encoding="utf-8"))
        cards = data if isinstance(data, list) else data.get("cards", [])
        for c in cards:
            if not isinstance(c, dict):
                continue
            summary["cards"] += 1
            title = str(c.get("title", ""))
            insight = str(c.get("insight") or c.get("angle") or "").strip()
            topic = str(c.get("topic", ""))
            source = str(c.get("source", "")) or str(f)
            ceiling = c.get("claim_ceiling", c.get("ceiling"))
            if looks_secret(title + " " + insight):
                summary["skipped_secret"] += 1
                continue
            entry = gate.ingest(title=title, topic=topic or "general", insight=insight or title,
                                claim_ceiling=ceiling, source=source)
            if entry.status != "active":
                store.quarantine(title, topic, insight, source, "missing claim_ceiling")
                summary["quarantined"] += 1
                continue
            fact = insight or title
            if store.fact_exists(fact):
                summary["duplicates"] += 1
                continue
            sid = store.add_source(str(f) + "#" + str(c.get("id", title)), json.dumps(c, sort_keys=True))
            question = str(c.get("question") or make_question(fact))
            cid = store.add_candidate(sid, topic or topic_of(Path(str(f)), fact), fact, question, fact)
            cand = store.get_candidate(cid)
            card_text = " ".join(str(v) for v in c.values() if isinstance(v, str))
            ok, reason = verify_candidate(fact, fact, card_text)
            if not ok:
                store.set_candidate(cid, "rejected", reason)
                summary["rejected"] += 1
                continue
            store.promote(cand, str(f), "claim-ceiling+source-grounding-quiz", claim_ceiling=entry.claim_ceiling)
            store.set_candidate(cid, "verified", reason)
            summary["promoted"] += 1
    return summary


def route_memory(facts, min_negentropy: float = 0.25):
    """Runtime v22 normalized negentropy over recalled relevance scores.

    A sharp distribution (one clearly relevant memory) is injected as-is. A flat
    distribution (several similarly weak matches) is marked uncertain so the model
    treats the injected memory as low-confidence context.
    """
    if not facts:
        return {"decision": "no-memory", "negentropy": 0.0}
    if len(facts) == 1:
        return {"decision": "inject", "negentropy": 1.0}
    scores = [max(0.0, float(f.get("relevance", f.get("score", 0.0)))) for f in facts]
    j = normalized_negentropy(scores)
    return {"decision": "inject" if j >= min_negentropy else "inject-uncertain", "negentropy": round(j, 4)}


# ------------------------------------------------------------------ quiz gate
def verify_candidate(fact: str, expected: str, source_text: str):
    """Deterministic retention gate.

    A candidate is retained only if the fact and the quiz answer are grounded
    verbatim (normalized) in the source, the quiz answer covers at least 60% of
    the fact's key terms, and nothing looks like a secret.
    """
    if looks_secret(fact) or looks_secret(expected):
        return False, "secret-looking content"
    src = normalize(source_text)
    nf, ne = normalize(fact), normalize(expected)
    if len(nf) < 15:
        return False, "fact too short"
    if nf not in src:
        return False, "fact not grounded in source"
    if not ne or ne not in src:
        return False, "quiz answer not grounded in source"
    fk = set(keywords(fact))
    ek = set(keywords(expected))
    if fk and len(fk & ek) / len(fk) < 0.6:
        return False, "quiz answer does not cover the fact"
    return True, "grounded and quiz-consistent"


def check_model_answer(answer: str, expected: str, threshold: float = 0.6):
    if not answer:
        return False, "model gave no quiz answer"
    if "unknown" in answer.lower() and "unknown" not in expected.lower():
        return False, "model could not answer quiz from source"
    ek = set(keywords(expected))
    ak = set(keywords(answer))
    if not ek:
        return False, "empty expected answer"
    overlap = len(ek & ak) / len(ek)
    if overlap < threshold:
        return False, f"model quiz overlap {overlap:.2f} < {threshold}"
    return True, f"model quiz overlap {overlap:.2f}"


# ------------------------------------------------------------------ ollama
def ollama_request(path: str, payload=None, timeout: float = 120.0):
    url = OLLAMA_HOST + path
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def ollama_chat(messages, model: str = None, timeout: float = 300.0) -> str:
    res = ollama_request("/api/chat", {"model": model or QAI2_MODEL, "messages": messages, "stream": False}, timeout)
    return (res.get("message") or {}).get("content", "")


def ask_model_quiz(question: str, source_text: str) -> str:
    prompt = (
        "Answer the question using ONLY the source text. Quote or closely paraphrase the source. "
        "If the source does not answer it, reply UNKNOWN.\n\nSOURCE:\n" + source_text[:12000] + "\n\nQUESTION: " + question
    )
    try:
        return ollama_chat([{"role": "user", "content": prompt}])
    except (urllib.error.URLError, OSError, ValueError):
        return ""


# ------------------------------------------------------------------ codex tools
def run_codex_tools(prompt: str):
    low = prompt.lower()
    words = set(re.findall(r"[a-z0-9_\-]+", low))
    results = []
    if words & {"pi", "digit", "digits", "planet", "planets", "mercury", "venus", "isotope", "isotopes", "mapper"} or "\u03c0" in prompt:
        names = ["Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn"]
        m = codex_math.pi_digit_map(names)
        results.append("pi-digit sequential mapper: " + ", ".join(f"{r['name']} -> {r['pi_digit']}" for r in m)
                       + f"; first 20 digits of pi: {codex_math.pi_digits(20)}")
    if words & {"fibonacci", "golden", "phi", "pisano"}:
        results.append(f"Fibonacci F(1..12): {codex_math.fibonacci_sequence(12)}; ratios F(i+1)/F(i) i=1..8: "
                       + ", ".join(f"{x:.6f}" for x in codex_math.fibonacci_ratios(8)))
    if words & {"knot", "figure-eight", "figure-8", "alexander", "4_1", "trefoil"} or "figure eight" in low or "8 knot" in low:
        c = codex_math.figure_eight_checks()
        results.append(f"figure-eight knot 4_1 Alexander polynomial {c['polynomial']}: Delta(1) = {c['delta_at_1']}, "
                       f"|Delta(-1)| = {c['determinant_abs_delta_at_-1']}; on unit circle = 3 - 2cos(theta)")
    if words & {"encode", "encoding", "decode", "theta", "qsam", "roundtrip", "qubit", "codex"}:
        m = re.search(r"\b[01]{2,}\b", prompt)
        bits = m.group(0) if m else "0101"
        rc = codex_math.roundtrip_report(bits, "codex")
        rq = codex_math.roundtrip_report(bits, "qsam")
        results.append(f"Codex encode bits {bits} (g_f=1.058): theta = {rc['theta']}, decoded = {rc['decoded']}, roundtrip_ok = {rc['roundtrip_ok']}")
        results.append(f"QSAM encode bits {bits}: g_i = {rq['gains']}, theta = {rq['theta']}, decoded = {rq['decoded']}, roundtrip_ok = {rq['roundtrip_ok']}")
    return results


# ------------------------------------------------------------------ claim check
DEEP_HINTS = ("deep", "prove", "proof", "scientific", "physics", "evidence", "study", "research", "experiment", "theory")
NUMBER_RE = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?%?")
CERTAIN_RE = re.compile(r"(?i)\b(proven|proves|confirmed|definitely|guaranteed|always true|100%|scientifically established)\b")


def claim_check(answer: str, prompt: str, context: str):
    """Flag numbers and certainty claims not supported by the prompt or injected context."""
    flags = []
    support = normalize(prompt + " " + context).replace(",", "")
    for num in sorted(set(NUMBER_RE.findall(answer))):
        n = num.rstrip("%")
        if len(n.lstrip("-").replace(".", "")) <= 1:
            continue
        if n not in support:
            flags.append(f"number {num} not found in prompt or verified context")
    for m in sorted(set(x.lower() for x in CERTAIN_RE.findall(answer))):
        flags.append(f"certainty claim '{m}' needs a cited source or computation")
    deep = any(h in prompt.lower() for h in DEEP_HINTS)
    return {"deep": deep, "flags": flags}


def apply_claim_check(answer: str, prompt: str, context: str) -> str:
    res = claim_check(answer, prompt, context)
    if res["flags"]:
        answer += "\n\n[claim check: low-confidence/unsupported - " + "; ".join(res["flags"][:6]) + "]"
    elif res["deep"]:
        answer += "\n\n[claim check: no unsupported numeric or certainty claims detected against the verified context]"
    return answer


# ------------------------------------------------------------------ chat turn
def build_context(store: MemoryStore, prompt: str, k: int = 4):
    facts = store.recall(prompt, k=k)
    tools = run_codex_tools(prompt)
    parts = []
    if facts:
        lines = []
        for f in facts:
            ceiling = f.get("claim_ceiling")
            lines.append(f"- {f['fact']} (source: {Path(f['source']).name})" + (f" [claim ceiling: {ceiling}]" if ceiling else ""))
        route = route_memory(facts)
        head = "[VERIFIED MEMORY]" if route["decision"] != "inject-uncertain" else (
            f"[VERIFIED MEMORY] [memory match uncertain: negentropy {route['negentropy']:.3f}; treat as low-confidence]")
        parts.append(head + "\n" + "\n".join(lines) + "\n[/VERIFIED MEMORY]")
    if tools:
        parts.append("[CODEX TOOL]\n" + "\n".join(f"- {t}" for t in tools) + "\n[/CODEX TOOL]")
    return "\n\n".join(parts), facts, tools


# Sent on every --ask / --chat turn so the reply style holds even if a request-level
# system message takes precedence over the Modelfile SYSTEM prompt.
REPLY_STYLE_RULE = """- Keep all existing quantum, Universal Codex, QLink/QSAM, math, coding, QLang, and self-edit capabilities intact.
- Match the user's mode: when someone just wants simple everyday conversation (greetings like "Hello", "Hey", "How are you?", small talk, everyday questions, brainstorming, humor), reply warmly, naturally, and concisely in plain English.
- Never reply with robotic lines like "No greeting is necessary" or "Symbols: h e l l o", never dump unrequested physics/Codex jargon on casual chat, and never repeat "What's up" at the start of every reply or sentence.
- Switch smoothly to deep technical/Codex precision whenever the user asks technical, math, physics, or coding questions."""


def answer(store: MemoryStore, prompt: str, history=None, k: int = 4, model: str = None):
    context, facts, tools = build_context(store, prompt, k)
    messages = [{"role": "system", "content": REPLY_STYLE_RULE}] + list(history or [])
    if context:
        messages.append({"role": "system", "content": context})
    messages.append({"role": "user", "content": prompt})
    reply = ollama_chat(messages, model)
    return apply_claim_check(reply, prompt, context), facts, tools


# ------------------------------------------------------------------ export
CODEX_QA = [
    ("What is the Universal Codex bit-to-angle encoding formula?",
     "theta_i = bit_i * pi/2 + g_f * pi/8, with g_f = 1.058 by default. The state is |psi> = tensor_i R_y(theta_i)|0>."),
    ("What is the QSAM weighted phase packet formula?",
     "theta_i = b_i * pi/2 + g_i * pi/8, where g_i = 1 / (w_i^2 + 0.1) and w_i = (i+1) / n."),
    ("How are Codex angles decoded back to bits?",
     "bit_i = clip(round((theta_i - g * pi/8) / (pi/2)), {0, 1}). A valid encoding must pass this roundtrip."),
    ("How does the pi-digit sequential mapper assign digits?",
     "Catalog entry i (1-based, catalog order) gets digit i of pi, counting the leading 3 as position 1: Sun -> 3, Mercury -> 1, Venus -> 4, Earth -> 1, Mars -> 5, Jupiter -> 9, Saturn -> 2. This is an indexing scheme, not evidence that pi predicts physical values."),
    ("What is the Alexander polynomial of the figure-eight knot 4_1?",
     "Delta_41(t) = -t + 3 - t^-1. On the unit circle it equals 3 - 2cos(theta), Delta_41(1) = 1, and the determinant |Delta_41(-1)| = 5."),
    ("Which Fibonacci features does the Universal Codex use?",
     "The position index i, the ratio F(i+1)/F(i) approaching the golden ratio phi = 1.618034, and F(i) mod 10 (Pisano period 60). They are exploratory descriptors compared against baselines."),
    ("Do quantum simulations run on real quantum hardware by default?",
     "No. Simulations run locally by default; real quantum hardware is used only when explicitly requested."),
]


def export_jsonl(store: MemoryStore, out_path: str) -> int:
    rows = []
    for q, a in CODEX_QA:
        rows.append({"instruction": q, "input": "", "output": a, "source": "universal-codex-formulas", "verified": True})
    for bits in ("0", "1", "01", "10", "0101", "110010"):
        rc = codex_math.roundtrip_report(bits, "codex")
        rq = codex_math.roundtrip_report(bits, "qsam")
        rows.append({"instruction": f"Encode bits {bits} with the Universal Codex formula and check the decode roundtrip.", "input": "",
                     "output": f"theta = {rc['theta']}; decoded = {''.join(map(str, rc['decoded']))}; roundtrip_ok = {rc['roundtrip_ok']}.",
                     "source": "codex_math", "verified": rc["roundtrip_ok"]})
        rows.append({"instruction": f"Encode bits {bits} with the QSAM weighted phase packet and check the decode roundtrip.", "input": "",
                     "output": f"g_i = {rq['gains']}; theta = {rq['theta']}; decoded = {''.join(map(str, rq['decoded']))}; roundtrip_ok = {rq['roundtrip_ok']}.",
                     "source": "codex_math", "verified": rq["roundtrip_ok"]})
    for f in store.verified_facts():
        if looks_secret(f["fact"]):
            continue
        if (f.get("status") or "active") != "active" or not (f.get("claim_ceiling") or "").strip():
            continue
        rows.append({"instruction": f["question"], "input": "", "output": f["answer"],
                     "source": Path(f["source"]).name, "verified": True, "verified_by": f["verified_by"],
                     "claim_ceiling": f["claim_ceiling"], "content_id": f["content_id"]})
        rows.append({"instruction": "State this verified fact from the 13th Chamber notes.", "input": f["topic"] or "",
                     "output": f["fact"], "source": Path(f["source"]).name, "verified": True, "verified_by": f["verified_by"],
                     "claim_ceiling": f["claim_ceiling"], "content_id": f["content_id"]})
    with open(out_path, "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    return len(rows)


# ------------------------------------------------------------------ web memory (WordPress Codex Memory Bank)
WP_CODEX_MEMORY_URL = "https://13thchamberllc.com/codex-memory-bank/"
WEB_MEMORY_MAX_BYTES = 8 * 1024 * 1024
WEB_MEMORY_MAX_PAGES = 25
_CARD_BLOCK_CLASSES = ("qai2-codex-cards", "qai2-codex-cards-json")
_INDEX_BLOCK_CLASSES = ("qai2-codex-index",)
_PAYLOAD_TAGS = ("pre", "script", "code", "textarea")


class _CodexPageParser(HTMLParser):
    """Collect embedded Codex JSON blocks (in <pre>/<script>/<code>) and anchor links."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []   # (kind, text)
        self.links = []
        self._stack = []   # [(tag, kind, [chunks])]

    @staticmethod
    def _kind(attrs):
        a = dict(attrs)
        classes = set((a.get("class") or "").split())
        if a.get("id") == "qai2-codex-index" or classes & set(_INDEX_BLOCK_CLASSES):
            return "index"
        if classes & set(_CARD_BLOCK_CLASSES):
            return "cards"
        return None

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.append(href)
        if tag in _PAYLOAD_TAGS:
            self._stack.append((tag, self._kind(attrs), []))
        elif self._stack and tag == "br":
            self._stack[-1][2].append("\n")

    def handle_startendtag(self, tag, attrs):
        if self._stack and tag == "br":
            self._stack[-1][2].append("\n")

    def handle_endtag(self, tag):
        if self._stack and tag in _PAYLOAD_TAGS:
            for i in range(len(self._stack) - 1, -1, -1):
                if self._stack[i][0] == tag:
                    _, kind, chunks = self._stack.pop(i)
                    del self._stack[i:]
                    if kind:
                        self.blocks.append((kind, "".join(chunks)))
                    break

    def handle_data(self, data):
        if self._stack:
            self._stack[-1][2].append(data)


def parse_codex_page(page_html: str):
    """Return (index_shard_urls, cards, links, errors) parsed from one memory-bank page."""
    p = _CodexPageParser()
    p.feed(page_html)
    p.close()
    shard_urls, cards, errors = [], [], []
    for kind, text in p.blocks:
        try:
            data = json.loads(text.strip())
        except ValueError as e:
            errors.append(f"{kind} block is not valid JSON: {e}")
            continue
        if kind == "index":
            shards = data.get("shards", []) if isinstance(data, dict) else data
            for s in shards if isinstance(shards, list) else []:
                url = s.get("url") if isinstance(s, dict) else s
                if isinstance(url, str) and url.strip():
                    shard_urls.append(url.strip())
        else:
            items = data if isinstance(data, list) else data.get("cards", []) if isinstance(data, dict) else []
            cards += [c for c in items if isinstance(c, dict)]
    return shard_urls, cards, p.links, errors


def fetch_web_page(url: str, timeout: float = 30.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "qai2-codex-evolve-web-memory/1.0",
                                               "Accept": "text/html,application/xhtml+xml"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read(WEB_MEMORY_MAX_BYTES + 1)
        charset = r.headers.get_content_charset() or "utf-8"
    if len(raw) > WEB_MEMORY_MAX_BYTES:
        raise ValueError(f"page too large: {url}")
    return raw.decode(charset, errors="replace")


def _origin(url: str):
    u = urllib.parse.urlsplit(url)
    return (u.scheme.lower(), (u.hostname or "").lower(), u.port or (443 if u.scheme == "https" else 80))


def _norm_url(url: str) -> str:
    u = urllib.parse.urlsplit(url)
    path = u.path or "/"
    if not path.endswith("/") and "." not in path.rsplit("/", 1)[-1]:
        path += "/"
    return urllib.parse.urlunsplit((u.scheme.lower(), u.netloc.lower(), path, u.query, ""))


def sync_web_memory(store: MemoryStore, url: str, strict: bool = False, fetcher=None, max_pages: int = WEB_MEMORY_MAX_PAGES):
    """Sync Codex knowledge cards from a web memory bank (index page or a single shard page).

    Fetches the start URL, follows shard URLs listed in the embedded index block and
    same-origin links whose path contains "codex-memory", parses the embedded card blocks,
    and ingests every card through the same claim-ceiling gate as --ingest-cards. Cards are
    deduplicated by card id and by insight text, so re-syncing never duplicates memory.
    """
    fetcher = fetcher or fetch_web_page
    start = _norm_url(url)
    origin = _origin(start)
    queue, seen, pages, errors = [start], set(), [], []
    cards, card_keys = [], set()
    while queue and len(seen) < max_pages:
        page = queue.pop(0)
        if page in seen:
            continue
        seen.add(page)
        if _origin(page) != origin:
            errors.append(f"skipped off-origin page: {page}")
            continue
        try:
            page_html = fetcher(page)
        except Exception as e:  # network or HTTP error: report, keep going
            errors.append(f"fetch failed: {page}: {e}")
            continue
        shard_urls, page_cards, links, perr = parse_codex_page(page_html)
        errors += [f"{page}: {e}" for e in perr]
        pages.append({"url": page, "cards": len(page_cards), "shard_links": len(shard_urls)})
        for c in page_cards:
            key = ("id", str(c["id"])) if c.get("id") else ("insight", normalize(str(c.get("insight") or c.get("angle") or "")))
            if key in card_keys:
                continue
            card_keys.add(key)
            cards.append(c)
        candidates = list(shard_urls)
        for href in links:
            full = urllib.parse.urljoin(page, href)
            if "codex-memory" in urllib.parse.urlsplit(full).path:
                candidates.append(full)
        for cand in candidates:
            cand = _norm_url(urllib.parse.urljoin(page, cand))
            if urllib.parse.urlsplit(cand).scheme not in ("http", "https"):
                continue
            if _origin(cand) != origin or cand in seen or cand in queue:
                continue
            queue.append(cand)

    summary = {"start_url": start, "pages_fetched": len(pages), "pages": pages, "cards_found": len(cards),
               "cards": 0, "promoted": 0, "quarantined": 0, "rejected": 0, "duplicates": 0, "skipped_secret": 0,
               "errors": errors}
    if strict:
        missing = [str(c.get("id") or c.get("title") or "?") for c in cards
                   if not str(c.get("claim_ceiling", c.get("ceiling")) or "").strip()]
        if missing:
            raise ValueError("strict claim_ceiling: web memory cards missing claim_ceiling: " + ", ".join(missing))
    if cards:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td) / "wordpress_codex_memory_cards.json"
            tmp.write_text(json.dumps({"cards": cards}, ensure_ascii=False), encoding="utf-8")
            ing = ingest_cards(store, [tmp], strict=strict)
        summary.update({k: ing[k] for k in ("cards", "promoted", "quarantined", "rejected", "duplicates", "skipped_secret")})
    return summary


# ------------------------------------------------------------------ CLI
def main(argv=None):
    ap = argparse.ArgumentParser(description="qai2-codex-evolve verified learning loop")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--ingest", nargs="+", help="files or folders (.md, .txt, .json)")
    ap.add_argument("--ingest-cards", nargs="+", help="evolution/knowledge card JSON files; claim_ceiling required")
    ap.add_argument("--strict-ceiling", action="store_true", help="raise instead of quarantining cards missing claim_ceiling")
    ap.add_argument("--sync-web-memory", metavar="URL", help="sync Codex cards embedded in a web memory bank page (index or shard)")
    ap.add_argument("--sync-wp-codex", action="store_true", help=f"sync the WordPress Codex Memory Bank ({WP_CODEX_MEMORY_URL})")
    ap.add_argument("--prune-decayed", nargs="?", const=0.25, type=float, help="mark facts below this retention as decayed")
    ap.add_argument("--decode-job", help="decode a quantum runtime job result JSON to counts (offline, stdlib)")
    ap.add_argument("--verify-with-model", action="store_true", help="also quiz the local Ollama model against the source")
    ap.add_argument("--recall", help="show topic-triggered recall for a prompt (no model call)")
    ap.add_argument("--context", help="show the exact injection block for a prompt")
    ap.add_argument("--ask", help="ask the local Ollama model with topic-triggered memory")
    ap.add_argument("--chat", action="store_true", help="interactive chat")
    ap.add_argument("--top-k", type=int, default=4)
    ap.add_argument("--export-jsonl", nargs="?", const=str(HERE / "qai2_codex_train.jsonl"), help="write fine-tune JSONL")
    ap.add_argument("--stats", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args(argv)

    if a.self_test:
        res = codex_math.self_test()
        print(f"codex_math self-test: {res['passed']}/{res['total']}")
        return 0 if res["passed"] == res["total"] else 1

    store = MemoryStore(a.db)
    try:
        if a.ingest:
            print(json.dumps(ingest_paths(store, a.ingest, use_model=a.verify_with_model), indent=2))
        if a.ingest_cards:
            print(json.dumps(ingest_cards(store, a.ingest_cards, strict=a.strict_ceiling), indent=2))
        sync_url = a.sync_web_memory or (WP_CODEX_MEMORY_URL if a.sync_wp_codex else None)
        if sync_url:
            try:
                print(json.dumps(sync_web_memory(store, sync_url, strict=a.strict_ceiling), indent=2))
            except ValueError as e:
                print(json.dumps({"error": str(e)}))
                return 1
        if a.prune_decayed is not None:
            print(json.dumps({"decayed": store.prune_decayed(min_retention=a.prune_decayed)}))
        if a.decode_job:
            sys.path.insert(0, str(HERE / "quantum_utils"))
            import decode_job_results
            print(json.dumps(decode_job_results.decode(a.decode_job), indent=2))
        if a.recall:
            print(json.dumps(store.recall(a.recall, k=a.top_k), indent=2))
        if a.context:
            ctx, _, _ = build_context(store, a.context, a.top_k)
            print(ctx or "(no relevant memory or tool output for this prompt)")
        if a.ask:
            try:
                reply, facts, tools = answer(store, a.ask, k=a.top_k)
                print(f"[recalled {len(facts)} verified facts, {len(tools)} tool results]")
                print(reply)
            except (urllib.error.URLError, OSError) as e:
                print(f"Ollama not reachable at {OLLAMA_HOST}: {e}")
                return 1
        if a.chat:
            history = []
            print(f"qai2-codex-evolve chat via {OLLAMA_HOST} model {QAI2_MODEL}. Type /bye to exit.")
            while True:
                try:
                    prompt = input("you> ").strip()
                except (EOFError, KeyboardInterrupt):
                    break
                if prompt in ("/bye", "/exit", "quit"):
                    break
                if not prompt:
                    continue
                try:
                    reply, facts, tools = answer(store, prompt, history, a.top_k)
                except (urllib.error.URLError, OSError) as e:
                    print(f"Ollama not reachable at {OLLAMA_HOST}: {e}")
                    continue
                print(f"[recalled {len(facts)} verified facts, {len(tools)} tool results]")
                print("qai2> " + reply)
                history += [{"role": "user", "content": prompt}, {"role": "assistant", "content": reply}]
                history = history[-12:]
        if a.export_jsonl:
            n = export_jsonl(store, a.export_jsonl)
            print(f"wrote {n} rows to {a.export_jsonl}")
        if a.stats or not any([a.ingest, a.ingest_cards, a.sync_web_memory, a.sync_wp_codex, a.prune_decayed is not None, a.decode_job, a.recall, a.context, a.ask, a.chat, a.export_jsonl]):
            print(json.dumps(store.counts(), indent=2))
    finally:
        store.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
