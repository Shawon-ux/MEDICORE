import { FormEvent, useState } from 'react'
import { Activity, FileSearch, KeyRound, ScanLine, ShieldCheck, Stethoscope } from 'lucide-react'
import { useAuth } from '../auth'
import { ApiError } from '../api'

const DEMO = [
  ['Doctor', 'doctor@medicore.demo'], ['Imaging reviewer', 'imaging@medicore.demo'], ['Records officer', 'records@medicore.demo'],
  ['Researcher', 'researcher@medicore.demo'], ['Auditor', 'auditor@medicore.demo'], ['Admin', 'admin@medicore.demo'],
]

export default function Login() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [needOtp, setNeedOtp] = useState(false)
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
        <div className="row" style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}><Activity /> MediCore</div>
        <h1>Medical intelligence, with clinicians in control.</h1>
        <p style={{ fontSize: 16, maxWidth: 520 }}>A secure workspace that organizes records, extracts clinical facts, drafts source-linked summaries and retrieves evidence — every AI output labelled, traceable and reviewed by a professional.</p>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          <li className="row"><FileSearch size={18} /> Source-grounded summaries with clickable citations</li>
          <li className="row"><ScanLine size={18} /> Reviewable imaging analysis with model provenance</li>
          <li className="row"><Stethoscope size={18} /> Human review, correction and approval workflow</li>
          <li className="row"><ShieldCheck size={18} /> Role-based access, encryption and full audit trail</li>
        </ul>
      </section>
      <section className="login-form">
        <form className="card" style={{ width: '100%', maxWidth: 400, padding: 28 }} onSubmit={submit}>
          <h2 style={{ fontSize: 22, marginBottom: 4 }}>Sign in</h2>
          <p className="muted" style={{ marginTop: 0 }}>Authorized personnel only.</p>
          {err && <div className="alert err" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="col">
            <div><label className="f" htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div><label className="f" htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            {needOtp && <div><label className="f" htmlFor="otp"><KeyRound size={13} /> Authenticator code</label><input id="otp" inputMode="numeric" maxLength={6} autoFocus value={otp} onChange={(e) => setOtp(e.target.value)} /></div>}
            <button className="btn primary" disabled={busy} style={{ padding: 11 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '22px 0 14px' }} />
          <div className="small muted" style={{ marginBottom: 8 }}>Demo accounts (synthetic data) — password <code>MediCore#2025</code></div>
          <div className="row wrap">
            {DEMO.map(([l, e]) => <button type="button" key={e} className="btn sm" onClick={() => { setEmail(e); setPassword('MediCore#2025'); setNeedOtp(false) }}>{l}</button>)}
          </div>
        </form>
      </section>
    </div>
  )
}
