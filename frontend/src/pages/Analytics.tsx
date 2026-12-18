import { Activity, AlertOctagon, CheckCircle2, FileStack } from 'lucide-react'
import { api } from '../api'
import { ErrorBox, PageHead, Spinner, useLoad } from '../ui'

const Dist = ({ title, data }: { title: string; data: Record<string, number> }) => {
  const max = Math.max(1, ...Object.values(data))
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1])
  return (
    <div className="card"><h3 style={{ marginBottom: 12 }}>{title}</h3>
      {rows.length === 0 ? <div className="muted small">No data yet.</div> : rows.map(([k, v]) => (
        <div key={k} style={{ marginBottom: 9 }}><div className="row between small"><span>{k.replace(/_/g, ' ')}</span><b>{v}</b></div><div className="bar"><i style={{ width: `${(v / max) * 100}%` }} /></div></div>))}
    </div>
  )
}

export default function Analytics() {
  const { data: d, loading, error } = useLoad(() => api.get('/analytics/overview'), [], 15000)
  if (loading && !d) return <Spinner />
  if (error) return <ErrorBox error={error} />
  const max = Math.max(1, ...d.per_day.map((x: any) => x.jobs))
  const er = d.extraction_review
  return (
    <>
      <PageHead title="Research Analytics" sub="Aggregate, de-identified operational and evaluation metrics. No patient-level content is shown here." />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="ic"><FileStack /></div><div><b>{d.jobs_total}</b><span>Processing jobs</span></div></div>
        <div className="card stat"><div className="ic" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}><AlertOctagon /></div><div><b>{(d.failure_rate * 100).toFixed(1)}%</b><span>Job failure rate</span></div></div>
        <div className="card stat"><div className="ic"><Activity /></div><div><b>{er.entities}</b><span>Entities extracted</span></div></div>
        <div className="card stat"><div className="ic"><CheckCircle2 /></div><div><b>{er.confirmation_rate == null ? '—' : `${Math.round(er.confirmation_rate * 100)}%`}</b><span>Reviewer confirmation rate</span></div></div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 12 }}>Processing volume — last 14 days</h3>
        <div className="chartbars" role="img" aria-label="Processing jobs per day">
          {d.per_day.map((x: any) => <div key={x.date}><span>{x.jobs || ''}</span><i style={{ height: `${(x.jobs / max) * 100}%` }} /><span>{x.date.slice(8)}</span></div>)}
        </div>
      </div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Dist title="Documents by status" data={d.documents} />
        <Dist title="Documents by type" data={d.doc_types} />
        <Dist title="Entities by type" data={d.entity_types} />
      </div>
      <div className="grid g3">
        <Dist title="Extraction review outcomes" data={{ confirmed: er.confirmed, corrected: er.corrected, rejected: er.rejected, 'not yet reviewed': er.entities - er.reviewed }} />
        <Dist title="Summary review outcomes" data={d.summaries} />
        <Dist title="Imaging output review outcomes" data={d.imaging_runs} />
      </div>
      <div className="alert info" style={{ marginTop: 16 }}>{d.notice}</div>
    </>
  )
}
