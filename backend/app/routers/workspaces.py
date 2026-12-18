import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session as DB

from ..db import get_db
from ..models import (AccessGrant, ClinicalEntity, Document, ImagingStudy, RecordSummary, ReviewTask, User, Workspace)
from ..security import CLINICAL_ROLES, audit, current_user, require, workspace_for

router = APIRouter(tags=["workspaces"])


def ws_out(db: DB, ws: Workspace) -> dict:
    docs = db.query(func.count(Document.id)).filter_by(workspace_id=ws.id).scalar()
    imgs = db.query(func.count(ImagingStudy.id)).filter_by(workspace_id=ws.id).scalar()
    pend = db.query(func.count(ReviewTask.id)).filter_by(workspace_id=ws.id, status="pending").scalar()
    latest = db.query(RecordSummary).filter_by(workspace_id=ws.id).order_by(RecordSummary.created_at.desc()).first()
    return {"id": ws.id, "internal_ref": ws.internal_ref, "display_name": ws.display_name, "age": ws.age, "sex": ws.sex,
            "notes": ws.notes, "synthetic": ws.synthetic, "status": ws.status, "created_at": ws.created_at.isoformat(),
            "documents": docs, "imaging_studies": imgs, "pending_reviews": pend,
            "latest_summary_status": latest.review_status if latest else None}


def my_workspace_ids(db: DB, user: User) -> list[str]:
    if user.role not in CLINICAL_ROLES:
        return []
    return [g.workspace_id for g in db.query(AccessGrant).filter_by(user_id=user.id).all()]


@router.get("/workspaces")
def list_workspaces(q: str = "", user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ids = my_workspace_ids(db, user)
    qry = db.query(Workspace).filter(Workspace.id.in_(ids))
    if q:
        like = f"%{q.lower()}%"
        qry = qry.filter(func.lower(Workspace.display_name).like(like) | func.lower(Workspace.internal_ref).like(like))
    return [ws_out(db, w) for w in qry.order_by(Workspace.created_at.desc()).all()]


class WorkspaceIn(BaseModel):
    display_name: str
    age: int | None = None
    sex: str | None = None
    notes: str = ""
    synthetic: bool = True


@router.post("/workspaces", status_code=201)
def create_workspace(body: WorkspaceIn, request: Request, user: User = Depends(require("workspace:create")), db: DB = Depends(get_db)):
    if not body.display_name.strip():
        raise HTTPException(422, "A display name or pseudonym is required.")
    ws = Workspace(internal_ref="PT-" + secrets.token_hex(3).upper(), display_name=body.display_name.strip()[:120], age=body.age,
                   sex=body.sex, notes=body.notes[:2000], synthetic=body.synthetic, created_by=user.id)
    db.add(ws)
    db.flush()
    db.add(AccessGrant(workspace_id=ws.id, user_id=user.id, granted_by=user.id))
    db.commit()
    audit(db, user, "workspace_created", "workspace", ws.id, ws.internal_ref, workspace_id=ws.id, request=request)
    return ws_out(db, ws)


@router.get("/workspaces/{wid}")
def get_workspace(wid: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, wid, request, log=True)
    return ws_out(db, ws)


@router.get("/workspaces/{wid}/timeline")
def timeline(wid: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, wid, request)
    docs = db.query(Document).filter_by(workspace_id=ws.id, status="completed").all()
    names = {d.id: d for d in docs}
    events = []
    for d in docs:
        events.append({"date": d.doc_date or d.created_at.date().isoformat(), "kind": "document", "title": d.filename,
                       "detail": d.doc_type.replace("_", " "), "document_id": d.id, "span_start": None})
    ents = db.query(ClinicalEntity).filter(ClinicalEntity.document_id.in_(list(names)) if names else False,
                                           ClinicalEntity.entity_type != "date", ClinicalEntity.review_status != "rejected").all()
    for e in ents:
        d = names[e.document_id]
        if e.negated:
            continue
        title = e.normalized_value
        if e.entity_type == "lab" and e.value is not None:
            title = f"{e.normalized_value}: {e.dose if e.dose else f'{e.value:g}'} {e.unit or ''}".strip()
        elif e.entity_type == "medication" and e.dose:
            title = f"{e.normalized_value} {e.dose}"
        events.append({"date": e.event_date or d.doc_date or d.created_at.date().isoformat(), "kind": e.entity_type,
                       "title": title, "detail": e.abnormal or "", "document_id": d.id, "span_start": e.span_start,
                       "confidence": e.confidence})
    for s in db.query(ImagingStudy).filter_by(workspace_id=ws.id).all():
        events.append({"date": s.created_at.date().isoformat(), "kind": "imaging", "title": f"{s.modality} study: {s.filename}",
                       "detail": s.description, "document_id": None, "study_id": s.id})
    events.sort(key=lambda e: e["date"], reverse=True)
    return events


# ---------------------------------------------------------------- access grants
@router.get("/workspaces/{wid}/grants")
def list_grants(wid: str, user: User = Depends(require("grant:manage")), db: DB = Depends(get_db)):
    if not db.get(Workspace, wid):
        raise HTTPException(404, "Workspace not found.")
    rows = db.query(AccessGrant, User).join(User, User.id == AccessGrant.user_id).filter(AccessGrant.workspace_id == wid).all()
    return [{"id": g.id, "user_id": u.id, "name": u.name, "email": u.email, "role": u.role, "permission": g.permission} for g, u in rows]


class GrantIn(BaseModel):
    user_id: str


@router.post("/workspaces/{wid}/grants", status_code=201)
def add_grant(wid: str, body: GrantIn, request: Request, user: User = Depends(require("grant:manage")), db: DB = Depends(get_db)):
    ws, target = db.get(Workspace, wid), db.get(User, body.user_id)
    if not ws or not target:
        raise HTTPException(404, "Workspace or user not found.")
    if target.role not in CLINICAL_ROLES:
        raise HTTPException(422, "Only clinical roles (healthcare professional, imaging reviewer, records officer) can be granted workspace access.")
    if not db.query(AccessGrant).filter_by(workspace_id=wid, user_id=target.id).first():
        db.add(AccessGrant(workspace_id=wid, user_id=target.id, granted_by=user.id))
        db.commit()
    audit(db, user, "access_granted", "workspace", wid, f"user {target.email}", workspace_id=wid, request=request)
    return {"ok": True}


@router.delete("/workspaces/{wid}/grants/{gid}")
def revoke_grant(wid: str, gid: str, request: Request, user: User = Depends(require("grant:manage")), db: DB = Depends(get_db)):
    g = db.get(AccessGrant, gid)
    if not g or g.workspace_id != wid:
        raise HTTPException(404, "Grant not found.")
    db.delete(g)
    db.commit()
    audit(db, user, "access_revoked", "workspace", wid, f"user {g.user_id}", workspace_id=wid, request=request)
    return {"ok": True}


# ---------------------------------------------------------------- global search (FR-10)
@router.get("/search")
def search(q: str, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    q = q.strip()
    if len(q) < 2:
        return {"workspaces": [], "documents": []}
    ids = my_workspace_ids(db, user)
    like = f"%{q.lower()}%"
    wss = db.query(Workspace).filter(Workspace.id.in_(ids), func.lower(Workspace.display_name).like(like)
                                     | func.lower(Workspace.internal_ref).like(like)).limit(8).all()
    docs = db.query(Document).filter(Document.workspace_id.in_(ids), func.lower(Document.filename).like(like)
                                     | func.lower(Document.text).like(like)).limit(15).all()
    out = []
    for d in docs:
        snippet = ""
        if d.text:
            i = d.text.lower().find(q.lower())
            if i >= 0:
                snippet = d.text[max(0, i - 50):i + 90].replace("\n", " ")
        out.append({"id": d.id, "workspace_id": d.workspace_id, "filename": d.filename, "doc_type": d.doc_type,
                    "snippet": snippet, "span_start": d.text.lower().find(q.lower()) if d.text else None})
    return {"workspaces": [ws_out(db, w) for w in wss], "documents": out}


@router.get("/dashboard")
def dashboard(user: User = Depends(current_user), db: DB = Depends(get_db)):
    ids = my_workspace_ids(db, user)
    docs = db.query(Document).filter(Document.workspace_id.in_(ids)) if ids else None
    status = {}
    recent = []
    if docs is not None:
        for s, c in db.query(Document.status, func.count()).filter(Document.workspace_id.in_(ids)).group_by(Document.status).all():
            status[s] = c
        recent = [{"id": d.id, "filename": d.filename, "status": d.status, "workspace_id": d.workspace_id,
                   "created_at": d.created_at.isoformat()} for d in docs.order_by(Document.created_at.desc()).limit(6).all()]
    pending = db.query(ReviewTask).filter(ReviewTask.workspace_id.in_(ids), ReviewTask.status == "pending").count() if ids else 0
    wss = db.query(Workspace).filter(Workspace.id.in_(ids)).order_by(Workspace.created_at.desc()).limit(5).all() if ids else []
    return {"workspace_count": len(ids), "pending_reviews": pending, "document_status": status, "recent_documents": recent,
            "workspaces": [ws_out(db, w) for w in wss]}
