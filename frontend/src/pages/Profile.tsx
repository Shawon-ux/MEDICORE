import { useState } from 'react'
import { KeyRound, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { useAuth } from '../auth'
import { Badge, ErrorBox, PageHead, useToast } from '../ui'

export default function Profile() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const [pw, setPw] = useState({ current_password: '', new_password: '' }); const [err, setErr] = useState('')
  const [mfa, setMfa] = useState<any>(null); const [otp, setOtp] = useState('')
  const u = user!

  async function changePw() {
    setErr('')
    try { await api.post('/users/me/password', pw); toast('Password changed — please sign in again', 'ok'); setTimeout(logout, 800) } catch (e: any) { setErr(e.message) }
  }
  async function prefs(k: string, v: boolean) { setUser(await api.put('/users/me/prefs', { ...u.notify_prefs, [k]: v })) }

  return (
    <>
      <PageHead title="My account" sub={`${u.name} · ${u.email}`}><Badge color="teal">{u.role_label}</Badge></PageHead>
      <div className="grid g2">
        <div className="card col">
          <h3 className="row"><KeyRound size={18} /> Change password</h3>
          {err && <ErrorBox error={err} />}
          <div><label className="f" htmlFor="cp">Current password</label><input id="cp" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></div>
          <div><label className="f" htmlFor="np">New password</label><input id="np" type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
            <div className="small muted">At least 10 characters with upper-case letters and digits.</div></div>
          <div><button className="btn primary" disabled={!pw.current_password || !pw.new_password} onClick={changePw}>Update password</button></div>
        </div>
        <div className="card col">
          <h3 className="row"><ShieldCheck size={18} /> Multi-factor authentication {u.mfa_enabled && <Badge color="green">on</Badge>}</h3>
          <p className="muted small" style={{ margin: 0 }}>Strongly recommended for privileged accounts. Uses any authenticator app (TOTP).</p>
          {!u.mfa_enabled && !mfa && <div><button className="btn" onClick={async () => setMfa(await api.post('/users/me/mfa/setup'))}>Set up MFA</button></div>}
          {mfa && !u.mfa_enabled && (<>
            <div className="alert info small">Add this key to your authenticator app, then enter the 6-digit code.<br /><code className="mono" style={{ fontSize: 15 }}>{mfa.secret}</code></div>
            <div className="row"><input aria-label="Authenticator code" inputMode="numeric" maxLength={6} placeholder="123456" value={otp} onChange={(e) => setOtp(e.target.value)} />
              <button className="btn primary" onClick={async () => { try { setUser(await api.post('/users/me/mfa/enable', { otp })); setMfa(null); setOtp(''); toast('MFA enabled', 'ok') } catch (e: any) { toast(e.message, 'err') } }}>Enable</button></div></>)}
          {u.mfa_enabled && (<div className="row"><input aria-label="Code to disable MFA" inputMode="numeric" maxLength={6} placeholder="Code to disable" value={otp} onChange={(e) => setOtp(e.target.value)} />
            <button className="btn danger" onClick={async () => { try { setUser(await api.post('/users/me/mfa/disable', { otp })); setOtp(''); toast('MFA disabled') } catch (e: any) { toast(e.message, 'err') } }}>Disable</button></div>)}
        </div>
        <div className="card col">
          <h3>Notification preferences</h3>
          <p className="muted small" style={{ margin: 0 }}>Notifications never contain clinical details.</p>
          <label className="row"><input type="checkbox" checked={u.notify_prefs.processing !== false} onChange={(e) => prefs('processing', e.target.checked)} /> Document processing status changes</label>
          <label className="row"><input type="checkbox" checked={u.notify_prefs.reviews !== false} onChange={(e) => prefs('reviews', e.target.checked)} /> Pending review tasks</label>
        </div>
      </div>
    </>
  )
}
