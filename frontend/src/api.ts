const BASE = '/api/v1'

export class ApiError extends Error {
  status: number
  mfa: boolean
  constructor(message: string, status: number, mfa = false) {
    super(message)
    this.status = status
    this.mfa = mfa
  }
}

const store = {
  get access() { return sessionStorage.getItem('mc_access') || '' },
  get refresh() { return sessionStorage.getItem('mc_refresh') || '' },
  set(a: string, r: string) { sessionStorage.setItem('mc_access', a); sessionStorage.setItem('mc_refresh', r) },
  clear() { sessionStorage.removeItem('mc_access'); sessionStorage.removeItem('mc_refresh') },
}
export const tokens = store
let onUnauthorized: () => void = () => {}
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }

let refreshing: Promise<boolean> | null = null
async function tryRefresh(): Promise<boolean> {
  if (!store.refresh) return false
  refreshing ??= fetch(`${BASE}/auth/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: store.refresh }),
  }).then(async (r) => {
    if (!r.ok) return false
    const d = await r.json(); store.set(d.access_token, d.refresh_token); return true
  }).catch(() => false).finally(() => { refreshing = null })
  return refreshing
}

async function request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers)
  if (store.access) headers.set('Authorization', `Bearer ${store.access}`)
  const res = await fetch(BASE + path, { ...init, headers })
  if (res.status === 401 && retry && !path.startsWith('/auth/') && (await tryRefresh())) return request(path, init, false)
  if (!res.ok) {
    let msg = res.statusText
    try { msg = (await res.json()).detail || msg } catch { /* ignore */ }
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized()
    throw new ApiError(typeof msg === 'string' ? msg : 'Request failed', res.status, res.headers.get('X-MFA-Required') === '1')
  }
  return res
}

const json = (method: string) => async (path: string, body?: unknown) => {
  const res = await request(path, {
    method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return res.status === 204 ? null : res.json()
}

export const api = {
  get: (path: string) => json('GET')(path),
  post: json('POST'), put: json('PUT'), patch: json('PATCH'), del: json('DELETE'),
  upload: async (path: string, form: FormData) => (await request(path, { method: 'POST', body: form })).json(),
  blobUrl: async (path: string) => URL.createObjectURL(await (await request(path)).blob()),
  download: async (path: string, name: string) => {
    const url = await api.blobUrl(path)
    const a = document.createElement('a'); a.href = url; a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  },
}

export const fmtDate = (s?: string | null) => (s ? new Date(s.length === 10 ? s + 'T00:00:00' : s + (s.endsWith('Z') ? '' : 'Z')).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—')
export const fmtDateTime = (s?: string | null) => (s ? new Date(s + (s.endsWith('Z') ? '' : 'Z')).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—')
export const fmtSize = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')
