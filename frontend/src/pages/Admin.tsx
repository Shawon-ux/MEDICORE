import { useState } from 'react'
import { BookMarked, Boxes, Sparkles, Copy, HeartPulse, KeyRound, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { api } from '../api'
import { Badge, Confirm, Empty, ErrorBox, Modal, PageHead, Spinner, StatusBadge, Tabs, useLoad, useToast } from '../ui'

export default function Admin() {
  const [tab, setTab] = useState<'users' | 'access' | 'ai' | 'models' | 'sources' | 'health'>('users')
  return (
    <>
      <PageHead title="Administration" sub="Manage accounts, access scopes, model registry, knowledge sources and system health. Administrators have no automatic clinical authority." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'users', label: 'Users & roles', icon: <Users size={16} /> }, { id: 'access', label: 'Workspace access', icon: <ShieldCheck size={16} /> },
        { id: 'ai', label: 'AI settings', icon: <Sparkles size={16} /> },
        { id: 'models', label: 'Model registry', icon: <Boxes size={16} /> }, { id: 'sources', label: 'Knowledge sources', icon: <BookMarked size={16} /> },
        { id: 'health', label: 'System health', icon: <HeartPulse size={16} /> }]} />
      {tab === 'users' && <UsersTab />}{tab === 'access' && <AccessTab />}{tab === 'ai' && <AiTab />}{tab === 'models' && <ModelsTab />}{tab === 'sources' && <SourcesTab />}{tab === 'health' && <HealthTab />}
    </>
  )
}

function UsersTab() {
  const { data, loading, reload } = useLoad(() => api.get('/users'), [])
  const roles = useLoad(() => api.get('/roles'), [])
  const [add, setAdd] = useState(false); const [temp, setTemp] = useState<any>(null); const [conf, setConf] = useState<any>(null)
  const toast = useToast()
  async function patch(u: any, body: any) {
    try { const r = await api.patch(`/users/${u.id}`, body); if (r.temporary_password) setTemp({ email: u.email, pw: r.temporary_password }); toast('Updated', 'ok'); reload(true) } catch (e: any) { toast(e.message, 'err') }
  }
  return (
    <div className="col">
      <div><button className="btn primary" onClick={() => setAdd(true)}><UserPlus size={16} /> Invite user</button></div>
      <div className="card flush">{loading && !data ? <Spinner /> : (
        <div style={{ overflowX: 'auto' }}><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>MFA</th><th /></tr></thead>
          <tbody>{data.map((u: any) => (
            <tr key={u.id}><td><b>{u.name}</b><div className="muted small">{u.email}</div></td>
              <td><select style={{ width: 210 }} aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => patch(u, { role: e.target.value })}>{roles.data?.map((r: any) => <option key={r.role} value={r.role}>{r.label}</option>)}</select></td>
              <td><StatusBadge status={u.status} />{u.locked && <Badge color="red">locked</Badge>}</td><td>{u.mfa_enabled ? <Badge color="green">on</Badge> : <span className="muted">off</span>}</td>
              <td><div className="row wrap">
                {u.locked && <button className="btn sm" onClick={() => patch(u, { unlock: true })}>Unlock</button>}
                <button className="btn sm" onClick={() => setConf({ u, kind: 'reset' })}><KeyRound size={13} /> Reset password</button>
                {u.status === 'active' ? <button className="btn sm danger" onClick={() => setConf({ u, kind: 'deactivate' })}>Deactivate</button> : <button className="btn sm" onClick={() => patch(u, { status: 'active' })}>Activate</button>}
              </div></td></tr>))}</tbody></table></div>)}</div>
      <div className="card"><h3 style={{ marginBottom: 10 }}>Role permissions</h3>
        <div className="grid g2">{roles.data?.map((r: any) => <div key={r.role}><b>{r.label}</b><div className="small muted">{r.permissions.length ? r.permissions.join(' · ') : 'No permissions yet'}</div></div>)}</div></div>
      {add && <InviteUser roles={roles.data || []} onClose={() => setAdd(false)} onDone={(r: any) => { setAdd(false); setTemp({ email: r.user.email, pw: r.temporary_password }); reload(true) }} />}
      {temp && <Modal title="Temporary password" onClose={() => setTemp(null)}>
        <p>Share this for <b>{temp.email}</b> through an approved secure channel. It is shown only once.</p>
        <div className="row"><code className="mono" style={{ fontSize: 16, background: 'var(--surface-2)', padding: '8px 12px', borderRadius: 8 }}>{temp.pw}</code>
          <button className="btn sm" onClick={() => navigator.clipboard?.writeText(temp.pw)}><Copy size={13} /> Copy</button></div></Modal>}
      {conf && <Confirm title={conf.kind === 'reset' ? 'Reset password?' : 'Deactivate account?'} danger={conf.kind !== 'reset'}
        text={conf.kind === 'reset' ? `A new temporary password will be generated for ${conf.u.email} and all their sessions will be revoked.` : `${conf.u.email} will be signed out immediately and unable to sign in.`}
        onNo={() => setConf(null)} onYes={() => { patch(conf.u, conf.kind === 'reset' ? { reset_password: true } : { status: 'deactivated' }); setConf(null) }} />}
    </div>
  )
}

function InviteUser({ roles, onClose, onDone }: any) {
  const [f, setF] = useState({ name: '', email: '', role: 'healthcare_professional' }); const [err, setErr] = useState('')
  async function go() { try { onDone(await api.post('/users', f)) } catch (e: any) { setErr(e.message) } }
  return (
    <Modal title="Invite user" onClose={onClose}><div className="col">
      {err && <ErrorBox error={err} />}
      <div><label className="f" htmlFor="un">Full name</label><input id="un" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div><label className="f" htmlFor="ue">Email</label><input id="ue" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      <div><label className="f" htmlFor="ur">Role</label><select id="ur" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r: any) => <option key={r.role} value={r.role}>{r.label}</option>)}</select></div>
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name || !f.email} onClick={go}>Create account</button></div>
    </div></Modal>
  )
}

function AccessTab() {
  const ws = useLoad(() => api.get('/admin/workspaces'), [])
  const users = useLoad(() => api.get('/users'), [])
  const [sel, setSel] = useState('')
  const grants = useLoad(() => (sel ? api.get(`/workspaces/${sel}/grants`) : Promise.resolve([])), [sel])
  const [uid, setUid] = useState('')
  const toast = useToast()
  const clinical = (users.data || []).filter((u: any) => ['healthcare_professional', 'imaging_reviewer', 'records_officer'].includes(u.role) && !(grants.data || []).some((g: any) => g.user_id === u.id))
  return (
    <div className="grid split" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
      <div className="card flush"><div style={{ padding: 14 }}><h3>Workspaces</h3><div className="small muted">Shown by internal reference only — administrators cannot see clinical content.</div></div>
        {ws.loading ? <Spinner /> : <table><tbody>{ws.data?.map((w: any) => (
          <tr key={w.id} className="click" onClick={() => setSel(w.id)} style={sel === w.id ? { background: 'var(--teal-soft)' } : undefined}><td><b className="mono">{w.internal_ref}</b></td><td>{w.synthetic && <Badge color="violet">synthetic</Badge>}</td><td className="muted small">{w.grants} users</td></tr>))}</tbody></table>}</div>
      <div className="card">{!sel ? <Empty title="Select a workspace" hint="Manage which clinical users may access it." /> : (<>
        <h3 style={{ marginBottom: 10 }}>Users with access</h3>
        {grants.data?.map((g: any) => (
          <div key={g.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <div><b>{g.name}</b><div className="small muted">{g.email} · {g.role.replace(/_/g, ' ')}</div></div>
            <button className="btn sm danger" onClick={async () => { await api.del(`/workspaces/${sel}/grants/${g.id}`); toast('Access revoked'); grants.reload(true); ws.reload(true) }}>Revoke</button></div>))}
        <div className="row" style={{ marginTop: 14 }}>
          <select aria-label="User to grant" value={uid} onChange={(e) => setUid(e.target.value)}><option value="">Grant access to…</option>{clinical.map((u: any) => <option key={u.id} value={u.id}>{u.name} — {u.role.replace(/_/g, ' ')}</option>)}</select>
          <button className="btn primary" disabled={!uid} onClick={async () => { try { await api.post(`/workspaces/${sel}/grants`, { user_id: uid }); setUid(''); toast('Access granted', 'ok'); grants.reload(true); ws.reload(true) } catch (e: any) { toast(e.message, 'err') } }}>Grant</button></div></>)}</div>
    </div>
  )
}

function ModelsTab() {
  const { data, loading, reload } = useLoad(() => api.get('/models'), [])
  const toast = useToast()
  return (
    <div className="col">{loading && !data ? <Spinner /> : data.map((m: any) => (
      <div className="card" key={m.id}>
        <div className="row between wrap"><div><h3>{m.model_name} <span className="muted small">v{m.version}</span></h3><div className="muted small">{m.task}</div></div>
          <div className="row"><Badge color={m.enabled ? 'green' : ''}>{m.enabled ? 'enabled' : 'disabled'}</Badge>
            <button className="btn sm" onClick={async () => { try { await api.patch(`/models/${m.id}`, { enabled: !m.enabled }); reload(true) } catch (e: any) { toast(e.message, 'err') } }}>{m.enabled ? 'Disable' : 'Enable'}</button></div></div>
        <div className="small" style={{ margin: '8px 0' }}><b>Validation:</b> {m.validation_status}</div>
        <details><summary style={{ cursor: 'pointer', fontWeight: 600 }} className="small">Model card</summary>
          <dl className="kv" style={{ marginTop: 8 }}>{Object.entries(m.card).map(([k, v]) => <><dt key={k}>{k.replace('_', ' ')}</dt><dd key={k + 'v'}>{String(v)}</dd></>)}</dl></details>
      </div>))}</div>
  )
}

function SourcesTab() {
  const { data, loading, reload } = useLoad(() => api.get('/admin/knowledge-sources'), [])
  const [add, setAdd] = useState(false)
  const toast = useToast()
  const set = async (id: string, s: string) => { await api.patch(`/admin/knowledge-sources/${id}`, { approval_status: s }); toast(`Source ${s}`, 'ok'); reload(true) }
  return (
    <div className="col"><div><button className="btn primary" onClick={() => setAdd(true)}>Add source</button></div>
      <div className="card flush">{loading && !data ? <Spinner /> : <table><thead><tr><th>Source</th><th>License</th><th>Status</th><th /></tr></thead><tbody>{data.map((s: any) => (
        <tr key={s.id}><td><b>{s.title}</b><div className="small muted">v{s.version} · {s.chars} chars</div></td><td className="small">{s.license || '—'}</td><td><StatusBadge status={s.approval_status} /></td>
          <td><div className="row">{s.approval_status !== 'approved' && <button className="btn sm" onClick={() => set(s.id, 'approved')}>Approve</button>}{s.approval_status === 'approved' && <button className="btn sm danger" onClick={() => set(s.id, 'withdrawn')}>Withdraw</button>}</div></td></tr>))}</tbody></table>}</div>
      {add && <AddSource onClose={() => setAdd(false)} onDone={() => { setAdd(false); reload(true) }} />}</div>
  )
}

function AddSource({ onClose, onDone }: any) {
  const [f, setF] = useState({ title: '', source_url: '', version: '1', license: '', content: '' }); const [err, setErr] = useState('')
  return (
    <Modal title="Add knowledge source" onClose={onClose} wide><div className="col">
      {err && <ErrorBox error={err} />}
      <div className="alert info small">Sources need documented provenance and permitted use. New sources are <b>pending</b> until approved, and only approved sources are searchable.</div>
      <div><label className="f" htmlFor="st">Title</label><input id="st" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div className="grid g3"><div><label className="f" htmlFor="su">URL</label><input id="su" value={f.source_url} onChange={(e) => setF({ ...f, source_url: e.target.value })} /></div>
        <div><label className="f" htmlFor="sv">Version</label><input id="sv" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></div>
        <div><label className="f" htmlFor="sl">License</label><input id="sl" value={f.license} onChange={(e) => setF({ ...f, license: e.target.value })} /></div></div>
      <div><label className="f" htmlFor="sc">Content (paragraphs separated by blank lines)</label><textarea id="sc" style={{ minHeight: 160 }} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} /></div>
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { try { await api.post('/admin/knowledge-sources', f); onDone() } catch (e: any) { setErr(e.message) } }}>Add (pending)</button></div>
    </div></Modal>
  )
}

function HealthTab() {
  const { data, loading, error } = useLoad(() => api.get('/admin/health'), [], 5000)
  if (loading && !data) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const Row = ({ k, v, ok }: any) => <div className="row between" style={{ padding: '9px 0', borderBottom: '1px solid var(--line)' }}><span>{k}</span><Badge color={ok === undefined ? '' : ok ? 'green' : 'amber'}>{String(v)}</Badge></div>
  return (
    <div className="grid g2">
      <div className="card"><h3 style={{ marginBottom: 6 }}>Services</h3><Row k="Database" v={data.database} ok={data.database === 'ok'} /><Row k="Encrypted object store" v={`${data.storage_files} files`} ok /><Row k="OCR engine (Tesseract)" v={data.ocr_engine ? 'available' : 'not installed'} ok={data.ocr_engine} /><Row k="Claude-written answers" v={data.llm?.enabled ? `on (${data.llm.model})` : 'off — set ANTHROPIC_API_KEY'} /><Row k="Models enabled" v={data.models_enabled} /><Row k="Users" v={data.users} /></div>
      <div className="card"><h3 style={{ marginBottom: 6 }}>Processing queue</h3><Row k="Queued" v={data.queue.queued} /><Row k="Processing" v={data.queue.processing} /><Row k="Failed documents" v={data.queue.failed} ok={data.queue.failed === 0} />
        <div className="small muted" style={{ marginTop: 10 }}>Server time {data.time}. Auto-refreshes every 5 s.</div></div>
    </div>
  )
}


function AiTab() {
  const { data, loading, reload } = useLoad(() => api.get('/admin/ai-settings'), [])
  const [key, setKey] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const toast = useToast()
  if (loading && !data) return <Spinner />
  async function save() {
    setBusy(true); setMsg(null)
    try {
      await api.put('/admin/ai-settings', { api_key: key.trim() }); setKey('')
      try { await api.post('/admin/ai-settings/test'); setMsg({ ok: true, t: 'Key saved and verified — the assistant can now answer any question.' }) }
      catch (e: any) { setMsg({ ok: false, t: `Key saved, but the test failed: ${e.message}` }) }
      reload(true)
    } catch (e: any) { setMsg({ ok: false, t: e.message }) } finally { setBusy(false) }
  }
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card col">
        <h3 className="row"><Sparkles size={18} /> AI connection {data.enabled ? <Badge color="green">connected</Badge> : <Badge color="amber">not connected</Badge>}</h3>
        <p className="muted small" style={{ margin: 0 }}>Adds a real AI model to the assistant, so it can answer questions that are not covered by the approved sources.</p>
        {msg && <div className={`alert ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.t}</div>}
        {data.enabled && <div className="small">{data.provider === 'groq' ? 'Groq' : 'Anthropic'} · model <b>{data.model}</b> · key <span className="mono">{data.key_hint}</span> · set via {data.source === 'environment' ? 'server environment variable' : 'this page'}</div>}
        {data.source !== 'environment' && (<>
          <div><label className="f" htmlFor="ak">{data.enabled ? 'Replace API key' : 'API key (Anthropic or Groq)'}</label>
            <input id="ak" type="password" autoComplete="off" placeholder="sk-ant-…  or  gsk_…" value={key} onChange={(e) => setKey(e.target.value)} />
            <div className="small muted">Keys starting with gsk_ use Groq; others use Anthropic Claude. It is stored encrypted on this server and never shown again.</div></div>
          <div className="row wrap">
            <button className="btn primary" disabled={busy || key.trim().length < 20} onClick={save}>{busy ? 'Verifying…' : 'Save & test'}</button>
            {data.enabled && <button className="btn" onClick={async () => { try { await api.post('/admin/ai-settings/test'); toast('Connection works', 'ok') } catch (e: any) { toast(e.message, 'err') } }}>Test connection</button>}
            {data.enabled && <button className="btn danger" onClick={async () => { await api.put('/admin/ai-settings', { api_key: '' }); toast('Key removed'); reload(true) }}>Remove key</button>}
          </div></>)}
      </div>
      <div className="col">
        <div className="card col">
          <h3>Answer behaviour</h3>
          <label className="row" style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" disabled={!data.enabled} checked={data.general_mode} onChange={async (e) => { await api.put('/admin/ai-settings', { general_mode: e.target.checked }); reload(true) }} />
            <span><b>Answer from general knowledge</b><div className="small muted">When the approved sources have no relevant evidence, the AI answers from its own knowledge. These answers are labelled “General AI knowledge — not from approved sources” and carry no citations. Turn off to allow only source-backed answers.</div></span>
          </label>
        </div>
        <div className="alert warn small"><span><b>Privacy:</b> with a key connected, each question (and any retrieved passages) is sent to the AI provider (Anthropic or Groq). Staff should not type patient identifiers into the assistant. Personalised diagnosis or dosing requests are still declined before any model is called.</span></div>
      </div>
    </div>
  )
}
