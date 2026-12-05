import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth, useProject, type Project } from '../state';
import type { components } from '../api/generated';
import { ProjectNav } from './test-shared';
type Member = components['schemas']['Member'];
type Candidate = components['schemas']['Candidate'];
type Audit = components['schemas']['Audit'];
export default function ProjectDetails() { const { id } = useParams(); return <Details key={id} id={id!} />; }
function Details({ id }: { id: string }) {
  const { request, canManage } = useAuth(); const { setProject } = useProject();
  const [project, setData] = useState<Project | null>(null); const [members, setMembers] = useState<Member[]>([]);
  const [memberPage, setMemberPage] = useState(1); const [memberTotal, setMemberTotal] = useState(0);
  const [refresh, setRefresh] = useState(0); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(''); const [candidates, setCandidates] = useState<Candidate[]>([]); const [candidatePage, setCandidatePage] = useState(1); const [candidateTotal, setCandidateTotal] = useState(0);
  const [audit, setAudit] = useState<Audit[]>([]); const [auditPage, setAuditPage] = useState(1); const [auditTotal, setAuditTotal] = useState(0); const [showAudit, setShowAudit] = useState(false);
  useEffect(() => { setProject(null); return () => setProject(null); }, [setProject]);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true);
    request<Project>(`/projects/${id}`, { signal: abort.signal }).then(p => { if (!abort.signal.aborted) { setData(p); setProject(p); } }).catch(e => { if (!abort.signal.aborted) { setData(null); setProject(null); setError(e.message); } }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [id, request, refresh, setProject]);
  useEffect(() => {
    const abort = new AbortController();
    request<{ items: Member[]; total: number }>(`/projects/${id}/members?page=${memberPage}&pageSize=10`, { signal: abort.signal }).then(data => { if (!abort.signal.aborted) { setMembers(data.items); setMemberTotal(data.total); } }).catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [id, request, refresh, memberPage]);
  useEffect(() => {
    if (!canManage || search.length < 2) { setCandidates([]); setCandidateTotal(0); return; }
    const abort = new AbortController();
    request<{ items: Candidate[]; total: number }>(`/projects/${id}/member-candidates?q=${encodeURIComponent(search)}&page=${candidatePage}&pageSize=10`, { signal: abort.signal }).then(d => { if (!abort.signal.aborted) { setCandidates(d.items); setCandidateTotal(d.total); } }).catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [id, request, search, candidatePage, canManage, refresh]);
  useEffect(() => {
    if (!canManage || !showAudit) return;
    const abort = new AbortController();
    request<{ items: Audit[]; total: number }>(`/projects/${id}/audit-events?page=${auditPage}&pageSize=10`, { signal: abort.signal }).then(d => { if (!abort.signal.aborted) { setAudit(d.items); setAuditTotal(d.total); } }).catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [id, request, showAudit, auditPage, canManage, refresh]);
  async function mutate(path: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('');
    try { await request(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setRefresh(v => v+1); setNotice('Changes saved.'); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void mutate(`/projects/${id}`, 'PATCH', { name: data.get('name'), description: data.get('description'), version: data.get('version'), status: data.get('status'), revision: project!.revision });
  }
  return <><ProjectNav id={id}/><Link to="/projects">← All projects</Link>{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    {loading && !project ? <p role="status">Loading project…</p> : project && <>
      <div className="page-heading"><div><h1>{project.name}</h1><p>{project.description || 'No description yet.'}</p></div><span className={`badge ${project.status}`}>{project.status}</span></div>
      {project.status === 'archived' && <p className="notice">This project is archived. Its history remains available; a manager can reactivate it.</p>}
      {canManage ? <section><div className="section-heading"><h2>Project settings</h2><button className="secondary" disabled={busy} onClick={() => { setError(''); setRefresh(v => v+1); }}>Reload saved data</button></div>
        <form key={`${project.id}-${project.revision}`} onSubmit={save}><label>Project name<input name="name" defaultValue={project.name} required maxLength={200} /></label><label>Description<textarea name="description" defaultValue={project.description} maxLength={10000} /></label><div className="form-grid"><label>Version<input name="version" defaultValue={project.version} maxLength={100} /></label><label>Status<select name="status" defaultValue={project.status}><option value="active">Active</option><option value="archived">Archived</option></select></label></div><button disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></form>
      </section> : <section><h2>Project details</h2><p>Version: {project.version || '—'}</p><p>Your role permits viewing this project. Management controls are available to admins and test leads.</p></section>}
      <section><h2>Team members</h2><div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th>{canManage && <th>Membership</th>}</tr></thead><tbody>{members.map(m => <tr key={m.user.id}><td>{m.user.name}{!m.user.active && ' (inactive)'}</td><td>{m.user.email}</td><td><span className="badge">{m.user.role}</span></td>{canManage && <td><button disabled={busy} className="secondary danger" aria-label={`Remove ${m.user.name}`} onClick={() => { if (window.confirm(`Remove ${m.user.name} from this project? Pending assignments will be cleared.`)) void mutate(`/projects/${id}/members/${m.user.id}`, 'DELETE'); }}>Remove</button></td>}</tr>)}</tbody></table></div>
        <Pager page={memberPage} total={memberTotal} setPage={setMemberPage} />
        {canManage && <><h3>Add a team member</h3><form className="inline-form" onSubmit={e => { e.preventDefault(); setCandidatePage(1); setSearch(String(new FormData(e.currentTarget).get('search')).trim()); }}><label>Search by name or email<input name="search" minLength={2} required maxLength={200} /></label><button>Search accounts</button></form>
          {search && <><ul className="candidate-list">{candidates.map(c => <li key={c.id}><span>{c.name}<small>{c.email}</small></span><button className="secondary" disabled={busy} onClick={() => void mutate(`/projects/${id}/members`, 'POST', { userId: c.id })}>Add member</button></li>)}</ul>{!candidates.length && <p>No matching available accounts.</p>}<Pager page={candidatePage} total={candidateTotal} setPage={setCandidatePage} /></>}
        </>}
      </section>
      {canManage && <section><button className="secondary" onClick={() => setShowAudit(v => !v)}>{showAudit ? 'Hide' : 'View'} audit history</button>{showAudit && <><ul className="audit-list">{audit.map(a => <li key={a.id}><strong>{a.action}</strong><span>{new Date(a.createdAt).toLocaleString()}</span></li>)}</ul><Pager page={auditPage} total={auditTotal} setPage={setAuditPage} /></>}</section>}
    </>}
  </>;
}
export function Pager({ page, total, setPage }: { page: number; total: number; setPage: (page: number) => void }) { return <div className="pagination"><span>{total} records</span><button className="secondary" disabled={page<=1} onClick={() => setPage(page-1)}>Previous</button><span>Page {page}</span><button className="secondary" disabled={page*10>=total} onClick={() => setPage(page+1)}>Next</button></div>; }
