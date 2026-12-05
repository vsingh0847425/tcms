import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth, useProject, type Project } from '../state';
import type { components } from '../api/generated';
export type TestCase=components['schemas']['TestCase'];
export type Suite=components['schemas']['Suite'];
export const priorities=['low','medium','high','critical'] as const;
export const types=['functional','integration','regression','smoke','ui','api'] as const;
export function useProjectInfo(id:string) {
  const {request}=useAuth();const {setProject}=useProject();const [project,setData]=useState<Project|null>(null);const [error,setError]=useState('');
  useEffect(()=>{const abort=new AbortController();setData(null);setProject(null);setError('');request<Project>(`/projects/${id}`,{signal:abort.signal}).then(p=>{if(!abort.signal.aborted){setData(p);setProject(p);}}).catch(e=>{if(!abort.signal.aborted)setError(e.message);});return()=>{abort.abort();setProject(null);};},[id,request,setProject]);
  return {project,error};
}
export function ProjectNav({id}:{id:string}) {return <nav className="project-nav" aria-label="Project navigation"><NavLink to={`/projects/${id}/dashboard`}>Dashboard</NavLink><NavLink end to={`/projects/${id}`}>Overview & team</NavLink><NavLink to={`/projects/${id}/testcases`}>Test cases</NavLink><NavLink to={`/projects/${id}/suites`}>Test suites</NavLink><NavLink to={`/projects/${id}/runs`}>Test runs</NavLink><NavLink to={`/projects/${id}/defects`}>Defects</NavLink><NavLink to={`/projects/${id}/schedules`}>Schedules</NavLink></nav>;}
export function Pagination({page,total,pageSize=25,onPage}:{page:number;total:number;pageSize?:number;onPage:(page:number)=>void}) {return <div className="pagination"><span>{total} records</span><button className="secondary" disabled={page<=1} onClick={()=>onPage(page-1)}>Previous</button><span>Page {page}</span><button className="secondary" disabled={page*pageSize>=total} onClick={()=>onPage(page+1)}>Next</button></div>;}
export function Assignee({projectId,value,onChange,emptyLabel='Unassigned'}:{projectId:string;value:string|null;onChange:(value:string|null)=>void;emptyLabel?:string}) {
  const {request}=useAuth();const [page,setPage]=useState(1);const [members,setMembers]=useState<components['schemas']['Member'][]>([]);const [total,setTotal]=useState(0);const [error,setError]=useState('');
  useEffect(()=>{const abort=new AbortController();request<components['schemas']['MemberPage']>(`/projects/${projectId}/members?page=${page}&pageSize=100`,{signal:abort.signal}).then(d=>{if(!abort.signal.aborted){setMembers(old=>page===1?d.items:[...old,...d.items.filter(m=>!old.some(v=>v.user.id===m.user.id))]);setTotal(d.total);}}).catch(e=>{if(!abort.signal.aborted)setError(e.message);});return()=>abort.abort();},[request,projectId,page]);
  const eligible=members.filter(m=>m.user.active && m.user.role!=='read-only');
  return <div><label>Assigned tester<select aria-label="Assigned tester" value={value??''} onChange={e=>onChange(e.target.value||null)}><option value="">{emptyLabel}</option>{value&&!eligible.some(m=>m.user.id===value)&&<option value={value}>Current assignee ({value})</option>}{eligible.map(m=><option key={m.user.id} value={m.user.id}>{m.user.name}</option>)}</select></label>{page*100<total&&<button type="button" className="secondary" onClick={()=>setPage(p=>p+1)}>Load more members</button>}{error&&<p role="alert" className="error">{error}</p>}</div>;
}
export function SuitePicker({projectId,value,onChange}:{projectId:string;value:string;onChange:(id:string,suite?:Suite)=>void}) {
  const {request}=useAuth();const [page,setPage]=useState(1);const [suites,setSuites]=useState<Suite[]>([]);const [total,setTotal]=useState(0);const [error,setError]=useState('');
  useEffect(()=>{const abort=new AbortController();request<components['schemas']['SuitePage']>(`/testsuites?projectId=${projectId}&page=${page}&pageSize=100`,{signal:abort.signal}).then(d=>{if(!abort.signal.aborted){setSuites(old=>page===1?d.items:[...old,...d.items.filter(s=>!old.some(o=>o.id===s.id))]);setTotal(d.total);}}).catch(e=>{if(!abort.signal.aborted)setError(e.message);});return()=>abort.abort();},[request,projectId,page]);
  return <div><label>Suite<select aria-label="Suite" value={value} onChange={e=>onChange(e.target.value,suites.find(s=>s.id===e.target.value))}><option value="">Select a suite</option>{suites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>{page*100<total&&<button type="button" className="secondary" onClick={()=>setPage(p=>p+1)}>Load more suites</button>}{error&&<p role="alert" className="error">{error}</p>}</div>;
}
