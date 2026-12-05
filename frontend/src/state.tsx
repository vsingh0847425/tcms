import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { components } from './api/generated';

export type User = components['schemas']['User'];
export type Project = components['schemas']['Project'];
type Session = components['schemas']['Session'] & { expiresAt: number };
export class RequestError extends Error { constructor(message: string, public status: number) { super(message); } }
type AuthValue = { user: User | null; request: <T>(path: string, options?: RequestInit) => Promise<T>; download: (path:string,name:string)=>Promise<void>; signIn: (email: string, password: string) => Promise<void>; logout: () => Promise<void>; canManage: boolean; isAdmin: boolean };
const Auth = createContext<AuthValue | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const request = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? '/api'}${path}`, { ...options,
      headers: { ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}), ...options.headers } });
    const body = response.status === 204 ? undefined : await response.json();
    if (!response.ok) {
      if (response.status === 401 && session) setSession(null);
      const retry = response.headers.get('Retry-After');
      throw new RequestError((body?.error?.message ?? 'Request failed.') + (retry ? ` Retry in ${retry} seconds.` : ''), response.status);
    }
    return body as T;
  }, [session]);
  const download=useCallback(async(path:string,name:string)=>{
    const response=await fetch(`${import.meta.env.VITE_API_BASE_URL??'/api'}${path}`,{headers:session?{Authorization:`Bearer ${session.accessToken}`}:{}});
    if(!response.ok){if(response.status===401)setSession(null);const error=await response.json();throw new RequestError(error?.error?.message??'Download failed.',response.status);}
    const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  },[session]);
  const signIn = useCallback(async (email: string, password: string) => {
    const result = await request<components['schemas']['Session']>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    setSession({ ...result, expiresAt: Date.now() + result.expiresIn * 1000 });
  }, [request]);
  const logout = useCallback(async () => {
    // Do not claim server logout succeeded if revocation could not be reached.
    await request('/auth/logout', { method: 'POST' });
    setSession(null);
  }, [request]);
  useEffect(() => {
    if (!session) return;
    const timeout = setTimeout(() => setSession(null), Math.max(0, session.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [session]);
  const value = useMemo(() => ({ user: session?.user ?? null, request, download, signIn, logout,
    canManage: ['admin', 'test-lead'].includes(session?.user.role ?? ''), isAdmin: session?.user.role === 'admin' }), [session, request, download, signIn, logout]);
  return <Auth.Provider value={value}>{children}</Auth.Provider>;
}
export function useAuth() { const value = useContext(Auth); if (!value) throw new Error('AuthProvider missing'); return value; }
const ProjectState = createContext<{ project: Project | null; setProject: (p: Project | null) => void } | null>(null);
export function ProjectProvider({ children }: { children: ReactNode }) {
  const [project, setProject] = useState<Project | null>(null);
  const value = useMemo(() => ({ project, setProject }), [project]);
  return <ProjectState.Provider value={value}>{children}</ProjectState.Provider>;
}
export function useProject() { const value = useContext(ProjectState); if (!value) throw new Error('ProjectProvider missing'); return value; }
const Theme = createContext({ theme: 'light' });
export function ThemeProvider({ children }: { children: ReactNode }) { return <Theme.Provider value={{ theme: 'light' }}>{children}</Theme.Provider>; }
export function useTheme() { return useContext(Theme); }
