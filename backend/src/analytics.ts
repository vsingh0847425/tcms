import {report} from './observability.js';
import {Router} from 'express';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import type {Dependencies} from './phase3.js';
import {ApiError,type Principal} from './security.js';

export const ANALYTICS_SQL=`
WITH population AS MATERIALIZED (
 SELECT c.id AS population_id,c.id AS case_id,c.priority::text AS priority
 FROM test_cases c WHERE c.project_id=$1 AND c.deleted_at IS NULL AND $2<>'run'
 AND ($2='project' OR EXISTS(SELECT 1 FROM test_suite_cases sc WHERE sc.case_id=c.id AND sc.suite_id=$3))
 UNION ALL
 SELECT i.id,i.case_id,i.snapshot->>'priority' FROM test_run_items i
 WHERE $2='run' AND i.project_id=$1 AND i.run_id=$3
), scoped_items AS MATERIALIZED (
 SELECT i.id,i.case_id,i.assignee_id,p.population_id FROM test_run_items i
 JOIN population p ON p.case_id=i.case_id AND ($2<>'run' OR p.population_id=i.id)
 JOIN test_runs r ON r.id=i.run_id
 WHERE i.project_id=$1 AND ($2<>'suite' OR r.suite_id=$3)
), attempts AS MATERIALIZED (
 SELECT e.id,e.run_item_id,e.attempt_number,e.outcome,e.executed_at,i.case_id,i.population_id FROM test_executions e JOIN scoped_items i ON i.id=e.run_item_id
 WHERE e.project_id=$1 AND ($4::timestamptz IS NULL OR e.executed_at >= $4) AND ($5::timestamptz IS NULL OR e.executed_at < $5)
), latest_population AS (
 SELECT DISTINCT ON(population_id) population_id,outcome FROM attempts
 ORDER BY population_id,executed_at DESC,attempt_number DESC,id DESC
), classified AS MATERIALIZED (
 SELECT p.*,COALESCE(l.outcome::text,'pending') AS outcome FROM population p LEFT JOIN latest_population l USING(population_id)
), latest_item AS (
 SELECT DISTINCT ON(run_item_id) id,run_item_id FROM attempts ORDER BY run_item_id,executed_at DESC,attempt_number DESC,id DESC
), daily_latest AS (
 SELECT DISTINCT ON(run_item_id,(executed_at AT TIME ZONE 'UTC')::date) run_item_id,(executed_at AT TIME ZONE 'UTC')::date AS day,outcome
 FROM attempts ORDER BY run_item_id,(executed_at AT TIME ZONE 'UTC')::date,executed_at DESC,attempt_number DESC,id DESC
), daily AS (
 SELECT to_char(day,'YYYY-MM-DD') AS day,count(*)::int AS total,
 count(*) FILTER(WHERE outcome='pass')::int AS pass,count(*) FILTER(WHERE outcome='fail')::int AS fail,
 count(*) FILTER(WHERE outcome='blocked')::int AS blocked,count(*) FILTER(WHERE outcome='skipped')::int AS skipped,0 AS pending
 FROM daily_latest GROUP BY day
), priority_counts AS (
 SELECT v.priority,v.ordinal,count(c.population_id)::int AS total,
 count(*) FILTER(WHERE c.outcome='pass')::int AS pass,count(*) FILTER(WHERE c.outcome='fail')::int AS fail,
 count(*) FILTER(WHERE c.outcome='blocked')::int AS blocked,count(*) FILTER(WHERE c.outcome='skipped')::int AS skipped,
 count(*) FILTER(WHERE c.outcome='pending')::int AS pending
 FROM (VALUES('low',1),('medium',2),('high',3),('critical',4)) v(priority,ordinal)
 LEFT JOIN classified c ON c.priority=v.priority GROUP BY v.priority,v.ordinal
), testers AS (
 SELECT i.assignee_id AS "assigneeId",COALESCE(u.name,'Unassigned') AS name,count(*)::int AS assigned,count(l.id)::int AS completed,
 count(l.id)::float*100/NULLIF(count(*),0) AS "completionRate"
 FROM scoped_items i LEFT JOIN latest_item l ON l.run_item_id=i.id LEFT JOIN users u ON u.id=i.assignee_id
 GROUP BY i.assignee_id,u.name
)
SELECT
 (SELECT jsonb_build_object('total',count(*),'pass',count(*) FILTER(WHERE outcome='pass'),'fail',count(*) FILTER(WHERE outcome='fail'),
 'blocked',count(*) FILTER(WHERE outcome='blocked'),'skipped',count(*) FILTER(WHERE outcome='skipped'),'pending',count(*) FILTER(WHERE outcome='pending')) FROM classified) AS summary,
 (SELECT COALESCE(jsonb_agg(to_jsonb(p)-'ordinal' ORDER BY ordinal),'[]'::jsonb) FROM priority_counts p) AS priorities,
 (SELECT COALESCE(jsonb_agg(d ORDER BY day),'[]'::jsonb) FROM daily d) AS trends,
 (SELECT COALESCE(jsonb_agg(t ORDER BY name,"assigneeId"),'[]'::jsonb) FROM testers t) AS tester_progress,
 (SELECT count(DISTINCT d.id)::float FROM defects d JOIN attempts a ON a.id=d.failed_execution_id WHERE a.outcome='fail')*100 /
 NULLIF((SELECT count(DISTINCT case_id) FROM attempts WHERE outcome IN ('pass','fail','blocked')),0) AS density
`;

export type AnalyticsOptions={requestId?:string;projectId?:string;runId?:string;suiteId?:string;from?:string;to?:string};
type AnalyticsDependencies=Pick<Dependencies,'pool'|'cachePrefix'>&{redis:Pick<Dependencies['redis'],'get'|'set'>};
const rate=(value:number,total:number)=>total?value/total*100:null;
function date(value:string|undefined){if(!value)return null;const parsed=new Date(value);if(!Number.isFinite(parsed.getTime()))throw new ApiError(400,'INVALID_DATE','Use a valid date-time.');return parsed.toISOString();}

// Internal cache bypass is for reproducible benchmarks only; no HTTP parameter exposes it.
export async function calculateAnalytics({pool,redis,cachePrefix='tcms'}:AnalyticsDependencies,p:Principal,options:AnalyticsOptions,useCache=true){
 const start=performance.now();const from=date(options.from),to=date(options.to);
 if(from&&to&&from>=to)throw new ApiError(400,'INVALID_RANGE','The start must be before the end (end is exclusive).');
 const db=await pool.connect();let queries=0;let aggregateQueries=0;let state='BYPASS';
 const query=(sql:string,args:unknown[]=[])=>{queries++;return db.query(sql,args);};
 try{
  await query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const user=(await query('SELECT role,active,auth_version FROM users WHERE id=$1',[p.id])).rows[0];
  if(!user?.active||user.role!==p.role||user.auth_version!==p.authVersion)throw new ApiError(401,'UNAUTHENTICATED','Your session has ended.');
  let projectId=options.projectId;let scope:'project'|'suite'|'run'='project';let scopeId=projectId;
  if(options.suiteId||options.runId){scope=options.suiteId?'suite':'run';scopeId=options.suiteId??options.runId;const resource=(await query(`SELECT project_id FROM ${scope==='suite'?'test_suites':'test_runs'} WHERE id=$1`,[scopeId])).rows[0];
   if(!resource||(projectId&&projectId!==resource.project_id))throw new ApiError(404,'NOT_FOUND','Analytics report not found.');projectId=resource.project_id;
  }
  const project=(await query('SELECT id,analytics_generation FROM projects WHERE id=$1',[projectId])).rows[0];
  if(!project)throw new ApiError(404,'NOT_FOUND','Analytics report not found.');
  if(p.role!=='admin'&&!(await query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2',[project.id,p.id])).rowCount)throw new ApiError(404,'NOT_FOUND','Analytics report not found.');
  scopeId??=project.id;
  const hash=createHash('sha256').update(JSON.stringify([scope,scopeId,from,to])).digest('hex');
  const key=`${cachePrefix}:analytics:v1:${project.id}:${project.analytics_generation}:${hash}`;
  let payload:any;
  if(useCache){state='MISS';try{const cached=await redis.get(key);if(cached){payload=JSON.parse(cached);state='HIT';}}catch(error){state='UNAVAILABLE';report('cache.failed','analytics',error,options.requestId);}}
  if(!payload){
   aggregateQueries++;const data=(await query(ANALYTICS_SQL,[project.id,scope,scopeId,from,to])).rows[0];const s=data.summary;
   payload={projectId:project.id,scope,scopeId,from,to,timezone:'UTC',populationLabel:scope==='run'?'Fixed run-item snapshot':scope==='suite'?'Current non-deleted suite cases; attempts from runs of this suite':'Current non-deleted project cases',summary:s,
    completionRate:rate(s.total-s.pending,s.total),coverageRate:rate(s.pass+s.fail+s.blocked,s.total),passRate:rate(s.pass,s.pass+s.fail),failRate:rate(s.fail,s.pass+s.fail),
    defectsPer100ExecutedCases:data.density,trends:data.trends,priorities:data.priorities,testerProgress:data.tester_progress,
    definitions:{coverage:'Latest pass/fail/blocked cases or items divided by the eligible population; skipped is excluded.',passRate:'Latest pass results divided by pass + fail results; empty denominator is N/A.',density:'Distinct defects linked to failed attempts in this period per 100 distinct cases attempted with pass/fail/blocked in this period. Corrections do not erase defect links.',trend:'Last outcome per run item per UTC day. Only days with attempts are shown; daily pass/fail rates use pass + fail.',progress:'All scoped run items grouped by their assigned tester. Completed means an attempt exists within the selected period. Date filters apply to attempts, not run creation; this population differs from the unique-case summary.'}};
   if(useCache)try{await redis.set(key,JSON.stringify(payload),{EX:900});}catch(error){state='UNAVAILABLE';report('cache.failed','analytics',error,options.requestId);}
  }
  await query('COMMIT');return {payload,cache:state,queries,aggregateQueries,durationMs:performance.now()-start};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

export function analyticsRoutes(dependencies:Dependencies){const router=Router();
 const handler=(suite:boolean)=>async(req:any,res:any)=>{const result=await calculateAnalytics(dependencies,res.locals.principal,suite?{requestId:res.locals.requestId,suiteId:req.params.id,from:req.query.from,to:req.query.to}:{requestId:res.locals.requestId,projectId:req.query.projectId,runId:req.query.runId,from:req.query.from,to:req.query.to});
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Analytics-Cache',result.cache);res.setHeader('X-Analytics-Queries',String(result.queries));res.setHeader('Server-Timing',`analytics;dur=${result.durationMs.toFixed(2)}`);res.json(result.payload);
 };
 router.get('/analytics',handler(false));router.get('/testsuites/:id/report',handler(true));return router;
}
