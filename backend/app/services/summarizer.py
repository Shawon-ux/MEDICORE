"""Source-grounded extractive summarization (model: medicore-extractive-1.0).

Every statement is assembled from extracted entities and carries source references (document + span).
Facts copied from the record (kind='source_fact') are kept apart from generated observations (kind='interpretation').
Embedded instructions in uploaded files are never executed: files are only parsed, never used as prompts.
"""
from collections import defaultdict
from datetime import date

GENERIC_RANGE_NOTE = "flagged against generic adult reference ranges; the reporting laboratory's own ranges may differ"


def _excerpt(text: str, s: int, e: int, pad=50) -> str:
    return text[max(0, s - pad):min(len(text), e + pad)].replace("\n", " ").strip()


def build_summary(docs: list, entities: list) -> dict:
    """docs: completed Document rows; entities: ClinicalEntity rows."""
    docs_by_id = {d.id: d for d in docs}
    sources: list[dict] = []
    ref_index: dict[tuple, int] = {}

    def ref(ent) -> int:
        key = (ent.document_id, ent.span_start, ent.span_end)
        if key not in ref_index:
            d = docs_by_id[ent.document_id]
            sources.append({"ref_no": len(sources) + 1, "document_id": d.id, "filename": d.filename,
                            "span_start": ent.span_start, "span_end": ent.span_end,
                            "excerpt": _excerpt(d.text or "", ent.span_start, ent.span_end)})
            ref_index[key] = len(sources)
        return ref_index[key]

    def when(e):
        return e.event_date or docs_by_id[e.document_id].doc_date or ""

    ents = [e for e in entities if e.document_id in docs_by_id and e.review_status != "rejected"]
    sections, warnings = [], []

    # ---- conditions
    cond, neg = defaultdict(list), defaultdict(list)
    for e in ents:
        if e.entity_type == "condition":
            (neg if e.negated else cond)[e.normalized_value].append(e)
    items = []
    for name, es in sorted(cond.items()):
        es.sort(key=when)
        ndocs = len({e.document_id for e in es})
        dates = [when(e) for e in es if when(e)]
        span = f"; recorded {dates[0]} to {dates[-1]}" if len(set(dates)) > 1 else (f"; recorded {dates[0]}" if dates else "")
        items.append({"text": f"{name} — mentioned in {ndocs} document{'s' if ndocs > 1 else ''}{span}",
                      "kind": "source_fact", "sources": [ref(es[-1])] + ([ref(es[0])] if es[0] is not es[-1] else [])})
    if items:
        sections.append({"title": "Documented conditions", "items": items})
    if neg:
        sections.append({"title": "Pertinent negatives", "items": [
            {"text": f"{n} — documented as absent / not present", "kind": "source_fact", "sources": [ref(es[-1])]}
            for n, es in sorted(neg.items())]})

    # ---- medications (latest mention per drug, conflicts across documents)
    meds = defaultdict(list)
    for e in ents:
        if e.entity_type == "medication" and not e.negated:
            meds[e.normalized_value].append(e)
    items = []
    for name, es in sorted(meds.items()):
        es.sort(key=when)
        latest = es[-1]
        doses = {(e.dose or "").lower() for e in es if e.dose}
        txt = f"{name} {latest.dose or '(dose not stated)'}"
        if when(latest):
            txt += f" — as of {when(latest)}"
        items.append({"text": txt, "kind": "source_fact", "sources": [ref(latest)]})
        if len(doses) > 1:
            parts = ", ".join(f"{e.dose} ({when(e) or 'undated'})" for e in es if e.dose)
            warnings.append({"type": "conflict", "text": f"Differing doses recorded for {name}: {parts}. Verify the current regimen.",
                             "sources": [ref(e) for e in es if e.dose][:4]})
    if items:
        sections.append({"title": "Medications", "items": items})
    else:
        warnings.append({"type": "missing", "text": "No medication information was found in the processed documents.", "sources": []})

    # ---- labs / vitals
    labs = defaultdict(list)
    for e in ents:
        if e.entity_type == "lab" and e.value is not None:
            labs["Blood pressure" if e.normalized_value.startswith("Blood pressure") else e.normalized_value].append(e)
    items, flagged = [], 0
    for name, es in sorted(labs.items()):
        es.sort(key=when)
        latest = es[-1]
        shown = latest.dose if name == "Blood pressure" else f"{latest.value:g}"
        txt = f"{name}: {shown} {latest.unit or ''}".strip()
        if latest.abnormal:
            txt += f" ({latest.abnormal})"
            flagged += 1
        if when(latest):
            txt += f" on {when(latest)}"
        if len(es) > 1:
            prev = es[-2]
            pv = prev.dose if name == "Blood pressure" else f"{prev.value:g}"
            txt += f"; previously {pv} on {when(prev) or 'undated'}"
        items.append({"text": txt, "kind": "source_fact", "sources": [ref(latest)] + ([ref(es[-2])] if len(es) > 1 else [])})
        by_date = defaultdict(set)
        for e in es:
            by_date[when(e)].add(e.value)
        for d, vals in by_date.items():
            if d and len(vals) > 1:
                warnings.append({"type": "conflict", "text": f"{name} has conflicting values on {d}: {', '.join(f'{v:g}' for v in sorted(vals))}.",
                                 "sources": [ref(e) for e in es if when(e) == d][:4]})
    if items:
        sections.append({"title": "Key laboratory and vital findings", "items": items})
    else:
        warnings.append({"type": "missing", "text": "No laboratory or vital-sign values were found in the processed documents.", "sources": []})

    # ---- procedures
    procs = defaultdict(list)
    for e in ents:
        if e.entity_type == "procedure" and not e.negated:
            procs[e.normalized_value].append(e)
    if procs:
        sections.append({"title": "Procedures and studies mentioned", "items": [
            {"text": f"{n}" + (f" — {when(es[-1])}" if when(es[-1]) else ""), "kind": "source_fact", "sources": [ref(es[-1])]}
            for n, es in sorted(procs.items())]})

    # ---- generated interpretation (clearly separated)
    interp = []
    if flagged:
        interp.append({"text": f"{flagged} value(s) in the latest results are outside generic adult reference ranges ({GENERIC_RANGE_NOTE}).",
                       "kind": "interpretation", "sources": []})
    low_conf = [e for e in ents if e.confidence < 0.8 and e.review_status == "unconfirmed" and e.entity_type != "date"]
    if low_conf:
        interp.append({"text": f"{len(low_conf)} extracted item(s) have low extraction confidence and have not been confirmed by a reviewer.",
                       "kind": "interpretation", "sources": []})
    if interp:
        sections.append({"title": "Generated observations (AI interpretation)", "items": interp})

    # ---- outdated / undated information
    dated = sorted(d.doc_date for d in docs if d.doc_date)
    if dated:
        try:
            age = (date.today() - date.fromisoformat(dated[-1])).days
            if age > 365:
                warnings.append({"type": "outdated", "text": f"The most recent dated document is from {dated[-1]} ({age} days ago); information may be outdated.", "sources": []})
        except ValueError:
            pass
    undated = [d.filename for d in docs if not d.doc_date]
    if undated:
        warnings.append({"type": "missing", "text": f"{len(undated)} document(s) have no detectable date: {', '.join(undated[:3])}.", "sources": []})

    flat = []
    for s in sections:
        flat.append(s["title"].upper())
        flat += [f"- {i['text']}" for i in s["items"]]
    return {"sections": sections, "warnings": warnings, "sources": sources, "summary_text": "\n".join(flat),
            "documents": [{"id": d.id, "filename": d.filename, "doc_date": d.doc_date} for d in docs]}
