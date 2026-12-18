import { createContext, Fragment, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Inbox, Sparkles, X } from 'lucide-react'
import { api } from './api'

// ---------------------------------------------------------------- toasts
type ToastFn = (msg: string, kind?: 'ok' | 'err' | '') => void
const ToastCtx = createContext<ToastFn>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; kind: string }[]>([])
  const push = useCallback<ToastFn>((msg, kind = '') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x, { id, msg, kind }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}</div>
    </ToastCtx.Provider>
  )
}

// ---------------------------------------------------------------- primitives
export const Spinner = () => <div className="center"><span className="spin" role="status" aria-label="Loading" /></div>

export function Empty({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return <div className="empty">{icon ?? <Inbox size={34} />}<div style={{ fontWeight: 600, color: 'var(--head)' }}>{title}</div>{hint && <div className="small">{hint}</div>}{action && <div style={{ marginTop: 12 }}>{action}</div>}</div>
}

export function Badge({ children, color = '' }: { children: ReactNode; color?: string }) {
  return <span className={`badge ${color}`}>{children}</span>
}

const STATUS_COLOR: Record<string, string> = {
  completed: 'green', approved: 'green', accepted: 'green', confirmed: 'green', done: 'green', active: 'green', ok: 'green',
  processing: 'blue', queued: 'blue', uploaded: 'blue', pending: 'amber', unconfirmed: 'amber', corrected: 'violet',
  failed: 'red', rejected: 'red', deactivated: 'red',
}
export const StatusBadge = ({ status }: { status: string }) => <Badge color={STATUS_COLOR[status] ?? ''}>{status.replace('_', ' ')}</Badge>

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={wide ? { maxWidth: 760 } : undefined}>
        <div className="card-h"><h2>{title}</h2><button className="btn ghost icon" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  )
}

export function Confirm({ title, text, confirmLabel = 'Confirm', danger, onYes, onNo }: { title: string; text: string; confirmLabel?: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Modal title={title} onClose={onNo}>
      <p>{text}</p>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn" onClick={onNo}>Cancel</button>
        <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onYes}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; icon?: ReactNode; count?: number }[]; value: T; onChange: (t: any) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.icon}{t.label}{t.count !== undefined && <span className="badge">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export const AiBanner = ({ text }: { text?: string }) => (
  <div className="ai-banner" role="note"><Sparkles size={16} />{text ?? 'AI-generated content — requires review by a qualified professional. Not a diagnosis.'}</div>
)

export const PageHead = ({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) => (
  <div className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row wrap">{children}</div></div>
)

// ---------------------------------------------------------------- data hooks
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = [], pollMs = 0) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn); fnRef.current = fn
  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try { setData(await fnRef.current()); setError('') } catch (e: any) { setError(e.message || 'Failed to load') } finally { setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, deps)
  useEffect(() => {
    if (!pollMs) return
    const t = setInterval(() => reload(true), pollMs)
    return () => clearInterval(t)
  }, [pollMs, reload])
  return { data, error, loading, reload, setData }
}

export const ErrorBox = ({ error }: { error: string }) => <div className="alert err" role="alert">{error}</div>

// ---------------------------------------------------------------- theme
export function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>((document.documentElement.dataset.theme as any) || 'light')
  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('mc_theme', next)
    setTheme(next)
  }, [theme])
  return { theme, toggle }
}

// ---------------------------------------------------------------- avatar (photo is fetched with auth, so it becomes a blob URL)
const avatarCache = new Map<string, Promise<string>>()
export function Avatar({ user, size = 36 }: { user: { id: string; name: string; has_avatar: boolean; avatar_version: number }; size?: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!user.has_avatar) { setSrc(''); return }
    const key = `${user.id}:${user.avatar_version}`
    if (!avatarCache.has(key)) avatarCache.set(key, api.blobUrl(`/users/${user.id}/avatar`).catch(() => ''))
    let live = true
    avatarCache.get(key)!.then((u) => live && setSrc(u))
    return () => { live = false }
  }, [user.id, user.has_avatar, user.avatar_version])
  const initials = user.name.replace(/^(Dr\.?|Prof\.?)\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return src
    ? <img className="avatar" src={src} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials || '?'}</span>
}

// ---------------------------------------------------------------- animated number
export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / ms); setV(Math.round(target * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}
export const CountUp = ({ value }: { value: number }) => <>{useCountUp(value)}</>

// ---------------------------------------------------------------- tiny safe markdown renderer (no HTML injection)
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[\d+\])/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0]
    if (t.startsWith('**')) out.push(<strong key={`${key}b${i}`}>{inline(t.slice(2, -2), `${key}b${i}`)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={`${key}c${i}`}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) out.push(<span key={`${key}r${i}`} className="cite-chip" style={{ cursor: 'default' }}>{t.slice(1, -1)}</span>)
    else out.push(<em key={`${key}i${i}`}>{t.slice(1, -1)}</em>)
    last = m.index + t.length; i++
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let i = 0, k = 0
  const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push(<hr key={k++} />); i++; continue }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) { const L = Math.min(h[1].length + 1, 4); const Tag = `h${L}` as any; blocks.push(<Tag key={k++}>{inline(h[2], `h${k}`)}</Tag>); i++; continue }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(line); i += 2; const rows: string[][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      blocks.push(<table key={k++}><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, `th${j}`)}</th>)}</tr></thead>
        <tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, `td${a}${j}`)}</td>)}</tr>)}</tbody></table>)
      continue
    }
    const ul = /^\s*[-*•]\s+/, ol = /^\s*\d+[.)]\s+/
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line); const items: string[] = []
      while (i < lines.length && (ordered ? ol : ul).test(lines[i])) {
        let t = lines[i].replace(ordered ? ol : ul, ''); i++
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !ul.test(lines[i]) && !ol.test(lines[i])) t += ' ' + lines[i++].trim()
        items.push(t)
      }
      const L = items.map((t, j) => <li key={j}>{inline(t, `li${k}${j}`)}</li>)
      blocks.push(ordered ? <ol key={k++}>{L}</ol> : <ul key={k++}>{L}</ul>); continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*[-*•]\s|\s*\d+[.)]\s)/.test(lines[i]) && !(lines[i].includes('|') && isTableSep(lines[i + 1] || ''))) para.push(lines[i++])
    blocks.push(<p key={k++}>{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, `p${k}${j}`)}</Fragment>)}</p>)
  }
  return <div className="md">{blocks}</div>
}
