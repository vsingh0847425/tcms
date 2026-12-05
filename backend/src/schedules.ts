import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {Services} from './test-management.js';
import {ApiError,type Principal} from './security.js';
import {createRunSnapshot} from './execution.js';
const json=(r:any)=>({id:r.id,projectId:r.project_id,suiteId:r.suite_id,suiteName:r.suite_name,createdBy:r.created_by,nextRunAt:r.next_run_at,recurrence:r.recurrence,state:r.state,revision:r.revision,lastRunId:r.last_run_id,lastError:r.last_error});
const select='SELECT s.*,t.name AS suite_name FROM run_schedules s JOIN test_suites t ON t.id=s.suite_id';
export function scheduleRoutes(pool:Pool,{scope,transaction,audit}:Services){
 const router=Router();
 const manager=(p:Principal)=>{if(!['admin','test-lead'].includes(p.role))throw new ApiError(403,'FORBIDDEN','A project manager is required.');};
 router.get('/schedules',async(req,res)=>{await scope(pool,res.locals.principal,String(req.query.projectId));const page=Number(req.query.page??1),pageSize=Number(req.query.pageSize??25);const total=(await pool.query('SELECT count(*)::int AS n FROM run_schedules WHERE project_id=$1',[req.query.projectId])).rows[0].n;const rows=await pool.query(select+' WHERE s.project_id=$1 ORDER BY s.next_run_at DESC,s.id LIMIT $2 OFFSET $3',[req.query.projectId,pageSize,(page-1)*pageSize]);res.json({page,pageSize,total,items:rows.rows.map(json)});});
 router.post('/schedules',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{manager(p);const b=req.body;const project=await scope(db,p,b.projectId,true);if(project.status!=='active')throw new ApiError(409,'PROJECT_ARCHIVED','Reactivate the project before scheduling.');if(new Date(b.nextRunAt).getTime()<=Date.now())throw new ApiError(400,'INVALID_TIME','Choose a future time.');const suite=(await db.query('SELECT * FROM test_suites WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL',[b.suiteId,b.projectId])).rows[0];if(!suite)throw new ApiError(404,'NOT_FOUND','Suite not found.');if(!(await db.query('SELECT 1 FROM test_suite_cases WHERE suite_id=$1 LIMIT 1',[suite.id])).rowCount)throw new ApiError(409,'EMPTY_SUITE','Add cases before scheduling this suite.');if((await db.query("SELECT count(*)::int AS n FROM run_schedules WHERE project_id=$1 AND state='active'",[project.id])).rows[0].n>=100)throw new ApiError(409,'SCHEDULE_LIMIT','A project can have at most 100 active schedules.');const id=randomUUID();await db.query('INSERT INTO run_schedules(id,project_id,suite_id,created_by,next_run_at,recurrence) VALUES($1,$2,$3,$4,$5,$6)',[id,b.projectId,b.suiteId,p.id,b.nextRunAt,b.recurrence]);await audit(db,res,'schedule.create','run_schedule',id,b.projectId);return json((await db.query(select+' WHERE s.id=$1',[id])).rows[0]);}));});
 router.post('/schedules/:id/cancel',async(req,res)=>{res.json(await transaction(req,res,async(db,p)=>{manager(p);const row=(await db.query(select+' WHERE s.id=$1',[req.params.id])).rows[0];if(!row)throw new ApiError(404,'NOT_FOUND','Schedule not found.');await scope(db,p,row.project_id,true);if(row.revision!==req.body.revision||row.state!=='active')throw new ApiError(409,'REVISION_CONFLICT','Reload this schedule before cancelling.');await db.query("UPDATE run_schedules SET state='cancelled',revision=revision+1 WHERE id=$1",[row.id]);await audit(db,res,'schedule.cancel','run_schedule',row.id,row.project_id);return json((await db.query(select+' WHERE s.id=$1',[row.id])).rows[0]);}));});
 return router;
}
// Same authorization gate as interactive mutations: safe across multiple API processes.
export async function processDueSchedules(pool:Pool,now=new Date(),limit=20){
 let processed=0;
 for(let n=0;n<limit;n++){
  const db=await pool.connect();try{
   await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('tcms:authorization'))");
   const s=(await db.query("SELECT * FROM run_schedules WHERE state='active' AND next_run_at<=$1 ORDER BY next_run_at,id LIMIT 1 FOR UPDATE",[now])).rows[0];if(!s){await db.query('COMMIT');break;}
   const u=(await db.query('SELECT * FROM users WHERE id=$1',[s.created_by])).rows[0];const project=(await db.query('SELECT * FROM projects WHERE id=$1 FOR UPDATE',[s.project_id])).rows[0];
   await db.query("SELECT set_config('tcms.actor_id',$1,true)",[s.created_by]);
   await db.query('SAVEPOINT occurrence');
   try{
    if(!u?.active||!['admin','test-lead'].includes(u.role)||project.status!=='active'||(u.role!=='admin'&&!(await db.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2',[s.project_id,u.id])).rowCount))throw new ApiError(409,'SCHEDULE_ACCESS','Creator access or project status no longer permits this schedule.');
    const p:Principal={id:u.id,role:u.role,authVersion:u.auth_version};const {runId,caseCount}=await createRunSnapshot(db,p,{projectId:s.project_id,suiteId:s.suite_id});
    const interval=s.recurrence==='daily'?86400000:604800000;const due=new Date(s.next_run_at).getTime();const next=s.recurrence==='once'?s.next_run_at:new Date(due+(Math.floor((now.getTime()-due)/interval)+1)*interval);
    await db.query('UPDATE run_schedules SET state=$2,next_run_at=$3,last_run_id=$4,last_error=NULL,revision=revision+1 WHERE id=$1',[s.id,s.recurrence==='once'?'completed':'active',next,runId]);
    await scheduleAudit(db,s,'schedule.run',{runId,caseCount,scheduledFor:s.next_run_at});
   }catch(e){
    await db.query('ROLLBACK TO SAVEPOINT occurrence');
    // Unexpected infrastructure failures roll back and retry next tick instead of losing work.
    if(!(e instanceof ApiError))throw e;
    await db.query("UPDATE run_schedules SET state='failed',last_error=$2,revision=revision+1 WHERE id=$1",[s.id,e.message]);await scheduleAudit(db,s,'schedule.fail',{reason:e.message});
   }
   await db.query('COMMIT');processed++;
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 }
 return processed;
}
async function scheduleAudit(db:PoolClient,s:any,action:string,changes:object){await db.query('INSERT INTO audit_events(id,project_id,actor_id,action,target_type,target_id,changes,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),s.project_id,s.created_by,action,'run_schedule',s.id,JSON.stringify(changes),randomUUID()]);}
export function startScheduler(pool:Pool){let stopped=false;let running:Promise<unknown>|undefined;const tick=()=>{if(stopped||running)return;running=processDueSchedules(pool).catch(()=>console.error('Schedule polling failed; pending work will retry.')).finally(()=>{running=undefined;});};const timer=setInterval(tick,30000);timer.unref();tick();return async()=>{stopped=true;clearInterval(timer);await running;};}
