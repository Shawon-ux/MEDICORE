import { Link } from 'react-router-dom'
import { ClipboardCheck, FileText, FolderHeart, Loader, ArrowRight, BookOpenCheck, BarChart3, ScrollText, Settings } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../auth'
import { Empty, ErrorBox, PageHead, Spinner, StatusBadge, useLoad } from '../ui'

export default function Dashboard() {
  const { user, can } = useAuth()
  const { data, loading, error } = useLoad(() => api.get('/dashboard'), [], 6000)
  if (loading && !data) return <Spinner />
  if (error && !data) return <ErrorBox error={error} />
  const d = data
  const clinical = can('doc:view')
  const st = d.document_status || {}
  const processing = (st.processing || 0) + (st.queued || 0)
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <PageHead title={`${hello}, ${user!.name.split(' ')[0] === 'Dr.' ? user!.name.split(' ').slice(0, 2).join(' ') : user!.name.split(' ')[0]}`} sub={`${user!.role_label} · here's what needs your attention.`} />
      {clinical ? (
        <>
          <div className="grid g4" style={{ marginBottom: 18 }}>
            <Stat icon={<FolderHeart />} n={d.workspace_count} label="Assigned workspaces" />
            <Stat icon={<ClipboardCheck />} n={d.pending_reviews} label="Pending reviews" to="/reviews" warn={d.pending_reviews > 0} />
            <Stat icon={<Loader />} n={processing} label="Documents processing" />
            <Stat icon={<FileText />} n={st.completed || 0} label="Documents processed" />
          </div>
          <div className="grid g2 split">
            <div className="card">
              <div className="card-h"><h2>Recent workspaces</h2><Link to="/workspaces" className="small">View all <ArrowRight size={12} /></Link></div>
              {d.workspaces.length === 0 ? <Empty title="No workspaces yet" hint="Create a patient workspace to begin." /> : d.workspaces.map((w: any) => (
                <Link key={w.id} to={`/workspaces/${w.id}`} className="row between" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)', color: 'inherit' }}>
                  <div><b>{w.display_name}</b><div className="muted small">{w.internal_ref} · {w.documents} docs · {w.imaging_studies} imaging</div></div>
                  {w.pending_reviews > 0 ? <span className="badge amber">{w.pending_reviews} to review</span> : <span className="badge green">Up to date</span>}
                </Link>
              ))}
            </div>
            <div className="card">
              <div className="card-h"><h2>Recent documents</h2></div>
              {d.recent_documents.length === 0 ? <Empty title="No documents yet" /> : d.recent_documents.map((x: any) => (
                <Link key={x.id} to={`/documents/${x.id}`} className="row between" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)', color: 'inherit' }}>
                  <div><b>{x.filename}</b><div className="muted small">{fmtDateTime(x.created_at)}</div></div><StatusBadge status={x.status} />
                </Link>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="grid g3">
          {can('analytics:view') && <Quick to="/analytics" icon={<BarChart3 />} title="Research Analytics" text="De-identified, aggregate processing and evaluation metrics." />}
          {can('audit:read') && <Quick to="/audit" icon={<ScrollText />} title="Audit Log" text="Review access and change events." />}
          {can('user:manage') && <Quick to="/admin" icon={<Settings />} title="Administration" text="Users, access, models, sources and system health." />}
          {can('knowledge:query') && <Quick to="/assistant" icon={<BookOpenCheck />} title="AI Assistant" text="Ask evidence questions answered from approved sources." />}
        </div>
      )}
      <div className="alert info" style={{ marginTop: 20 }}>
        <span><b>Safety boundary:</b> MediCore is an information and decision-support aid, not an autonomous medical decision-maker. AI outputs are labelled as generated and require professional review. This demo contains synthetic data only.</span>
      </div>
    </>
  )
}

const Stat = ({ icon, n, label, to, warn }: any) => {
  const inner = <div className="card stat"><div className="ic" style={warn ? { background: 'var(--amber-soft)', color: 'var(--amber)' } : undefined}>{icon}</div><div><b>{n}</b><span>{label}</span></div></div>
  return to ? <Link to={to} style={{ color: 'inherit' }}>{inner}</Link> : inner
}
const Quick = ({ to, icon, title, text }: any) => (
  <Link to={to} className="card" style={{ color: 'inherit' }}><div className="stat"><div className="ic">{icon}</div><div><h3>{title}</h3><span>{text}</span></div></div></Link>
)
