import { useEffect, useState } from 'react';
import { useAuth, useProject, type User } from '../state';
import { Pager } from './ProjectDetails';
export default function Users() {
  const { request, user } = useAuth(); const { setProject } = useProject();
  const [users, setUsers] = useState<User[]>([]); const [page, setPage] = useState(1); const [total, setTotal] = useState(0); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true); const [refresh, setRefresh] = useState(0);
  useEffect(() => setProject(null), [setProject]);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true);
    request<{ items: User[]; total: number }>(`/users?page=${page}&pageSize=10`, { signal: abort.signal }).then(d => { if (!abort.signal.aborted) { setUsers(d.items); setTotal(d.total); } }).catch(e => { if (!abort.signal.aborted) setError(e.message); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [request, page, refresh]);
  async function update(target: User, changes: Partial<User>) {
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await request<User>(`/users/${target.id}`, { method: 'PATCH', body: JSON.stringify({ ...changes, revision: target.revision }) });
      setUsers(current => current.map(u => u.id === updated.id ? updated : u)); setNotice('User updated. Their existing sessions have been revoked.');
      if (updated.id === user?.id) await request('/auth/me');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <><div className="page-heading"><div><p className="eyebrow">ADMINISTRATION</p><h1>Users & access</h1><p>Manage global roles and account access. Project membership is managed separately.</p></div><button className="secondary" onClick={() => setRefresh(v => v+1)}>Reload users</button></div>
    {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    {loading ? <p role="status">Loading users…</p> : <section className="table-scroll"><table><thead><tr><th>User</th><th>Email</th><th>Role</th><th>Account</th></tr></thead><tbody>{users.map(u => <tr key={u.id}><td>{u.name}{u.id===user?.id && ' (you)'}</td><td>{u.email}</td><td><select aria-label={`Role for ${u.name}`} value={u.role} disabled={busy} onChange={e => { if (window.confirm(`Change ${u.name}'s role? Existing sessions will end.`)) void update(u, { role: e.target.value as User['role'] }); }}>{['admin','test-lead','tester','read-only'].map(role => <option key={role}>{role}</option>)}</select></td><td><button className="secondary" disabled={busy} onClick={() => { if (window.confirm(`${u.active?'Deactivate':'Activate'} ${u.name}?`)) void update(u, { active: !u.active }); }}>{u.active ? 'Deactivate' : 'Activate'}</button></td></tr>)}</tbody></table></section>}
    <Pager page={page} total={total} setPage={setPage} />
  </>;
}
