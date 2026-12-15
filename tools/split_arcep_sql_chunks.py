#!/usr/bin/env python3
"""Split ARCEP review SQL into deterministic, resumable, offline import chunks.

This utility never connects to Cloudflare or D1. It only copies validated INSERT
statements into bounded SQL files and emits a SHA-256 manifest.
"""
import argparse
import hashlib
import json
from pathlib import Path

EXPECTED = {
    "2026_T2_couv_Metropole_FREE_4G_data.sql": "FREE",
    "2026_T2_couv_Metropole_BOUY_4G_data.sql": "BOUY",
    "2026_T2_couv_Metropole_OF_4G_data.sql": "OF",
    "2026_T2_couv_Metropole_SFR0_4G_data.sql": "SFR0",
}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def write_chunk(out_dir, operator, number, statements):
    name = f"{operator}-{number:06d}.sql"
    path = out_dir / name
    payload = "".join(line + "\n" for line in statements).encode("utf-8")
    path.write_bytes(payload)
    return {
        "chunk_id": f"{operator}-{number:06d}",
        "operator": operator,
        "file": name,
        "rows": len(statements),
        "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "first_statement_sha256": hashlib.sha256(statements[0].encode()).hexdigest(),
        "last_statement_sha256": hashlib.sha256(statements[-1].encode()).hexdigest(),
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--max-rows", type=int, default=100000)
    parser.add_argument("--max-bytes", type=int, default=50 * 1024 * 1024)
    args = parser.parse_args()
    if args.max_rows < 1 or args.max_bytes < 1024:
        raise SystemExit("Limites de découpage invalides.")
    args.output_dir.mkdir(parents=True, exist_ok=True)\n    if any(args.output_dir.iterdir()):\n        raise SystemExit(f"Le dossier de sortie doit être vide pour éviter de mélanger d’anciens chunks : {args.output_dir}")

    manifest = {
        "format": "forfait-mobile-box-arcep-sql-chunks-v1",
        "offline_only": True,
        "cloudflare_accessed": False,
        "d1_accessed": False,
        "production_modified": False,
        "chunk_policy": {"max_rows": args.max_rows, "max_bytes": args.max_bytes},
        "source_files": [],
        "chunks": [],
        "totals": {"rows": 0, "chunks": 0, "bytes": 0},
    }

    for filename, operator in EXPECTED.items():
        source = args.input_dir / filename
        if not source.is_file() or source.stat().st_size == 0:
            raise SystemExit(f"Fichier source absent ou vide : {source}")
        source_rows = 0
        chunk_rows = []
        chunk_bytes = 0
        chunk_number = 0

        def flush():
            nonlocal chunk_rows, chunk_bytes, chunk_number
            if not chunk_rows:
                return
            chunk_number += 1
            entry = write_chunk(args.output_dir, operator, chunk_number, chunk_rows)
            if entry["rows"] > args.max_rows or entry["bytes"] > args.max_bytes:
                raise SystemExit(f"Chunk hors limites : {entry['file']}")
            manifest["chunks"].append(entry)
            manifest["totals"]["rows"] += entry["rows"]
            manifest["totals"]["chunks"] += 1
            manifest["totals"]["bytes"] += entry["bytes"]
            chunk_rows = []
            chunk_bytes = 0

        with source.open("r", encoding="utf-8") as stream:
            for line_number, line in enumerate(stream, 1):
                statement = line.strip()
                if not statement or statement.startswith("--"):
                    continue
                if statement.upper() in ("BEGIN TRANSACTION;", "BEGIN;", "COMMIT;"):
                    continue
                if not statement.upper().startswith("INSERT OR REPLACE INTO NETWORK_GRID "):
                    raise SystemExit(f"Instruction inattendue : {filename}:{line_number}")
                encoded_size = len((statement + "\n").encode("utf-8"))
                if encoded_size > args.max_bytes:
                    raise SystemExit(f"Instruction individuelle trop volumineuse : {filename}:{line_number}")
                if chunk_rows and (
                    len(chunk_rows) >= args.max_rows or chunk_bytes + encoded_size > args.max_bytes
                ):
                    flush()
                chunk_rows.append(statement)
                chunk_bytes += encoded_size
                source_rows += 1
        flush()
        if source_rows == 0:
            raise SystemExit(f"Aucune instruction INSERT dans {filename}")
        manifest["source_files"].append({
            "name": filename,
            "operator": operator,
            "bytes": source.stat().st_size,
            "sha256": digest(source),
            "rows": source_rows,
            "chunks": chunk_number,
        })
        print(f"{operator}: {source_rows:,} lignes -> {chunk_number} chunks")

    if manifest["totals"]["rows"] != sum(item["rows"] for item in manifest["source_files"]):
        raise SystemExit("Le total des lignes découpées ne correspond pas aux sources.")
    manifest_path = args.output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["totals"], ensure_ascii=False))

if __name__ == "__main__":
    main()
