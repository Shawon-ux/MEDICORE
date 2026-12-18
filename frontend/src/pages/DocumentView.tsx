import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Check, Download, Pencil, RefreshCw, Undo2, X } from 'lucide-react'
import { api, fmtDate, fmtDateTime, fmtSize } from '../api'
import { useAuth } from '../auth'
import { Badge, Empty, ErrorBox, Modal, Spinner, StatusBadge, Tabs, useLoad, useToast } from '../ui'

const TYPE_LABEL: any = { lab: 'Lab / vital', medication: 'Medication', condition: 'Condition', procedure: 'Procedure', date: 'Date' }

export default function DocumentView() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const { data: doc, loading, error, reload } = useLoad(() => api.get(`/documents/${id}`), [id], 2500)
  const ex = useLoad(() => api.get(`/documents/${id}/extractions`), [id, doc?.status])
  const { can } = useAuth()
  const toast = useToast()
  const [view, setView] = useState<'text' | 'original'>('text')
  const [sel, setSel] = useState<string | null>(null)
  const [filter, setFilter] = useState('all')
  const [edit, setEdit] = useState<any>(null)
  const [fileUrl, setFileUrl] = useState('')
  const cite = useMemo(() => { const s = Number(sp.get('span')); return Number.isFinite(s) && sp.get('span') ? { start: s, end: Number(sp.get('end') ?? s) } : null }, [sp])

  useEffect(() => {
    if (view !== 'original' || !doc || doc.content_type === 'text/plain') return
    let url = ''
    api.blobUrl(`/documents/${id}/file`).then((u) => { url = u; setFileUrl(u) }).catch(() => {})
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [view, id, doc?.version, doc?.content_type])

  if (loading && !doc) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const ents: any[] = ex.data?.entities || []
  const shown = ents.filter((e) => filter === 'all' ? e.entity_type !== 'date' : filter === 'review' ? e.needs_review : e.entity_type === filter)

  async function act(e: any, action: string, extra: any = {}) {
    try { await api.patch(`/entities/${e.id}`, { action, ...extra }); ex.reload(true); setEdit(null) } catch (x: any) { toast(x.message, 'err') }
  }

  return (
    <>
      <Link to={`/workspaces/${doc.workspace_id}?tab=documents`} className="row small" style={{ marginBottom: 10 }}><ArrowLeft size={14} /> Back to workspace</Link>
      <div className="page-head">
        <div><h1>{doc.filename}</h1>
          <div className="row wrap" style={{ marginTop: 6 }}><StatusBadge status={doc.status} /><Badge>{doc.doc_type.replace(/_/g, ' ')}</Badge>
            <span className="muted small">{fmtSize(doc.size)} · {doc.page_count} page(s) · v{doc.version} · dated {fmtDate(doc.doc_date)} · text via {doc.text_method || '—'}</span></div></div>
        <div className="row wrap">
          {can('doc:process') && <button className="btn" onClick={() => api.post(`/documents/${id}/process`).then(() => { toast('Re-processing queued'); reload(true) })}><RefreshCw size={15} /> Re-process</button>}
          <button className="btn" onClick={() => api.download(`/documents/${id}/file?download=true`, doc.filename)}><Download size={15} /> Download</button>
        </div>
      </div>
      {doc.flags?.length > 0 && <div className="alert err" style={{ marginBottom: 12 }}><AlertTriangle size={18} /><span><b>Upload scan warning:</b> {doc.flags.join('; ')}. Handle with care.</span></div>}
      {(doc.status === 'queued' || doc.status === 'processing') && <div className="alert info" style={{ marginBottom: 12 }}><span className="spin" style={{ width: 16, height: 16 }} /> Processing — text extraction and clinical NLP are running. This page updates automatically.</div>}
      {doc.status === 'failed' && <div className="alert err" style={{ marginBottom: 12 }}><AlertTriangle size={18} /><span><b>Processing failed:</b> {doc.error}</span></div>}

      <div className="grid split">
        <div className="card">
          <Tabs value={view} onChange={setView} tabs={[{ id: 'text', label: 'Extracted text' }, { id: 'original', label: 'Original file' }]} />
          {view === 'text' ? (
            doc.text ? (<>
              <div className="legend" style={{ marginBottom: 10 }}>
                {[['lab', '#2563eb'], ['medication', '#1f8a4c'], ['condition', '#d97706'], ['procedure', '#6d28d9']].map(([k, c]) => <span key={k}><i style={{ background: c }} />{TYPE_LABEL[k]}</span>)}
                <span className="muted">· struck-through = negated</span>
              </div>
              <HighlightedText text={doc.text} ents={ents} sel={sel} setSel={setSel} cite={cite} />
            </>) : <Empty title="No text available" hint={doc.status === 'failed' ? 'Extraction failed for this file.' : 'Waiting for processing.'} />
          ) : doc.content_type === 'text/plain' ? <pre className="doc-text">{doc.text}</pre>
            : doc.content_type === 'application/pdf' ? (fileUrl ? <iframe title="Original document" src={fileUrl} sandbox="" style={{ width: '100%', height: '70vh', border: '1px solid var(--line)', borderRadius: 10 }} /> : <Spinner />)
              : fileUrl ? <img src={fileUrl} alt="Original document" style={{ maxWidth: '100%', borderRadius: 10 }} /> : <Spinner />}
        </div>

        <div className="card sticky" style={{ maxHeight: 'calc(100vh - 100px)', overflow: 'auto' }}>
          <div className="card-h"><h2>Extracted clinical data</h2><Badge color="violet">{ex.data?.pipeline || 'rules'}</Badge></div>
          <div className="alert warn small" style={{ marginBottom: 12 }}>Extracted automatically. Items stay <b>unconfirmed</b> until a reviewer confirms or corrects them; low-confidence items are flagged.</div>
          <select aria-label="Filter entities" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginBottom: 12 }}>
            <option value="all">All clinical items ({ents.filter((e) => e.entity_type !== 'date').length})</option>
            <option value="review">Needs review ({ents.filter((e) => e.needs_review).length})</option>
            {['condition', 'medication', 'lab', 'procedure', 'date'].map((t) => <option key={t} value={t}>{TYPE_LABEL[t]} ({ents.filter((e) => e.entity_type === t).length})</option>)}
          </select>
          {ex.loading && !ex.data ? <Spinner /> : shown.length === 0 ? <Empty title="Nothing to show" /> : (
            <div className="col" style={{ gap: 8 }}>
              {shown.map((e) => (
                <div key={e.id} className={`ent ${sel === e.id ? 'sel' : ''} ${e.needs_review ? 'low' : ''}`} onClick={() => setSel(e.id)}>
                  <div className="row between">
                    <div><b>{e.normalized_value}{e.negated && <span className="muted"> (negated)</span>}</b>
                      <div className="small muted">
                        {e.entity_type === 'lab' && e.value != null && <>{e.dose ? e.dose : e.value} {e.unit} {e.abnormal && <Badge color="red">{e.abnormal}</Badge>} · </>}
                        {e.entity_type === 'medication' && <>{e.dose || 'dose not stated'} · </>}
                        {TYPE_LABEL[e.entity_type]}{e.event_date ? ` · ${fmtDate(e.event_date)}` : ''}</div></div>
                    <StatusBadge status={e.review_status} />
                  </div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <div className="bar grow" title={`Confidence ${Math.round(e.confidence * 100)}%`}><i style={{ width: `${e.confidence * 100}%`, background: e.confidence < 0.8 ? 'var(--amber)' : 'var(--teal)' }} /></div>
                    <span className="small muted">{Math.round(e.confidence * 100)}%</span>
                  </div>
                  {e.original && e.review_status === 'corrected' && <div className="small muted" style={{ marginTop: 4 }}>Original: {e.original.normalized_value} {e.original.value ?? ''} {e.original.dose ?? ''}</div>}
                  {can('entity:review') && sel === e.id && (
                    <div className="row wrap" style={{ marginTop: 8 }} onClick={(x) => x.stopPropagation()}>
                      <button className="btn sm" onClick={() => act(e, 'confirm')}><Check size={14} /> Confirm</button>
                      <button className="btn sm" onClick={() => setEdit(e)}><Pencil size={14} /> Correct</button>
                      <button className="btn sm danger" onClick={() => act(e, 'reject')}><X size={14} /> Reject</button>
                      {e.review_status !== 'unconfirmed' && <button className="btn sm ghost" onClick={() => act(e, 'reset')}><Undo2 size={14} /> Reset</button>}
                    </div>)}
                </div>))}
            </div>)}
        </div>
      </div>
      {edit && <EditEntity e={edit} onClose={() => setEdit(null)} onSave={(v: any) => act(edit, 'correct', v)} />}
      <p className="muted small" style={{ marginTop: 14 }}>Uploaded {fmtDateTime(doc.created_at)} · SHA-256 <span className="mono">{doc.checksum.slice(0, 16)}…</span></p>
    </>
  )
}

function HighlightedText({ text, ents, sel, setSel, cite }: any) {
  const ref = useRef<HTMLElement | null>(null)
  const parts = useMemo(() => {
    const items = ents.filter((e: any) => e.entity_type !== 'date').sort((a: any, b: any) => a.span_start - b.span_start)
    const out: any[] = []; let pos = 0
    for (const e of items) {
      if (e.span_start < pos) continue
      if (e.span_start > pos) out.push({ t: text.slice(pos, e.span_start) })
      out.push({ t: text.slice(e.span_start, e.span_end), e }); pos = e.span_end
    }
    out.push({ t: text.slice(pos) })
    if (cite) { // overlay a citation marker by splitting the segment that contains the cited start
      const res: any[] = []; let off = 0
      for (const p of out) {
        const s = off, e2 = off + p.t.length; off = e2
        if (cite.start >= s && cite.start < e2 && !p.cite) {
          const a = cite.start - s, b = Math.min(p.t.length, (cite.end > cite.start ? cite.end : cite.start + 1) - s)
          if (p.e) res.push({ ...p, cite: true }); else { res.push({ t: p.t.slice(0, a) }, { t: p.t.slice(a, Math.max(b, a + 1)), cite: true }, { t: p.t.slice(Math.max(b, a + 1)) }) }
        } else res.push(p)
      }
      return res
    }
    return out
  }, [text, ents, cite])
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [parts.length, cite?.start])
  return (
    <div className="doc-text" tabIndex={0} aria-label="Extracted document text">
      {parts.map((p: any, i: number) => p.e
        ? <mark key={i} ref={p.cite ? (el) => { ref.current = el } : undefined} className={`e ${p.e.entity_type} ${p.e.negated ? 'neg' : ''} ${p.e.review_status === 'rejected' ? 'rejected' : ''} ${sel === p.e.id ? 'sel' : ''} ${p.cite ? 'cite' : ''}`}
          title={`${p.e.normalized_value} (${Math.round(p.e.confidence * 100)}%)`} onClick={() => setSel(p.e.id)}>{p.t}</mark>
        : p.cite ? <mark key={i} ref={(el) => { ref.current = el }} className="cite">{p.t}</mark> : <span key={i}>{p.t}</span>)}
    </div>
  )
}

function EditEntity({ e, onClose, onSave }: any) {
  const [v, setV] = useState({ normalized_value: e.normalized_value, value: e.value ?? '', unit: e.unit ?? '', dose: e.dose ?? '' })
  return (
    <Modal title="Correct extracted item" onClose={onClose}>
      <div className="col">
        <div className="alert info small">The original model output is preserved alongside your edit, with your identity and time recorded.</div>
        <div><label className="f" htmlFor="nv">Normalized value</label><input id="nv" value={v.normalized_value} onChange={(x) => setV({ ...v, normalized_value: x.target.value })} /></div>
        {e.entity_type === 'lab' && <div className="grid g2">
          <div><label className="f" htmlFor="vv">Value</label><input id="vv" type="number" step="any" value={v.value} onChange={(x) => setV({ ...v, value: x.target.value })} /></div>
          <div><label className="f" htmlFor="uu">Unit</label><input id="uu" value={v.unit} onChange={(x) => setV({ ...v, unit: x.target.value })} /></div></div>}
        {e.entity_type === 'medication' && <div><label className="f" htmlFor="dd">Dose / frequency</label><input id="dd" value={v.dose} onChange={(x) => setV({ ...v, dose: x.target.value })} /></div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => onSave({ normalized_value: v.normalized_value, value: v.value === '' ? null : Number(v.value), unit: v.unit, dose: v.dose })}>Save correction</button></div>
      </div>
    </Modal>
  )
}
