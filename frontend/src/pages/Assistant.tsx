import { FormEvent, useEffect, useRef, useState } from 'react'
import { BookOpenCheck, ExternalLink, Send, ShieldAlert } from 'lucide-react'
import { api } from '../api'
import { AiBanner, Badge, Empty, PageHead, Spinner, useLoad, useToast } from '../ui'

const SUGGEST = ['What HbA1c value diagnoses diabetes?', 'Which drug classes are first-line for hypertension?', 'How is chronic kidney disease staged by eGFR?',
  'What INR target applies to warfarin therapy?', 'How is heart failure classified by ejection fraction?', 'What hemoglobin level defines anemia?']

export default function Assistant() {
  const hist = useLoad(() => api.get('/knowledge/history'), [])
  const src = useLoad(() => api.get('/knowledge/sources'), [])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [thread, setThread] = useState<any[]>([])
  const end = useRef<HTMLDivElement>(null)
  const toast = useToast()
  useEffect(() => { if (hist.data && thread.length === 0) setThread([...hist.data].reverse().slice(-6)) }, [hist.data])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [thread.length])

  async function ask(text: string) {
    if (!text.trim() || busy) return
    setBusy(true); setQ('')
    try { const r = await api.post('/knowledge/query', { query: text }); setThread((t) => [...t, r]) } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); ask(q) }

  return (
    <>
      <PageHead title="AI Knowledge Assistant" sub="Ask anything. Answers come from approved sources with citations when available; otherwise the connected AI model answers from general knowledge, clearly labelled." />
      <div className="grid split" style={{ gridTemplateColumns: '1.8fr 1fr' }}>
        <div className="col">
          <AiBanner text="AI-assisted information. It does not provide personalized diagnosis or treatment instructions, and general-knowledge answers should be verified." />
          <div className="card col" style={{ minHeight: 420 }}>
            {thread.length === 0 && <Empty icon={<BookOpenCheck size={36} />} title="Ask a clinical evidence question" hint="Try one of the suggestions below." />}
            {thread.map((m, i) => <Exchange key={i} m={m} />)}
            {busy && <div><span className="spin" /> Searching approved sources…</div>}
            <div ref={end} />
          </div>
          <div className="row wrap">{SUGGEST.map((s) => <button key={s} className="btn sm" onClick={() => ask(s)}>{s}</button>)}</div>
          <form className="row" onSubmit={submit}>
            <input aria-label="Ask a question" placeholder="Ask any question — e.g. what is a psychopath, how does metformin work…" value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} />
            <button className="btn primary" disabled={busy || q.trim().length < 3}><Send size={16} /> Ask</button>
          </form>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Approved sources</h3>
          {src.loading ? <Spinner /> : src.data?.map((s: any) => (
            <div key={s.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <div><b className="small">{s.title}</b></div>
              <div className="small muted">{s.license} · v{s.version}</div>
              {s.source_url && <a className="small" href={s.source_url} target="_blank" rel="noreferrer noopener">Primary source <ExternalLink size={11} /></a>}
            </div>))}
          <p className="small muted">Prototype knowledge base uses short paraphrased summaries. Always verify against the primary guideline.</p>
        </div>
      </div>
    </>
  )
}

function Exchange({ m }: { m: any }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="bubble-q">{m.query}</div>
      {m.status === 'answered' && (<>
        <div className="row wrap"><Badge color="violet">{m.generated_by && m.generated_by !== 'extractive' ? `Written by ${m.generated_by}` : 'Extractive summary'}</Badge>{m.weak && <Badge color="amber">Weak evidence match</Badge>}</div>
        <div>{m.explanation}</div>
        <div className="small muted" style={{ fontWeight: 600 }}>Retrieved evidence</div>
        {m.evidence.map((e: any) => (
          <div key={e.n} className="evi">
            <div className="row between"><b className="small">[{e.n}] {e.title}</b><span className="small muted">relevance {e.score}</span></div>
            <div style={{ margin: '4px 0' }}>{e.text}</div>
            <div className="small muted">{e.license} · v{e.version} {e.url && <a href={e.url} target="_blank" rel="noreferrer noopener">source <ExternalLink size={11} /></a>}</div>
          </div>))}
      </>)}
      {m.status === 'general' && (<>
        <div className="row wrap"><Badge color="amber">General AI knowledge — not from approved sources</Badge><Badge color="violet">{`Written by ${m.generated_by}`}</Badge></div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{m.explanation}</div>
      </>)}
      {m.status !== 'answered' && m.status !== 'general' && <div className={`alert ${m.status === 'declined' ? 'warn' : 'info'}`}><ShieldAlert size={18} /><span><b>{m.status === 'declined' ? 'Out of scope' : 'Insufficient evidence'}.</b> {m.explanation}</span></div>}
      <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{m.limitations.map((l: string, i: number) => <li key={i}>{l}</li>)}</ul>
    </div>
  )
}
