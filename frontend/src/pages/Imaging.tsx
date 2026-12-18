import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Check, Contrast, Cpu, FlipHorizontal, MapPin, RotateCw, ScanLine, X, ZoomIn } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../auth'
import { AiBanner, Badge, Empty, ErrorBox, PageHead, Spinner, StatusBadge, useLoad, useToast } from '../ui'

export default function ImagingList() {
  const { data, loading, error } = useLoad(() => api.get('/imaging/studies'), [])
  const nav = useNavigate()
  return (
    <>
      <PageHead title="Imaging Workspace" sub="Studies across your authorized patient workspaces. Open a study to view it and run configured analysis models." />
      {error && <ErrorBox error={error} />}
      <div className="card flush">
        {loading && !data ? <Spinner /> : !data?.length ? <Empty icon={<ScanLine size={34} />} title="No imaging studies" hint="Register a study from a patient workspace's Imaging tab." /> : (
          <table><thead><tr><th>Study</th><th>Patient workspace</th><th>Modality</th><th>AI analysis</th><th>Added</th></tr></thead>
            <tbody>{data.map((s: any) => (
              <tr key={s.id} className="click" onClick={() => nav(`/imaging/${s.id}`)}>
                <td><b>{s.filename}</b><div className="muted small">{s.description}</div></td><td>{s.workspace}</td><td><Badge color="violet">{s.modality}</Badge></td>
                <td>{s.runs.length ? s.runs.map((r: any) => <StatusBadge key={r.id} status={r.review_status} />) : <span className="muted">none</span>}</td><td className="muted small">{fmtDateTime(s.created_at)}</td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}

export function ImagingView() {
  const { id } = useParams()
  const { data: s, loading, error, reload } = useLoad(() => api.get(`/imaging/studies/${id}`), [id])
  const models = useLoad(() => api.get('/models'), [])
  const { can } = useAuth()
  const toast = useToast()
  const [url, setUrl] = useState('')
  const [zoom, setZoom] = useState(1); const [bright, setBright] = useState(100); const [contrast, setContrast] = useState(100)
  const [invert, setInvert] = useState(false); const [rot, setRot] = useState(0); const [flip, setFlip] = useState(false)
  const [pins, setPins] = useState<{ x: number; y: number; note: string }[]>([]); const [pinMode, setPinMode] = useState(false)
  const [modelId, setModelId] = useState(''); const [busy, setBusy] = useState(false); const [comment, setComment] = useState('')

  useEffect(() => {
    let u = ''
    api.blobUrl(`/imaging/studies/${id}/image`).then((x) => { u = x; setUrl(x) }).catch(() => {})
    return () => { if (u) URL.revokeObjectURL(u) }
  }, [id])
  useEffect(() => { const m = models.data?.find((x: any) => x.available); if (m && !modelId) setModelId(m.id) }, [models.data, modelId])

  if (loading && !s) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const latest = s.runs[0]
  const model = models.data?.find((m: any) => m.id === modelId)

  async function run() {
    setBusy(true)
    try { await api.post(`/imaging/studies/${id}/inference`, { model_id: modelId }); toast('Analysis complete — pending review', 'ok'); reload(true) }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  async function review(runId: string, action: string) {
    try { await api.post(`/imaging/runs/${runId}/review`, { action, comment, annotations: pins }); toast(`Analysis ${action}ed`, 'ok'); setComment(''); reload(true) }
    catch (e: any) { toast(e.message, 'err') }
  }
  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinMode) return
    const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
    const note = window.prompt('Annotation note (optional):') ?? ''
    setPins([...pins, { x: +(((e.clientX - r.left) / r.width) * 100).toFixed(1), y: +(((e.clientY - r.top) / r.height) * 100).toFixed(1), note }])
  }

  return (
    <>
      <Link to={`/workspaces/${s.workspace_id}?tab=imaging`} className="row small" style={{ marginBottom: 10 }}><ArrowLeft size={14} /> Back to workspace</Link>
      <PageHead title={s.filename} sub={s.description || 'Imaging study'}><Badge color="violet">{s.modality}</Badge></PageHead>
      <div className="grid split" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
        <div className="col">
          <div className="viewer" onClick={place} style={{ cursor: pinMode ? 'crosshair' : 'default' }}>
            {url ? (
              <div className="wrap" style={{ transform: `rotate(${rot}deg) scaleX(${flip ? -1 : 1})`, transition: 'transform .2s' }}>
                <img src={url} alt={`${s.modality} study ${s.filename}`} draggable={false}
                  style={{ width: `${Math.round(520 * zoom)}px`, filter: `brightness(${bright}%) contrast(${contrast}%) invert(${invert ? 1 : 0})` }} />
                {pins.map((p, i) => <span key={i} className="pin" style={{ left: `${p.x}%`, top: `${p.y}%` }} title={p.note || 'Annotation'}
                  onClick={(e) => { e.stopPropagation(); setPins(pins.filter((_, j) => j !== i)) }}>{i + 1}</span>)}
              </div>) : <span className="spin" />}
          </div>
          <div className="card">
            <div className="row wrap" style={{ gap: 18 }}>
              <label className="row small"><ZoomIn size={15} /> Zoom <input type="range" min={0.5} max={3} step={0.1} value={zoom} onChange={(e) => setZoom(+e.target.value)} style={{ width: 110 }} /></label>
              <label className="row small"><Contrast size={15} /> Brightness <input type="range" min={40} max={200} value={bright} onChange={(e) => setBright(+e.target.value)} style={{ width: 110 }} /></label>
              <label className="row small">Contrast <input type="range" min={40} max={250} value={contrast} onChange={(e) => setContrast(+e.target.value)} style={{ width: 110 }} /></label>
            </div>
            <div className="row wrap" style={{ marginTop: 10 }}>
              <button className={`btn sm ${invert ? 'primary' : ''}`} onClick={() => setInvert(!invert)}>Invert</button>
              <button className="btn sm" onClick={() => setRot((rot + 90) % 360)}><RotateCw size={14} /> Rotate</button>
              <button className="btn sm" onClick={() => setFlip(!flip)}><FlipHorizontal size={14} /> Flip</button>
              <button className={`btn sm ${pinMode ? 'primary' : ''}`} onClick={() => setPinMode(!pinMode)}><MapPin size={14} /> {pinMode ? 'Click image to place' : 'Annotate'}</button>
              <button className="btn sm ghost" onClick={() => { setZoom(1); setBright(100); setContrast(100); setInvert(false); setRot(0); setFlip(false); setPins([]) }}>Reset</button>
            </div>
            {pins.length > 0 && <div className="small muted" style={{ marginTop: 8 }}>{pins.length} annotation(s) — click a marker to remove. Saved with your review.</div>}
          </div>
        </div>

        <div className="col">
          <div className="card">
            <h3 style={{ marginBottom: 8 }}>Study details</h3>
            <dl className="kv">{Object.entries(s.meta).map(([k, v]) => <><dt key={k}>{k}</dt><dd key={k + 'v'}>{String(v)}</dd></>)}<dt>Added</dt><dd>{fmtDateTime(s.created_at)}</dd></dl>
          </div>

          {can('imaging:run') && (
            <div className="card">
              <h3 className="row" style={{ marginBottom: 8 }}><Cpu size={17} /> Run analysis</h3>
              <label className="f" htmlFor="mdl">Configured model</label>
              <select id="mdl" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                {models.data?.map((m: any) => <option key={m.id} value={m.id}>{m.model_name} v{m.version}{m.available ? '' : ' — unavailable'}</option>)}
              </select>
              {model && <div className="small muted" style={{ margin: '8px 0' }}><b>{model.task}</b><br />Validation: {model.validation_status}</div>}
              {model && !model.available && <div className="alert warn small" style={{ marginBottom: 8 }}><AlertTriangle size={15} />This model is disabled or has no validated weights configured, so it cannot run.</div>}
              <button className="btn primary" disabled={busy || !model?.available} onClick={run}>{busy ? 'Running…' : 'Run analysis'}</button>
            </div>)}

          {s.runs.length === 0 ? <div className="card"><Empty title="No analysis yet" hint="Outputs appear here with model version and review state." /></div> : s.runs.map((r: any, i: number) => (
            <div key={r.id} className="card">
              <div className="row between"><h3>{r.model.name} <span className="muted small">v{r.model.version}</span></h3><StatusBadge status={r.review_status} /></div>
              <div className="small muted">{fmtDateTime(r.created_at)} · input <span className="mono">{r.input_checksum.slice(0, 10)}…</span></div>
              {r.label && <div style={{ margin: '10px 0' }}><AiBanner text={r.label} /></div>}
              <Output o={r.output} />
              {r.review_status === 'pending' && i === 0 && can('imaging:review') ? (
                <div style={{ marginTop: 12 }}>
                  <label className="f" htmlFor="ic">Reviewer comment</label><textarea id="ic" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="row" style={{ marginTop: 10 }}>
                    <button className="btn primary" onClick={() => review(r.id, 'accept')}><Check size={15} /> Accept</button>
                    <button className="btn danger" onClick={() => review(r.id, 'reject')}><X size={15} /> Reject</button></div>
                </div>) : r.review_status !== 'pending' && <div className="small muted" style={{ marginTop: 10 }}>{r.review_status} by {r.reviewed_by}{r.review_comment ? ` — “${r.review_comment}”` : ''}{r.annotations?.length ? ` · ${r.annotations.length} annotation(s)` : ''}</div>}
            </div>))}
          {latest && <div className="small muted">Model limitations are shown with every output. Findings never constitute a diagnosis.</div>}
        </div>
      </div>
    </>
  )
}

function Output({ o }: { o: any }) {
  const sc = o.quality_score
  const col = sc >= 80 ? '#1f8a4c' : sc >= 60 ? '#b7791f' : '#c0392b'
  return (
    <div className="col" style={{ marginTop: 8 }}>
      <div className="row" style={{ gap: 16 }}>
        <div className="ring" style={{ background: `conic-gradient(${col} ${sc * 3.6}deg, #e8eef4 0)` }}><b>{sc}</b></div>
        <div><b>Technical quality score</b><div className="muted small">{o.summary}</div></div>
      </div>
      {o.findings.map((f: any, i: number) => (
        <div key={i} className={`alert ${f.severity === 'ok' ? 'ok' : f.severity === 'warning' ? 'warn' : 'info'} small`}><span><b>{f.label}</b> — {f.detail}</span></div>))}
      <div className="hist" aria-label="Intensity histogram">{o.histogram.map((h: number, i: number) => <i key={i} style={{ height: `${Math.max(2, h * 400)}%` }} />)}</div>
      <div className="small muted">Intensity histogram · {Object.entries(o.metrics).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}</div>
      <details className="small"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Model limitations</summary><ul>{o.limitations.map((l: string, i: number) => <li key={i}>{l}</li>)}</ul></details>
    </div>
  )
}
