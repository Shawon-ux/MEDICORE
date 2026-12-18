import secrets
from collections import Counter
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session as DB

from .. import config
from ..db import get_db
from ..models import (AuditLog, ClinicalEntity, Document, ExtractionJob, InferenceRun, KnowledgeSource, ModelRegistry, RecordSummary,
                      User, Workspace, now)
from ..security import (PERMISSIONS, ROLE_LABELS, audit, hash_password, notify, require, revoke_user_sessions)
from .auth import user_out

router = APIRouter(tags=["admin"])


# ------------------------------------------------------------ users (FR-01)
@router.get("/users")
def list_users(user: User = Depends(require("user:manage")), db: DB = Depends(get_db)):
    return [user_out(u) | {"created_at": u.created_at.isoformat(), "locked": bool(u.locked_until and u.locked_until > now())}
            for u in db.query(User).order_by(User.created_at).all()]


@router.get("/roles")
def roles(user: User = Depends(require("user:manage"))):
    return [{"role": r, "label": ROLE_LABELS[r], "permissions": sorted(p)} for r, p in PERMISSIONS.items()]


class UserIn(BaseModel):
    name: str
    email: str
    role: str


@router.post("/users", status_code=201)
def create_user(body: UserIn, request: Request, user: User = Depends(require("user:manage")), db: DB = Depends(get_db)):
    email = body.email.strip().lower()
    if "@" not in email or body.role not in PERMISSIONS:
        raise HTTPException(422, "Provide a valid email and role.")
    if db.query(User).filter_by(email=email).first():
        raise HTTPException(409, "A user with this email already exists.")
    temp = secrets.token_urlsafe(9) + "A1"
    u = User(name=body.name.strip()[:120], email=email, role=body.role, password_hash=hash_password(temp), status="active")
    db.add(u)
    db.commit()
    audit(db, user, "user_created", "user", u.id, f"{email} as {body.role}", request=request)
    return {"user": user_out(u), "temporary_password": temp}  # shown once; deliver via an approved secure channel


class UserPatch(BaseModel):
    role: str | None = None
    status: str | None = None
    reset_password: bool = False
    unlock: bool = False


@router.patch("/users/{uid}")
def patch_user(uid: str, body: UserPatch, request: Request, user: User = Depends(require("user:manage")), db: DB = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found.")
    if u.id == user.id and (body.status == "deactivated" or (body.role and body.role != user.role)):
        raise HTTPException(409, "You cannot deactivate or change the role of your own account.")
    out = {}
    if body.role:
        if body.role not in PERMISSIONS:
            raise HTTPException(422, "Unknown role.")
        u.role = body.role
        audit(db, user, "role_changed", "user", u.id, body.role, request=request, commit=False)
    if body.status in ("active", "deactivated"):
        u.status = body.status
        audit(db, user, f"user_{body.status}", "user", u.id, u.email, request=request, commit=False)
        if body.status == "deactivated":
            revoke_user_sessions(db, u.id)
    if body.unlock:
        u.locked_until, u.failed_logins = None, 0
    if body.reset_password:
        temp = secrets.token_urlsafe(9) + "A1"
        u.password_hash = hash_password(temp)
        revoke_user_sessions(db, u.id)
        out["temporary_password"] = temp
        audit(db, user, "password_reset", "user", u.id, u.email, request=request, commit=False)
    db.commit()
    return {"user": user_out(u), **out}


# ------------------------------------------------------------ audit (FR-12)
@router.get("/audit-logs")
def audit_logs(action: str = "", actor: str = "", resource_type: str = "", q: str = "", limit: int = 50, offset: int = 0,
               user: User = Depends(require("audit:read")), db: DB = Depends(get_db)):
    qry = db.query(AuditLog)
    if action:
        qry = qry.filter(AuditLog.action == action)
    if actor:
        qry = qry.filter(AuditLog.actor_label.like(f"%{actor}%"))
    if resource_type:
        qry = qry.filter(AuditLog.resource_type == resource_type)
    if q:
        qry = qry.filter(AuditLog.detail.like(f"%{q}%") | AuditLog.resource_id.like(f"%{q}%"))
    total = qry.count()
    rows = qry.order_by(AuditLog.id.desc()).offset(max(offset, 0)).limit(min(max(limit, 1), 200)).all()
    actions = [a for (a,) in db.query(AuditLog.action).distinct().order_by(AuditLog.action).all()]
    return {"total": total, "actions": actions, "items": [{"id": r.id, "actor": r.actor_label, "action": r.action,
            "resource_type": r.resource_type, "resource_id": r.resource_id, "detail": r.detail, "ip": r.ip,
            "workspace_id": r.workspace_id, "timestamp": r.timestamp.isoformat()} for r in rows]}


# ------------------------------------------------------------ model registry / knowledge sources
class ModelPatch(BaseModel):
    enabled: bool


@router.patch("/models/{mid}")
def patch_model(mid: str, body: ModelPatch, request: Request, user: User = Depends(require("model:manage")), db: DB = Depends(get_db)):
    m = db.get(ModelRegistry, mid)
    if not m:
        raise HTTPException(404, "Model not found.")
    if body.enabled and not m.runner:
        raise HTTPException(409, "Cannot enable a model whose validated weights/runner are not configured.")
    m.enabled = body.enabled
    db.commit()
    audit(db, user, "model_enabled" if m.enabled else "model_disabled", "model", m.id, f"{m.model_name} {m.version}", request=request)
    return {"id": m.id, "enabled": m.enabled}


class SourceIn(BaseModel):
    title: str
    source_url: str = ""
    version: str = "1"
    license: str = ""
    content: str


@router.get("/admin/knowledge-sources")
def admin_sources(user: User = Depends(require("knowledge:manage")), db: DB = Depends(get_db)):
    return [{"id": s.id, "title": s.title, "source_url": s.source_url, "version": s.version, "license": s.license,
             "approval_status": s.approval_status, "chars": len(s.content)} for s in db.query(KnowledgeSource).order_by(KnowledgeSource.title).all()]


@router.post("/admin/knowledge-sources", status_code=201)
def add_source(body: SourceIn, request: Request, user: User = Depends(require("knowledge:manage")), db: DB = Depends(get_db)):
    if len(body.content.strip()) < 50 or not body.title.strip():
        raise HTTPException(422, "Provide a title and at least a short passage of content.")
    s = KnowledgeSource(title=body.title.strip()[:200], source_url=body.source_url[:300], version=body.version[:40], license=body.license[:80],
                        content=body.content, approval_status="pending")
    db.add(s)
    db.commit()
    audit(db, user, "knowledge_source_added", "knowledge_source", s.id, s.title, request=request)
    return {"id": s.id, "approval_status": s.approval_status}


class ApprovalIn(BaseModel):
    approval_status: str


@router.patch("/admin/knowledge-sources/{sid}")
def approve_source(sid: str, body: ApprovalIn, request: Request, user: User = Depends(require("knowledge:manage")), db: DB = Depends(get_db)):
    s = db.get(KnowledgeSource, sid)
    if not s or body.approval_status not in ("approved", "pending", "withdrawn"):
        raise HTTPException(404, "Source not found or invalid status.")
    s.approval_status = body.approval_status
    db.commit()
    audit(db, user, f"knowledge_source_{s.approval_status}", "knowledge_source", s.id, s.title, request=request)
    return {"id": s.id, "approval_status": s.approval_status}


# ------------------------------------------------------------ health + analytics
@router.get("/admin/health")
def health(user: User = Depends(require("system:health")), db: DB = Depends(get_db)):
    try:
        import pytesseract  # noqa
        import shutil
        ocr = bool(shutil.which("tesseract"))
    except ImportError:
        ocr = False
    queue = dict(db.query(Document.status, func.count()).group_by(Document.status).all())
    return {"database": "ok", "storage_files": len(list(config.STORAGE.glob("*.bin"))), "ocr_engine": ocr,
            "queue": {"queued": queue.get("queued", 0), "processing": queue.get("processing", 0), "failed": queue.get("failed", 0)},
            "llm": __import__("app.services.llm", fromlist=["status"]).status(), "users": db.query(User).count(), "models_enabled": db.query(ModelRegistry).filter_by(enabled=True).count(),
            "time": now().isoformat()}


@router.get("/analytics/overview")
def analytics(user: User = Depends(require("analytics:view")), db: DB = Depends(get_db)):
    """Aggregate, de-identified operational and evaluation metrics only — no patient content."""
    today = now().date()
    days = [(today - timedelta(days=i)) for i in range(13, -1, -1)]
    per_day = Counter()
    fails = 0
    jobs = db.query(ExtractionJob).all()
    for j in jobs:
        per_day[j.created_at.date()] += 1
        fails += j.status == "failed"
    ents = db.query(ClinicalEntity.entity_type, ClinicalEntity.review_status, ClinicalEntity.confidence).all()
    reviewed = [e for e in ents if e[1] != "unconfirmed"]
    agree = sum(1 for e in reviewed if e[1] == "confirmed")
    summaries = Counter(s for (s,) in db.query(RecordSummary.review_status).all())
    runs = Counter(s for (s,) in db.query(InferenceRun.review_status).all())
    return {"jobs_total": len(jobs), "failure_rate": round(fails / len(jobs), 3) if jobs else 0,
            "per_day": [{"date": d.isoformat(), "jobs": per_day.get(d, 0)} for d in days],
            "documents": dict(db.query(Document.status, func.count()).group_by(Document.status).all()),
            "doc_types": dict(db.query(Document.doc_type, func.count()).group_by(Document.doc_type).all()),
            "entity_types": dict(Counter(e[0] for e in ents)),
            "extraction_review": {"entities": len(ents), "reviewed": len(reviewed), "confirmed": agree,
                                  "corrected": sum(1 for e in reviewed if e[1] == "corrected"),
                                  "rejected": sum(1 for e in reviewed if e[1] == "rejected"),
                                  "confirmation_rate": round(agree / len(reviewed), 3) if reviewed else None},
            "summaries": dict(summaries), "imaging_runs": dict(runs),
            "workspaces": db.query(func.count(Workspace.id)).scalar(),
            "notice": "Metrics reflect human review of this prototype's rule-based pipeline on the data loaded here. "
                      "They are not clinical performance claims; formal validation needs a representative, separated evaluation dataset."}


@router.get("/admin/workspaces")
def admin_workspaces(user: User = Depends(require("grant:manage")), db: DB = Depends(get_db)):
    """Administrators manage access by internal reference only; they see no clinical content."""
    from ..models import AccessGrant
    counts = dict(db.query(AccessGrant.workspace_id, func.count()).group_by(AccessGrant.workspace_id).all())
    return [{"id": w.id, "internal_ref": w.internal_ref, "synthetic": w.synthetic, "grants": counts.get(w.id, 0)}
            for w in db.query(Workspace).order_by(Workspace.created_at).all()]


# ------------------------------------------------------------ AI settings
class AiSettingsIn(BaseModel):
    api_key: str | None = None      # None = leave unchanged, "" = remove stored key
    general_mode: bool | None = None


@router.get("/admin/ai-settings")
def get_ai_settings(user: User = Depends(require("model:manage"))):
    from ..services import llm
    return llm.status()


@router.put("/admin/ai-settings")
def put_ai_settings(body: AiSettingsIn, request: Request, user: User = Depends(require("model:manage")), db: DB = Depends(get_db)):
    from ..services import llm
    if body.api_key is not None:
        key = body.api_key.strip()
        if key and (len(key) < 20 or " " in key):
            raise HTTPException(422, "That does not look like a valid API key.")
        llm.store_key(key)
        audit(db, user, "ai_key_set" if key else "ai_key_removed", "settings", "anthropic", request=request)  # the key itself is never logged
    if body.general_mode is not None:
        llm.save_setting("general_mode", "on" if body.general_mode else "off")
        audit(db, user, "ai_general_mode", "settings", "general_mode", "on" if body.general_mode else "off", request=request)
    return llm.status()


@router.post("/admin/ai-settings/test")
def test_ai(user: User = Depends(require("model:manage"))):
    from ..services import llm
    if not llm.enabled():
        raise HTTPException(409, "No API key configured.")
    err = llm.test_connection()
    if err:
        raise HTTPException(502, err)
    return {"ok": True, "model": llm.model_name()}
