import { useRef, useState } from 'react'
import { Camera, KeyRound, Moon, ShieldCheck, Sun, Trash2, UserRound } from 'lucide-react'
import { api } from '../api'
import { useAuth } from '../auth'
import { Avatar, Badge, ErrorBox, PageHead, useTheme, useToast } from '../ui'

export default function Profile() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const { theme, toggle } = useTheme()
  const u = user!
  const fileRef = useRef<HTMLInputElement>(null)
  const [f, setF] = useState({ name: u.name, job_title: u.job_title, department: u.department, phone: u.phone, bio: u.bio })
  const [saving, setSaving] = useState(false); const [perr, setPerr] = useState('')
  const [pw, setPw] = useState({ current_password: '', new_password: '' }); const [err, setErr] = useState('')
  const [mfa, setMfa] = useState<any>(null); const [otp, setOtp] = useState('')
  const dirty = (['name', 'job_title', 'department', 'phone', 'bio'] as const).some((k) => f[k] !== u[k])

  async function saveProfile() {
    setSaving(true); setPerr('')
    try { setUser(await api.put('/users/me/profile', f)); toast('Profile updated', 'ok') } catch (e: any) { setPerr(e.message) } finally { setSaving(false) }
  }
  async function pickPhoto(file?: File) {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return toast('Photo must be under 5 MB', 'err')
    const fd = new FormData(); fd.append('file', file)
    try { setUser(await api.upload('/users/me/avatar', fd)); toast('Photo updated', 'ok') } catch (e: any) { toast(e.message, 'err') }
    if (fileRef.current) fileRef.current.value = ''
  }
  async function removePhoto() { try { setUser(await api.del('/users/me/avatar')); toast('Photo removed') } catch (e: any) { toast(e.message, 'err') } }
  async function changePw() {
    setErr('')
    try { await api.post('/users/me/password', pw); toast('Password changed — please sign in again', 'ok'); setTimeout(logout, 800) } catch (e: any) { setErr(e.message) }
  }
  async function prefs(k: string, v: boolean) { setUser(await api.put('/users/me/prefs', { ...u.notify_prefs, [k]: v })) }

  return (
    <>
      <PageHead title="My profile" sub="Manage how you appear to colleagues, and your account security." />

      <div className="card profile-hero" style={{ marginBottom: 16 }}>
        <div className="avatar-edit">
          <Avatar user={u} size={104} />
          <button className="cam" aria-label="Change photo" title="Change photo" onClick={() => fileRef.current?.click()}><Camera size={16} /></button>
          <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </div>
        <div className="grow">
          <h1>{u.name}</h1>
          <div className="muted">{u.job_title || 'Add your job title'}{u.department ? ` · ${u.department}` : ''}</div>
          <div className="row wrap" style={{ marginTop: 8 }}><Badge color="teal">{u.role_label}</Badge><span className="muted small">{u.email}</span></div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn sm" onClick={() => fileRef.current?.click()}><Camera size={14} /> {u.has_avatar ? 'Change photo' : 'Upload photo'}</button>
            {u.has_avatar && <button className="btn sm danger" onClick={removePhoto}><Trash2 size={14} /> Remove</button>}
            <span className="muted small">JPG, PNG or WebP · max 5 MB · cropped to a square</span>
          </div>
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card col">
          <h3 className="row"><UserRound size={18} /> Personal details</h3>
          {perr && <ErrorBox error={perr} />}
          <div><label className="f" htmlFor="pn">Full name</label><input id="pn" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid g2">
            <div><label className="f" htmlFor="pj">Job title</label><input id="pj" placeholder="e.g. Consultant cardiologist" value={f.job_title} maxLength={120} onChange={(e) => setF({ ...f, job_title: e.target.value })} /></div>
            <div><label className="f" htmlFor="pd">Department</label><input id="pd" placeholder="e.g. Cardiology" value={f.department} maxLength={120} onChange={(e) => setF({ ...f, department: e.target.value })} /></div>
          </div>
          <div className="grid g2">
            <div><label className="f" htmlFor="pe">Email</label><input id="pe" value={u.email} disabled title="Email is managed by an administrator" /></div>
            <div><label className="f" htmlFor="pp">Phone</label><input id="pp" type="tel" placeholder="+1 555 0100" value={f.phone} maxLength={40} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          </div>
          <div><label className="f" htmlFor="pb">About me</label><textarea id="pb" placeholder="Short professional bio or specialty…" value={f.bio} maxLength={600} onChange={(e) => setF({ ...f, bio: e.target.value })} />
            <div className="counter">{f.bio.length}/600</div></div>
          <div className="row"><button className="btn primary" disabled={!dirty || saving} onClick={saveProfile}>{saving ? 'Saving…' : 'Save changes'}</button>
            {dirty && <button className="btn ghost" onClick={() => setF({ name: u.name, job_title: u.job_title, department: u.department, phone: u.phone, bio: u.bio })}>Discard</button>}</div>
          <div className="small muted">Role and permissions are set by an administrator and cannot be changed here.</div>
        </div>

        <div className="col">
          <div className="card col">
            <h3 className="row">{theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />} Appearance</h3>
            <div className="row between"><div><b>{theme === 'dark' ? 'Night mode' : 'Light mode'}</b><div className="small muted">Easier on the eyes in dim wards. Saved on this device.</div></div>
              <button className="btn" onClick={toggle}>{theme === 'dark' ? <><Sun size={15} /> Use light</> : <><Moon size={15} /> Use night mode</>}</button></div>
          </div>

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
            <p className="muted small" style={{ margin: 0 }}>Strongly recommended for privileged accounts. Works with any authenticator app.</p>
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
      </div>
    </>
  )
}
