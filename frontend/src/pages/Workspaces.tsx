import { FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileText, FolderPlus, ScanLine, Search } from 'lucide-react'
import { api } from '../api'
import { useAuth } from '../auth'
import { Badge, Empty, ErrorBox, Modal, PageHead, Spinner, useLoad, useToast } from '../ui'

export default function Workspaces() {
  const [q, setQ] = useState('')
  const { data, loading, error, reload } = useLoad(() => api.get(`/workspaces?q=${encodeURIComponent(q)}`), [q])
  const [show, setShow] = useState(false)
  const { can } = useAuth()
  return (
    <>
      <PageHead title="Patient Workspaces" sub="Records and AI outputs for the patients you are authorized to access.">
        {can('workspace:create') && <button className="btn primary" onClick={() => setShow(true)}><FolderPlus size={16} /> New workspace</button>}
      </PageHead>
      <div className="search" style={{ maxWidth: 380, marginBottom: 16 }}>
        <Search size={16} /><input aria-label="Filter workspaces" placeholder="Filter by name or reference…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorBox error={error} />}
      {loading && !data ? <Spinner /> : data?.length === 0 ? <div className="card"><Empty title="No workspaces found" hint="Adjust your filter or create a new workspace." /></div> : (
        <div className="grid g3">
          {data?.map((w: any) => (
            <Link key={w.id} to={`/workspaces/${w.id}`} className="card" style={{ color: 'inherit' }}>
              <div className="row between"><h3>{w.display_name}</h3>{w.synthetic && <Badge color="violet">Synthetic</Badge>}</div>
              <div className="muted small" style={{ margin: '4px 0 12px' }}>{w.internal_ref}{w.age ? ` · ${w.age} y` : ''}{w.sex ? ` · ${w.sex}` : ''}</div>
              <div className="row wrap small">
                <span className="row" style={{ gap: 5 }}><FileText size={14} />{w.documents} documents</span>
                <span className="row" style={{ gap: 5 }}><ScanLine size={14} />{w.imaging_studies} imaging</span>
              </div>
              <div className="row wrap" style={{ marginTop: 12 }}>
                {w.pending_reviews > 0 ? <Badge color="amber">{w.pending_reviews} pending review</Badge> : <Badge color="green">No pending reviews</Badge>}
                {w.latest_summary_status && <Badge color="teal">Summary: {w.latest_summary_status}</Badge>}
              </div>
            </Link>
          ))}
        </div>
      )}
      {show && <NewWorkspace onClose={() => setShow(false)} onDone={() => { setShow(false); reload() }} />}
    </>
  )
}

function NewWorkspace({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ display_name: '', age: '', sex: '', notes: '', synthetic: true })
  const [err, setErr] = useState('')
  const toast = useToast()
  const nav = useNavigate()
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('')
    try {
      const w = await api.post('/workspaces', { ...f, age: f.age ? Number(f.age) : null, sex: f.sex || null })
      toast('Workspace created', 'ok'); onDone(); nav(`/workspaces/${w.id}`)
    } catch (x: any) { setErr(x.message) }
  }
  return (
    <Modal title="New patient workspace" onClose={onClose}>
      <form className="col" onSubmit={submit}>
        {err && <ErrorBox error={err} />}
        <div className="alert info small">Use a pseudonym or internal label — avoid real names unless authorized. A unique internal reference is generated automatically.</div>
        <div><label className="f" htmlFor="dn">Display name / pseudonym</label><input id="dn" required value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></div>
        <div className="grid g2">
          <div><label className="f" htmlFor="ag">Age</label><input id="ag" type="number" min={0} max={120} value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} /></div>
          <div><label className="f" htmlFor="sx">Sex</label><select id="sx" value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}><option value="">—</option><option>F</option><option>M</option><option>Other</option></select></div>
        </div>
        <div><label className="f" htmlFor="nt">Notes</label><textarea id="nt" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        <label className="row"><input type="checkbox" checked={f.synthetic} onChange={(e) => setF({ ...f, synthetic: e.target.checked })} /> This is a synthetic / de-identified profile</label>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary">Create workspace</button></div>
      </form>
    </Modal>
  )
}
