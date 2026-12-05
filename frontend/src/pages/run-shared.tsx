import {useCallback,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useAuth} from '../state';
import type {components} from '../api/generated';
export type Run=components['schemas']['Run'];
export type RunItem=components['schemas']['RunItem'];
export function useCommand(){const {request}=useAuth();const retry=useRef<{signature:string;key:string}|null>(null);return useCallback(async<T,>(path:string,body:unknown)=>{const signature=path+JSON.stringify(body);if(retry.current?.signature!==signature)retry.current={signature,key:crypto.randomUUID()};const result=await request<T>(path,{method:'POST',headers:{'Idempotency-Key':retry.current.key},body:JSON.stringify(body)});retry.current=null;return result;},[request]);}
export function StartRun({projectId,caseId,suiteId}:{projectId:string;caseId?:string;suiteId?:string}){const command=useCommand();const navigate=useNavigate();const [busy,setBusy]=useState(false);const [error,setError]=useState('');async function start(){setBusy(true);setError('');try{const run=await command<Run>('/testruns',{projectId,...(caseId?{caseId}:{suiteId})});navigate(`/projects/${projectId}/runs/${run.id}`);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}return <div><button disabled={busy} onClick={()=>void start()}>{busy?'Starting…':suiteId?'Execute suite':'Execute case'}</button>{error&&<p role="alert" className="error">{error}</p>}</div>;}
