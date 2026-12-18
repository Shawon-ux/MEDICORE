"""Seeds roles' demo users, SYNTHETIC patients/documents, the model registry and approved knowledge sources."""
import io

from PIL import Image, ImageDraw, ImageFilter
from sqlalchemy.orm import Session as DB

from .models import (AccessGrant, ClinicalEntity, Document, DocumentVersion, ImagingStudy, KnowledgeSource, ModelRegistry,
                     RecordSummary, SummarySource, ReviewTask, User, Workspace)
from .security import hash_password, sha256, store_bytes
from .services import extraction as ex
from .services import imaging as img
from .services.summarizer import build_summary
from . import config

DEMO_PASSWORD = "MediCore#2025"
USERS = [
    ("Dr. Amelia Hart", "doctor@medicore.demo", "healthcare_professional"),
    ("Ravi Menon (Imaging)", "imaging@medicore.demo", "imaging_reviewer"),
    ("Sara Lindqvist (Records)", "records@medicore.demo", "records_officer"),
    ("Dr. Noor Rahman (Research)", "researcher@medicore.demo", "researcher"),
    ("Alex Auditor", "auditor@medicore.demo", "auditor"),
    ("System Admin", "admin@medicore.demo", "admin"),
]

DOCS = {
    "A": [
        ("lab_report", "lab_report_2024-06-10.txt", """LABORATORY REPORT
Date: 2024-06-10
Patient: Synthetic Patient A

Results:
HbA1c: 7.4 %
Fasting glucose: 142 mg/dL
Creatinine: 1.1 mg/dL
eGFR: 68 mL/min/1.73m2
LDL cholesterol: 128 mg/dL
Hemoglobin: 12.8 g/dL
"""),
        ("clinical_note", "clinic_note_2025-01-04.txt", """CLINIC PROGRESS NOTE
Date: 2025-01-04

History of present illness:
58-year-old with Type 2 diabetes mellitus and HTN, here for routine follow-up. Denies chest pain. No history of heart failure.

Medications:
Metformin 500 mg twice daily
Lisinopril 10 mg once daily
Atorvastatin 20 mg daily

Examination:
Blood pressure: 150/95 mmHg

Assessment:
Diabetes control suboptimal; hypertension above target. Echocardiogram ordered. Repeat labs today.
"""),
        ("lab_report", "lab_report_2025-01-04.txt", """LABORATORY REPORT
Date: 2025-01-04

Results:
HbA1c: 8.1 %
Creatinine: 1.4 mg/dL
eGFR: 52 mL/min/1.73m2
LDL cholesterol: 110 mg/dL
Hb 11.6
Potassium: 4.9 mmol/L
"""),
        ("prescription", "prescription_2025-02-15.txt", """PRESCRIPTION
Date: 2025-02-15

Rx:
Metformin 1000 mg twice daily
Lisinopril 10 mg once daily
"""),
    ],
    "B": [
        ("discharge_summary", "discharge_summary_2024-11-20.txt", """DISCHARGE SUMMARY
Date of discharge: 2024-11-20

Diagnoses:
Congestive heart failure (CHF), atrial fibrillation. No evidence of pneumonia.

Hospital course:
Admitted with dyspnea and peripheral oedema. Echocardiogram performed. BNP 480 pg/mL. Sodium 133 mmol/L, Potassium 5.3 mmol/L, Creatinine 1.6 mg/dL. INR 2.6.

Discharge medications:
Warfarin 5 mg daily
Furosemide 40 mg once daily
Metoprolol 50 mg bid
"""),
    ],
    "C": [
        ("lab_report", "thyroid_panel_2025-03-02.txt", """LABORATORY REPORT
Date: 2025-03-02

TSH: 8.2 mIU/L
Hemoglobin: 13.1 g/dL

Notes:
Known hypothyroidism on Levothyroxine 50 mcg daily.
"""),
    ],
}

WORKSPACES = [
    ("A", "Synthetic Patient A (M. Alvarez)", 58, "F", "Demo workspace — synthetic data. Diabetes and hypertension follow-up."),
    ("B", "Synthetic Patient B (J. Okoye)", 71, "M", "Demo workspace — synthetic data. Post-discharge heart failure."),
    ("C", "Synthetic Patient C (L. Chen)", 34, "F", "Demo workspace — synthetic data. Thyroid follow-up and imaging QC demo."),
]

KNOWLEDGE = [
    ("Diabetes mellitus: diagnosis and monitoring (demo paraphrase)", "https://diabetesjournals.org/care", "ADA Standards (paraphrase)", """
Diabetes can be diagnosed by an HbA1c of 6.5% or higher, a fasting plasma glucose of 126 mg/dL (7.0 mmol/L) or higher, a 2-hour plasma glucose of 200 mg/dL (11.1 mmol/L) or higher during an oral glucose tolerance test, or a random plasma glucose of 200 mg/dL or higher with classic symptoms of hyperglycemia. In the absence of unequivocal hyperglycemia, diagnosis requires two abnormal results.

Prediabetes is defined by an HbA1c of 5.7% to 6.4%, a fasting plasma glucose of 100 to 125 mg/dL, or a 2-hour glucose of 140 to 199 mg/dL during an oral glucose tolerance test.

HbA1c is generally measured at least twice a year in people meeting treatment goals and quarterly when therapy has changed or goals are not met. A glycemic target of HbA1c below 7% is appropriate for many non-pregnant adults, and goals should be individualized.

Metformin is commonly used as first-line pharmacologic therapy for type 2 diabetes unless contraindicated. Kidney function should be monitored; metformin is contraindicated when eGFR is below 30 mL/min/1.73 m2 and initiation is not recommended at eGFR 30 to 45.
"""),
    ("Hypertension: diagnosis and treatment classes (demo paraphrase)", "https://www.ahajournals.org/journal/hyp", "AHA/ACC and ESC/ESH (paraphrase)", """
The 2017 ACC/AHA guideline defines hypertension as blood pressure of 130/80 mmHg or higher, whereas the ESC/ESH guideline uses a threshold of 140/90 mmHg for office measurements. Diagnosis should be confirmed with repeated measurements, preferably supported by home or ambulatory blood pressure monitoring.

First-line antihypertensive drug classes include thiazide-type diuretics, calcium channel blockers, ACE inhibitors and angiotensin receptor blockers. An ACE inhibitor should not be combined with an angiotensin receptor blocker.

Serum potassium and creatinine should be checked after starting or changing the dose of an ACE inhibitor or angiotensin receptor blocker, because these drugs can raise potassium and reduce glomerular filtration rate.
"""),
    ("Chronic kidney disease: definition and staging (demo paraphrase)", "https://kdigo.org/guidelines/", "KDIGO (paraphrase)", """
Chronic kidney disease is defined as abnormalities of kidney structure or function present for more than 3 months with implications for health, for example an eGFR below 60 mL/min/1.73 m2 or markers of kidney damage such as albuminuria.

GFR categories are G1 (90 or higher), G2 (60 to 89), G3a (45 to 59), G3b (30 to 44), G4 (15 to 29) and G5 (below 15, kidney failure). Albuminuria categories are A1 (urine albumin-to-creatinine ratio below 30 mg/g), A2 (30 to 300 mg/g) and A3 (above 300 mg/g).

Risk of progression and cardiovascular events increases with lower eGFR and higher albuminuria. Medication doses should be reviewed in reduced kidney function.
"""),
    ("Anemia: hemoglobin thresholds and initial evaluation (demo paraphrase)", "https://www.who.int/", "WHO (paraphrase)", """
The World Health Organization defines anemia as hemoglobin below 13 g/dL in adult men, below 12 g/dL in non-pregnant adult women and below 11 g/dL in pregnant women.

Initial evaluation of anemia typically includes a complete blood count with red cell indices (MCV), reticulocyte count and iron studies including ferritin. Microcytic anemia is most commonly due to iron deficiency or thalassemia trait, whereas macrocytic anemia may reflect vitamin B12 or folate deficiency.
"""),
    ("Lipid management and statin therapy (demo paraphrase)", "https://www.acc.org/guidelines", "ACC/AHA (paraphrase)", """
Statin therapy is first-line treatment for lowering LDL cholesterol and reducing cardiovascular events in patients with clinical atherosclerotic cardiovascular disease and in many adults with diabetes aged 40 to 75.

A baseline lipid panel is recommended before starting a statin, with a repeat measurement 4 to 12 weeks after initiation to assess response and adherence. Common adverse effects include muscle symptoms; liver enzyme elevations are uncommon and routine monitoring is generally not required after the baseline measurement.
"""),
    ("Anticoagulation: warfarin and INR monitoring (demo paraphrase)", "https://www.chestnet.org/guidelines-and-topic-collections", "CHEST (paraphrase)", """
For most indications such as non-valvular atrial fibrillation with a mechanical indication or venous thromboembolism, warfarin therapy targets an INR of 2.0 to 3.0. Mechanical mitral valves usually require a higher target.

INR should be monitored frequently after initiation and whenever interacting drugs or diet changes occur, and at least every 4 weeks once stable. Many antibiotics, azole antifungals and amiodarone increase INR.

Direct oral anticoagulants such as apixaban do not require routine INR monitoring but need dose adjustment according to kidney function, age and body weight criteria.
"""),
    ("Heart failure: classification and guideline-directed therapy (demo paraphrase)", "https://www.heart.org/en/health-topics/heart-failure", "AHA/ACC/HFSA (paraphrase)", """
Heart failure is classified by left ventricular ejection fraction: reduced (HFrEF, EF 40% or below), mildly reduced (HFmrEF, 41% to 49%) and preserved (HFpEF, 50% or above).

Guideline-directed medical therapy for HFrEF consists of four drug classes: renin-angiotensin system inhibitors including ARNI, evidence-based beta-blockers, mineralocorticoid receptor antagonists and SGLT2 inhibitors. Loop diuretics such as furosemide relieve congestion but are not shown to reduce mortality.

Natriuretic peptides (BNP and NT-proBNP) support diagnosis and prognostic assessment; levels rise with age, atrial fibrillation and kidney impairment and are lowered by obesity.
"""),
    ("Thyroid function testing and hypothyroidism (demo paraphrase)", "https://www.thyroid.org/professionals/ata-professional-guidelines/", "ATA (paraphrase)", """
Primary hypothyroidism is characterized by an elevated TSH with a low free T4. The typical TSH reference interval is about 0.4 to 4.0 mIU/L, though laboratories differ.

Levothyroxine is the standard replacement therapy. It is best taken on an empty stomach, and TSH should be rechecked about 6 to 8 weeks after any dose change. Calcium, iron and some other supplements reduce absorption when taken at the same time.
"""),
    ("Medical imaging quality and AI model limits (demo paraphrase)", "https://www.acr.org/Clinical-Resources", "ACR (paraphrase)", """
Image quality assessment for radiographs considers positioning, exposure, contrast, sharpness and the presence of artifacts. An under- or over-exposed image can obscure findings and may need to be repeated.

Machine-learning imaging models are validated for a specific task, modality, acquisition protocol and patient population. Performance can degrade under dataset shift, for example when a model trained on one scanner or hospital is applied to another. Model outputs should be reviewed by a qualified radiologist or clinician and must not be used as a stand-alone diagnosis.
"""),
]


def _phantom_png() -> bytes:
    """A synthetic, non-clinical test image (soft ellipses) for the imaging demo."""
    im = Image.new("L", (512, 512), 18)
    d = ImageDraw.Draw(im)
    d.ellipse((90, 40, 420, 480), fill=110)
    d.ellipse((150, 100, 260, 420), fill=70)
    d.ellipse((270, 100, 380, 420), fill=70)
    d.ellipse((230, 260, 300, 340), fill=170)
    d.rectangle((60, 470, 450, 500), fill=140)
    im = im.filter(ImageFilter.GaussianBlur(2.5))
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


def seed(db: DB):
    if db.query(User).count():
        return
    users = {}
    for name, email, role in USERS:
        u = User(name=name, email=email, role=role, password_hash=hash_password(DEMO_PASSWORD))
        db.add(u)
        users[role] = u
    db.add_all([
        ModelRegistry(model_name="image-qc", version="1.0", task="Technical image-quality check", modalities=[], runner="image_qc",
                      validation_status="Technical check only — not clinically validated",
                      card={"intended_use": "Flag technical problems (resolution, exposure, contrast, sharpness) for a human reviewer.",
                            "exclusions": "Does not detect disease or assess anatomy.", "limitations": "Classical image statistics; thresholds are heuristic.",
                            "data": "No training — rule-based statistics."}),
        ModelRegistry(model_name="chest-xray-triage", version="0.0", task="Chest X-ray finding triage (MONAI/PyTorch)", modalities=["XR", "CR", "DX"], enabled=False,
                      validation_status="Not configured — requires validated weights and validation report",
                      card={"intended_use": "Placeholder slot for a narrowly scoped, validated chest X-ray model.", "exclusions": "All other modalities and populations.",
                            "limitations": "No weights loaded in this prototype.", "data": "n/a"}),
        ModelRegistry(model_name="readmission-risk-research", version="0.0", task="Optional risk prediction (research)", modalities=[], enabled=False,
                      validation_status="Unvalidated — disabled (FR-08)",
                      card={"intended_use": "Research-only experiments on de-identified data.", "exclusions": "Not for clinical use.", "limitations": "No validated model.", "data": "n/a"}),
    ])
    for title, url, lic, content in KNOWLEDGE:
        db.add(KnowledgeSource(title=title, source_url=url, license=lic, version="demo-1", approval_status="approved", content=content.strip()))
    db.commit()

    from .routers.documents import process_document
    doctor, records, imager = users["healthcare_professional"], users["records_officer"], users["imaging_reviewer"]
    created = {}
    for key, name, age, sex, notes in WORKSPACES:
        ws = Workspace(internal_ref=f"PT-DEMO-{key}", display_name=name, age=age, sex=sex, notes=notes, synthetic=True, created_by=records.id)
        db.add(ws)
        db.flush()
        created[key] = ws
        for u in (doctor, records) + ((imager,) if key in "AC" else ()):
            db.add(AccessGrant(workspace_id=ws.id, user_id=u.id, granted_by=records.id))
        for dtype, fname, text in DOCS[key]:
            data = text.encode()
            d = Document(workspace_id=ws.id, doc_type=dtype, filename=fname, content_type="text/plain", size=len(data),
                         storage_key=store_bytes(data), checksum=sha256(data), uploaded_by=records.id)
            db.add(d)
            db.flush()
            db.add(DocumentVersion(document_id=d.id, version=1, storage_key=d.storage_key, checksum=d.checksum, uploaded_by=records.id))
            db.commit()
            process_document(d.id, None)
    # synthetic imaging study for patient C
    raw = _phantom_png()
    mod, meta, png = img.ingest(raw, "phantom.png", "XR")
    meta["preview_key"] = store_bytes(png)
    db.add(ImagingStudy(workspace_id=created["C"].id, filename="synthetic_phantom.png", modality=mod, storage_key=store_bytes(raw),
                        checksum=sha256(raw), meta=meta, description="Synthetic phantom (non-clinical test image)", uploaded_by=imager.id))
    db.commit()
    # one pre-generated pending summary for patient A
    ws = created["A"]
    docs = db.query(Document).filter_by(workspace_id=ws.id, status="completed").all()
    ents = db.query(ClinicalEntity).filter(ClinicalEntity.document_id.in_([d.id for d in docs])).all()
    res = build_summary(docs, ents)
    s = RecordSummary(workspace_id=ws.id, content={"sections": res["sections"], "warnings": res["warnings"], "documents": res["documents"]},
                      summary_text=res["summary_text"], model_version=config.MODEL_VERSION_SUMMARY, created_by=doctor.id)
    db.add(s)
    db.flush()
    for src in res["sources"]:
        db.add(SummarySource(summary_id=s.id, document_id=src["document_id"], ref_no=src["ref_no"], span_start=src["span_start"],
                             span_end=src["span_end"], excerpt=src["excerpt"]))
    db.add(ReviewTask(resource_type="summary", resource_id=s.id, workspace_id=ws.id, title=f"Summary draft for {ws.display_name}"))
    db.commit()
