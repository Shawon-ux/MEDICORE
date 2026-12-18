import { ReactNode, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Moon, Sun, BookOpenCheck, ClipboardCheck, FolderHeart, LayoutDashboard, LogOut, Menu, ScanLine, ScrollText, Search, Settings, ShieldCheck, BarChart3, ArrowRight } from 'lucide-react'
import { useAuth } from './auth'
import { api, fmtDateTime } from './api'
import Notifs from './pages/Notifications'
import { Avatar, Spinner, useTheme } from './ui'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Workspaces from './pages/Workspaces'
import WorkspaceDetail from './pages/WorkspaceDetail'
import DocumentView from './pages/DocumentView'
import SummaryView from './pages/SummaryView'
import ImagingList, { ImagingView } from './pages/Imaging'
import Assistant from './pages/Assistant'
import Reviews from './pages/Reviews'
import Analytics from './pages/Analytics'
import Admin from './pages/Admin'
import AuditLog from './pages/AuditLog'
import Profile from './pages/Profile'

function Guard({ perm, children }: { perm?: string; children: ReactNode }) {
  const { can } = useAuth()
  if (perm && !can(perm)) return <div className="page"><div className="alert warn">Your role does not have access to this page.</div></div>
  return <>{children}</>
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const [d, setD] = useState<any>({ unread: 0, items: [] })
  const nav = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  const load = () => api.get('/notifications').then(setD).catch(() => {})
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [])
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn ghost icon" aria-label={`Notifications, ${d.unread} unread`} onClick={() => { setOpen(!open); load() }}>
        <Bell size={20} />
        {d.unread > 0 && <span style={{ position: 'absolute', top: 2, right: 2, background: 'var(--red)', color: '#fff', borderRadius: 99, fontSize: 10, minWidth: 16, height: 16, display: 'grid', placeItems: 'center', fontWeight: 700 }}>{d.unread}</span>}
      </button>
      {open && (
        <div className="drop" style={{ left: 'auto', right: 0, width: 340, top: 46 }}>
          <div className="row between" style={{ padding: '6px 10px' }}><b style={{ fontSize: 16 }}>Notifications</b>{d.unread > 0 && <button className="btn sm ghost" onClick={() => api.post('/notifications/read').then(load)}>Mark all read</button>}</div>
          {d.items.length === 0 && <div className="muted small" style={{ padding: 12 }}>You're all caught up.</div>}
          {d.items.slice(0, 6).map((n: any) => (
            <a key={n.id} href={n.link || '#'} onClick={(e) => { e.preventDefault(); setOpen(false); if (!n.read) api.post(`/notifications/${n.id}/read`).then(load); n.link && nav(n.link) }} style={{ opacity: n.read ? .65 : 1 }}>
              <div>{!n.read && <span className="unread-dot" />}{n.message}</div><div className="muted small">{fmtDateTime(n.created_at)}</div>
            </a>
          ))}
          <Link to="/notifications" className="see-all" onClick={() => setOpen(false)}>See all notifications <ArrowRight size={15} /></Link>
        </div>
      )}
    </div>
  )
}

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<any>(null)
  const nav = useNavigate()
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return }
    const t = setTimeout(() => api.get(`/search?q=${encodeURIComponent(q.trim())}`).then(setRes).catch(() => setRes(null)), 250)
    return () => clearTimeout(t)
  }, [q])
  const go = (p: string) => { setQ(''); setRes(null); nav(p) }
  return (
    <div className="search">
      <Search size={16} />
      <input aria-label="Search records" placeholder="Search patients and documents…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
      {res && (
        <div className="drop">
          {!res.workspaces.length && !res.documents.length && <div className="muted small" style={{ padding: 12 }}>No results in your accessible records.</div>}
          {res.workspaces.map((w: any) => <a key={w.id} href="#" onClick={(e) => { e.preventDefault(); go(`/workspaces/${w.id}`) }}><b>{w.display_name}</b> <span className="muted small">{w.internal_ref}</span></a>)}
          {res.documents.map((d: any) => (
            <a key={d.id} href="#" onClick={(e) => { e.preventDefault(); go(`/documents/${d.id}`) }}>
              {d.filename}<div className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.snippet}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

function Shell() {
  const { user, logout, can } = useAuth()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const { theme, toggle } = useTheme()
  useEffect(() => setOpen(false), [loc.pathname])
  const links: [string, string, any, boolean][] = [
    ['/', 'Dashboard', <LayoutDashboard size={18} />, true],
    ['/workspaces', 'Patient Workspaces', <FolderHeart size={18} />, can('doc:view')],
    ['/imaging', 'Imaging Workspace', <ScanLine size={18} />, can('imaging:view')],
    ['/assistant', 'AI Assistant', <BookOpenCheck size={18} />, can('knowledge:query')],
    ['/reviews', 'Review Queue', <ClipboardCheck size={18} />, can('doc:view')],
    ['/analytics', 'Research Analytics', <BarChart3 size={18} />, can('analytics:view')],
    ['/audit', 'Audit Log', <ScrollText size={18} />, can('audit:read')],
    ['/admin', 'Administration', <Settings size={18} />, can('user:manage')],
  ]
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="brand"><span className="logo"><Activity size={20} color="#fff" /></span>MediCore</div>
        <nav className="nav">
          {links.filter((l) => l[3]).map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive || inSection(to, loc.pathname) ? 'active' : '')}>{icon}{label}</NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="btn ghost icon menu-btn" aria-label="Menu" onClick={() => setOpen(!open)}><Menu size={20} /></button>
          {can('doc:view') ? <GlobalSearch /> : <div className="grow" />}
          <div className="grow" />
          <button className="btn ghost icon theme-btn" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={theme === 'dark' ? 'Light mode' : 'Night mode'}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
          <Notifications />
          <Link to="/profile" className="profile-chip" title="Open my profile">
            <Avatar user={user!} size={40} />
            <div className="who"><b>My profile</b><span>{user!.name}</span></div>
          </Link>
          <button className="btn ghost icon" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={18} /></button>
        </header>
        <main id="main" className="page">
          <div key={loc.pathname} className="page-anim">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/workspaces" element={<Guard perm="doc:view"><Workspaces /></Guard>} />
            <Route path="/workspaces/:id" element={<Guard perm="doc:view"><WorkspaceDetail /></Guard>} />
            <Route path="/documents/:id" element={<Guard perm="doc:view"><DocumentView /></Guard>} />
            <Route path="/summaries/:id" element={<Guard perm="doc:view"><SummaryView /></Guard>} />
            <Route path="/imaging" element={<Guard perm="imaging:view"><ImagingList /></Guard>} />
            <Route path="/imaging/:id" element={<Guard perm="imaging:view"><ImagingView /></Guard>} />
            <Route path="/notifications" element={<Notifs />} />
            <Route path="/assistant" element={<Guard perm="knowledge:query"><Assistant /></Guard>} />
            <Route path="/reviews" element={<Guard perm="doc:view"><Reviews /></Guard>} />
            <Route path="/analytics" element={<Guard perm="analytics:view"><Analytics /></Guard>} />
            <Route path="/audit" element={<Guard perm="audit:read"><AuditLog /></Guard>} />
            <Route path="/admin" element={<Guard perm="user:manage"><Admin /></Guard>} />
            <Route path="/profile" element={<Profile />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
          </div>
        </main>
      </div>
    </div>
  )
}

const SECTIONS: Record<string, string[]> = { '/workspaces': ['/documents', '/summaries'], '/imaging': [] }
export const inSection = (to: string, path: string) => (SECTIONS[to] || []).some((p) => path.startsWith(p))

export default function App() {
  const { user, ready } = useAuth()
  if (!ready) return <Spinner />
  return user ? <Shell /> : <Login />
}
