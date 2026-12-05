import {Router,type Request,type Response} from 'express';
import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient,QueryResultRow} from 'pg';
import type {Dependencies} from './phase3.js';
import type {Services} from './test-management.js';
import {ApiError,type Principal} from './security.js';
import {validateAttachment,writePrivateFile,attachmentPath,removeUnreferencedFile} from './attachments.js';

const fail=(status:number,code:string,message:string):never=>{throw new ApiError(status,code,message);};
const executor=(p:Principal)=>{if(p.role==='read-only')fail(403,'FORBIDDEN','Execution permission is required.');};
const pageInfo=(req:Request)=>({page:Number(req.query.page??1),pageSize:Number(req.query.pageSize??25)});
const canonical=(value:unknown):string=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(',')}}`:JSON.stringify(value);
const executionJson=(e:QueryResultRow)=>({id:e.id,runItemId:e.run_item_id,attemptNumber:e.attempt_number,outcome:e.outcome,actualResult:e.actual_result,executedBy:e.executed_by,executedAt:e.executed_at,correctionReason:e.correction_reason});
const attachmentJson=(a:QueryResultRow)=>({id:a.id,runItemId:a.run_item_id,executionId:a.execution_id,originalName:a.original_name,mimeType:a.mime_type,size:a.size_bytes,uploaderId:a.uploader_id,createdAt:a.created_at});
const defectJson=(d:QueryResultRow)=>({id:d.id,projectId:d.project_id,failedExecutionId:d.failed_execution_id,title:d.title,description:d.description,severity:d.severity,status:d.status,reporterId:d.reporter_id,revision:d.revision,createdAt:d.created_at,updatedAt:d.updated_at});
const latestJoin='LEFT JOIN LATERAL (SELECT * FROM test_executions e WHERE e.run_item_id=i.id ORDER BY e.attempt_number DESC LIMIT 1) latest ON true';
const runSelect=`r.*,
 (SELECT jsonb_build_object('total',count(*),'completed',count(latest.id),'pass',count(*) FILTER(WHERE latest.outcome='pass'),'fail',count(*) FILTER(WHERE latest.outcome='fail'),'blocked',count(*) FILTER(WHERE latest.outcome='blocked'),'skipped',count(*) FILTER(WHERE latest.outcome='skipped'),'pending',count(*) FILTER(WHERE latest.id IS NULL)) FROM test_run_items i ${latestJoin} WHERE i.run_id=r.id) AS summary,
 (SELECT COALESCE(jsonb_agg(progress),'[]'::jsonb) FROM (SELECT i.assignee_id AS "assigneeId",COALESCE(u.name,'Unassigned') AS name,count(*)::int AS assigned,count(latest.id)::int AS completed FROM test_run_items i LEFT JOIN users u ON u.id=i.assignee_id ${latestJoin} WHERE i.run_id=r.id GROUP BY i.assignee_id,u.name ORDER BY u.name NULLS LAST,i.assignee_id) progress) AS tester_progress`;
const runJson=(r:QueryResultRow)=>({id:r.id,projectId:r.project_id,suiteId:r.suite_id,title:r.title,startedBy:r.started_by,state:r.state,startedAt:r.started_at,completedAt:r.completed_at,total:r.summary.total,completed:r.summary.completed,outcomes:{pass:r.summary.pass,fail:r.summary.fail,blocked:r.summary.blocked,skipped:r.summary.skipped,pending:r.summary.pending},testerProgress:r.tester_progress});
const itemJson=(i:QueryResultRow)=>({id:i.id,runId:i.run_id,caseId:i.case_id,assigneeId:i.assignee_id,position:i.position,snapshot:i.snapshot,revision:i.revision,status:i.outcome??'pending',latestExecutionId:i.latest_id??null,lastExecutedBy:i.executed_by??null});

export async function createRunSnapshot(db:PoolClient,p:Principal,b:{projectId:string;suiteId?:string;caseId?:string}){
  let title:string;let where:string;let args:unknown[];let order:string;
  if(b.suiteId){const s=(await db.query('SELECT * FROM test_suites WHERE id=$1 AND project_id=$2',[b.suiteId,b.projectId])).rows[0];if(!s)fail(404,'NOT_FOUND','Suite not found in this project.');if(s.deleted_at)fail(409,'DELETED','This suite has been deleted.');title=s.name;where='c.project_id=$1 AND c.deleted_at IS NULL AND sc.suite_id=$2';args=[b.projectId,b.suiteId];order='sc.position';}
  else{const c=(await db.query('SELECT * FROM test_cases WHERE id=$1 AND project_id=$2',[b.caseId,b.projectId])).rows[0];if(!c)fail(404,'NOT_FOUND','Case not found in this project.');if(c.deleted_at)fail(409,'DELETED','This case has been deleted.');title=c.title;where='c.project_id=$1 AND c.id=$2 AND c.deleted_at IS NULL';args=[b.projectId,b.caseId];order='c.id';}
  const cases=(await db.query(`SELECT c.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('position',s.position,'action',s.action,'expectedResult',s.expected_result) ORDER BY s.position) FROM test_steps s WHERE s.test_case_id=c.id),'[]'::jsonb) AS steps,COALESCE((SELECT jsonb_agg(t.name ORDER BY t.name) FROM test_case_tags ct JOIN tags t ON t.id=ct.tag_id WHERE ct.case_id=c.id),'[]'::jsonb) AS tags FROM test_cases c ${b.suiteId?'JOIN test_suite_cases sc ON sc.case_id=c.id':''} WHERE ${where} ORDER BY ${order}`,args)).rows;
  if(!cases.length)fail(409,'EMPTY_SUITE','Add cases before starting this suite.');if(cases.length>10000)fail(409,'RUN_LIMIT','A run may contain at most 10,000 cases.');
  if(cases.some(c=>!c.steps.length||c.steps.some((s:any,n:number)=>s.position!==n+1)))fail(409,'INVALID_DEFINITION','Each case must have contiguous test steps before execution.');
  const runId=randomUUID();await db.query('INSERT INTO test_runs(id,project_id,suite_id,started_by,title) VALUES($1,$2,$3,$4,$5)',[runId,b.projectId,b.suiteId??null,p.id,title]);
  const entries=cases.map((c,n)=>({id:randomUUID(),case_id:c.id,assignee_id:c.default_assignee_id,position:n+1,snapshot:{title:c.title,description:c.description,priority:c.priority,type:c.type,preconditions:c.preconditions,postconditions:c.postconditions,steps:c.steps,tags:c.tags,assigneeId:c.default_assignee_id,caseRevision:c.revision}}));
  await db.query('INSERT INTO test_run_items(id,project_id,run_id,case_id,assignee_id,position,snapshot) SELECT x.id,$1,$2,x.case_id,x.assignee_id,x.position,x.snapshot FROM jsonb_to_recordset($3::jsonb) AS x(id uuid,case_id uuid,assignee_id uuid,position integer,snapshot jsonb)',[b.projectId,runId,JSON.stringify(entries)]);
  await db.query('UPDATE projects SET analytics_generation=analytics_generation+1 WHERE id=$1',[b.projectId]);
  return {runId,caseCount:entries.length};
}

export function executionRoutes({pool,config}:Dependencies,{scope,transaction,audit}:Services){
  const router=Router();
  async function writable(db:PoolClient,p:Principal,id:string){const project=await scope(db,p,id,true);executor(p);if(project.status!=='active')fail(409,'PROJECT_ARCHIVED','Reactivate this project before recording execution data.');}
  async function run(db:Pool|PoolClient,p:Principal,id:string,write=false){const r=(await db.query('SELECT * FROM test_runs WHERE id=$1',[id])).rows[0];if(!r)fail(404,'NOT_FOUND','Run not found.');if(write)await writable(db as PoolClient,p,r.project_id);else await scope(db,p,r.project_id);return r;}
  async function item(db:Pool|PoolClient,p:Principal,id:string,runId?:string,write=false){const i=(await db.query('SELECT * FROM test_run_items WHERE id=$1',[id])).rows[0];if(!i||(runId&&i.run_id!==runId))fail(404,'NOT_FOUND','Run item not found.');await run(db,p,i.run_id,write);return i;}
  async function getRun(db:Pool|PoolClient,id:string){return runJson((await db.query(`SELECT ${runSelect} FROM test_runs r WHERE r.id=$1`,[id])).rows[0]);}
  async function getItem(db:Pool|PoolClient,id:string){return itemJson((await db.query(`SELECT i.*,latest.id AS latest_id,latest.outcome,latest.executed_by FROM test_run_items i ${latestJoin} WHERE i.id=$1`,[id])).rows[0]);}
  async function bump(db:PoolClient,id:string){await db.query('UPDATE projects SET analytics_generation=analytics_generation+1 WHERE id=$1',[id]);}
  async function retry(db:PoolClient,req:Request,p:Principal,operation:string,work:()=>Promise<unknown>){
    const key=req.get('Idempotency-Key')!;const hash=createHash('sha256').update(canonical(req.body)).digest('hex');
    await db.query('DELETE FROM idempotency_records WHERE user_id=$1 AND operation=$2 AND key=$3 AND expires_at<=now()',[p.id,operation,key]);
    const prior=(await db.query('SELECT * FROM idempotency_records WHERE user_id=$1 AND operation=$2 AND key=$3',[p.id,operation,key])).rows[0];
    if(prior){if(prior.request_hash!==hash)fail(409,'IDEMPOTENCY_CONFLICT','This retry key belongs to a different request.');return prior.response_body;}
    const result=await work();await db.query("INSERT INTO idempotency_records(user_id,operation,key,request_hash,response_status,response_body,expires_at) VALUES($1,$2,$3,$4,201,$5,now()+interval '24 hours')",[p.id,operation,key,hash,JSON.stringify(result)]);return result;
  }
  async function paginate(req:Request,from:string,where:string,args:unknown[],select:string,order:string,map:(r:QueryResultRow)=>unknown){const {page,pageSize}=pageInfo(req);const total=(await pool.query(`SELECT count(*)::int AS n FROM ${from} WHERE ${where}`,args)).rows[0].n;const rows=await pool.query(`SELECT ${select} FROM ${from} WHERE ${where} ORDER BY ${order} LIMIT $${args.length+1} OFFSET $${args.length+2}`,[...args,pageSize,(page-1)*pageSize]);return {items:rows.rows.map(map),page,pageSize,total};}
  async function executionLink(db:PoolClient,itemId:string,executionId?:string){if(executionId&&!(await db.query('SELECT 1 FROM test_executions WHERE id=$1 AND run_item_id=$2',[executionId,itemId])).rowCount)fail(404,'NOT_FOUND','Execution not found for this item.');}
  router.post('/testruns',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{
    const b=req.body;await writable(db,p,b.projectId);
    return retry(db,req,p,'createRun',async()=>{
      const {runId,caseCount}=await createRunSnapshot(db,p,b);
      await audit(db,res,'run.create','test_run',runId,b.projectId,{caseCount});return getRun(db,runId);
    });
  }));});
  router.get('/testruns',async(req,res)=>{const projectId=String(req.query.projectId);await scope(pool,res.locals.principal,projectId);const args:unknown[]=[projectId];let where='r.project_id=$1';if(req.query.suiteId){const s=(await pool.query('SELECT project_id FROM test_suites WHERE id=$1',[req.query.suiteId])).rows[0];if(!s||s.project_id!==projectId)fail(404,'NOT_FOUND','Suite not found in this project.');args.push(req.query.suiteId);where+=' AND r.suite_id=$2';}res.json(await paginate(req,'test_runs r',where,args,runSelect,'r.started_at DESC,r.id',runJson));});
  router.get('/testruns/:id',async(req,res)=>{await run(pool,res.locals.principal,String(req.params.id));res.json(await getRun(pool,String(req.params.id)));});
  router.get('/testruns/:id/items',async(req,res)=>{await run(pool,res.locals.principal,String(req.params.id));res.json(await paginate(req,`test_run_items i ${latestJoin}`,'i.run_id=$1',[req.params.id],'i.*,latest.id AS latest_id,latest.outcome,latest.executed_by','i.position',itemJson));});
  router.put('/testruns/:id/items/:itemId/assignment',async(req,res)=>{res.json(await transaction(req,res,async(db,p)=>{
    const i=await item(db,p,String(req.params.itemId),String(req.params.id),true);if(!['admin','test-lead'].includes(p.role))fail(403,'FORBIDDEN','A project manager must assign run items.');
    if(i.revision!==req.body.revision)fail(409,'REVISION_CONFLICT','Reload this item before assigning it.');if((await db.query('SELECT 1 FROM test_executions WHERE run_item_id=$1',[i.id])).rowCount)fail(409,'COMPLETED_ITEM','Assignments are retained once a result is recorded.');
    const id=req.body.assigneeId;if(id&&!(await db.query("SELECT 1 FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND u.id=$2 AND u.active AND u.role<>'read-only'",[i.project_id,id])).rowCount)fail(400,'INVALID_ASSIGNEE','Choose an active executor in this project.');
    await db.query('UPDATE test_run_items SET assignee_id=$2,revision=revision+1 WHERE id=$1',[i.id,id]);await bump(db,i.project_id);await audit(db,res,'run.assign','test_run_item',i.id,i.project_id,{assigneeId:id});return getItem(db,i.id);
  }));});
  router.post('/testexecutions',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{
    const i=await item(db,p,req.body.runItemId,undefined,true);
    return retry(db,req,p,'recordExecution',async()=>{
      if(i.revision!==req.body.revision)fail(409,'REVISION_CONFLICT','This item has changed. Reload it before submitting.');
      const prior=(await db.query('SELECT * FROM test_executions WHERE run_item_id=$1 ORDER BY attempt_number DESC LIMIT 1',[i.id])).rows[0];
      if(prior&&p.role==='tester'&&prior.executed_by!==p.id)fail(403,'FORBIDDEN','Only the latest executor or a manager can correct this result.');
      const reason=req.body.correctionReason?.trim();if(prior?!reason:req.body.correctionReason!==undefined)fail(400,'INVALID_CORRECTION','A correction requires a reason; first results must omit it.');
      const e=(await db.query('INSERT INTO test_executions(id,project_id,run_item_id,attempt_number,outcome,actual_result,executed_by,correction_reason,executed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()) RETURNING *',[randomUUID(),i.project_id,i.id,(prior?.attempt_number??0)+1,req.body.outcome,req.body.actualResult,p.id,reason??null])).rows[0];
      await db.query('UPDATE test_run_items SET revision=revision+1 WHERE id=$1',[i.id]);
      await db.query("UPDATE test_runs SET state='completed',completed_at=COALESCE(completed_at,clock_timestamp()) WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM test_run_items i WHERE i.run_id=$1 AND NOT EXISTS(SELECT 1 FROM test_executions e WHERE e.run_item_id=i.id))",[i.run_id]);
      await bump(db,i.project_id);await audit(db,res,prior?'execution.correct':'execution.record','test_execution',e.id,i.project_id,{outcome:e.outcome,runItemId:i.id});return executionJson(e);
    });
  }));});
  router.get('/testexecutions',async(req,res)=>{
    const projectId=String(req.query.projectId);await scope(pool,res.locals.principal,projectId);const args:unknown[]=[projectId];const where=['e.project_id=$1'];
    for(const [param,column,table]of [['caseId','i.case_id','test_cases'],['runId','i.run_id','test_runs'],['runItemId','i.id','test_run_items']])if(req.query[param]){if(!(await pool.query(`SELECT 1 FROM ${table} WHERE id=$1 AND project_id=$2`,[req.query[param],projectId])).rowCount)fail(404,'NOT_FOUND','History resource not found in this project.');args.push(req.query[param]);where.push(`${column}=$${args.length}`);}
    res.json(await paginate(req,'test_executions e JOIN test_run_items i ON i.id=e.run_item_id',where.join(' AND '),args,'e.*','e.executed_at DESC,e.attempt_number DESC,e.id',executionJson));
  });
  const commentJson=(c:QueryResultRow)=>({id:c.id,runItemId:c.run_item_id,executionId:c.execution_id,body:c.body,authorId:c.author_id,createdAt:c.created_at});
  router.get('/testruns/:id/items/:itemId/comments',async(req,res)=>{const i=await item(pool,res.locals.principal,String(req.params.itemId),String(req.params.id));res.json(await paginate(req,'execution_comments','run_item_id=$1',[i.id],'*','created_at DESC,id',commentJson));});
  router.post('/testruns/:id/items/:itemId/comments',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{const i=await item(db,p,String(req.params.itemId),String(req.params.id),true);if(!req.body.body.trim())fail(400,'EMPTY_COMMENT','Enter a comment.');await executionLink(db,i.id,req.body.executionId);const c=(await db.query('INSERT INTO execution_comments(id,run_item_id,execution_id,author_id,body) VALUES($1,$2,$3,$4,$5) RETURNING *',[randomUUID(),i.id,req.body.executionId??null,p.id,req.body.body.trim()])).rows[0];await audit(db,res,'execution.comment','execution_comment',c.id,i.project_id);return commentJson(c);}));});
  router.get('/testruns/:id/items/:itemId/attachments',async(req,res)=>{const i=await item(pool,res.locals.principal,String(req.params.itemId),String(req.params.id));res.json(await paginate(req,'attachments','run_item_id=$1',[i.id],'*','created_at DESC,id',attachmentJson));});
  router.post('/testruns/:id/items/:itemId/attachments',async(req,res)=>{
    const files=req.files as Express.Multer.File[]|undefined;if(!files||files.length!==1||files[0].fieldname!=='file')throw new ApiError(400,'FILE_REQUIRED','Upload exactly one file using the file field.');
    const checked=await validateAttachment(files[0]);const key=randomUUID();let written=false;
    try{const result=await transaction(req,res,async(db,p)=>{const i=await item(db,p,String(req.params.itemId),String(req.params.id),true);await executionLink(db,i.id,req.body.executionId);const count=(await db.query('SELECT count(*)::int AS n FROM attachments WHERE run_item_id=$1',[i.id])).rows[0].n;if(count>=10)fail(409,'ATTACHMENT_LIMIT','This run item already has 10 attachments.');
      await writePrivateFile(config.uploadDir,key,checked.data);written=true;
      const a=(await db.query('INSERT INTO attachments(id,run_item_id,execution_id,uploader_id,storage_key,original_name,mime_type,size_bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[randomUUID(),i.id,req.body.executionId??null,p.id,key,checked.name,checked.mime,checked.data.length])).rows[0];await audit(db,res,'attachment.add','attachment',a.id,i.project_id);return attachmentJson(a);
    });res.status(201).json(result);}catch(error){if(written)await removeUnreferencedFile(pool,config.uploadDir,key);throw error;}
  });
  router.get('/attachments/:id/download',async(req,res,next)=>{const a=(await pool.query('SELECT * FROM attachments WHERE id=$1',[req.params.id])).rows[0];if(!a)fail(404,'NOT_FOUND','Attachment not found.');await item(pool,res.locals.principal,a.run_item_id);let path:string;try{path=await attachmentPath(config.uploadDir,a.storage_key);}catch{throw new ApiError(404,'FILE_UNAVAILABLE','The attachment file is unavailable.');}res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.type(a.mime_type);res.download(path,a.original_name,error=>{if(error&&!res.headersSent)next(new ApiError(404,'FILE_UNAVAILABLE','The attachment file is unavailable.'));});});
  router.post('/defects',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{const e=(await db.query('SELECT * FROM test_executions WHERE id=$1',[req.body.failedExecutionId])).rows[0];if(!e)fail(404,'NOT_FOUND','Failed execution not found.');await writable(db,p,e.project_id);if(e.outcome!=='fail')fail(409,'NOT_FAILED','A defect must reference a failed execution.');if(!req.body.title.trim())fail(400,'INVALID_TITLE','Enter a defect title.');const d=(await db.query('INSERT INTO defects(id,project_id,failed_execution_id,title,description,severity,reporter_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[randomUUID(),e.project_id,e.id,req.body.title.trim(),req.body.description,req.body.severity,p.id])).rows[0];await bump(db,e.project_id);await audit(db,res,'defect.create','defect',d.id,e.project_id);return defectJson(d);}));});
  router.get('/defects',async(req,res)=>{await scope(pool,res.locals.principal,String(req.query.projectId));res.json(await paginate(req,'defects','project_id=$1'+(req.query.status?' AND status=$2':''),req.query.status?[req.query.projectId,req.query.status]:[req.query.projectId],'*','created_at DESC,id',defectJson));});
  router.get('/defects/:id',async(req,res)=>{const d=(await pool.query('SELECT * FROM defects WHERE id=$1',[req.params.id])).rows[0];if(!d)fail(404,'NOT_FOUND','Defect not found.');await scope(pool,res.locals.principal,d.project_id);res.json(defectJson(d));});
  router.patch('/defects/:id',async(req,res)=>{res.json(await transaction(req,res,async(db,p)=>{const d=(await db.query('SELECT * FROM defects WHERE id=$1',[req.params.id])).rows[0];if(!d)fail(404,'NOT_FOUND','Defect not found.');await writable(db,p,d.project_id);if(p.role==='tester'&&d.reporter_id!==p.id)fail(403,'FORBIDDEN','Only the reporter or a manager may update this defect.');if(d.revision!==req.body.revision)fail(409,'REVISION_CONFLICT','Reload the defect before saving.');const status=req.body.status??d.status;const transitions:Record<string,string[]>={open:['in_progress','resolved'],in_progress:['resolved'],resolved:['closed','open'],closed:['open']};if(status!==d.status&&!transitions[d.status].includes(status))fail(409,'INVALID_TRANSITION','This defect status transition is not allowed.');const title=req.body.title?.trim()??d.title;if(!title)fail(400,'INVALID_TITLE','Enter a defect title.');const changed=(await db.query('UPDATE defects SET title=$2,description=$3,severity=$4,status=$5,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *',[d.id,title,req.body.description??d.description,req.body.severity??d.severity,status])).rows[0];await bump(db,d.project_id);await audit(db,res,'defect.update','defect',d.id,d.project_id,{status});return defectJson(changed);}));});
  return router;
}
