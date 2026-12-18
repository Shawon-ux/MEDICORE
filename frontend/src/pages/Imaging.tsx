import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Camera, ImagePlus, Check, Contrast, Cpu, FlipHorizontal, MapPin, RotateCw, ScanLine, X, ZoomIn } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../auth'
import { AiBanner, Badge, Empty, ErrorBox, Modal, PageHead, Spinner, StatusBadge, useLoad, useToast } from '../ui'

export default function ImagingList() {
  const { data, loading, error } = useLoad(() => api.get('/imaging/studies'), [])
  const nav = useNavigate()
  const { can } = useAuth()
  const [add, setAdd] = useState(false)
  return (
    <>
      <PageHead title="Imaging Workspace" sub="Studies across your authorized patient workspaces. Open a study to view it and run configured analysis models.">
        {can('imaging:upload') && <button className="btn primary" onClick={() => setAdd(true)}><ImagePlus size={16} /> New imaging study</button>}
      </PageHead>
      {add && <NewStudy onClose={() => setAdd(false)} onDone={(id: string) => { setAdd(false); nav(`/imaging/${id}`) }} />}
      {error && <ErrorBox error={error} />}
      <div className="card flush">
        {loading && !data ? <Spinner /> : !data?.length ? <Empty icon={<ScanLine size={34} />} title="No imaging studies" hint="Use “New imaging study” above to add your first image." /> : (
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

function NewStudy({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { can } = useAuth()
  const toast = useToast()
  const wss = useLoad(() => api.get('/workspaces'), [])
  const [wid, setWid] = useState('')           // '' = not chosen, 'new' = create one
  const [pt, setPt] = useState({ display_name: '', age: '', sex: '' })
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState('')
  const [mod, setMod] = useState('XR'); const [desc, setDesc] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [over, setOver] = useState(false)
  const pick = useRef<HTMLInputElement>(null); const cam = useRef<HTMLInputElement>(null)
  const canCreate = can('workspace:create')
  const isDicom = !!file && /\.dcm$/i.test(file.name)

  useEffect(() => { if (wss.data && !wid) setWid(wss.data.length ? wss.data[0].id : canCreate ? 'new' : '') }, [wss.data])
  useEffect(() => {
    if (!file || isDicom) { setPreview(''); return }
    const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u)
  }, [file])

  const take = (f?: File | null) => { if (f) { setFile(f); setErr('') } }
  async function submit() {
    setErr('')
    if (!file) return setErr('Choose or take a photo first.')
    if (wid === 'new' && pt.display_name.trim().length < 2) return setErr('Enter a name or pseudonym for the new patient workspace.')
    if (!wid) return setErr('Choose a patient workspace.')
    setBusy(true)
    try {
      let target = wid
      if (wid === 'new') {
        const w = await api.post('/workspaces', { display_name: pt.display_name, age: pt.age ? Number(pt.age) : null, sex: pt.sex || null, synthetic: true })
        target = w.id
      }
      const fd = new FormData(); fd.append('file', file); fd.append('workspace_id', target); fd.append('modality', mod); fd.append('description', desc)
      const st = await api.upload('/imaging/studies', fd)
      toast('Study added', 'ok'); onDone(st.id)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal title="New imaging study" onClose={onClose} wide>
      <div className="col">
        {err && <ErrorBox error={err} />}
        <div>
          <label className="f" htmlFor="nws">Patient workspace</label>
          <select id="nws" value={wid} onChange={(e) => setWid(e.target.value)}>
            {wss.data?.map((w: any) => <option key={w.id} value={w.id}>{w.display_name} — {w.internal_ref}</option>)}
            {canCreate && <option value="new">＋ Create a new patient workspace…</option>}
            {!wss.data?.length && !canCreate && <option value="">No workspaces available</option>}
          </select>
          {!canCreate && <div className="small muted" style={{ marginTop: 4 }}>Your role can add studies to existing workspaces. Ask a doctor or records officer to create a new one.</div>}
        </div>
        {wid === 'new' && (
          <div className="card" style={{ background: 'var(--surface-2)' }}>
            <div className="small muted" style={{ marginBottom: 8 }}>Use a pseudonym or internal label — avoid real names unless authorized. You will get access automatically.</div>
            <div className="grid g3">
              <div style={{ gridColumn: 'span 1' }}><label className="f" htmlFor="npn">Name / pseudonym</label><input id="npn" value={pt.display_name} onChange={(e) => setPt({ ...pt, display_name: e.target.value })} /></div>
              <div><label className="f" htmlFor="npa">Age</label><input id="npa" type="number" min={0} max={120} value={pt.age} onChange={(e) => setPt({ ...pt, age: e.target.value })} /></div>
              <div><label className="f" htmlFor="nps">Sex</label><select id="nps" value={pt.sex} onChange={(e) => setPt({ ...pt, sex: e.target.value })}><option value="">—</option><option>F</option><option>M</option><option>Other</option></select></div>
            </div>
          </div>)}

        <div>
          <label className="f">Image</label>
          <div className={`dropzone ${over ? 'over' : ''}`} role="button" tabIndex={0} onClick={() => pick.current?.click()} onKeyDown={(e) => e.key === 'Enter' && pick.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
            {preview ? <img src={preview} alt="Selected image preview" style={{ maxHeight: 200, maxWidth: '100%', borderRadius: 8 }} /> : <ImagePlus size={32} color="var(--teal)" />}
            <div><b>{file ? file.name : 'Drop an image here or click to browse'}</b></div>
            <div className="muted small">{file ? (isDicom ? 'DICOM file — modality is read from its header' : 'Click to choose a different file') : 'PNG, JPEG or DICOM (.dcm)'}</div>
          </div>
          <input ref={pick} type="file" hidden accept=".png,.jpg,.jpeg,.dcm,application/dicom,image/png,image/jpeg" onChange={(e) => take(e.target.files?.[0])} />
          <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => take(e.target.files?.[0])} />
          <div style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => cam.current?.click()}><Camera size={14} /> Take a photo (phone / tablet camera)</button></div>
        </div>

        <div className="grid g2">
          <div><label className="f" htmlFor="nmd">Modality</label>
            <select id="nmd" value={mod} onChange={(e) => setMod(e.target.value)} disabled={isDicom}>{[['XR', 'X-ray'], ['CT', 'CT'], ['MR', 'MRI'], ['US', 'Ultrasound'], ['OT', 'Other / photo']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="f" htmlFor="nds">Description</label><input id="nds" placeholder="e.g. Chest PA view" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        </div>
        <div className="alert info small">After upload you can adjust brightness/contrast, annotate, and run the configured analysis. DICOM patient identifiers are never displayed.</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={submit}>{busy ? 'Uploading…' : 'Add study'}</button></div>
      </div>
    </Modal>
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
