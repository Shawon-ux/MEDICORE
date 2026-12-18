import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, ChevronRight, ClipboardCheck, FileCheck2, FileWarning, Info, ScanLine } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { Empty, ErrorBox, PageHead, Spinner, Tabs, useLoad, useToast } from '../ui'

function describe(n: any) {
  const l: string = n.link || ''
  const failed = /failed/i.test(n.message)
  if (l.startsWith('/documents/')) return { icon: failed ? <FileWarning size={22} /> : <FileCheck2 size={22} />, tone: failed ? 'red' : 'teal', where: 'Open document' }
  if (l.startsWith('/summaries/')) return { icon: <ClipboardCheck size={22} />, tone: 'violet', where: 'Open summary' }
  if (l.startsWith('/imaging/')) return { icon: <ScanLine size={22} />, tone: 'blue', where: 'Open imaging study' }
  if (l.startsWith('/reviews')) return { icon: <ClipboardCheck size={22} />, tone: 'amber', where: 'Open review queue' }
  if (l.startsWith('/workspaces/')) return { icon: <Info size={22} />, tone: 'teal', where: 'Open workspace' }
  return { icon: <Bell size={22} />, tone: 'teal', where: '' }
}

export default function Notifications() {
  const { data, loading, error, reload } = useLoad(() => api.get('/notifications?limit=200'), [], 10000) as any
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const nav = useNavigate()
  const toast = useToast()
  if (loading && !data) return <Spinner />
  if (error && !data) return <ErrorBox error={error} />
  const items = (data?.items || []).filter((n: any) => tab === 'all' || !n.read)

  async function open(n: any) {
    if (!n.read) await api.post(`/notifications/${n.id}/read`).catch(() => {})
    if (n.link) nav(n.link); else reload()
  }
  async function readAll() { await api.post('/notifications/read'); toast('All notifications marked as read'); reload() }

  return (
    <div>
      <PageHead title="Notifications" sub="Everything that needs your attention. Select one to jump straight to it.">
        <button className="btn" disabled={!data?.unread} onClick={readAll}><CheckCheck size={17} /> Mark all as read</button>
      </PageHead>
      <Tabs tabs={[{ id: 'all', label: 'All', count: data?.items.length || 0 }, { id: 'unread', label: 'Unread', count: data?.unread || 0 }]} value={tab} onChange={setTab} />
      {items.length === 0 ? <Empty title={tab === 'unread' ? 'No unread notifications' : "You're all caught up"} hint="New activity will appear here." /> : (
        <div className="card" style={{ padding: 8 }}>
          {items.map((n: any) => {
            const d = describe(n)
            return (
              <button key={n.id} className={`notif-row ${n.read ? '' : 'unread'}`} onClick={() => open(n)}>
                <span className={`notif-ic ${d.tone}`}>{d.icon}</span>
                <span className="notif-body">
                  <span className="notif-msg">{n.message}</span>
                  <span className="muted small">{fmtDateTime(n.created_at)}{d.where && <> · {d.where}</>}</span>
                </span>
                {!n.read && <span className="badge teal">New</span>}
                {n.link && <ChevronRight size={20} className="muted" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
