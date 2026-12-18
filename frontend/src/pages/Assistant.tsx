import { useEffect, useRef, useState } from 'react'
import { BookOpenCheck, Brain, Check, Copy, ExternalLink, FlaskConical, HeartPulse, Pill, Plus, Send, ShieldAlert, Sparkles, Stethoscope, Syringe } from 'lucide-react'
import { api } from '../api'
import { Badge, Markdown, PageHead, Spinner, useLoad, useToast } from '../ui'

const SUGGEST: [any, string][] = [
  [<FlaskConical size={20} />, 'What HbA1c value diagnoses diabetes?'],
  [<HeartPulse size={20} />, 'Which drug classes are first-line for hypertension?'],
  [<Pill size={20} />, 'What INR target applies to warfarin therapy?'],
  [<Stethoscope size={20} />, 'How is chronic kidney disease staged by eGFR?'],
  [<Brain size={20} />, 'What is psychopathy and how is it assessed?'],
  [<Syringe size={20} />, 'How does a vaccine train the immune system?'],
]

export default function Assistant() {
  const hist = useLoad(() => api.get('/knowledge/history'), [])
  const src = useLoad(() => api.get('/knowledge/sources'), [])
  const ai = useLoad(() => api.get('/knowledge/status').catch(() => null), [])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [thread, setThread] = useState<any[]>([])
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const toast = useToast()
  useEffect(() => { if (hist.data && thread.length === 0) setThread([...hist.data].reverse().slice(-5)) }, [hist.data])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [thread.length, busy])
  useEffect(() => { if (box.current) { box.current.style.height = 'auto'; box.current.style.height = Math.min(180, box.current.scrollHeight) + 'px' } }, [q])

  async function ask(text: string) {
    text = text.trim()
    if (text.length < 3 || busy) return
    setBusy(true); setQ('')
    setThread((t) => [...t, { pending: true, query: text }])
    try { const r = await api.post('/knowledge/query', { query: text }); setThread((t) => [...t.filter((x) => !x.pending), r]) }
    catch (e: any) { setThread((t) => t.filter((x) => !x.pending)); toast(e.message, 'err') }
    finally { setBusy(false); box.current?.focus() }
  }

  return (
    <div className="page-anim">
      <PageHead title="AI Assistant" sub="Ask anything. Answers use approved medical sources with citations when available, otherwise the connected AI answers from general knowledge — always labelled." />
      <div className="chat-shell">
        <div className="chat-main">
          <div className="chat-top">
            <span className="bot" style={{ width: 38, height: 38, borderRadius: 12 }}><Sparkles size={19} /></span>
            <div className="grow"><b style={{ fontSize: 17 }}>MediCore Assistant</b><div className="small muted"><span className="live-dot" style={{ marginRight: 6 }} />Decision-support only · not a diagnosis</div></div>
            {thread.length > 0 && <button className="btn sm" onClick={() => setThread([])}><Plus size={15} /> New chat</button>}
          </div>

          <div className="chat-scroll">
            {thread.length === 0 && (
              <div className="welcome">
                <div className="bot"><Sparkles size={38} /></div>
                <h2>How can I help you today?</h2>
                <p>Ask a medical question, or pick one below. I’ll cite approved sources whenever I can.</p>
                <div className="sugg">{SUGGEST.map(([icon, s]) => <button key={s} onClick={() => ask(s)}>{icon}<span>{s}</span></button>)}</div>
              </div>)}
            {thread.map((m, i) => <Exchange key={m.id || `p${i}`} m={m} />)}
            <div ref={end} />
          </div>

          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); ask(q) }}>
            <textarea ref={box} rows={1} aria-label="Ask a question" placeholder="Ask any question — e.g. what is a psychopath, how does metformin work…" value={q} maxLength={500}
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q) } }} />
            <button className="send" disabled={busy || q.trim().length < 3} aria-label="Send">{busy ? <span className="spin" style={{ width: 22, height: 22, borderColor: 'rgba(255,255,255,.4)', borderTopColor: '#fff' }} /> : <Send size={22} />}</button>
          </form>
        </div>

        <aside className="chat-side">
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>AI connection</h3>
            {ai.data ? (ai.data.enabled
              ? <div><Badge color="green">connected</Badge><div className="small muted" style={{ marginTop: 8 }}>{ai.data.provider === 'groq' ? 'Groq' : 'Anthropic'} · {ai.data.model}</div></div>
              : <div><Badge color="amber">not connected</Badge><div className="small muted" style={{ marginTop: 8 }}>Only approved-source answers are available. An administrator can connect an AI key.</div></div>) : <span className="muted small">—</span>}
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Approved sources</h3>
            {src.loading ? <Spinner /> : src.data?.map((s: any) => (
              <div key={s.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{s.title.replace(/ \(demo paraphrase\)/, '')}</div>
                <div className="small muted">{s.license}</div>
                {s.source_url && <a className="small" href={s.source_url} target="_blank" rel="noreferrer noopener">Primary source <ExternalLink size={12} /></a>}
              </div>))}
            <p className="small muted" style={{ marginBottom: 0 }}>Prototype knowledge base uses short paraphrased summaries — verify against the primary guideline.</p>
          </div>
        </aside>
      </div>
    </div>
  )
}

function Exchange({ m }: { m: any }) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(m.explanation || ''); setCopied(true); toast('Answer copied'); setTimeout(() => setCopied(false), 1500) }
  return (
    <>
      <div className="msg-user">{m.query}</div>
      <div className="msg-ai">
        <span className={`bot ${m.pending ? 'think' : ''}`}><Sparkles size={22} /></span>
        <div className="ai-body">
          {m.pending ? <div className="typing" aria-label="Thinking"><i /><i /><i /></div> : (<>
            <div className="row wrap" style={{ marginBottom: 10 }}>
              {m.status === 'general' && <Badge color="amber">General AI knowledge — not from approved sources</Badge>}
              {m.status === 'answered' && <Badge color="teal">Based on approved sources</Badge>}
              {m.generated_by && m.generated_by !== 'extractive' && <Badge color="violet">Written by {m.generated_by}</Badge>}
              {m.generated_by === 'extractive' && m.status === 'answered' && <Badge color="violet">Extractive summary</Badge>}
              {m.weak && <Badge color="amber">Weak evidence match</Badge>}
            </div>
            {(m.status === 'answered' || m.status === 'general') ? <Markdown text={m.explanation} /> : (
              <div className={`alert ${m.status === 'declined' ? 'warn' : 'info'}`}><ShieldAlert size={20} /><span><b>{m.status === 'declined' ? 'Out of scope.' : 'Insufficient evidence.'}</b> {m.explanation}</span></div>)}

            {m.evidence?.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <button className="btn sm" onClick={() => setOpen(!open)}><BookOpenCheck size={15} /> {open ? 'Hide' : 'Show'} {m.evidence.length} supporting source{m.evidence.length > 1 ? 's' : ''}</button>
                {open && m.evidence.map((e: any) => (
                  <div key={e.n} className="src-card">
                    <div className="row between"><b>[{e.n}] {e.title.replace(/ \(demo paraphrase\)/, '')}</b><span className="small muted">relevance {e.score}</span></div>
                    <div style={{ margin: '6px 0' }}>{e.text}</div>
                    <div className="small muted">{e.license} · v{e.version} {e.url && <a href={e.url} target="_blank" rel="noreferrer noopener">source <ExternalLink size={12} /></a>}</div>
                  </div>))}
              </div>)}
            <ul className="notes">{m.limitations?.map((l: string, i: number) => <li key={i}>{l}</li>)}</ul>
            {(m.status === 'answered' || m.status === 'general') && <div className="ai-actions"><button className="btn sm ghost" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />} Copy</button></div>}
          </>)}
        </div>
      </div>
    </>
  )
}
