#!/usr/bin/env python3
"""Offline SQLite preflight for ARCEP coverage SQL; never connects to Cloudflare."""
import argparse
import json
import sqlite3
import time
from pathlib import Path

EXPECTED = {
    "2026_T2_couv_Metropole_FREE_4G_data.sql": "FREE",
    "2026_T2_couv_Metropole_BOUY_4G_data.sql": "BOUY",
    "2026_T2_couv_Metropole_OF_4G_data.sql": "OF",
    "2026_T2_couv_Metropole_SFR0_4G_data.sql": "SFR0",
}

SCHEMA = """
CREATE TABLE network_grid (
  id TEXT PRIMARY KEY, operator_code TEXT NOT NULL, technology TEXT NOT NULL,
  latitude REAL NOT NULL, longitude REAL NOT NULL, coverage_level TEXT,
  qos_observations INTEGER NOT NULL DEFAULT 0,
  qos_download_observations INTEGER NOT NULL DEFAULT 0,
  qos_upload_observations INTEGER NOT NULL DEFAULT 0,
  median_download REAL, median_upload REAL, qos_campaign_year INTEGER,
  source_version TEXT NOT NULL, granularity TEXT NOT NULL DEFAULT 'grid_500m',
  method TEXT NOT NULL, updated_at INTEGER NOT NULL
);
"""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sql-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--database", type=Path, default=Path("coverage-preflight.sqlite"))
    args = parser.parse_args()

    if args.database.exists():
        args.database.unlink()
    files = []
    for filename, operator in EXPECTED.items():
        path = args.sql_dir / filename
        if not path.is_file() or path.stat().st_size == 0:
            raise SystemExit(f"Fichier SQL manquant ou vide : {path}")
        files.append((path, operator))

    started = time.time()
    conn = sqlite3.connect(args.database)
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("PRAGMA temp_store=FILE")
    conn.executescript(SCHEMA)

    for path, expected_operator in files:
        inserts = 0
        conn.execute("BEGIN")
        with path.open("r", encoding="utf-8") as source:
            for line_number, line in enumerate(source, 1):
                statement = line.strip()
                if not statement or statement.startswith("--"):
                    continue
                upper = statement.upper()
                if upper in ("BEGIN TRANSACTION;", "BEGIN;"):
                    continue
                if upper == "COMMIT;":
                    continue
                if not upper.startswith("INSERT OR REPLACE INTO NETWORK_GRID "):
                    raise SystemExit(f"Instruction SQL inattendue : {path.name}:{line_number}")
                conn.execute(statement)
                inserts += 1
        conn.commit()
        actual = conn.execute(
            "SELECT COUNT(*) FROM network_grid WHERE operator_code = ?",
            (expected_operator,)
        ).fetchone()[0]
        if actual != inserts:
            raise SystemExit(
                f"{path.name}: {inserts} INSERT mais {actual} lignes {expected_operator} en base."
            )
        print(f"{expected_operator}: {inserts:,} lignes chargées hors ligne")

    conn.execute("CREATE INDEX idx_network_grid_location ON network_grid(latitude, longitude)")
    conn.execute("CREATE INDEX idx_network_grid_operator_tech ON network_grid(operator_code, technology)")
    conn.commit()

    counts = dict(conn.execute(
        "SELECT operator_code, COUNT(*) FROM network_grid GROUP BY operator_code"
    ).fetchall())
    total = sum(counts.values())
    if set(counts) != set(EXPECTED.values()):
        raise SystemExit(f"Opérateurs inattendus dans le résultat : {counts}")
    duplicate_ids = conn.execute(
        "SELECT COUNT(*) FROM (SELECT id FROM network_grid GROUP BY id HAVING COUNT(*) > 1)"
    ).fetchone()[0]
    integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
    if integrity != "ok" or duplicate_ids:
        raise SystemExit(f"Contrôle SQLite échoué : integrity={integrity}, duplicate_ids={duplicate_ids}")

    page_size = conn.execute("PRAGMA page_size").fetchone()[0]
    page_count = conn.execute("PRAGMA page_count").fetchone()[0]
    conn.close()
    db_bytes = args.database.stat().st_size
    report = {
        "mode": "offline_sqlite_preflight_only",
        "cloudflare_accessed": False,
        "d1_accessed": False,
        "production_modified": False,
        "prospect_data_accessed": False,
        "source_files": [
            {"name": p.name, "bytes": p.stat().st_size, "operator": op}
            for p, op in files
        ],
        "rows_by_operator": counts,
        "total_rows": total,
        "duplicate_ids": duplicate_ids,
        "sqlite_integrity_check": integrity,
        "sqlite_page_size": page_size,
        "sqlite_page_count": page_count,
        "sqlite_database_bytes": db_bytes,
        "sqlite_database_mib": round(db_bytes / (1024 * 1024), 2),
        "elapsed_seconds": round(time.time() - started, 2),
        "note": "SQLite size is an estimate for capacity planning, not a guarantee of D1 storage usage. Existing D1 data and indexes require additional headroom."
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
