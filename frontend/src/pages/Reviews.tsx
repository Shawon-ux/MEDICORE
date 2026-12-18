import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ClipboardCheck, FileText, ScanLine, Sparkles } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { Badge, Empty, ErrorBox, PageHead, Spinner, StatusBadge, Tabs, useLoad } from '../ui'

const ICON: any = { summary: <Sparkles size={16} />, entities: <FileText size={16} />, inference: <ScanLine size={16} /> }
const NAME: any = { summary: 'Summary draft', entities: 'Extraction check', inference: 'Imaging output' }

export default function Reviews() {
  const [tab, setTab] = useState<'pending' | 'all'>('pending')
  const { data, loading, error } = useLoad(() => api.get(`/reviews?status=${tab}`), [tab], 8000)
  const nav = useNavigate()
  return (
    <>
      <PageHead title="Review Queue" sub="AI outputs and low-confidence extractions awaiting professional review." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'pending', label: 'Pending' }, { id: 'all', label: 'History' }]} />
      {error && <ErrorBox error={error} />}
      <div className="card flush">
        {loading && !data ? <Spinner /> : !data?.length ? <Empty icon={<ClipboardCheck size={34} />} title={tab === 'pending' ? 'Nothing waiting for review' : 'No review history'} hint="New AI outputs will appear here." /> : (
          <table><thead><tr><th>Item</th><th>Patient workspace</th><th>Created</th><th>Status</th><th /></tr></thead>
            <tbody>{data.map((t: any) => (
              <tr key={t.id} className="click" onClick={() => t.link && nav(t.link)}>
                <td><div className="row"><Badge color="violet">{ICON[t.type]} {NAME[t.type]}</Badge></div><div style={{ marginTop: 4 }}>{t.title}</div></td>
                <td>{t.workspace}</td><td className="muted small">{fmtDateTime(t.created_at)}</td><td><StatusBadge status={t.status} /></td>
                <td>{t.status === 'pending' && <button className="btn sm primary" disabled={!t.can_review} title={t.can_review ? '' : 'Your role cannot review this item'}>{t.can_review ? 'Review' : 'View'}</button>}</td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}
