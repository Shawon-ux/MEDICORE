"""Imaging ingestion (PNG/JPEG/DICOM) and the technical image-quality model.

IMPORTANT: 'image-qc' is a classical image-statistics quality check, NOT a diagnostic model. Diagnostic models
(e.g. MONAI/PyTorch classifiers) must be registered with validated weights; until then they stay disabled.
"""
import io

from PIL import Image, ImageFilter, ImageStat

SAFE_DICOM_TAGS = ["Modality", "Rows", "Columns", "BodyPartExamined", "StudyDescription", "PhotometricInterpretation",
                   "BitsAllocated", "SeriesDescription", "ViewPosition"]  # identifiers (PatientName/ID/DOB) never exposed
MODALITIES = {"XR", "CT", "MR", "US", "OT", "CR", "DX"}


class ImagingError(Exception):
    pass


def ingest(data: bytes, filename: str, modality_hint: str | None) -> tuple[str, dict, bytes]:
    """Returns (modality, safe metadata, PNG preview bytes)."""
    if data[:4] == b"\x89PNG" or data[:3] == b"\xff\xd8\xff":
        try:
            Image.open(io.BytesIO(data)).verify()
            im = Image.open(io.BytesIO(data))
            im.load()
        except Exception:
            raise ImagingError("Image file is corrupt or unreadable.")
        mod = (modality_hint or "OT").upper()
        meta = {"format": im.format, "width": im.width, "height": im.height, "mode": im.mode, "source": "image"}
        out = io.BytesIO()
        im.convert("L" if im.mode in ("L", "LA", "I;16", "1") else "RGB").save(out, "PNG")
        return (mod if mod in MODALITIES else "OT"), meta, out.getvalue()
    # DICOM
    try:
        import numpy as np
        import pydicom
        ds = pydicom.dcmread(io.BytesIO(data), force=False)
        arr = ds.pixel_array.astype("float32")
    except Exception:
        raise ImagingError("File is not a readable PNG, JPEG or DICOM image (or uses an unsupported transfer syntax).")
    if arr.ndim == 3 and arr.shape[-1] not in (3, 4):
        arr = arr[arr.shape[0] // 2]  # multi-frame: middle slice
    lo, hi = np.percentile(arr, [0.5, 99.5])
    arr = np.clip((arr - lo) / max(hi - lo, 1e-6), 0, 1) * 255
    if str(getattr(ds, "PhotometricInterpretation", "")) == "MONOCHROME1":
        arr = 255 - arr
    im = Image.fromarray(arr.astype("uint8"))
    meta = {"source": "dicom"}
    for t in SAFE_DICOM_TAGS:
        if hasattr(ds, t):
            v = getattr(ds, t)
            meta[t] = int(v) if isinstance(v, int) else str(v)
    mod = str(getattr(ds, "Modality", modality_hint or "OT")).upper()
    out = io.BytesIO()
    im.save(out, "PNG")
    return (mod or "OT"), meta, out.getvalue()


def run_quality_model(png: bytes) -> dict:
    im = Image.open(io.BytesIO(png)).convert("L")
    w, h = im.size
    st = ImageStat.Stat(im)
    hist = im.histogram()
    total = w * h
    dark = sum(hist[:3]) / total
    bright = sum(hist[253:]) / total
    cum, p1, p99, got1 = 0, 0, 255, False
    for i, c in enumerate(hist):
        cum += c
        if not got1 and cum / total >= 0.01:
            p1, got1 = i, True
        if cum / total >= 0.99:
            p99 = i
            break
    sharp = ImageStat.Stat(im.filter(ImageFilter.FIND_EDGES)).var[0] ** 0.5
    mean, sd = st.mean[0], st.stddev[0]
    findings, score = [], 100

    def add(label, sev, detail, pen):
        nonlocal score
        findings.append({"label": label, "severity": sev, "detail": detail})
        score -= pen

    if min(w, h) < 256:
        add("Low resolution", "warning", f"Image is {w}x{h}px; fine detail may be lost (<256px on a side).", 20)
    if mean < 50:
        add("Under-exposed", "warning", f"Mean intensity {mean:.0f}/255 is low.", 20)
    elif mean > 205:
        add("Over-exposed", "warning", f"Mean intensity {mean:.0f}/255 is high.", 20)
    if (p99 - p1) < 80:
        add("Low contrast", "warning", f"Effective dynamic range is only {p99 - p1}/255.", 20)
    if sharp < 6:
        add("Possible blur", "warning", f"Edge energy {sharp:.1f} is low; image may be out of focus or motion-blurred.", 20)
    if dark > 0.6 or bright > 0.3:
        add("Clipped intensities", "info", f"{dark * 100:.0f}% near-black / {bright * 100:.0f}% near-white pixels.", 10)
    if not findings:
        findings.append({"label": "No technical quality issues detected", "severity": "ok",
                         "detail": "Resolution, exposure, contrast and sharpness are within the configured technical limits."})
    bins = [sum(hist[i:i + 8]) / total for i in range(0, 256, 8)]
    return {"quality_score": max(0, score),
            "metrics": {"width": w, "height": h, "mean_intensity": round(mean, 1), "std_intensity": round(sd, 1),
                        "dynamic_range": p99 - p1, "edge_energy": round(sharp, 1)},
            "histogram": [round(b, 4) for b in bins], "findings": findings,
            "summary": ("Technical quality acceptable." if score >= 80
                        else "Technical quality concerns detected - review before relying on this image."),
            "limitations": ["Technical image-quality check only; does NOT assess anatomy or pathology.",
                            "Not a diagnostic device and not clinically validated for diagnosis.",
                            "Findings assist a qualified imaging reviewer, who must confirm or reject them."]}
