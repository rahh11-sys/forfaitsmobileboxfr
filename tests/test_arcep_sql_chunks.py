import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "split_arcep_sql_chunks.py"
FILES = {
    "FREE": "2026_T2_couv_Metropole_FREE_4G_data.sql",
    "BOUY": "2026_T2_couv_Metropole_BOUY_4G_data.sql",
    "OF": "2026_T2_couv_Metropole_OF_4G_data.sql",
    "SFR0": "2026_T2_couv_Metropole_SFR0_4G_data.sql",
}

def insert(operator, index):
    return (
        "INSERT OR REPLACE INTO network_grid "
        "(id,operator_code,technology,latitude,longitude,coverage_level,qos_observations,"
        "median_download,median_upload,qos_campaign_year,source_version,granularity,method,updated_at) "
        f"VALUES ('{operator}-{index}','{operator}','4G',48.0,2.0,'TBC',0,NULL,NULL,NULL,"
        "'ARCEP-COVERAGE-2026_T2','grid_500m','theoretical_polygon_centres',1);"
    )

class ArcepSqlChunkTests(unittest.TestCase):
    def test_splits_all_operators_with_hashes_and_bounded_chunks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source"
            output = root / "chunks"
            source.mkdir()
            for operator, filename in FILES.items():
                lines = ["-- comment", "BEGIN TRANSACTION;"]
                lines.extend(insert(operator, i) for i in range(7))
                lines.append("COMMIT;")
                (source / filename).write_text("\n".join(lines) + "\n", encoding="utf-8")
            subprocess.run(
                [sys.executable, str(SCRIPT), "--input-dir", str(source),
                 "--output-dir", str(output), "--max-rows", "3", "--max-bytes", "4096"],
                check=True, capture_output=True, text=True,
            )
            manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["totals"]["rows"], 28)
            self.assertEqual(manifest["totals"]["chunks"], 12)
            self.assertFalse(manifest["d1_accessed"])
            self.assertFalse(manifest["cloudflare_accessed"])
            for item in manifest["chunks"]:
                chunk = output / item["file"]
                data = chunk.read_bytes()
                self.assertEqual(hashlib.sha256(data).hexdigest(), item["sha256"])
                self.assertLessEqual(item["rows"], 3)
                self.assertLessEqual(item["bytes"], 4096)
                self.assertEqual(data.count(b"INSERT OR REPLACE"), item["rows"])

    def test_refuses_nonempty_output_directory_to_prevent_stale_chunks(self):\n        with tempfile.TemporaryDirectory() as tmp:\n            root = Path(tmp)\n            source = root / "source"\n            output = root / "chunks"\n            source.mkdir()\n            output.mkdir()\n            marker = output / "old-chunk.sql"\n            marker.write_text("keep", encoding="utf-8")\n            for operator, filename in FILES.items():\n                (source / filename).write_text(insert(operator, 1) + "\\n", encoding="utf-8")\n            result = subprocess.run(\n                [sys.executable, str(SCRIPT), "--input-dir", str(source),\n                 "--output-dir", str(output)],\n                capture_output=True, text=True,\n            )\n            self.assertNotEqual(result.returncode, 0)\n            self.assertEqual(marker.read_text(encoding="utf-8"), "keep")\n            self.assertIn("dossier de sortie doit être vide", result.stderr)\n\n    def test_rejects_unexpected_sql_statement(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source"
            source.mkdir()
            for operator, filename in FILES.items():
                content = insert(operator, 1) if operator == "FREE" else insert(operator, 1)
                if operator == "FREE":
                    content += "\nDROP TABLE network_grid;"
                (source / filename).write_text(content + "\n", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--input-dir", str(source),
                 "--output-dir", str(root / "chunks")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Instruction inattendue", result.stderr)

if __name__ == "__main__":
    unittest.main()
