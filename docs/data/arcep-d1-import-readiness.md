# ARCEP 2026 T2 coverage — D1 import readiness

## Current status

The four review-only SQL files produced by `prepare-arcep-coverage-2026-t2.yml` contain roughly 8.4 million grid-cell inserts. They are reference coverage data only. The artifact is not an import authorization.

The import path is deliberately blocked until capacity, plan, and operational checks are complete. No workflow in this repository should run `wrangler d1 execute`, apply migration `0003`, or access a production D1 database as part of preparation or preflight.

## Why splitting SQL is not enough

Cloudflare's current D1 limits distinguish account plans:

- Free: 500 MB maximum per database, 5 GB total account storage, and 100,000 rows written per day.
- Workers Paid: 10 GB maximum per database, 1 TB account storage, and 50 million included row writes per month.
- Maximum SQL statement length: 100 KB.
- Maximum bulk SQL import file: 5 GiB.
- Bulk imports block the D1 database for the duration of the import.

The generated coverage dataset contains about 8.4 million rows. A Free-plan load cannot be treated as a one-shot operation: its daily write allowance alone would require many days, and the final database must fit under 500 MB including indexes and any existing data. D1 write accounting can include index writes in addition to table-row writes, so the raw 8.4 million-row count is not a reliable estimate of quota consumption. The Paid-plan 10 GB ceiling is also a hard per-database limit. These constraints must be checked against the actual account and existing database before an import design is approved.

Reference: [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), and [D1 import/export guide](https://developers.cloudflare.com/d1/best-practices/import-export-data/).

## Offline preflight

`tools/preflight_arcep_d1_import.py` loads the four generated SQL files into a temporary local SQLite database. It:

1. accepts only the four expected metropolitan operator SQL files;
2. executes only `INSERT OR REPLACE INTO network_grid` statements;
3. verifies per-operator row counts and the complete four-operator set;
4. checks SQLite integrity and duplicate IDs;
5. creates the same two lookup indexes as migration `0003`;
6. reports the resulting SQLite database size for capacity planning.

This is an offline approximation, not a D1 emulator and not a guarantee of final D1 storage use. The report must be reviewed alongside the existing D1 database size, account plan, daily/monthly write usage, and the current data-retention strategy.

## Bounded chunks and resumability

The preparation workflow now splits the validated SQL into deterministic chunks, with at most 100,000 INSERT statements and 50 MiB per file. Each chunk has a SHA-256 checksum, row count, operator, and stable filename in `chunks/manifest.json`. Transaction-control statements are omitted; each data row remains an idempotent `INSERT OR REPLACE` keyed by the stable ARCEP grid-cell ID. Replaying a chunk is therefore designed to converge to the same table contents, but still consumes write capacity and must not be used as a substitute for a recorded checkpoint.

The workflow does not execute these chunks. A future import runner must process one chunk at a time, persist progress only after successful completion and verification, and safely replay the last unconfirmed chunk. The D1 import endpoint blocks database access during each import, so the operator must plan maintenance windows and verify the import API's current behavior before production use. No automatic import or remote checkpoint has been enabled.

## Required gates before any D1 import

- Confirm the Cloudflare plan and current D1 storage/row-write usage.
- Confirm available storage headroom after accounting for existing tables, indexes, and future growth.
- Take and verify a recoverable backup / Time Travel restore point.
- Apply migration `0003` only after confirming that it is safe and compatible with the actual database.
- Design resumable, idempotent batches with a recorded checkpoint per operator/chunk. A failed chunk must not cause earlier chunks to be replayed blindly.
- Keep the import command in a separate manually triggered workflow with explicit confirmation. Preparation workflows remain read-only with respect to Cloudflare.
- Test the complete procedure against a disposable D1 database before production.
- Obtain explicit user approval before any remote migration, D1 write, or production deployment.

## Current safety boundary

The preflight workflow is local to the GitHub Actions runner. It does not use Cloudflare credentials, D1 bindings, secrets, production URLs, visitor data, or prospect data. It produces a report and temporary SQLite file only; the temporary database is not uploaded as an artifact.
