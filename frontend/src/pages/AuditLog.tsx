import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { Badge, Empty, ErrorBox, PageHead, Spinner, useLoad } from '../ui'

const PAGE = 25
const sensitive = (a: string) => /denied|failed|reject|deactivat|revoked|download|password|role_changed/.test(a)

export default function AuditLog() {
  const [action, setAction] = useState(''); const [actor, setActor] = useState(''); const [q, setQ] = useState(''); const [off, setOff] = useState(0)
  const { data, loading, error } = useLoad(() => api.get(`/audit-logs?limit=${PAGE}&offset=${off}&action=${action}&actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(q)}`), [action, actor, q, off], 10000)
  return (
    <>
      <PageHead title="Audit Log" sub="Protected record of access to patient workspaces, sensitive files and material changes." />
      <div className="card flush">
        <div className="row wrap" style={{ padding: 14 }}>
          <select style={{ width: 210 }} aria-label="Action" value={action} onChange={(e) => { setAction(e.target.value); setOff(0) }}><option value="">All actions</option>{data?.actions.map((a: string) => <option key={a}>{a}</option>)}</select>
          <input style={{ maxWidth: 220 }} placeholder="Actor email…" aria-label="Actor" value={actor} onChange={(e) => { setActor(e.target.value); setOff(0) }} />
          <input style={{ maxWidth: 220 }} placeholder="Detail / resource id…" aria-label="Detail" value={q} onChange={(e) => { setQ(e.target.value); setOff(0) }} />
          <div className="grow" /><span className="muted small">{data?.total ?? 0} events</span>
        </div>
        {error && <ErrorBox error={error} />}
        {loading && !data ? <Spinner /> : !data?.items.length ? <Empty title="No matching events" /> : (
          <div style={{ overflowX: 'auto' }}><table>
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Resource</th><th>Detail</th><th>IP</th></tr></thead>
            <tbody>{data.items.map((r: any) => (
              <tr key={r.id}><td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(r.timestamp)}</td><td className="small">{r.actor}</td>
                <td><Badge color={sensitive(r.action) ? 'amber' : ''}>{r.action}</Badge></td>
                <td className="small">{r.resource_type}<div className="mono muted" style={{ fontSize: 11 }}>{r.resource_id.slice(0, 12)}</div></td>
                <td className="small" style={{ maxWidth: 320 }}>{r.detail}</td><td className="small muted">{r.ip}</td></tr>))}</tbody>
          </table></div>)}
        <div className="row between" style={{ padding: 12 }}>
          <button className="btn sm" disabled={off === 0} onClick={() => setOff(Math.max(0, off - PAGE))}><ChevronLeft size={14} /> Newer</button>
          <span className="small muted">Showing {data?.total ? off + 1 : 0}–{Math.min(off + PAGE, data?.total ?? 0)}</span>
          <button className="btn sm" disabled={!data || off + PAGE >= data.total} onClick={() => setOff(off + PAGE)}>Older <ChevronRight size={14} /></button>
        </div>
      </div>
    </>
  )
}
