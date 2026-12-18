"""Summaries, imaging, knowledge assistant and review queue."""
import io

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session as DB

from .. import config
from ..db import get_db
from ..models import (AccessGrant, ClinicalEntity, Document, ImagingStudy, InferenceRun, KnowledgeQuery, KnowledgeSource,
                      ModelRegistry, RecordSummary, ReviewTask, SummarySource, User, Workspace, now)
from ..security import (CLINICAL_ROLES, PERMISSIONS, audit, current_user, load_bytes, notify, rate_limit, require, sha256, store_bytes, workspace_for)
from ..services import imaging as img
from ..services import llm, retrieval
from ..services.summarizer import build_summary
from .workspaces import my_workspace_ids

router = APIRouter(tags=["clinical"])
AI_LABEL = "AI-generated draft — requires review by a qualified professional. Not a diagnosis."


def notify_reviewers(db: DB, ws_id: str, perm: str, exclude: str, message: str, link: str):
    rows = db.query(User).join(AccessGrant, AccessGrant.user_id == User.id).filter(AccessGrant.workspace_id == ws_id, User.status == "active").all()
    for u in rows:
        if u.id != exclude and perm in PERMISSIONS.get(u.role, set()):
            notify(db, u.id, "review", message, link)


# ============================================================ summaries (FR-05)
def summary_out(db: DB, s: RecordSummary) -> dict:
    srcs = db.query(SummarySource).filter_by(summary_id=s.id).order_by(SummarySource.ref_no).all()
    names = {d.id: d.filename for d in db.query(Document).filter(Document.id.in_([x.document_id for x in srcs] or [""])).all()}
    reviewer = db.get(User, s.reviewed_by) if s.reviewed_by else None
    return {"id": s.id, "workspace_id": s.workspace_id, "content": s.content, "model_version": s.model_version,
            "review_status": s.review_status, "review_comment": s.review_comment, "edited": s.original_content is not None,
            "original_content": s.original_content, "label": AI_LABEL, "created_at": s.created_at.isoformat(),
            "reviewed_by": reviewer.name if reviewer else None, "reviewed_at": s.reviewed_at.isoformat() if s.reviewed_at else None,
            "sources": [{"ref_no": x.ref_no, "document_id": x.document_id, "filename": names.get(x.document_id, ""),
                         "span_start": x.span_start, "span_end": x.span_end, "excerpt": x.excerpt} for x in srcs]}


class SummaryIn(BaseModel):
    workspace_id: str


@router.post("/summaries", status_code=201)
def generate_summary(body: SummaryIn, request: Request, user: User = Depends(require("summary:generate")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, body.workspace_id, request)
    docs = db.query(Document).filter_by(workspace_id=ws.id, status="completed").all()
    if not docs:
        raise HTTPException(422, "Insufficient source coverage: this workspace has no processed documents to summarize.")
    ents = db.query(ClinicalEntity).filter(ClinicalEntity.document_id.in_([d.id for d in docs])).all()
    res = build_summary(docs, ents)
    if not res["sections"]:
        raise HTTPException(422, "Insufficient source coverage: no clinical information could be extracted from the documents.")
    s = RecordSummary(workspace_id=ws.id, content={"sections": res["sections"], "warnings": res["warnings"], "documents": res["documents"]},
                      summary_text=res["summary_text"], model_version=config.MODEL_VERSION_SUMMARY, created_by=user.id)
    db.add(s)
    db.flush()
    for src in res["sources"]:
        db.add(SummarySource(summary_id=s.id, document_id=src["document_id"], ref_no=src["ref_no"], span_start=src["span_start"],
                             span_end=src["span_end"], excerpt=src["excerpt"]))
    db.add(ReviewTask(resource_type="summary", resource_id=s.id, workspace_id=ws.id, title=f"Summary draft for {ws.display_name}"))
    db.commit()
    audit(db, user, "summary_generated", "summary", s.id, s.model_version, workspace_id=ws.id, request=request)
    notify_reviewers(db, ws.id, "summary:review", user.id, "A summary draft is waiting for review.", f"/summaries/{s.id}")
    return summary_out(db, s)


@router.get("/summaries")
def list_summaries(workspace_id: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, workspace_id, request)
    rows = db.query(RecordSummary).filter_by(workspace_id=ws.id).order_by(RecordSummary.created_at.desc()).all()
    return [{"id": s.id, "review_status": s.review_status, "model_version": s.model_version, "created_at": s.created_at.isoformat(),
             "items": sum(len(x["items"]) for x in s.content["sections"]), "warnings": len(s.content["warnings"])} for s in rows]


@router.get("/summaries/{sid}")
def get_summary(sid: str, request: Request, user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    s = db.get(RecordSummary, sid)
    if not s:
        raise HTTPException(404, "Summary not found.")
    workspace_for(db, user, s.workspace_id, request)
    audit(db, user, "summary_access", "summary", s.id, workspace_id=s.workspace_id, request=request)
    return summary_out(db, s)


class SummaryReview(BaseModel):
    action: str  # approve|reject
    comment: str = ""
    content: dict | None = None  # edited content


@router.post("/summaries/{sid}/review")
def review_summary(sid: str, body: SummaryReview, request: Request, user: User = Depends(require("summary:review")), db: DB = Depends(get_db)):
    s = db.get(RecordSummary, sid)
    if not s:
        raise HTTPException(404, "Summary not found.")
    workspace_for(db, user, s.workspace_id, request)
    if body.action not in ("approve", "reject"):
        raise HTTPException(422, "Action must be approve or reject.")
    if body.content is not None and body.content != s.content:
        if s.original_content is None:
            s.original_content = s.content  # keep original model output next to edits
        s.content = body.content
    s.review_status = "approved" if body.action == "approve" else "rejected"
    s.review_comment, s.reviewed_by, s.reviewed_at = body.comment[:1000], user.id, now()
    db.query(ReviewTask).filter_by(resource_type="summary", resource_id=s.id, status="pending").update(
        {"status": s.review_status, "reviewer_id": user.id, "resolved_at": now()})
    db.commit()
    audit(db, user, f"summary_{s.review_status}", "summary", s.id, body.comment[:200], workspace_id=s.workspace_id, request=request)
    if s.created_by and s.created_by != user.id:
        notify(db, s.created_by, "review", f"Your summary draft was {s.review_status}.", f"/summaries/{s.id}")
    return summary_out(db, s)


# ============================================================ imaging (FR-06)
def study_out(db: DB, s: ImagingStudy) -> dict:
    runs = db.query(InferenceRun).filter_by(study_id=s.id).order_by(InferenceRun.created_at.desc()).all()
    return {"id": s.id, "workspace_id": s.workspace_id, "filename": s.filename, "modality": s.modality, "description": s.description,
            "meta": {k: v for k, v in s.meta.items() if k != "preview_key"}, "created_at": s.created_at.isoformat(),
            "runs": [run_out(db, r) for r in runs]}


def run_out(db: DB, r: InferenceRun) -> dict:
    m = db.get(ModelRegistry, r.model_id)
    rv = db.get(User, r.reviewed_by) if r.reviewed_by else None
    return {"id": r.id, "study_id": r.study_id, "model": {"id": m.id, "name": m.model_name, "version": m.version,
            "validation_status": m.validation_status} if m else None, "status": r.status, "output": r.output,
            "review_status": r.review_status, "review_comment": r.review_comment, "annotations": r.annotations,
            "input_checksum": r.input_checksum, "created_at": r.created_at.isoformat(), "reviewed_by": rv.name if rv else None,
            "label": "AI-assisted technical output — not a diagnosis; pending professional review" if r.review_status == "pending" else None}


def model_out(m: ModelRegistry) -> dict:
    return {"id": m.id, "model_name": m.model_name, "version": m.version, "task": m.task, "modalities": m.modalities,
            "validation_status": m.validation_status, "enabled": m.enabled, "available": bool(m.enabled and m.runner), "card": m.card}


@router.get("/models")
def list_models(user: User = Depends(current_user), db: DB = Depends(get_db)):
    return [model_out(m) for m in db.query(ModelRegistry).order_by(ModelRegistry.model_name).all()]


@router.post("/imaging/studies", status_code=201)
async def register_study(request: Request, workspace_id: str = Form(...), modality: str = Form("OT"), description: str = Form(""),
                         file: UploadFile = File(...), user: User = Depends(require("imaging:upload")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, workspace_id, request)
    data = await file.read(config.MAX_UPLOAD_MB * 4 * 1024 * 1024 + 1)
    if len(data) > config.MAX_UPLOAD_MB * 4 * 1024 * 1024:
        raise HTTPException(413, "Imaging file is too large.")
    try:
        mod, meta, png = img.ingest(data, file.filename or "study", modality)
    except img.ImagingError as e:
        raise HTTPException(422, str(e))
    meta["preview_key"] = store_bytes(png)
    s = ImagingStudy(workspace_id=ws.id, filename=(file.filename or "study")[:200], modality=mod, storage_key=store_bytes(data),
                     checksum=sha256(data), meta=meta, description=description[:200], uploaded_by=user.id)
    db.add(s)
    db.commit()
    audit(db, user, "imaging_uploaded", "imaging_study", s.id, s.filename, workspace_id=ws.id, request=request)
    return study_out(db, s)


@router.get("/workspaces/{wid}/imaging")
def list_studies(wid: str, request: Request, user: User = Depends(require("imaging:view")), db: DB = Depends(get_db)):
    ws = workspace_for(db, user, wid, request)
    return [study_out(db, s) for s in db.query(ImagingStudy).filter_by(workspace_id=ws.id).order_by(ImagingStudy.created_at.desc()).all()]


def _study(db, user, sid, request) -> ImagingStudy:
    s = db.get(ImagingStudy, sid)
    if not s:
        raise HTTPException(404, "Study not found.")
    workspace_for(db, user, s.workspace_id, request)
    return s


@router.get("/imaging/studies/{sid}")
def get_study(sid: str, request: Request, user: User = Depends(require("imaging:view")), db: DB = Depends(get_db)):
    s = _study(db, user, sid, request)
    audit(db, user, "imaging_access", "imaging_study", s.id, workspace_id=s.workspace_id, request=request)
    return study_out(db, s)


@router.get("/imaging/studies/{sid}/image")
def study_image(sid: str, request: Request, user: User = Depends(require("imaging:view")), db: DB = Depends(get_db)):
    s = _study(db, user, sid, request)
    return Response(load_bytes(s.meta["preview_key"]), media_type="image/png", headers={"Cache-Control": "no-store"})


class InferenceIn(BaseModel):
    model_id: str


@router.post("/imaging/studies/{sid}/inference", status_code=201)
def run_inference(sid: str, body: InferenceIn, request: Request, user: User = Depends(require("imaging:run")), db: DB = Depends(get_db)):
    s = _study(db, user, sid, request)
    m = db.get(ModelRegistry, body.model_id)
    if not m:
        raise HTTPException(404, "Model not found.")
    if not m.enabled or not m.runner:
        raise HTTPException(409, f"Model '{m.model_name}' is unavailable: it is disabled or its validated weights are not configured.")
    if m.modalities and s.modality not in m.modalities:
        raise HTTPException(409, f"Model '{m.model_name}' is not validated for modality {s.modality} (supported: {', '.join(m.modalities)}).")
    png = load_bytes(s.meta["preview_key"])
    output = img.run_quality_model(png)
    r = InferenceRun(study_id=s.id, model_id=m.id, output=output, input_checksum=sha256(png), created_by=user.id)
    db.add(r)
    db.flush()
    db.add(ReviewTask(resource_type="inference", resource_id=r.id, workspace_id=s.workspace_id, title=f"{m.model_name} output for {s.filename}"))
    db.commit()
    audit(db, user, "inference_run", "inference", r.id, f"{m.model_name} {m.version}", workspace_id=s.workspace_id, request=request)
    notify_reviewers(db, s.workspace_id, "imaging:review", user.id, "An imaging analysis is waiting for review.", f"/imaging/{s.id}")
    return run_out(db, r)


class RunReview(BaseModel):
    action: str  # accept|reject
    comment: str = ""
    annotations: list[dict] = []


@router.post("/imaging/runs/{rid}/review")
def review_run(rid: str, body: RunReview, request: Request, user: User = Depends(require("imaging:review")), db: DB = Depends(get_db)):
    r = db.get(InferenceRun, rid)
    if not r:
        raise HTTPException(404, "Run not found.")
    s = _study(db, user, r.study_id, request)
    if body.action not in ("accept", "reject"):
        raise HTTPException(422, "Action must be accept or reject.")
    r.review_status = "accepted" if body.action == "accept" else "rejected"
    r.review_comment, r.reviewed_by, r.reviewed_at = body.comment[:1000], user.id, now()
    r.annotations = body.annotations[:50]
    db.query(ReviewTask).filter_by(resource_type="inference", resource_id=r.id, status="pending").update(
        {"status": "approved" if body.action == "accept" else "rejected", "reviewer_id": user.id, "resolved_at": now()})
    db.commit()
    audit(db, user, f"inference_{r.review_status}", "inference", r.id, body.comment[:200], workspace_id=s.workspace_id, request=request)
    return run_out(db, r)


# ============================================================ knowledge assistant (FR-07)
class QueryIn(BaseModel):
    query: str


@router.post("/knowledge/query")
def knowledge_query(body: QueryIn, request: Request, user: User = Depends(require("knowledge:query")), db: DB = Depends(get_db)):
    q = body.query.strip()
    if len(q) < 3 or len(q) > 500:
        raise HTTPException(422, "Enter a question between 3 and 500 characters.")
    rate_limit(f"kq:{user.id}", 30, 60)
    sources = db.query(KnowledgeSource).filter_by(approval_status="approved").all()
    ans = retrieval.search(q, sources)
    ans["generated_by"] = "extractive"
    if llm.enabled():
        if ans["status"] == "answered":  # grounded in approved passages
            try:
                out = llm.write_answer(q, ans["evidence"])
                if out["text"]:
                    ans["explanation"], ans["generated_by"] = out["text"], out["model"]
                    ans["limitations"].insert(0, f"Explanation written by {out['model']} from the retrieved passages only; the question and passages were sent to the AI provider.")
                else:
                    ans["status"] = "abstained"
            except llm.LlmUnavailable:
                ans["limitations"].insert(0, "The language model was unavailable, so an extractive summary of the passages is shown instead.")
        if ans["status"] == "abstained" and llm.general_mode():  # no approved evidence -> general model knowledge, clearly labelled
            try:
                out = llm.general_answer(q)
                ans.update(status="general", explanation=out["text"], generated_by=out["model"], evidence=[],
                           limitations=["General AI knowledge — NOT taken from the approved sources, so no citations are available. Verify before relying on it.",
                                        "Informational only — not a diagnosis or treatment instruction.",
                                        f"Written by {out['model']}; the question was sent to the AI provider."])
            except llm.LlmUnavailable as e:
                ans["limitations"].append(f"General AI answer unavailable: {e}")
    elif ans["status"] == "abstained":
        ans["limitations"].append("No AI model is connected. An administrator can add an API key under Administration → AI settings to enable general answers.")
    ans["label"] = "Informational output generated from approved sources. Not medical advice."
    kq = KnowledgeQuery(user_id=user.id, query=q, answer=ans)
    db.add(kq)
    db.commit()
    audit(db, user, "knowledge_query", "knowledge", kq.id, f'{ans["status"]} via {ans["generated_by"]}', request=request)  # query text not logged (may hold PHI)
    return {"id": kq.id, "query": q, **ans, "created_at": kq.created_at.isoformat()}


@router.get("/knowledge/history")
def knowledge_history(user: User = Depends(require("knowledge:query")), db: DB = Depends(get_db)):
    rows = db.query(KnowledgeQuery).filter_by(user_id=user.id).order_by(KnowledgeQuery.created_at.desc()).limit(25).all()
    return [{"id": r.id, "query": r.query, **r.answer, "created_at": r.created_at.isoformat()} for r in rows]


@router.get("/knowledge/sources")
def knowledge_sources(user: User = Depends(require("knowledge:query")), db: DB = Depends(get_db)):
    rows = db.query(KnowledgeSource).filter_by(approval_status="approved").order_by(KnowledgeSource.title).all()
    return [{"id": s.id, "title": s.title, "source_url": s.source_url, "version": s.version, "license": s.license} for s in rows]


# ============================================================ review queue (FR-09)
@router.get("/reviews")
def list_reviews(status: str = "pending", user: User = Depends(require("doc:view")), db: DB = Depends(get_db)):
    ids = my_workspace_ids(db, user)
    qry = db.query(ReviewTask).filter(ReviewTask.workspace_id.in_(ids)) if ids else None
    if qry is None:
        return []
    if status != "all":
        qry = qry.filter(ReviewTask.status == ("pending" if status == "pending" else status))
    can = PERMISSIONS.get(user.role, set())
    out = []
    for t in qry.order_by(ReviewTask.created_at.desc()).limit(100).all():
        ws = db.get(Workspace, t.workspace_id)
        link = {"summary": f"/summaries/{t.resource_id}", "entities": f"/documents/{t.resource_id}"}.get(t.resource_type)
        if t.resource_type == "inference":
            run = db.get(InferenceRun, t.resource_id)
            link = f"/imaging/{run.study_id}" if run else None
        need = {"summary": "summary:review", "entities": "entity:review", "inference": "imaging:review"}[t.resource_type]
        out.append({"id": t.id, "type": t.resource_type, "title": t.title, "status": t.status, "workspace_id": t.workspace_id,
                    "workspace": ws.display_name if ws else "", "created_at": t.created_at.isoformat(), "link": link,
                    "can_review": need in can,
                    "resolved_at": t.resolved_at.isoformat() if t.resolved_at else None})
    return out


@router.get("/imaging/studies")
def all_studies(user: User = Depends(require("imaging:view")), db: DB = Depends(get_db)):
    ids = my_workspace_ids(db, user)
    if not ids:
        return []
    out = []
    for s in db.query(ImagingStudy).filter(ImagingStudy.workspace_id.in_(ids)).order_by(ImagingStudy.created_at.desc()).all():
        ws = db.get(Workspace, s.workspace_id)
        o = study_out(db, s)
        o["workspace"] = ws.display_name if ws else ""
        out.append(o)
    return out


@router.get("/knowledge/status")
def knowledge_status(user: User = Depends(require("knowledge:query"))):
    st = llm.status()
    return {"enabled": st["enabled"], "provider": st["provider"], "model": st["model"]}  # no key material
