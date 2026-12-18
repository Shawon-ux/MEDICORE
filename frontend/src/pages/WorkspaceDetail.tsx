import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Download, FileText, History, ScanLine, Sparkles, Upload, UploadCloud, Wand2 } from 'lucide-react'
import { api, fmtDate, fmtDateTime, fmtSize } from '../api'
import { useAuth } from '../auth'
import { AiBanner, Badge, Empty, ErrorBox, Modal, PageHead, Spinner, StatusBadge, Tabs, useLoad, useToast } from '../ui'

const TYPES = ['lab_report', 'clinical_note', 'discharge_summary', 'prescription', 'imaging_report', 'research', 'other']
const label = (s: string) => s.replace(/_/g, ' ')

export default function WorkspaceDetail() {
  const { id } = useParams()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') || 'overview') as any
  const { data: ws, error, loading } = useLoad(() => api.get(`/workspaces/${id}`), [id])
  const { can } = useAuth()
  if (loading && !ws) return <Spinner />
  if (error) return <ErrorBox error={error} />
  return (
    <>
      <PageHead title={ws.display_name} sub={`${ws.internal_ref}${ws.age ? ` · ${ws.age} y` : ''}${ws.sex ? ` · ${ws.sex}` : ''}`}>
        {ws.synthetic && <Badge color="violet">Synthetic / de-identified</Badge>}
        {ws.pending_reviews > 0 && <Link to="/reviews"><Badge color="amber">{ws.pending_reviews} pending review</Badge></Link>}
      </PageHead>
      {ws.notes && <p className="muted" style={{ marginTop: -8 }}>{ws.notes}</p>}
      <Tabs value={tab} onChange={(t) => setSp({ tab: t })} tabs={[
        { id: 'overview', label: 'Timeline', icon: <History size={16} /> },
        { id: 'documents', label: 'Documents', icon: <FileText size={16} />, count: ws.documents },
        { id: 'summaries', label: 'Summaries', icon: <Sparkles size={16} /> },
        ...(can('imaging:view') ? [{ id: 'imaging', label: 'Imaging', icon: <ScanLine size={16} />, count: ws.imaging_studies }] : []),
      ]} />
      {tab === 'overview' && <Timeline id={id!} />}
      {tab === 'documents' && <Documents id={id!} />}
      {tab === 'summaries' && <Summaries id={id!} />}
      {tab === 'imaging' && <Imaging id={id!} />}
    </>
  )
}

function Timeline({ id }: { id: string }) {
  const { data, loading } = useLoad(() => api.get(`/workspaces/${id}/timeline`), [id], 8000)
  const nav = useNavigate()
  const [kind, setKind] = useState('all')
  if (loading && !data) return <Spinner />
  const ev = (data || []).filter((e: any) => kind === 'all' || e.kind === kind)
  const color: any = { lab: 'blue', medication: 'green', condition: 'amber', procedure: 'violet', imaging: 'violet', document: '' }
  return (
    <div className="card">
      <div className="card-h"><h2>Clinical timeline</h2>
        <select style={{ width: 170 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter timeline">
          <option value="all">All events</option>{['document', 'condition', 'medication', 'lab', 'procedure', 'imaging'].map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>
      <p className="muted small" style={{ marginTop: -6 }}>Events are extracted automatically from processed documents. Click an item to see it in its source.</p>
      {ev.length === 0 ? <Empty title="No dated events yet" hint="Upload and process documents to build the timeline." /> : (
        <div className="timeline">
          {ev.map((e: any, i: number) => (
            <div key={i} className={`tl ${e.kind}`}>
              <div className="row between" style={{ cursor: e.document_id || e.study_id ? 'pointer' : 'default' }}
                onClick={() => e.study_id ? nav(`/imaging/${e.study_id}`) : e.document_id && nav(`/documents/${e.document_id}${e.span_start != null ? `?span=${e.span_start}` : ''}`)}>
                <div><b>{e.title}</b> <Badge color={color[e.kind]}>{e.kind}</Badge> {e.detail && ['high', 'low'].includes(e.detail) && <Badge color="red">{e.detail}</Badge>}
                  {e.detail && !['high', 'low'].includes(e.detail) && <span className="muted small"> · {e.detail}</span>}</div>
                <span className="muted small">{fmtDate(e.date)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Documents({ id }: { id: string }) {
  const [q, setQ] = useState(''); const [type, setType] = useState(''); const [status, setStatus] = useState('')
  const { data, loading, reload } = useLoad(() => api.get(`/workspaces/${id}/documents?q=${encodeURIComponent(q)}&doc_type=${type}&status=${status}`), [id, q, type, status], 3000)
  const { can } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [dtype, setDtype] = useState('other')
  const [busy, setBusy] = useState(false)

  async function upload(files: FileList | File[]) {
    setBusy(true)
    for (const f of Array.from(files)) {
      const fd = new FormData(); fd.append('file', f); fd.append('doc_type', dtype)
      try { await api.upload(`/workspaces/${id}/documents`, fd); toast(`${f.name} uploaded — processing`, 'ok') } catch (e: any) { toast(`${f.name}: ${e.message}`, 'err') }
    }
    setBusy(false); reload(true)
  }
  return (
    <div className="col">
      {can('doc:upload') && (
        <div className="card">
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <label className="f" htmlFor="dt" style={{ margin: 0 }}>Document type</label>
            <select id="dt" style={{ width: 190 }} value={dtype} onChange={(e) => setDtype(e.target.value)}>{TYPES.map((t) => <option key={t} value={t}>{label(t)}{t === 'other' ? ' (auto-detect)' : ''}</option>)}</select>
          </div>
          <div className={`dropzone ${over ? 'over' : ''}`} onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files) }}>
            <UploadCloud size={30} color="var(--teal)" />
            <div><b>{busy ? 'Uploading…' : 'Drop files here or click to browse'}</b></div>
            <div className="muted small">PDF, PNG, JPEG or plain text · up to 25 MB · validated, encrypted and queued for OCR / extraction</div>
            <input ref={input} type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={(e) => e.target.files && upload(e.target.files)} />
          </div>
        </div>
      )}
      <div className="card flush">
        <div className="row wrap" style={{ padding: 14 }}>
          <input style={{ maxWidth: 260 }} placeholder="Search name or content…" aria-label="Search documents" value={q} onChange={(e) => setQ(e.target.value)} />
          <select style={{ width: 170 }} aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</select>
          <select style={{ width: 150 }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['queued', 'processing', 'completed', 'failed'].map((t) => <option key={t}>{t}</option>)}</select>
        </div>
        {loading && !data ? <Spinner /> : data?.length === 0 ? <Empty title="No documents" hint="Upload a document to get started." /> : (
          <div style={{ overflowX: 'auto' }}><table>
            <thead><tr><th>Document</th><th>Type</th><th>Doc date</th><th>Status</th><th>Uploaded</th><th /></tr></thead>
            <tbody>{data.map((d: any) => (
              <tr key={d.id} className="click" onClick={() => nav(`/documents/${d.id}`)}>
                <td><b>{d.filename}</b><div className="muted small">{fmtSize(d.size)} · v{d.version}{d.text_method ? ` · ${d.text_method}` : ''}</div>
                  {d.flags?.length > 0 && <div className="small" style={{ color: 'var(--red)' }}>⚠ {d.flags[0]}</div>}</td>
                <td>{label(d.doc_type)}</td><td>{fmtDate(d.doc_date)}</td>
                <td><StatusBadge status={d.status} />{d.status === 'failed' && <div className="small muted" style={{ maxWidth: 260 }}>{d.error}</div>}</td>
                <td className="muted small">{fmtDateTime(d.created_at)}</td>
                <td onClick={(e) => e.stopPropagation()}><button className="btn sm icon ghost" title="Download" aria-label="Download" onClick={() => api.download(`/documents/${d.id}/file?download=true`, d.filename)}><Download size={15} /></button></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  )
}

function Summaries({ id }: { id: string }) {
  const { data, loading, reload } = useLoad(() => api.get(`/summaries?workspace_id=${id}`), [id])
  const { can } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  async function gen() {
    setBusy(true)
    try { const s = await api.post('/summaries', { workspace_id: id }); toast('Draft summary generated — review required', 'ok'); nav(`/summaries/${s.id}`) }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(false); reload(true) }
  }
  return (
    <div className="col">
      <AiBanner text="Summaries are AI-generated drafts assembled only from this workspace's processed documents, with source links. They must be reviewed before use." />
      {can('summary:generate') && <div><button className="btn primary" disabled={busy} onClick={gen}><Wand2 size={16} /> {busy ? 'Generating…' : 'Generate new summary draft'}</button></div>}
      <div className="card flush">
        {loading && !data ? <Spinner /> : data?.length === 0 ? <Empty title="No summaries yet" hint="Generate a draft once documents have been processed." /> : (
          <table><thead><tr><th>Created</th><th>Model</th><th>Statements</th><th>Warnings</th><th>Status</th></tr></thead>
            <tbody>{data.map((s: any) => (
              <tr key={s.id} className="click" onClick={() => nav(`/summaries/${s.id}`)}>
                <td>{fmtDateTime(s.created_at)}</td><td className="mono small">{s.model_version}</td><td>{s.items}</td>
                <td>{s.warnings ? <Badge color="amber">{s.warnings}</Badge> : '—'}</td><td><StatusBadge status={s.review_status} /></td>
              </tr>))}</tbody></table>
        )}
      </div>
    </div>
  )
}

function Imaging({ id }: { id: string }) {
  const { data, loading, reload } = useLoad(() => api.get(`/workspaces/${id}/imaging`), [id])
  const { can } = useAuth()
  const [show, setShow] = useState(false)
  const nav = useNavigate()
  return (
    <div className="col">
      {can('imaging:upload') && <div><button className="btn primary" onClick={() => setShow(true)}><Upload size={16} /> Register imaging study</button></div>}
      <div className="card flush">
        {loading && !data ? <Spinner /> : data?.length === 0 ? <Empty title="No imaging studies" hint="Upload a PNG, JPEG or DICOM image." /> : (
          <table><thead><tr><th>Study</th><th>Modality</th><th>Details</th><th>AI runs</th><th>Added</th></tr></thead>
            <tbody>{data.map((s: any) => (
              <tr key={s.id} className="click" onClick={() => nav(`/imaging/${s.id}`)}>
                <td><b>{s.filename}</b><div className="muted small">{s.description}</div></td><td><Badge color="violet">{s.modality}</Badge></td>
                <td className="muted small">{s.meta.width || s.meta.Columns}×{s.meta.height || s.meta.Rows}px</td>
                <td>{s.runs.length ? s.runs.map((r: any) => <StatusBadge key={r.id} status={r.review_status} />) : '—'}</td><td className="muted small">{fmtDateTime(s.created_at)}</td>
              </tr>))}</tbody></table>
        )}
      </div>
      {show && <UploadStudy wid={id} onClose={() => setShow(false)} onDone={() => { setShow(false); reload(true) }} />}
    </div>
  )
}

function UploadStudy({ wid, onClose, onDone }: { wid: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [mod, setMod] = useState('XR'); const [desc, setDesc] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  async function go() {
    if (!file) return setErr('Choose a file.')
    setBusy(true); setErr('')
    const fd = new FormData(); fd.append('file', file); fd.append('workspace_id', wid); fd.append('modality', mod); fd.append('description', desc)
    try { await api.upload('/imaging/studies', fd); onDone() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title="Register imaging study" onClose={onClose}>
      <div className="col">
        {err && <ErrorBox error={err} />}
        <div><label className="f" htmlFor="sf">Image file (PNG, JPEG or DICOM)</label><input id="sf" type="file" accept=".png,.jpg,.jpeg,.dcm,application/dicom" onChange={(e) => setFile(e.target.files?.[0] || null)} /></div>
        <div><label className="f" htmlFor="md">Modality (ignored for DICOM — read from header)</label>
          <select id="md" value={mod} onChange={(e) => setMod(e.target.value)}>{['XR', 'CT', 'MR', 'US', 'OT'].map((m) => <option key={m}>{m}</option>)}</select></div>
        <div><label className="f" htmlFor="ds">Description</label><input id="ds" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div className="small muted">DICOM patient identifiers are never displayed; only safe technical tags are kept.</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Uploading…' : 'Register study'}</button></div>
      </div>
    </Modal>
  )
}
