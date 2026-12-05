import {useEffect,useState} from 'react';
import {useAuth} from '../state';
import {Pagination} from './test-shared';
import type {components} from '../api/generated';
export default function ExecutionHistory({projectId,caseId,runItemId,version=0}:{projectId:string;caseId?:string;runItemId?:string;version?:number}){
  const {request}=useAuth();const [page,setPage]=useState(1);const [data,setData]=useState<components['schemas']['ExecutionPage']>();const [error,setError]=useState('');
  useEffect(()=>{const abort=new AbortController();setError('');request<components['schemas']['ExecutionPage']>(`/testexecutions?projectId=${projectId}&page=${page}${caseId?`&caseId=${caseId}`:''}${runItemId?`&runItemId=${runItemId}`:''}`,{signal:abort.signal}).then(d=>{if(!abort.signal.aborted)setData(d);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);});return()=>abort.abort();},[projectId,caseId,runItemId,page,request,version]);
  return <div>{error&&<p role="alert" className="error">{error}</p>}{!data?<p role="status">Loading history…</p>:<>{data.items.length?<ol className="history-list">{data.items.map(e=><li key={e.id}><span className={`badge outcome-${e.outcome}`}>{e.outcome}</span> <time>{new Date(e.executedAt).toLocaleString()}</time><small>Attempt {e.attemptNumber}</small><p className="preserve-text">{e.actualResult||'No notes.'}</p>{e.correctionReason&&<p><strong>Correction:</strong> {e.correctionReason}</p>}</li>)}</ol>:<p>No execution history yet.</p>}<Pagination page={page} total={data.total} onPage={setPage}/></>}</div>;
}
