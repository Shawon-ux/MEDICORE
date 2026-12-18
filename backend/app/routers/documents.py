import threading
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session as DB

from .. import config
from ..db import SessionLocal, get_db
from ..models import (AccessGrant, ClinicalEntity, Document, DocumentVersion, ExtractionJob, ReviewTask, User, now)
from ..security import audit, load_bytes, notify, require, sha256, store_bytes, workspace_for
from ..services import extraction as ex

router = APIRouter(tags=["documents"])
pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="medicore-worker")
_lock = threading.Lock()
DOC_TYPES = {"lab_report", "clinical_note", "discharge_summary", "prescription", "imaging_report", "research", "other"}


def doc_out(d: Document, full=False) -> dict:
    o = {"id": d.id, "workspace_id": d.workspace_id, "doc_type": d.doc_type, "filename": d.filename, "content_type": d.content_type,
         "size": d.size, "status": d.status, "error": d.error, "version": d.version, "doc_date": d.doc_date, "page_count": d.page_count,
         "text_method": d.text_method, "flags": d.flags or [], "created_at": d.created_at.isoformat(), "checksum": d.checksum}
    if full:
        o["text"] = d.text
    return o


def ent_out(e: ClinicalEntity) -> dict:
    return {"id": e.id, "document_id": e.document_id, "entity_type": e.entity_type, "text": e.text,
            "normalized_value": e.normalized_value, "value": e.value, "unit": e.unit, "dose": e.dose, "event_date": e.event_date,
            "abnormal": e.abnormal, "negated": e.negated, "confidence": e.confidence, "span_start": e.span_start,
            "span_end": e.span_end, "review_status": e.review_status, "original": e.original,
            "needs_review": e.confidence < 0.8 and e.review_status == "unconfirmed"}


def get_doc(db: DB, user: User, did: str, request: Request, log=False) -> Document:
    d = db.get(Document, did)
    if not d:
        raise HTTPException(404, "Document not found.")
    workspace_for(db, user, d.workspace_id, request)
    if log:
        audit(db, user, "document_access", "document", d.id, d.filename, workspace_id=d.workspace_id, request=request)
    return d


# ------------------------------------------------------------------ background processing
def process_document(doc_id: str, requested_by: str | None, attempt: int = 1):
    db = SessionLocal()
    try:
        d = db.get(Document, doc_id)
        if not d:
            return
        job = ExtractionJob(document_id=d.id, status="processing", pipeline_version=config.MODEL_VERSION_NER, started_at=now())
        db.add(job)
        d.status, d.error = "processing", None
        db.commit()
        try:
            data = load_bytes(d.storage_key)
            text, method, pages = ex.extract_text(data, d.content_type)
            ents, doc_date = ex.extract_entities(text, method)
            d.text, d.text_method, d.page_count, d.doc_date = text, method, pages, doc_date
            if d.doc_type == "other":
                d.doc_type = ex.classify_document(text, d.filename)
            db.query(ClinicalEntity).filter_by(document_id=d.id).delete()
            for e in ents:
                db.add(ClinicalEntity(document_id=d.id, entity_type=e.entity_type, text=e.text[:200], normalized_value=e.normalized_value[:200],
                                      value=e.value, unit=e.unit, dose=e.dose, event_date=e.event_date, abnormal=e.abnormal,
                                      negated=e.negated, confidence=e.confidence, span_start=e.span_start, span_end=e.span_end))
            d.status = "completed"
            job.status = "completed"
            low = sum(1 for e in ents if e.confidence < 0.8 and e.entity_type != "date")
            if low:
                db.query(ReviewTask).filter_by(resource_type="entities", resource_id=d.id, status="pending").delete()
                db.add(ReviewTask(resource_type="entities", resource_id=d.id, workspace_id=d.workspace_id,
                                  title=f"{low} low-confidence extraction(s) in {d.filename}"))
            job.finished_at = now()
            db.commit()
            if requested_by:
                notify(db, requested_by, "processing", f"Processing finished for {d.filename}.", f"/documents/{d.id}")
        except ex.ExtractionError as e:
            db.rollback()
            d = db.get(Document, doc_id)
            d.status, d.error = "failed", str(e)
            db.query(ExtractionJob).filter_by(document_id=d.id, status="processing").update({"status": "failed", "error": str(e), "finished_at": now()})
            db.commit()
            if requested_by:
                notify(db, requested_by, "processing", f"Processing failed for {d.filename}.", f"/documents/{d.id}")
        except Exception:  # unexpected: retry once, never leak internals
            db.rollback()
            if attempt < 2:
                db.close()
                return process_document(doc_id, requested_by, attempt + 1)
            d = db.get(Document, doc_id)
            d.status, d.error = "failed", "An internal processing error occurred. The job can be retried."
            db.commit()
    finally:
        db.close()


def queue_processing(db: DB, d: Document, user_id: str | None):
    with _lock:
        if d.status in ("queued", "processing"):
            return
        d.status, d.error = "queued", None
        db.commit()
    pool.submit(process_document, d.id, user_id)


# ------------------------------------------------------------------ endpoints
async def _read_validated(file: UploadFile) -> tuple[bytes, str]:
    ctype = (file.content_type or "").split(";")[0].lower()
    if ctype not in config.ALLOWED_DOC_TYPES:
        raise HTTPException(415, "Unsupported file type. Allowed: PDF, PNG, JPEG and plain text.")
    data = await file.read(config.MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(data) > config.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File exceeds the {config.MAX_UPLOAD_MB} MB limit.")
    if not data:
        raise HTTPException(422, "The file is empty.")
    if not ex.validate_magic(data, ctype):
        raise HTTPException(422, "File content does not match its declared type or is corrupt.")
    return data, ctype


@router.post("/workspaces/{wid}/documents", status_code=201)
async def upload_document(wid: str, request: Request, file: UploadFile = File(...), doc_type: str = Form("other"),
                          user: User = Depends(require("doc:upload")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, wid, request)
    data, ctype = await _read_validated(file)
    name = (file.filename or "document").replace("\\", "/").split("/")[-1][:200]
    d = Document(workspace_id=ws.id, doc_type=doc_type if doc_type in DOC_TYPES else "other", filename=name, content_type=ctype,
                 size=len(data), storage_key=store_bytes(data), checksum=sha256(data), uploaded_by=user.id,
                 flags=ex.scan_upload(data, ctype))
    db.add(d)
    db.flush()
    db.add(DocumentVersion(document_id=d.id, version=1, storage_key=d.storage_key, checksum=d.checksum, uploaded_by=user.id))
    db.commit()
    audit(db, user, "document_uploaded", "document", d.id, name, workspace_id=ws.id, request=request)
    queue_processing(db, d, user.id)
    return doc_out(d)


@router.post("/documents/{did}/versions", status_code=201)
async def upload_version(did: str, request: Request, file: UploadFile = File(...), user: User = Depends(require("doc:upload")),
                         db: DB = Depends(get_db)):
    d = get_doc(db, user, did, request)
    data, ctype = await _read_validated(file)
    d.version += 1
    d.storage_key, d.checksum, d.size, d.content_type = store_bytes(data), sha256(data), len(data), ctype
    d.flags = ex.scan_upload(data, ctype)
    db.add(DocumentVersion(document_id=d.id, version=d.version, storage_key=d.storage_key, checksum=d.checksum, uploaded_by=user.id))
    db.commit()
    audit(db, user, "document_version_added", "document", d.id, f"v{d.version}", workspace_id=d.workspace_id, request=request)
    queue_processing(db, d, user.id)
    return doc_out(d)


@router.get("/workspaces/{wid}/documents")
def list_documents(wid: str, request: Request, q: str = "", doc_type: str = "", status: str = "", date_from: str = "", date_to: str = "",
                   user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, wid, request)
    qry = db.query(Document).filter_by(workspace_id=ws.id)
    if doc_type:
        qry = qry.filter(Document.doc_type == doc_type)
    if status:
        qry = qry.filter(Document.status == status)
    if date_from:
        qry = qry.filter(Document.doc_date >= date_from)
    if date_to:
        qry = qry.filter(Document.doc_date <= date_to)
    if q:
        like = f"%{q.lower()}%"
        from sqlalchemy import func
        qry = qry.filter(func.lower(Document.filename).like(like) | func.lower(Document.text).like(like))
    return [doc_out(d) for d in qry.order_by(Document.created_at.desc()).all()]


@router.get("/documents/{did}")
def document(did: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    d = get_doc(db, user, did, request, log=True)
    out = doc_out(d, full=True)
    out["versions"] = [{"version": v.version, "checksum": v.checksum, "created_at": v.created_at.isoformat()} for v in d.versions]
    out["sections"] = ex.detect_sections(d.text) if d.text else []
    return out


@router.get("/documents/{did}/file")
def document_file(did: str, request: Request, download: bool = False, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    d = get_doc(db, user, did, request)
    audit(db, user, "document_download" if download else "document_preview", "document", d.id, d.filename,
          workspace_id=d.workspace_id, request=request)
    disp = "attachment" if download else "inline"
    return Response(load_bytes(d.storage_key), media_type=d.content_type, headers={
        "Content-Disposition": f'{disp}; filename="{d.filename.replace(chr(34), "")}"', "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"})


@router.post("/documents/{did}/process", status_code=202)
def process(did: str, request: Request, user: User = Depends(require("doc:process")), db: DB = Depends(get_db)):
    d = get_doc(db, user, did, request)
    audit(db, user, "document_reprocess", "document", d.id, d.filename, workspace_id=d.workspace_id, request=request)
    queue_processing(db, d, user.id)
    return doc_out(d)


@router.get("/documents/{did}/extractions")
def extractions(did: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    d = get_doc(db, user, did, request)
    ents = db.query(ClinicalEntity).filter_by(document_id=d.id).order_by(ClinicalEntity.span_start).all()
    return {"document": doc_out(d), "pipeline": config.MODEL_VERSION_NER, "entities": [ent_out(e) for e in ents]}


class EntityReview(BaseModel):
    action: str  # confirm|reject|correct|reset
    normalized_value: str | None = None
    value: float | None = None
    unit: str | None = None
    dose: str | None = None


@router.patch("/entities/{eid}")
def review_entity(eid: str, body: EntityReview, request: Request, user: User = Depends(require("entity:review")), db: DB = Depends(get_db)):
    e = db.get(ClinicalEntity, eid)
    if not e:
        raise HTTPException(404, "Entity not found.")
    d = get_doc(db, user, e.document_id, request)
    if body.action not in ("confirm", "reject", "correct", "reset"):
        raise HTTPException(422, "Unknown action.")
    if e.original is None:  # preserve the original model output alongside edits (FR-09)
        e.original = {"normalized_value": e.normalized_value, "value": e.value, "unit": e.unit, "dose": e.dose, "confidence": e.confidence}
    if body.action == "correct":
        e.normalized_value = (body.normalized_value or e.normalized_value)[:200]
        if body.value is not None:
            e.value = body.value
        e.unit = body.unit if body.unit is not None else e.unit
        e.dose = body.dose if body.dose is not None else e.dose
        e.review_status = "corrected"
    elif body.action == "reset":
        o = e.original
        e.normalized_value, e.value, e.unit, e.dose = o["normalized_value"], o["value"], o["unit"], o["dose"]
        e.review_status = "unconfirmed"
    else:
        e.review_status = "confirmed" if body.action == "confirm" else "rejected"
    e.reviewed_by, e.reviewed_at = (None, None) if body.action == "reset" else (user.id, now())
    db.commit()
    audit(db, user, f"entity_{body.action}", "entity", e.id, e.normalized_value, workspace_id=d.workspace_id, request=request)
    # complete the document's review task when no low-confidence items remain
    left = db.query(ClinicalEntity).filter(ClinicalEntity.document_id == d.id, ClinicalEntity.confidence < 0.8,
                                           ClinicalEntity.review_status == "unconfirmed", ClinicalEntity.entity_type != "date").count()
    if not left:
        db.query(ReviewTask).filter_by(resource_type="entities", resource_id=d.id, status="pending").update(
            {"status": "done", "reviewer_id": user.id, "resolved_at": now()})
        db.commit()
    return ent_out(e)
