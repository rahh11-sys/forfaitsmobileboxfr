"""Isolated SQLite integration checks for the D1 migrations and admin workflow."""
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"


class D1MigrationIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.apply_migrations()

    def tearDown(self):
        self.db.close()

    def apply_migrations(self):
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            self.db.executescript(migration.read_text(encoding="utf-8"))
        self.db.commit()

    def add_submission(self):
        self.db.execute(
            """INSERT INTO submissions
               (id, encrypted_data, iv, key_version, created_at)
               VALUES ('sub-1', 'ciphertext', 'iv', 'v1', 1000)"""
        )
        self.db.commit()

    def test_migrations_apply_idempotently(self):
        self.apply_migrations()
        tables = {r["name"] for r in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        )}
        self.assertTrue({
            "submissions", "prospects", "audit_events", "consent_events",
            "submission_workflow", "admin_notification_outbox",
            "admin_action_events", "network_grid",
        }.issubset(tables))

    def test_status_change_is_audited_and_same_status_is_noop(self):
        self.add_submission()

        def change(status, event_id, timestamp):
            self.db.execute(
                """INSERT INTO admin_action_events
                   (id, submission_id, action, from_status, to_status, actor, created_at)
                   SELECT ?, s.id, 'status_changed', COALESCE(w.status, 'new'), ?,
                          'test-admin', ?
                   FROM submissions s
                   LEFT JOIN submission_workflow w ON w.submission_id=s.id
                   WHERE s.id=? AND COALESCE(w.status, 'new') <> ?""",
                (event_id, status, timestamp, "sub-1", status),
            )
            self.db.execute(
                """INSERT INTO submission_workflow
                   (submission_id,status,updated_at,updated_by) VALUES (?,?,?,?)
                   ON CONFLICT(submission_id) DO UPDATE SET
                     status=excluded.status, updated_at=excluded.updated_at,
                     updated_by=excluded.updated_by
                   WHERE submission_workflow.status <> excluded.status""",
                ("sub-1", status, timestamp, "test-admin"),
            )
            self.db.execute(
                """INSERT INTO audit_events(event_type,record_count,created_at)
                   SELECT ?,1,? WHERE EXISTS
                   (SELECT 1 FROM admin_action_events WHERE id=?)""",
                ("request_status_" + status, timestamp, event_id),
            )
            self.db.commit()

        change("contacted", "event-1", 1100)
        change("contacted", "event-2", 1200)
        event = self.db.execute(
            "SELECT from_status,to_status FROM admin_action_events"
        ).fetchone()
        self.assertEqual((event["from_status"], event["to_status"]), ("new", "contacted"))
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM admin_action_events"
        ).fetchone()[0], 1)
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM audit_events"
        ).fetchone()[0], 1)

    def test_history_is_immutable_but_parent_cascade_remains_possible(self):
        self.add_submission()
        self.db.execute(
            """INSERT INTO admin_action_events
               (id,submission_id,action,from_status,to_status,actor,created_at)
               VALUES ('event-1','sub-1','status_changed','new','processed','admin',1200)"""
        )
        self.db.commit()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "UPDATE admin_action_events SET to_status='archived' WHERE id='event-1'"
            )
        self.db.rollback()
        self.db.execute("DELETE FROM submissions WHERE id='sub-1'")
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM admin_action_events"
        ).fetchone()[0], 0)

    def test_outbox_idempotency_key_is_unique(self):
        self.add_submission()
        sql = """INSERT INTO admin_notification_outbox
          (id,submission_id,event_type,status,attempts,created_at,idempotency_key)
          VALUES (?,?,?,?,?,?,?)"""
        self.db.execute(sql, ("n1","sub-1","new_submission","queued",0,1000,"key-1"))
        self.db.commit()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ("n2","sub-1","new_submission","queued",0,1001,"key-1"))
        self.db.rollback()

    def test_consent_schema_rejects_unknown_purpose(self):
        self.add_submission()
        sql = """INSERT INTO consent_events
          (id,submission_id,purpose,channel,decision,policy_version,captured_at)
          VALUES (?,?,?,?,?,?,?)"""
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ("c1","sub-1","unknown","email","granted","v1",1000))
        self.db.rollback()


if __name__ == "__main__":
    unittest.main()
