import { FormEvent, useState } from 'react'
import { Eye, EyeOff, FileSearch, KeyRound, LogIn, ScanLine, ShieldCheck, Stethoscope } from 'lucide-react'
import { useAuth } from '../auth'
import { ApiError } from '../api'
import { LoginArt, Logo } from '../art'
import { useTheme } from '../ui'

const DEMO = [
  ['Doctor', 'doctor@medicore.demo'], ['Imaging reviewer', 'imaging@medicore.demo'], ['Records officer', 'records@medicore.demo'],
  ['Researcher', 'researcher@medicore.demo'], ['Auditor', 'auditor@medicore.demo'], ['Admin', 'admin@medicore.demo'],
]

export default function Login() {
  const { login } = useAuth()
  const { theme, toggle } = useTheme()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [needOtp, setNeedOtp] = useState(false)
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { await login(email, password, otp || undefined) } catch (x: any) {
      if (x instanceof ApiError && x.mfa) setNeedOtp(true)
      setErr(x.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="login-wrap">
      <section className="login-hero">
        <div className="blob" style={{ width: 420, height: 420, background: '#14b8a6', opacity: .28, top: -120, left: -100 }} />
        <div className="blob" style={{ width: 380, height: 380, background: '#2563eb', opacity: .25, bottom: -140, right: -80, animationDelay: '-5s' }} />
        <div className="z row" style={{ fontSize: 24, fontWeight: 700, color: '#fff', gap: 12 }}><Logo size={44} /> MediCore</div>
        <div className="z col" style={{ gap: 18 }}>
          <h1>Medical intelligence,<br />with clinicians in control.</h1>
          <p className="lead">A secure workspace that organizes records, extracts clinical facts, drafts source-linked summaries and answers evidence questions — every AI output labelled, traceable and reviewed by a professional.</p>
        </div>
        <div className="z"><LoginArt /></div>
        <div className="z chips">
          {[[FileSearch, 'Source-linked summaries'], [ScanLine, 'Imaging analysis'], [Stethoscope, 'Human review'], [ShieldCheck, 'Encrypted & audited']].map(([I, t]: any, i) => (
            <span key={t} className="chip" style={{ animationDelay: `${0.3 + i * 0.12}s` }}><I size={18} color="#5eead4" /> {t}</span>))}
        </div>
      </section>

      <section className="login-form">
        <button className="btn ghost icon" style={{ position: 'absolute', top: 18, right: 18 }} onClick={toggle} aria-label="Toggle night mode" title="Toggle night mode">{theme === 'dark' ? '☀️' : '🌙'}</button>
        <form className="card login-card" onSubmit={submit}>
          <div className="row" style={{ marginBottom: 6 }}><Logo size={42} /></div>
          <h2>Welcome back</h2>
          <p className="muted" style={{ margin: '4px 0 18px' }}>Sign in to your clinical workspace. Authorized personnel only.</p>
          {err && <div className="alert err" role="alert" style={{ marginBottom: 14 }}>{err}</div>}
          <div className="col" style={{ gap: 16 }}>
            <div><label className="f" htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@hospital.org" /></div>
            <div><label className="f" htmlFor="pw">Password</label>
              <div className="pwd-wrap"><input id="pw" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 48 }} />
                <button type="button" className="btn ghost icon sm" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
            {needOtp && <div><label className="f" htmlFor="otp"><KeyRound size={14} /> Authenticator code</label><input id="otp" inputMode="numeric" maxLength={6} autoFocus value={otp} onChange={(e) => setOtp(e.target.value)} /></div>}
            <button className="btn primary" disabled={busy} style={{ padding: 14, fontSize: 17 }}>{busy ? <span className="spin" style={{ width: 18, height: 18, borderTopColor: '#fff', borderColor: 'rgba(255,255,255,.4)' }} /> : <LogIn size={18} />} {busy ? 'Signing in…' : 'Sign in'}</button>
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '24px 0 16px' }} />
          <div className="small muted" style={{ marginBottom: 10 }}>Try a demo account (synthetic data) — password <code>MediCore#2025</code></div>
          <div className="row wrap">
            {DEMO.map(([l, e]) => <button type="button" key={e} className="btn sm" onClick={() => { setEmail(e); setPassword('MediCore#2025'); setNeedOtp(false); setErr('') }}>{l}</button>)}
          </div>
        </form>
      </section>
    </div>
  )
}
