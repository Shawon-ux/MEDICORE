import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import { api, setUnauthorizedHandler, tokens } from './api'

export interface User {
  id: string; name: string; email: string; role: string; role_label: string; permissions: string[]; mfa_enabled: boolean; notify_prefs: any
  job_title: string; department: string; phone: string; bio: string; has_avatar: boolean; avatar_version: number
}
interface Ctx {
  user: User | null; ready: boolean
  login: (email: string, password: string, otp?: string) => Promise<void>
  logout: () => Promise<void>
  can: (p: string) => boolean
  setUser: (u: User) => void
}
const AuthCtx = createContext<Ctx>(null as any)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setUnauthorizedHandler(() => { tokens.clear(); setUser(null) })
    if (!tokens.access) { setReady(true); return }
    api.get('/users/me').then(setUser).catch(() => tokens.clear()).finally(() => setReady(true))
  }, [])

  const login = useCallback(async (email: string, password: string, otp?: string) => {
    const d = await api.post('/auth/login', { email, password, otp })
    tokens.set(d.access_token, d.refresh_token)
    setUser(d.user)
  }, [])
  const logout = useCallback(async () => {
    try { await api.post('/auth/logout') } catch { /* already invalid */ }
    tokens.clear(); setUser(null)
  }, [])
  const can = useCallback((p: string) => !!user?.permissions.includes(p), [user])
  return <AuthCtx.Provider value={{ user, ready, login, logout, can, setUser }}>{children}</AuthCtx.Provider>
}
