"""Approved-source retrieval (BM25) with grounded, extractive answers and abstention."""
import math
import re
from collections import Counter

STOP = set("a an the of in on at to for and or is are was were be been being with by from as that this these those it its what which "
           "who how when where why do does did can could should would may might about into than then there their they them you your i we "
           "our not no any all more most other some such only own same so too very s t just also have has had".split())


def tok(s: str) -> list[str]:
    out = []
    for w in re.findall(r"[a-z0-9][a-z0-9\.\-/%]*[a-z0-9%]|[a-z0-9]", s.lower()):
        w = w.strip(".-")
        if w in STOP or not w:
            continue
        for suf in ("ing", "ed", "es", "s"):
            if len(w) > len(suf) + 3 and w.endswith(suf):
                w = w[: -len(suf)]
                break
        out.append(w)
    return out


PERSONAL = re.compile(r"\b(should i (take|give|start|stop|prescribe)|what (dose|dosage) should|prescribe (me|him|her)|"
                      r"diagnose (me|him|her|this patient)|do i have|does (he|she|my patient) have|"
                      r"what('s| is) wrong with (me|him|her)|treat (me|him|her))\b", re.I)


def chunk_sources(sources) -> list[dict]:
    chunks = []
    for s in sources:
        for para in re.split(r"\n\s*\n", s.content):
            para = para.strip()
            if len(para) < 30:
                continue
            chunks.append({"source": s, "text": para, "tokens": tok(s.title + " " + para)})
    return chunks


def search(query: str, sources, k: int = 4) -> dict:
    if PERSONAL.search(query):
        return {"status": "declined", "evidence": [], "explanation":
                "MediCore does not provide personalized diagnosis or treatment instructions. Please rephrase as a general evidence "
                "question (e.g. diagnostic criteria, monitoring recommendations) and consult a qualified clinician for individual care.",
                "limitations": ["Personalized clinical advice is out of scope."]}
    q = tok(query)
    chunks = chunk_sources(sources)
    if not q or not chunks:
        return _abstain("No approved knowledge sources are indexed or the query had no searchable terms.")
    n = len(chunks)
    df = Counter(t for c in chunks for t in set(c["tokens"]))
    avg = sum(len(c["tokens"]) for c in chunks) / n
    scored = []
    for c in chunks:
        tf = Counter(c["tokens"])
        score, hits = 0.0, 0
        for t in set(q):
            if t in tf:
                hits += 1
                idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                score += idf * tf[t] * 2.2 / (tf[t] + 1.2 * (0.25 + 0.75 * len(c["tokens"]) / avg))
        scored.append((score, hits / len(set(q)), c))
    scored.sort(key=lambda x: -x[0])
    top = [x for x in scored[:k] if x[0] > 0]
    if not top or top[0][0] < 1.6 or top[0][1] < 0.34:
        return _abstain("The approved knowledge base does not contain sufficiently relevant evidence for this question.")
    evidence = []
    for i, (score, cov, c) in enumerate(top, 1):
        s = c["source"]
        evidence.append({"n": i, "source_id": s.id, "title": s.title, "url": s.source_url, "version": s.version,
                         "license": s.license, "text": c["text"], "score": round(score, 2), "coverage": round(cov, 2)})
    weak = top[0][0] < 3.0 or top[0][1] < 0.6
    limits = ["Informational only — not a diagnosis or treatment instruction.",
              "Answers are limited to the approved sources indexed in this prototype; verify against the primary guideline."]
    if weak:
        limits.insert(0, "Evidence match is weak: only part of the question is covered by the retrieved passages.")
    explanation = "Most relevant retrieved evidence (generated extractive summary): " + " ".join(
        f"{e['text'].split('. ')[0].rstrip('.')}. [{e['n']}]" for e in evidence[:2])
    return {"status": "answered", "weak": weak, "evidence": evidence, "explanation": explanation, "limitations": limits}


def _abstain(msg):
    return {"status": "abstained", "evidence": [], "explanation": msg + " No answer is given rather than guessing.",
            "limitations": ["Insufficient evidence in approved sources."]}
