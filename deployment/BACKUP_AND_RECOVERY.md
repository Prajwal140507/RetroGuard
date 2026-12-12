# RetroGuard — Backup, Migration & Recovery Guide

> Note: Cloud backup and restore procedures documented below apply after Phase 8 cloud deployment and have not yet been executed against a live Render PostgreSQL database.

---

## 1. Local SQLite Database Backup & Restore

RetroGuard's local development database is stored at `backend/instance/retroguard_local.db` (excluded from Git).

**Create a timestamped local backup (PowerShell):**
```powershell
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
Copy-Item "backend\instance\retroguard_local.db" "backend\instance\retroguard_backup_$stamp.db"
```
*(Stop the Flask backend briefly before copying to guarantee a clean snapshot, or export CSV/PDF reports anytime via the History & Reports screen.)*

**Restore from a local backup:**
```powershell
Copy-Item "backend\instance\retroguard_backup_<timestamp>.db" "backend\instance\retroguard_local.db" -Force
```

---

## 2. Cloud PostgreSQL Backup Options (Render)

1. **Automated Render Backups:** Available on paid Render PostgreSQL plans; **not included** on the Free PostgreSQL tier (which also expires 30 days after creation).
2. **Manual `pg_dump` Logical Backup (from a machine with PostgreSQL client tools):**
   ```bash
   pg_dump "$EXTERNAL_DATABASE_URL" --no-owner --no-acl -F c -f retroguard_cloud_backup.dump
   ```
3. **Application-Level Data Export:** Download CSV telemetry archives (`GET /api/v1/devices/{id}/export`) and PDF summary reports (`GET /api/v1/devices/{id}/report.pdf`) regularly before the 30-day free tier window ends.

---

## 3. Database Migration Procedure

Schema changes are versioned in `backend/migrations/versions/` via Flask-Migrate / Alembic:
```powershell
cd backend
.\venv\Scripts\flask.exe --app run.py db upgrade
```
On Render, `startCommand` automatically executes `flask --app run.py db upgrade` before launching Gunicorn so any fresh or existing PostgreSQL database stays synchronized.

---

## 4. Credential Rotation Procedure

If a key or password is suspected compromised:
1. Generate a new key/password using `secrets.token_urlsafe(...)`.
2. Update `DEVICE_INGEST_KEY`, `ADMIN_API_KEY`, or `SECRET_KEY` in Render Environment Variables (this triggers a rolling service restart; updating `SECRET_KEY` invalidates active operator sessions immediately).
3. Update `OPERATOR_PASSWORD` in Render AND run `flask --app run.py reset-operator --username operator` inside the service shell (or DB update) so the `authorized_users` table matches.
4. Update the matching `DEVICE_INGEST_KEY` in your local simulator `.env` (and future Arduino firmware config).

---

## 5. AI Model Regeneration Procedure

The Isolation Forest artifact (`backend/app/analytics/artifacts/isolation_forest_v1.joblib`) is deterministic (`random_state=42`) and gitignored. Regenerate it anytime with:
```powershell
cd backend
.\venv\Scripts\python.exe -c "from app.analytics.ai_anomaly import train_and_save_model; print(train_and_save_model()['evaluation_metrics'])"
```
Or via authenticated API: `POST /api/v1/ai/retrain`.

---

## 6. Source Code Rollback Using Git

- View recent commits: `git log --oneline -n 10`
- Revert a faulty commit safely without rewriting shared history: `git revert <commit-hash>`
- Inspect differences before pushing: `git diff`
