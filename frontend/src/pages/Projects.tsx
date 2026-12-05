import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, useProject, type Project } from '../state';
export default function Projects() {
  const { request, canManage } = useAuth(); const { setProject } = useProject();
  const [projects, setProjects] = useState<Project[]>([]); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [creating, setCreating] = useState(false); const [busy, setBusy] = useState(false); const [refresh, setRefresh] = useState(0);
  useEffect(() => { setProject(null); }, [setProject]);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true); setError('');
    request<{ items: Project[]; total: number }>(`/projects?page=${page}&pageSize=12`, { signal: abort.signal }).then(data => { if (!abort.signal.aborted) { setProjects(data.items); setTotal(data.total); } }).catch(e => { if (!abort.signal.aborted) setError(e.message); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [request, page, refresh]);
  const create = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try { await request('/projects', { method: 'POST', body: JSON.stringify({ name: data.get('name'), description: data.get('description'), version: data.get('version') }) }); setCreating(false); setPage(1); setRefresh(v => v+1); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }, [request]);
  return <><div className="page-heading"><div><p className="eyebrow">TEAM WORKSPACE</p><h1>Projects</h1><p>Choose a project to view its details and team.</p></div>{canManage && <button onClick={() => setCreating(v => !v)}>{creating ? 'Cancel' : 'Create project'}</button>}</div>
    {error && <p role="alert" className="error">{error}</p>}{creating && canManage && <section><h2>New project</h2><form onSubmit={create}><label>Project name<input name="name" required maxLength={200} /></label><label>Description<textarea name="description" maxLength={10000} /></label><label>Version<input name="version" maxLength={100} placeholder="1.0" /></label><button disabled={busy}>{busy ? 'Creating…' : 'Save project'}</button></form></section>}
    {loading ? <p role="status">Loading projects…</p> : projects.length ? <div className="grid">{projects.map(p => <article key={p.id}><div className="card-top"><span className={`badge ${p.status}`}>{p.status}</span><span>v{p.version || '—'}</span></div><h2><Link to={`/projects/${p.id}`}>{p.name}</Link></h2><p>{p.description || 'No description yet.'}</p><Link to={`/projects/${p.id}`}>Open project →</Link></article>)}</div> : !error && <section><h2>No projects yet</h2><p>{canManage ? 'Create your first project to get started.' : 'Ask a project manager to add you to a project.'}</p></section>}
    <div className="pagination"><span>{total} projects</span><button className="secondary" disabled={page===1 || loading} onClick={() => setPage(p => p-1)}>Previous</button><span>Page {page}</span><button className="secondary" disabled={page*12>=total || loading} onClick={() => setPage(p => p+1)}>Next</button></div>
  </>;
}
