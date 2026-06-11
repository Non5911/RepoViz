import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path("cache/repo_viz.db")
MODEL_VERSION = "v1-gemini"

def init_db():
    DB_PATH.parent.mkdir(exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS ai_cache (
                file_hash TEXT PRIMARY KEY,
                model_version TEXT,
                summary TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS scan_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                repo_path TEXT NOT NULL,
                scan_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                total_files INTEGER,
                total_loc INTEGER,
                cycle_count INTEGER,
                dead_count INTEGER
            )
        """)

@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()

def get_cached(cache_key: str) -> tuple[str | None, bool]:
    with get_conn() as conn:
        row = conn.execute("SELECT summary FROM ai_cache WHERE file_hash=?", (cache_key,)).fetchone()
        return (row[0], True) if row else (None, False)

def set_cached(cache_key: str, summary: str):
    with get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO ai_cache (file_hash, model_version, summary) VALUES (?,?,?)",
            (cache_key, MODEL_VERSION, summary)
        )
def log_scan(repo_path: str, stats: dict):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO scan_history (repo_path, total_files, total_loc, cycle_count, dead_count)
            VALUES (?, ?, ?, ?, ?)
        """, (repo_path, stats.get("total_files", 0), stats.get("total_loc", 0), 
              stats.get("cycle_count", 0), stats.get("dead_count", 0)))