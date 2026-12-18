# MediCore — AI-Powered Medical Intelligence & Clinical Decision-Support (prototype)

Implementation of `MediCore_SRS_v1.pdf`. **Decision-support aid only — not a medical device. Demo data is synthetic.**

## Run
```
start.bat                      # Windows: builds UI, installs deps, serves everything on http://localhost:8000
```
or manually: `cd backend && .venv\Scripts\python -m uvicorn app.main:app --port 8000`; for UI hot-reload run `cd frontend && npm run dev` (http://localhost:5173, proxies /api).
API docs: http://localhost:8000/docs · Tests: `cd backend && .venv\Scripts\python -m pytest`

Demo logins (password `MediCore#2025`): doctor@ · imaging@ · records@ · researcher@ · auditor@ · admin@ `medicore.demo`

## SRS coverage
| SRS | Implementation |
|---|---|
| FR-01 accounts/access | Argon2id, JWT + rotating refresh sessions, lockout, rate limit, optional TOTP MFA, revocation, inactivity expiry, admin invite/deactivate/reset |
| FR-02 workspaces | Unique internal refs, explicit per-workspace grants, search, synthetic flag |
| FR-03 documents | PDF/PNG/JPEG/text, magic-byte + size validation, active-content scan flags, Fernet-encrypted storage, versions, status tracking, preview/download |
| FR-04 OCR & extraction | Native PDF/text; OCR via Tesseract when installed; rule-based NER for conditions, meds (dose), labs (units, flags), procedures, dates, negation; spans + confidence; reviewer correction, nothing auto-confirmed |
| FR-05 summaries | Extractive, every statement cites doc/span; facts vs AI interpretation separated; conflict/missing/outdated flags; model version; approve/reject/edit |
| FR-06 imaging | PNG/JPEG/DICOM ingest (identifiers stripped), viewer (zoom/window/invert/annotate), model registry, **technical image-quality model**, provenance, review |
| FR-07 evidence assistant | BM25 over approved sources, citations, abstains on weak evidence, declines personalised advice |
| FR-08 risk model | Slot present in registry, **disabled** (no validated model) |
| FR-09 review | Queue, original-vs-edited retained, reviewer identity/time |
| FR-10–12 | Search, timeline, filters, analytics (aggregate only), notifications (no clinical detail), audit log, health |

## Honest limitations
* AI components are **transparent rule-based/statistical**, not trained clinical models. No diagnostic imaging model is shipped — `chest-xray-triage` needs validated weights (MONAI/PyTorch) before it can be enabled. Do not claim performance numbers.
* Scanned documents need Tesseract (`pip install pytesseract` + the binary; included in the Docker image).
* SQLite + in-process thread pool stand in for PostgreSQL/pgvector, Celery/Redis and S3 so it runs anywhere; the module boundaries (`services/`, `routers/`) allow swapping them.
* Knowledge sources are short demo paraphrases — verify against the primary guideline.
* Real clinical use requires regulatory, privacy and clinical-safety review (SRS §12).
