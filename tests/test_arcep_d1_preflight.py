import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "preflight_arcep_d1_import.py"
OPERATORS = {
    "FREE": "2026_T2_couv_Metropole_FREE_4G_data.sql",
    "BOUY": "2026_T2_couv_Metropole_BOUY_4G_data.sql",
    "OF": "2026_T2_couv_Metropole_OF_4G_data.sql",
    "SFR0": "2026_T2_couv_Metropole_SFR0_4G_data.sql",
}

class ArcepD1PreflightTests(unittest.TestCase):
    def test_valid_four_operator_files_produce_offline_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sql_dir = root / "sql"
            sql_dir.mkdir()
            for index, (operator, filename) in enumerate(OPERATORS.items(), 1):
                statement = (
                    "INSERT OR REPLACE INTO network_grid "
                    "(id,operator_code,technology,latitude,longitude,coverage_level,"
                    "qos_observations,median_download,median_upload,qos_campaign_year,"
                    "source_version,granularity,method,updated_at) VALUES "
                    f"('id-{index}','{operator}','4G',48.0,2.0,'TBC',0,NULL,NULL,NULL,"
                    "'ARCEP-COVERAGE-2026_T2','grid_500m','theoretical_polygon_centres',1);"
                )
                (sql_dir / filename).write_text(
                    "-- coverage test\nBEGIN TRANSACTION;\n" + statement + "\nCOMMIT;\n",
                    encoding="utf-8",
                )
            report_path = root / "report.json"
            db_path = root / "preflight.sqlite"
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--sql-dir", str(sql_dir),
                 "--output", str(report_path), "--database", str(db_path)],
                check=True, capture_output=True, text=True,
            )
            report = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertEqual(report["total_rows"], 4)
            self.assertEqual(report["rows_by_operator"], {key: 1 for key in OPERATORS})
            self.assertEqual(report["sqlite_integrity_check"], "ok")
            self.assertFalse(report["d1_accessed"])
            self.assertFalse(report["cloudflare_accessed"])
            self.assertFalse(report["production_modified"])
            self.assertTrue(db_path.exists())
            self.assertGreater(db_path.stat().st_size, 0)
            self.assertIn('"total_rows": 4', result.stdout)

    def test_existing_sqlite_output_is_never_deleted(self):\n        with tempfile.TemporaryDirectory() as tmp:\n            root = Path(tmp)\n            sql_dir = root / "sql"\n            sql_dir.mkdir()\n            db_path = root / "keep.sqlite"\n            db_path.write_bytes(b"do-not-delete")\n            result = subprocess.run(\n                [sys.executable, str(SCRIPT), "--sql-dir", str(sql_dir),\n                 "--output", str(root / "report.json"), "--database", str(db_path)],\n                capture_output=True, text=True,\n            )\n            self.assertNotEqual(result.returncode, 0)\n            self.assertEqual(db_path.read_bytes(), b"do-not-delete")\n            self.assertIn("refus de la supprimer", result.stderr)\n\n    def test_missing_operator_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sql_dir = root / "sql"
            sql_dir.mkdir()
            (sql_dir / OPERATORS["FREE"]).write_text("", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--sql-dir", str(sql_dir),
                 "--output", str(root / "report.json"),
                 "--database", str(root / "preflight.sqlite")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("manquant ou vide", result.stderr)

if __name__ == "__main__":
    unittest.main()
