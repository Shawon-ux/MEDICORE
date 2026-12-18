"""Document text extraction (native PDF / plain text / optional OCR) and rule-based clinical entity extraction.

This is a transparent dictionary + regex pipeline (version medicore-rules-ner-1.0). It keeps source spans and
confidence for every entity and never marks anything as confirmed on its own (FR-04). A transformer NER model can
be dropped in behind `extract_entities` without changing the API.
"""
import io
import re
from dataclasses import dataclass
from datetime import date

# ------------------------------------------------------------------ text extraction


class ExtractionError(Exception):
    pass


def extract_text(data: bytes, content_type: str) -> tuple[str, str, int]:
    """Returns (text, method, page_count)."""
    if content_type == "text/plain":
        return data.decode("utf-8", errors="replace"), "plain", 1
    if content_type == "application/pdf":
        from pypdf import PdfReader
        try:
            reader = PdfReader(io.BytesIO(data))
            pages = [(p.extract_text() or "") for p in reader.pages]
        except Exception as e:  # corrupt / encrypted
            raise ExtractionError(f"PDF could not be read ({type(e).__name__}).")
        text = "\n\n".join(pages).strip()
        if len(text) >= 20:
            return text, "native", len(pages)
        raise ExtractionError("No embedded text found (scanned PDF). An OCR engine is required for scanned pages "
                              "and is not configured on this server.")
    if content_type in ("image/png", "image/jpeg"):
        return _ocr_image(data), "ocr", 1
    raise ExtractionError("Unsupported content type.")


def _ocr_image(data: bytes) -> str:
    try:
        import pytesseract
        from PIL import Image
        text = pytesseract.image_to_string(Image.open(io.BytesIO(data)))
    except ImportError:
        raise ExtractionError("OCR engine (pytesseract) is not installed on this server.")
    except Exception as e:
        raise ExtractionError(f"OCR failed: Tesseract is unavailable or the image is unreadable ({type(e).__name__}).")
    if len(text.strip()) < 10:
        raise ExtractionError("OCR found no legible text in the image.")
    return text


# ------------------------------------------------------------------ dictionaries
LABS = {
    # normalized: (aliases, default unit, low, high)
    "Hemoglobin": (["hemoglobin", "haemoglobin", "hgb", "hb"], "g/dL", 12.0, 17.5),
    "HbA1c": (["hba1c", "hemoglobin a1c", "glycated hemoglobin", "a1c"], "%", None, 5.6),
    "Fasting glucose": (["fasting glucose", "fasting blood glucose", "fbg", "fbs"], "mg/dL", 70, 99),
    "Glucose": (["random glucose", "blood glucose", "glucose"], "mg/dL", 70, 140),
    "Creatinine": (["serum creatinine", "creatinine"], "mg/dL", 0.6, 1.3),
    "eGFR": (["egfr"], "mL/min/1.73m2", 60, None),
    "Sodium": (["sodium", "na+"], "mmol/L", 135, 145),
    "Potassium": (["potassium", "k+"], "mmol/L", 3.5, 5.1),
    "LDL cholesterol": (["ldl-c", "ldl cholesterol", "ldl"], "mg/dL", None, 100),
    "HDL cholesterol": (["hdl-c", "hdl cholesterol", "hdl"], "mg/dL", 40, None),
    "Total cholesterol": (["total cholesterol"], "mg/dL", None, 200),
    "Triglycerides": (["triglycerides", "tg"], "mg/dL", None, 150),
    "WBC": (["white blood cell count", "wbc", "leukocytes"], "x10^9/L", 4.0, 11.0),
    "Platelets": (["platelet count", "platelets", "plt"], "x10^9/L", 150, 450),
    "TSH": (["tsh"], "mIU/L", 0.4, 4.0),
    "ALT": (["alt", "sgpt"], "U/L", 7, 56),
    "AST": (["ast", "sgot"], "U/L", 10, 40),
    "BUN": (["blood urea nitrogen", "bun"], "mg/dL", 7, 20),
    "CRP": (["c-reactive protein", "crp"], "mg/L", None, 10),
    "INR": (["inr"], "", 0.8, 1.2),
    "BNP": (["nt-probnp", "bnp"], "pg/mL", None, 100),
}
CONDITIONS = {
    "Type 2 diabetes mellitus": (["type 2 diabetes mellitus", "type 2 diabetes", "type ii diabetes", "t2dm", "diabetes mellitus"], 0.92),
    "Hypertension": (["hypertension", "high blood pressure", "htn"], 0.92),
    "Chronic kidney disease": (["chronic kidney disease", "ckd"], 0.92),
    "Anemia": (["anemia", "anaemia"], 0.9),
    "Hyperlipidemia": (["hyperlipidemia", "dyslipidemia", "hypercholesterolemia"], 0.9),
    "Coronary artery disease": (["coronary artery disease", "cad"], 0.88),
    "Heart failure": (["heart failure", "chf", "hfref", "hfpef"], 0.9),
    "Atrial fibrillation": (["atrial fibrillation", "afib"], 0.9),
    "Myocardial infarction": (["myocardial infarction", "heart attack"], 0.9),
    "Stroke": (["stroke", "cerebrovascular accident"], 0.88),
    "Asthma": (["asthma"], 0.92),
    "COPD": (["copd", "chronic obstructive pulmonary disease"], 0.92),
    "Hypothyroidism": (["hypothyroidism"], 0.92),
    "Pneumonia": (["pneumonia"], 0.9),
    "Urinary tract infection": (["urinary tract infection", "uti"], 0.88),
    "Obesity": (["obesity"], 0.9),
    "Depression": (["major depressive disorder", "depression"], 0.85),
    "GERD": (["gastroesophageal reflux disease", "gerd"], 0.9),
}
MEDICATIONS = ["metformin", "lisinopril", "atorvastatin", "amlodipine", "aspirin", "insulin glargine", "insulin", "furosemide",
               "warfarin", "losartan", "metoprolol", "omeprazole", "levothyroxine", "salbutamol", "albuterol", "clopidogrel",
               "empagliflozin", "simvastatin", "apixaban", "prednisone", "amoxicillin", "ibuprofen", "paracetamol",
               "acetaminophen", "hydrochlorothiazide", "gliclazide", "spironolactone", "carvedilol"]
PROCEDURES = {
    "Echocardiogram": ["echocardiogram", "echocardiography", "echo"],
    "ECG": ["electrocardiogram", "ecg", "ekg"],
    "Colonoscopy": ["colonoscopy"], "Endoscopy": ["endoscopy", "gastroscopy"],
    "CT scan": ["ct scan", "computed tomography", "ct chest", "ct abdomen", "ct head"],
    "MRI": ["mri", "magnetic resonance imaging"],
    "Chest X-ray": ["chest x-ray", "chest xray", "chest radiograph", "cxr"],
    "Ultrasound": ["ultrasound", "sonography"],
    "Coronary angiography": ["coronary angiography", "angiogram"],
    "Biopsy": ["biopsy"], "Hemodialysis": ["hemodialysis", "dialysis"],
    "Appendectomy": ["appendectomy"], "PCI": ["percutaneous coronary intervention", "pci"],
    "CABG": ["coronary artery bypass", "cabg"],
}
ABBREV = {"htn", "ckd", "t2dm", "cad", "chf", "uti", "afib", "echo", "pci", "cxr", "a1c", "hb", "tg", "alt", "ast", "plt",
          "k+", "na+", "bun", "ldl", "hdl", "fbs", "fbg"}
NEG_CUES = re.compile(r"\b(no|denies|denied|negative for|without|no history of|no evidence of|ruled out|absence of|not have)\b", re.I)
UNIT = (r"(?:\s*(?P<unit>%|mg/dL|g/dL|mmol/L|mEq/L|mIU/L|U/L|pg/mL|ng/mL|mg/L|mL/min(?:/1\.73\s?m2)?|"
        r"x\s?10\^?9/L|10\^9/L|K/uL))?")
MONTHS = {m: i + 1 for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                           "september", "october", "november", "december"])}


@dataclass
class Ent:
    entity_type: str
    text: str
    normalized_value: str
    span_start: int
    span_end: int
    confidence: float
    value: float | None = None
    unit: str | None = None
    dose: str | None = None
    event_date: str | None = None
    abnormal: str | None = None
    negated: bool = False


def _alt(aliases):
    return "|".join(re.escape(a) for a in sorted(aliases, key=len, reverse=True))


def _lab_re():
    out = []
    for norm, (aliases, unit, lo, hi) in LABS.items():
        out.append((norm, unit, lo, hi, re.compile(
            r"(?<![A-Za-z])(?P<name>" + _alt(aliases) + r")(?![A-Za-z])\s*(?:level|is|was|of)?\s*[:=\-]?\s*(?P<val>\d+(?:\.\d+)?)" + UNIT,
            re.I)))
    return out


LAB_RES = _lab_re()
COND_RES = [(n, conf, re.compile(r"(?<![A-Za-z])(" + _alt(al) + r")(?![A-Za-z])", re.I)) for n, (al, conf) in CONDITIONS.items()]
MED_RE = re.compile(r"(?<![A-Za-z])(" + _alt(MEDICATIONS) + r")(?![A-Za-z])(?P<rest>[^\n.;]{0,60})", re.I)
DOSE_RE = re.compile(r"(?P<d>\d+(?:\.\d+)?\s?(?:mg|mcg|g|units|iu))(?:\s*/?\s*(?P<f>once daily|twice daily|three times daily|"
                     r"daily|nightly|at night|bd|od|bid|tid|qd|q\d+h|prn))?", re.I)
PROC_RES = [(n, re.compile(r"(?<![A-Za-z])(" + _alt(al) + r")(?![A-Za-z])", re.I)) for n, al in PROCEDURES.items()]
BP_RE = re.compile(r"(?<![A-Za-z])(?:blood pressure|bp)\s*[:=\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})(?:\s*mmhg)?", re.I)
DATE_RES = [
    (re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"), "iso"),
    (re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b"), "slash"),
    (re.compile(r"\b(\d{1,2})\s+(" + "|".join(MONTHS) + r")\s+(\d{4})\b", re.I), "dmy"),
    (re.compile(r"\b(" + "|".join(MONTHS) + r")\s+(\d{1,2}),?\s+(\d{4})\b", re.I), "mdy"),
]


def _valid(y, m, d):
    try:
        date(y, m, d)
        return f"{y:04d}-{m:02d}-{d:02d}"
    except ValueError:
        return None


def find_dates(text: str) -> list[tuple[str, int, int, float]]:
    """(iso_date, start, end, confidence)"""
    found = []
    for rx, kind in DATE_RES:
        for m in rx.finditer(text):
            conf = 0.95
            if kind == "iso":
                iso = _valid(int(m[1]), int(m[2]), int(m[3]))
            elif kind == "slash":
                a, b, y = int(m[1]), int(m[2]), int(m[3])
                if a > 12:
                    iso = _valid(y, b, a)
                elif b > 12:
                    iso = _valid(y, a, b)
                else:
                    iso, conf = _valid(y, a, b), 0.6  # ambiguous DD/MM vs MM/DD
            elif kind == "dmy":
                iso = _valid(int(m[3]), MONTHS[m[2].lower()], int(m[1]))
            else:
                iso = _valid(int(m[3]), MONTHS[m[1].lower()], int(m[2]))
            if iso:
                found.append((iso, m.start(), m.end(), conf))
    return sorted(found, key=lambda x: x[1])


def _flag(v, lo, hi):
    if hi is not None and v > hi:
        return "high"
    if lo is not None and v < lo:
        return "low"
    return None


def _sentence_prefix(text, start):
    s = max(text.rfind("\n", 0, start), text.rfind(". ", 0, start))
    return text[max(s, start - 60):start]


def detect_sections(text: str) -> list[dict]:
    secs = []
    for m in re.finditer(r"^[ \t]*([A-Z][A-Za-z /&-]{2,40}):[ \t]*$", text, re.M):
        secs.append({"title": m.group(1).strip(), "start": m.start(), "end": m.end()})
    for i, s in enumerate(secs):
        s["body_end"] = secs[i + 1]["start"] if i + 1 < len(secs) else len(text)
    return secs


def document_date(text: str) -> str | None:
    head = text[:600]
    m = re.search(r"(?:date|collected|reported|admission|discharge)[^\n]{0,25}", head, re.I)
    ds = find_dates(head)
    if m:
        for iso, s, e, c in ds:
            if s >= m.start() - 2:
                return iso
    return ds[0][0] if ds else None


def extract_entities(text: str, method: str = "native") -> tuple[list[Ent], str | None]:
    ents: list[Ent] = []
    doc_date = document_date(text)
    dates = find_dates(text)
    pen = 0.85 if method == "ocr" else 1.0

    def date_for(pos):
        line_s, line_e = text.rfind("\n", 0, pos) + 1, text.find("\n", pos)
        line_e = len(text) if line_e < 0 else line_e
        for iso, s, e, _ in dates:
            if line_s <= s < line_e:
                return iso
        return doc_date

    taken: list[tuple[int, int]] = []

    def free(s, e):
        return not any(s < b and a < e for a, b in taken)

    for m in BP_RE.finditer(text):
        sys_, dia = int(m[1]), int(m[2])
        ents.append(Ent("lab", m.group(0), f"Blood pressure {sys_}/{dia} mmHg", m.start(), m.end(), round(0.95 * pen, 2),
                        value=float(sys_), unit="mmHg", dose=f"{sys_}/{dia}", event_date=date_for(m.start()),
                        abnormal="high" if sys_ >= 140 or dia >= 90 else ("low" if sys_ < 90 else None)))
        taken.append((m.start(), m.end()))

    for norm, unit, lo, hi, rx in LAB_RES:
        for m in rx.finditer(text):
            if not free(m.start(), m.end()):
                continue
            v = float(m["val"])
            u = (m["unit"] or "").strip() or unit
            alias = m["name"].lower()
            conf = (0.96 if m["unit"] else 0.8) * (0.85 if alias in ABBREV and not m["unit"] else 1) * pen
            ents.append(Ent("lab", m.group(0).strip(), norm, m.start(), m.end(), round(conf, 2), value=v, unit=u,
                            event_date=date_for(m.start()), abnormal=_flag(v, lo, hi)))
            taken.append((m.start(), m.end()))

    for norm, base, rx in COND_RES:
        for m in rx.finditer(text):
            if not free(m.start(), m.end()):
                continue
            neg = bool(NEG_CUES.search(_sentence_prefix(text, m.start())))
            conf = base * (0.85 if m[1].lower() in ABBREV else 1) * pen
            ents.append(Ent("condition", m[1], norm, m.start(), m.end(), round(conf, 2), event_date=date_for(m.start()), negated=neg))
            taken.append((m.start(), m.end()))

    for m in MED_RE.finditer(text):
        name = m[1].lower()
        rest = m["rest"]
        d = DOSE_RE.search(rest)
        dose = None
        if d:
            dose = re.sub(r"\s+", " ", (d["d"] + (" " + d["f"] if d["f"] else ""))).strip()
        end = m.start(1) + len(m[1]) + (d.end() if d else 0)
        ents.append(Ent("medication", text[m.start():end].strip(), name.capitalize(),
                        m.start(), end, round((0.93 if dose else 0.82) * pen, 2), dose=dose, event_date=date_for(m.start()),
                        negated=bool(NEG_CUES.search(_sentence_prefix(text, m.start())))))

    for norm, rx in PROC_RES:
        for m in rx.finditer(text):
            if not free(m.start(), m.end()):
                continue
            conf = 0.8 if m[1].lower() in ABBREV else 0.9
            ents.append(Ent("procedure", m[1], norm, m.start(), m.end(), round(conf * pen, 2), event_date=date_for(m.start()),
                            negated=bool(NEG_CUES.search(_sentence_prefix(text, m.start())))))
            taken.append((m.start(), m.end()))

    for iso, s, e, c in dates:
        ents.append(Ent("date", text[s:e], iso, s, e, round(c * pen, 2), event_date=iso))

    ents.sort(key=lambda e: e.span_start)
    return ents, doc_date


def classify_document(text: str, filename: str) -> str:
    t = (filename + " " + text[:800]).lower()
    for kind, keys in [("lab_report", ["laboratory", "lab report", "hba1c", "hemoglobin", "creatinine", "cbc"]),
                       ("discharge_summary", ["discharge summary", "discharged"]),
                       ("prescription", ["prescription", "rx:", "sig:"]),
                       ("imaging_report", ["radiology", "x-ray", "mri", "ct scan", "ultrasound report"]),
                       ("clinical_note", ["progress note", "clinic note", "history of present illness", "assessment", "plan:"])]:
        if any(k in t for k in keys):
            return kind
    return "other"


def scan_upload(data: bytes, content_type: str) -> list[str]:
    """Light content checks; real deployments should add a malware scanner (e.g. ClamAV)."""
    flags = []
    if content_type == "application/pdf":
        for marker in (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/OpenAction"):
            if marker in data:
                flags.append(f"PDF contains active-content marker {marker.decode()}")
    return flags


MAGIC = {"application/pdf": (b"%PDF",), "image/png": (b"\x89PNG\r\n\x1a\n",), "image/jpeg": (b"\xff\xd8\xff",)}


def validate_magic(data: bytes, content_type: str) -> bool:
    if content_type == "text/plain":
        try:
            data[:4096].decode("utf-8")
            return b"\x00" not in data[:4096]
        except UnicodeDecodeError:
            return False
    return any(data.startswith(m) for m in MAGIC.get(content_type, ()))
