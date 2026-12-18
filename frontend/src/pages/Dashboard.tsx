import { Link } from 'react-router-dom'
import { ArrowRight, BarChart3, BookOpenCheck, ClipboardCheck, FileText, FolderHeart, Loader, ScanLine, ScrollText, Settings, Sparkles } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../auth'
import { EcgLine } from '../art'
import { CountUp, Empty, ErrorBox, Spinner, StatusBadge, useLoad } from '../ui'

export default function Dashboard() {
  const { user, can } = useAuth()
  const { data, loading, error } = useLoad(() => api.get('/dashboard'), [], 6000)
  if (loading && !data) return <Spinner />
  if (error && !data) return <ErrorBox error={error} />
  const d = data
  const clinical = can('doc:view')
  const st = d.document_status || {}
  const processing = (st.processing || 0) + (st.queued || 0)
  const hr = new Date().getHours()
  const hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'
  const first = user!.name.split(' ')[0] === 'Dr.' ? user!.name.split(' ').slice(0, 2).join(' ') : user!.name.split(' ')[0]

  return (
    <div className="page-anim">
      <div className="hero" style={{ marginBottom: 22 }}>
        <span className="orb" style={{ width: 220, height: 220, right: -40, top: -70 }} />
        <span className="orb" style={{ width: 120, height: 120, right: 260, bottom: -50, animationDelay: '-4s' }} />
        <EcgLine className="ecg-line" color="#99f6e4" width={2.5} />
        <div style={{ position: 'relative' }}>
          <div className="small" style={{ color: '#a7f3d0', fontWeight: 600, letterSpacing: .5, textTransform: 'uppercase' }}>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1>{hello}, {first} 👋</h1>
          <p>{user!.job_title || user!.role_label} · {clinical ? (d.pending_reviews ? `you have ${d.pending_reviews} item${d.pending_reviews > 1 ? 's' : ''} waiting for review.` : 'nothing is waiting for review — nice and clear.') : "here's your workspace overview."}</p>
          <div className="row wrap" style={{ marginTop: 20 }}>
            {can('knowledge:query') && <Link to="/assistant" className="btn primary"><Sparkles size={17} /> Ask the AI assistant</Link>}
            {clinical && <Link to="/workspaces" className="btn"><FolderHeart size={17} /> Patient workspaces</Link>}
            {can('imaging:view') && <Link to="/imaging" className="btn"><ScanLine size={17} /> Imaging</Link>}
          </div>
        </div>
      </div>

      {clinical ? (
        <>
          <div className="grid g4" style={{ marginBottom: 22 }}>
            <Stat icon={<FolderHeart />} n={d.workspace_count} label="Assigned workspaces" />
            <Stat icon={<ClipboardCheck />} n={d.pending_reviews} label="Pending reviews" to="/reviews" warn={d.pending_reviews > 0} />
            <Stat icon={<Loader />} n={processing} label="Documents processing" live={processing > 0} />
            <Stat icon={<FileText />} n={st.completed || 0} label="Documents processed" />
          </div>
          <div className="grid g2 split">
            <div className="card">
              <div className="card-h"><h2>Recent workspaces</h2><Link to="/workspaces" className="small">View all <ArrowRight size={13} /></Link></div>
              {d.workspaces.length === 0 ? <Empty title="No workspaces yet" hint="Create a patient workspace to begin." /> : d.workspaces.map((w: any) => (
                <Link key={w.id} to={`/workspaces/${w.id}`} className="row between row-link" style={{ padding: '14px 10px', borderBottom: '1px solid var(--line)', color: 'inherit', borderRadius: 10 }}>
                  <div><b>{w.display_name}</b><div className="muted small">{w.internal_ref} · {w.documents} docs · {w.imaging_studies} imaging</div></div>
                  {w.pending_reviews > 0 ? <span className="badge amber">{w.pending_reviews} to review</span> : <span className="badge green">Up to date</span>}
                </Link>
              ))}
            </div>
            <div className="card">
              <div className="card-h"><h2>Recent documents</h2></div>
              {d.recent_documents.length === 0 ? <Empty title="No documents yet" /> : d.recent_documents.map((x: any) => (
                <Link key={x.id} to={`/documents/${x.id}`} className="row between row-link" style={{ padding: '14px 10px', borderBottom: '1px solid var(--line)', color: 'inherit', borderRadius: 10 }}>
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
          {can('user:manage') && <Quick to="/admin" icon={<Settings />} title="Administration" text="Users, access, AI settings, models and system health." />}
          {can('knowledge:query') && <Quick to="/assistant" icon={<BookOpenCheck />} title="AI Assistant" text="Ask evidence questions answered from approved sources." />}
        </div>
      )}
      <div className="alert info" style={{ marginTop: 22 }}>
        <span><b>Safety boundary:</b> MediCore is an information and decision-support aid, not an autonomous medical decision-maker. AI outputs are labelled as generated and require professional review. This demo contains synthetic data only.</span>
      </div>
    </div>
  )
}

const Stat = ({ icon, n, label, to, warn, live }: any) => {
  const inner = (
    <div className="card stat statcard">
      <div className="ic" style={warn ? { background: 'var(--amber-soft)', color: 'var(--amber)' } : undefined}>{icon}</div>
      <div><b><CountUp value={n} /></b><span>{label} {live && <span className="live-dot" style={{ marginLeft: 4 }} />}</span></div>
    </div>)
  return to ? <Link to={to} style={{ color: 'inherit', textDecoration: 'none' }}>{inner}</Link> : inner
}
const Quick = ({ to, icon, title, text }: any) => (
  <Link to={to} className="card" style={{ color: 'inherit' }}><div className="stat"><div className="ic">{icon}</div><div><h3>{title}</h3><span>{text}</span></div></div></Link>
)
