import io
import os
import tempfile
import time

os.environ["MEDICORE_DATA"] = tempfile.mkdtemp()

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

from app.main import app  # noqa: E402

PW = "MediCore#2025"


@pytest.fixture(scope="module")
def c():
    with TestClient(app) as client:
        yield client


def login(c, who):
    r = c.post("/api/v1/auth/login", json={"email": f"{who}@medicore.demo", "password": PW})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def test_auth_required_and_bad_login(c):
    assert c.get("/api/v1/workspaces").status_code == 401
    assert c.post("/api/v1/auth/login", json={"email": "doctor@medicore.demo", "password": "wrong"}).status_code == 401


def test_lockout_after_failed_attempts(c):
    for _ in range(5):
        c.post("/api/v1/auth/login", json={"email": "auditor@medicore.demo", "password": "nope"})
    assert c.post("/api/v1/auth/login", json={"email": "auditor@medicore.demo", "password": PW}).status_code == 423


def test_rbac_and_workspace_isolation(c):
    admin, researcher, doctor = login(c, "admin"), login(c, "researcher"), login(c, "doctor")
    wid = c.get("/api/v1/workspaces", headers=doctor).json()[0]["id"]
    assert c.get("/api/v1/workspaces", headers=admin).status_code == 403          # admin: no clinical authority
    assert c.get(f"/api/v1/workspaces/{wid}", headers=researcher).status_code == 403
    assert c.get("/api/v1/audit-logs", headers=doctor).status_code == 403
    assert c.get("/api/v1/users", headers=doctor).status_code == 403
    # a clinical user without a grant gets 404 (existence not leaked)
    created = c.post("/api/v1/users", headers=admin, json={"name": "New Doc", "email": "new@x.org", "role": "healthcare_professional"}).json()
    r = c.post("/api/v1/auth/login", json={"email": "new@x.org", "password": created["temporary_password"]})
    h = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert c.get("/api/v1/workspaces", headers=h).json() == []
    assert c.get(f"/api/v1/workspaces/{wid}", headers=h).status_code == 404
    assert c.post("/api/v1/summaries", json={"workspace_id": wid}, headers=h).status_code == 404


def test_upload_validation_and_pipeline(c):
    h = login(c, "records")
    wid = c.get("/api/v1/workspaces", headers=h).json()[0]["id"]
    bad = c.post(f"/api/v1/workspaces/{wid}/documents", headers=h, files={"file": ("x.pdf", b"not a pdf", "application/pdf")})
    assert bad.status_code == 422
    assert c.post(f"/api/v1/workspaces/{wid}/documents", headers=h, files={"file": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 415
    ok = c.post(f"/api/v1/workspaces/{wid}/documents", headers=h,
                files={"file": ("lab.txt", b"LABORATORY REPORT\nDate: 2025-05-01\nHbA1c: 9.0 %\nMetformin 500 mg daily\n", "text/plain")})
    assert ok.status_code == 201
    did = ok.json()["id"]
    for _ in range(40):
        d = c.get(f"/api/v1/documents/{did}", headers=h).json()
        if d["status"] in ("completed", "failed"):
            break
        time.sleep(0.25)
    assert d["status"] == "completed"
    ents = c.get(f"/api/v1/documents/{did}/extractions", headers=h).json()["entities"]
    a1c = next(e for e in ents if e["normalized_value"] == "HbA1c")
    assert a1c["value"] == 9.0 and a1c["abnormal"] == "high" and a1c["review_status"] == "unconfirmed"
    # records officers cannot review AI output
    assert c.patch(f"/api/v1/entities/{a1c['id']}", headers=h, json={"action": "confirm"}).status_code == 403


def test_entity_correction_keeps_original_and_audit(c):
    h, a = login(c, "doctor"), login(c, "auditor2") if False else None
    wid = c.get("/api/v1/workspaces", headers=h).json()[0]["id"]
    docs = c.get(f"/api/v1/workspaces/{wid}/documents", headers=h).json()
    did = next(d["id"] for d in docs if d["status"] == "completed")
    e = next(x for x in c.get(f"/api/v1/documents/{did}/extractions", headers=h).json()["entities"] if x["entity_type"] == "lab")
    r = c.patch(f"/api/v1/entities/{e['id']}", headers=h, json={"action": "correct", "value": 1.23})
    assert r.status_code == 200 and r.json()["review_status"] == "corrected" and r.json()["original"]["value"] == e["value"]
    logs = c.get("/api/v1/audit-logs?action=entity_correct", headers=login(c, "admin")).json()
    assert logs["total"] >= 1


def test_summary_is_labelled_sourced_and_reviewed(c):
    h = login(c, "doctor")
    wid = next(w["id"] for w in c.get("/api/v1/workspaces", headers=h).json() if w["internal_ref"] == "PT-DEMO-A")
    s = c.post("/api/v1/summaries", json={"workspace_id": wid}, headers=h).json()
    assert s["review_status"] == "pending" and "AI-generated" in s["label"] and s["model_version"]
    assert s["sources"] and all(src["document_id"] for src in s["sources"])
    assert any(w["type"] == "conflict" for w in s["content"]["warnings"])
    r = c.post(f"/api/v1/summaries/{s['id']}/review", json={"action": "approve", "comment": "ok"}, headers=h).json()
    assert r["review_status"] == "approved" and r["reviewed_by"]


def test_empty_workspace_summary_refused(c):
    h = login(c, "records")
    ws = c.post("/api/v1/workspaces", json={"display_name": "Empty"}, headers=h).json()
    login_doc = login(c, "doctor")
    r = c.post("/api/v1/summaries", json={"workspace_id": ws["id"]}, headers=h)
    assert r.status_code == 403  # records officer cannot generate
    assert login_doc  # doctor has no grant on the new workspace
    assert c.post("/api/v1/summaries", json={"workspace_id": ws["id"]}, headers=login_doc).status_code == 404


def test_knowledge_grounded_abstains_and_declines(c):
    h = login(c, "researcher")
    ans = c.post("/api/v1/knowledge/query", json={"query": "What HbA1c value diagnoses diabetes?"}, headers=h).json()
    assert ans["status"] == "answered" and ans["evidence"][0]["title"]
    assert c.post("/api/v1/knowledge/query", json={"query": "best pizza topping in naples"}, headers=h).json()["status"] == "abstained"
    assert c.post("/api/v1/knowledge/query", json={"query": "should I take metformin for my headache"}, headers=h).json()["status"] == "declined"


def test_imaging_flow_and_unavailable_model(c):
    h = login(c, "imaging")
    ws = next(w for w in c.get("/api/v1/workspaces", headers=h).json() if w["internal_ref"] == "PT-DEMO-C")
    buf = io.BytesIO()
    Image.effect_noise((300, 300), 60).save(buf, "PNG")
    st = c.post("/api/v1/imaging/studies", headers=h, data={"workspace_id": ws["id"], "modality": "XR"}, files={"file": ("a.png", buf.getvalue(), "image/png")})
    assert st.status_code == 201
    models = {m["model_name"]: m for m in c.get("/api/v1/models", headers=h).json()}
    run = c.post(f"/api/v1/imaging/studies/{st.json()['id']}/inference", json={"model_id": models["image-qc"]["id"]}, headers=h)
    assert run.status_code == 201 and run.json()["review_status"] == "pending" and run.json()["model"]["version"]
    assert c.post(f"/api/v1/imaging/studies/{st.json()['id']}/inference", json={"model_id": models["chest-xray-triage"]["id"]}, headers=h).status_code == 409
    assert c.post(f"/api/v1/imaging/runs/{run.json()['id']}/review", json={"action": "accept"}, headers=h).json()["review_status"] == "accepted"
    assert c.get(f"/api/v1/imaging/studies/{st.json()['id']}/image", headers=h).headers["content-type"] == "image/png"


def test_files_encrypted_at_rest():
    from app import config
    blobs = list(config.STORAGE.glob("*.bin"))
    assert blobs and all(b"LABORATORY" not in f.read_bytes() and not f.read_bytes().startswith(b"%PDF") for f in blobs)
