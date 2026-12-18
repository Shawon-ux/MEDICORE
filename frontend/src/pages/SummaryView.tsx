import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Check, FileText, Pencil, ShieldAlert, X } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../auth'
import { AiBanner, Badge, ErrorBox, Spinner, StatusBadge, useLoad, useToast } from '../ui'

export default function SummaryView() {
  const { id } = useParams()
  const { data: s, loading, error, reload, setData } = useLoad(() => api.get(`/summaries/${id}`), [id])
  const { can } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<any>(null)
  const [comment, setComment] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  if (loading && !s) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const content = editing ? draft : s.content
  const pending = s.review_status === 'pending'
  const ref = (n: number) => s.sources.find((x: any) => x.ref_no === n)

  async function review(action: string) {
    try {
      const r = await api.post(`/summaries/${id}/review`, { action, comment, content: editing ? draft : undefined })
      setData(r); setEditing(false); toast(`Summary ${r.review_status}`, 'ok'); reload(true)
    } catch (e: any) { toast(e.message, 'err') }
  }
  const setItem = (si: number, ii: number, text: string) => {
    const c = structuredClone(draft); c.sections[si].items[ii].text = text; setDraft(c)
  }
  const dropItem = (si: number, ii: number) => { const c = structuredClone(draft); c.sections[si].items.splice(ii, 1); setDraft(c) }

  return (
    <>
      <Link to={`/workspaces/${s.workspace_id}?tab=summaries`} className="row small" style={{ marginBottom: 10 }}><ArrowLeft size={14} /> Back to workspace</Link>
      <div className="page-head">
        <div><h1>Patient record summary</h1>
          <div className="row wrap" style={{ marginTop: 6 }}><StatusBadge status={s.review_status} />{s.edited && <Badge color="violet">Edited by reviewer</Badge>}
            <span className="muted small">Model <span className="mono">{s.model_version}</span> · generated {fmtDateTime(s.created_at)}</span></div></div>
      </div>

      {pending ? <AiBanner text={s.label} /> : s.review_status === 'approved'
        ? <div className="alert ok"><Check size={18} /><span>Approved by <b>{s.reviewed_by}</b> on {fmtDateTime(s.reviewed_at)}. Content derived from AI output remains an aid to — not a substitute for — clinical judgement.</span></div>
        : <div className="alert err"><X size={18} /><span>Rejected by <b>{s.reviewed_by}</b> on {fmtDateTime(s.reviewed_at)}{s.review_comment ? `: ${s.review_comment}` : ''}</span></div>}

      <div className="grid split" style={{ marginTop: 16 }}>
        <div className="col">
          {content.warnings.length > 0 && (
            <div className="card" style={{ borderColor: 'var(--amber)', background: 'var(--amber-soft)' }}>
              <div className="card-h"><h3 className="row"><AlertTriangle size={18} color="var(--amber)" /> Flags for the reviewer</h3></div>
              {content.warnings.map((w: any, i: number) => (
                <div key={i} className="row" style={{ alignItems: 'flex-start', padding: '6px 0' }}>
                  <Badge color={w.type === 'conflict' ? 'red' : 'amber'}>{w.type}</Badge><span>{w.text}{w.sources.map((n: number) => <Cite key={n} n={n} onClick={() => setOpen(open === n ? null : n)} />)}</span>
                </div>))}
            </div>)}

          {content.sections.map((sec: any, si: number) => (
            <div className="card" key={si}>
              <h3 style={{ marginBottom: 6 }}>{sec.title}</h3>
              {sec.items.map((it: any, ii: number) => (
                <div key={ii} className={`sum-item ${it.kind === 'interpretation' ? 'interp' : ''}`}>
                  <div className="grow">
                    {editing ? (
                      <div className="row"><input value={it.text} onChange={(e) => setItem(si, ii, e.target.value)} aria-label="Edit statement" /><button className="btn sm danger icon" aria-label="Remove statement" onClick={() => dropItem(si, ii)}><X size={14} /></button></div>
                    ) : <>{it.text}{it.sources.map((n: number) => <Cite key={n} n={n} active={open === n} onClick={() => setOpen(open === n ? null : n)} />)}</>}
                  </div>
                  <Badge color={it.kind === 'interpretation' ? 'violet' : 'teal'}>{it.kind === 'interpretation' ? 'AI interpretation' : 'From record'}</Badge>
                </div>))}
            </div>))}

          {s.original_content && <div className="alert info small">The original model output is retained for audit alongside the reviewer's edits.</div>}
        </div>

        <div className="col sticky">
          {open != null && ref(open) && (
            <div className="card" style={{ borderColor: 'var(--teal)' }}>
              <div className="card-h"><h3>Source [{open}]</h3><button className="btn ghost sm icon" aria-label="Close source" onClick={() => setOpen(null)}><X size={14} /></button></div>
              <div className="small muted row" style={{ gap: 6 }}><FileText size={14} />{ref(open).filename}</div>
              <blockquote className="evi" style={{ margin: '10px 0', fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>…{ref(open).excerpt}…</blockquote>
              <Link className="btn sm" to={`/documents/${ref(open).document_id}?span=${ref(open).span_start}&end=${ref(open).span_end}`}>Open in source document</Link>
            </div>)}

          <div className="card">
            <h3 style={{ marginBottom: 10 }}>Documents reviewed</h3>
            {s.content.documents.map((d: any) => <Link key={d.id} to={`/documents/${d.id}`} className="row between small" style={{ padding: '5px 0' }}><span>{d.filename}</span><span className="muted">{d.doc_date || 'undated'}</span></Link>)}
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 10 }}>Professional review</h3>
            {!pending ? <div className="muted small">This summary has been reviewed. Generate a new draft if records change.</div> : can('summary:review') ? (<>
              <div className="alert warn small" style={{ marginBottom: 10 }}><ShieldAlert size={16} /><span>Verify each statement against its source before approving. Approval records your identity and time.</span></div>
              <label className="f" htmlFor="rc">Comment</label>
              <textarea id="rc" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional notes for the record…" />
              <div className="row wrap" style={{ marginTop: 12 }}>
                <button className="btn primary" onClick={() => review('approve')}><Check size={15} /> Approve</button>
                <button className="btn danger" onClick={() => review('reject')}><X size={15} /> Reject</button>
                {!editing ? <button className="btn" onClick={() => { setDraft(structuredClone(s.content)); setEditing(true) }}><Pencil size={15} /> Edit</button>
                  : <button className="btn ghost" onClick={() => setEditing(false)}>Cancel edit</button>}
              </div></>) : <div className="muted small">Awaiting review by an authorized clinician.</div>}
          </div>
          <button className="btn ghost" onClick={() => nav(-1)}>Back</button>
        </div>
      </div>
    </>
  )
}

const Cite = ({ n, onClick, active }: { n: number; onClick: () => void; active?: boolean }) => (
  <button className="cite-chip" style={active ? { background: 'var(--teal)', color: '#fff' } : undefined} onClick={onClick} aria-label={`Show source ${n}`}>{n}</button>
)
