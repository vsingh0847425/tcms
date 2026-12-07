import {report} from './observability.js';
import {caseBonuses} from './case-bonuses.js';
import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import type { Principal } from './security.js';
import { ApiError } from './security.js';
import type { Dependencies } from './phase3.js';

export type Services = {
  scope: (db: Pool | PoolClient, p: Principal, id: string, lock?: boolean) => Promise<QueryResultRow>;
  transaction: <T>(req: Request, res: Response, work: (db: PoolClient, p: Principal) => Promise<T>) => Promise<T>;
  audit: (db: PoolClient, res: Response, action: string, type: string, target: string, project: string | null, changes?: object) => Promise<void>;
};
const fail = (status: number, code: string, message: string): never => { throw new ApiError(status, code, message); };
const stale = () => fail(409, 'REVISION_CONFLICT', 'This record has changed. Reload before saving.');
const paging = (req: Request) => ({ page: Number(req.query.page ?? 1), pageSize: Number(req.query.pageSize ?? 25) });
const caseSelect = `c.*, COALESCE((SELECT jsonb_agg(jsonb_build_object('position',s.position,'action',s.action,'expectedResult',s.expected_result) ORDER BY s.position) FROM test_steps s WHERE s.test_case_id=c.id),'[]'::jsonb) AS steps,
  COALESCE((SELECT jsonb_agg(t.name ORDER BY t.name) FROM test_case_tags ct JOIN tags t ON t.id=ct.tag_id WHERE ct.case_id=c.id),'[]'::jsonb) AS tags`;
const asCase = (r: QueryResultRow) => ({ id:r.id, projectId:r.project_id,title:r.title,description:r.description,priority:r.priority,type:r.type,preconditions:r.preconditions,postconditions:r.postconditions,steps:r.steps,tags:r.tags,assigneeId:r.default_assignee_id,revision:r.revision,createdAt:r.created_at,updatedAt:r.updated_at,deletedAt:r.deleted_at });
const suiteSelect = `s.*,(SELECT count(*)::int FROM test_suite_cases sc JOIN test_cases c ON c.id=sc.case_id WHERE sc.suite_id=s.id AND c.deleted_at IS NULL) AS case_count`;
const asSuite = (r: QueryResultRow) => ({ id:r.id,projectId:r.project_id,name:r.name,description:r.description,revision:r.revision,caseCount:r.case_count,deletedAt:r.deleted_at });

export function testManagement({pool,redis,cachePrefix='tcms'}: Dependencies, {scope,transaction,audit}: Services) {
  const router=Router();
  async function writable(db: PoolClient,p: Principal,projectId: string) {
    const project=await scope(db,p,projectId,true);
    if (!['admin','test-lead'].includes(p.role)) fail(403,'FORBIDDEN','A project manager is required.');
    if(project.status!=='active') fail(409,'PROJECT_ARCHIVED','Reactivate the project before modifying test data.');
  }
  async function resource(db: Pool|PoolClient,p: Principal,table:'test_cases'|'test_suites',id: string,write=false) {
    const {rows}=await db.query(`SELECT * FROM ${table} WHERE id=$1`,[id]);
    if(!rows[0]) fail(404,'NOT_FOUND','Test resource not found.');
    if(write) await writable(db as PoolClient,p,rows[0].project_id); else await scope(db,p,rows[0].project_id);
    if(write && rows[0].deleted_at) fail(409,'DELETED','This test resource has been deleted.');
    return rows[0];
  }
  async function bump(db: PoolClient,projectId: string) {
    await db.query('UPDATE projects SET suites_generation=suites_generation+1,analytics_generation=analytics_generation+1 WHERE id=$1',[projectId]);
  }
  async function assignable(db: PoolClient,projectId: string,id: string|null) {
    if(id===null) return;
    const found=await db.query("SELECT 1 FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND u.id=$2 AND u.active AND u.role IN ('admin','test-lead','tester')",[projectId,id]);
    if(!found.rowCount) fail(400,'INVALID_ASSIGNEE','Choose an active project member with execution permission.');
  }
  async function getCase(db: Pool|PoolClient,id:string) { return asCase((await db.query(`SELECT ${caseSelect} FROM test_cases c WHERE c.id=$1`,[id])).rows[0]); }
  async function getSuite(db: Pool|PoolClient,id:string) { return asSuite((await db.query(`SELECT ${suiteSelect} FROM test_suites s WHERE s.id=$1`,[id])).rows[0]); }
  function definition<T extends Record<string,any>>(body: T): T {
    if(!body.title.trim() || body.steps.some((s: any,i:number)=>s.position!==i+1 || !s.action.trim() || !s.expectedResult.trim())) fail(400,'INVALID_STEPS','Title and step text must be nonempty; step positions must be contiguous from 1.');
    const tags=body.tags.map((t:string)=>t.trim().toLowerCase());
    if(tags.some((t:string)=>!t) || new Set(tags).size!==tags.length) fail(400,'INVALID_TAGS','Tags must be nonempty and unique after normalization.');
    return {...body,title:body.title.trim(),tags};
  }
  async function children(db: PoolClient,caseId:string,projectId:string,body:Record<string,any>) {
    await db.query('DELETE FROM test_steps WHERE test_case_id=$1',[caseId]);
    for(const step of body.steps) await db.query('INSERT INTO test_steps(id,test_case_id,position,action,expected_result) VALUES($1,$2,$3,$4,$5)',[randomUUID(),caseId,step.position,step.action.trim(),step.expectedResult.trim()]);
    await db.query('DELETE FROM test_case_tags WHERE case_id=$1',[caseId]);
    for(const name of body.tags) {
      const tag=await db.query('INSERT INTO tags(id,project_id,name) VALUES($1,$2,$3) ON CONFLICT(project_id,name) DO UPDATE SET name=EXCLUDED.name RETURNING id',[randomUUID(),projectId,name]);
      await db.query('INSERT INTO test_case_tags(project_id,case_id,tag_id) VALUES($1,$2,$3)',[projectId,caseId,tag.rows[0].id]);
    }
  }
  async function removeCases(db: PoolClient,ids:string[]) {
    const removed=await db.query('DELETE FROM test_suite_cases WHERE case_id=ANY($1::uuid[]) RETURNING suite_id',[ids]);
    for(const suiteId of new Set(removed.rows.map(r=>r.suite_id))) {
      await db.query('UPDATE test_suites SET revision=revision+1,updated_at=now() WHERE id=$1',[suiteId]);
      await db.query('WITH positions AS (SELECT case_id,row_number() OVER(ORDER BY position)::int AS position FROM test_suite_cases WHERE suite_id=$1) UPDATE test_suite_cases sc SET position=p.position FROM positions p WHERE sc.suite_id=$1 AND sc.case_id=p.case_id',[suiteId]);
    }
    await db.query('UPDATE test_cases SET deleted_at=now(),updated_at=now(),revision=revision+1 WHERE id=ANY($1::uuid[])',[ids]);
  }
  router.use(caseBonuses(pool,{scope,transaction,audit},{resource,writable,getCase,children,assignable,bump}));
  router.get('/testcases',async(req,res)=>{
    const projectId=String(req.query.projectId); await scope(pool,res.locals.principal,projectId);
    const args:unknown[]=[projectId]; const where=['c.project_id=$1','c.deleted_at IS NULL'];
    const bind=(v:unknown)=>{args.push(v);return `$${args.length}`;};
    if(req.query.q){ const q=bind(`%${String(req.query.q).replace(/[\\%_]/g,'\\$&')}%`);where.push(`(c.title ILIKE ${q} OR c.description ILIKE ${q})`); }
    for(const key of ['priority','type']) if(req.query[key]) where.push(`c.${key}::text=ANY(${bind([req.query[key]].flat())}::text[])`);
    if(req.query.tag) where.push(`EXISTS(SELECT 1 FROM test_case_tags ct JOIN tags t ON t.id=ct.tag_id WHERE ct.case_id=c.id AND t.name=ANY(${bind([req.query.tag].flat().map(v=>String(v).trim().toLowerCase()))}::text[]))`);
    if(req.query.assigneeId) where.push(`c.default_assignee_id=${bind(req.query.assigneeId)}`);
    if(req.query.suiteId){const suite=await resource(pool,res.locals.principal,'test_suites',String(req.query.suiteId));if(suite.project_id!==projectId) fail(404,'NOT_FOUND','Suite not found in this project.');where.push(`EXISTS(SELECT 1 FROM test_suite_cases sc WHERE sc.case_id=c.id AND sc.suite_id=${bind(req.query.suiteId)})`);}
    if(req.query.outcome) where.push(`COALESCE((SELECT e.outcome::text FROM test_executions e JOIN test_run_items i ON i.id=e.run_item_id WHERE i.case_id=c.id ORDER BY e.executed_at DESC,e.attempt_number DESC,e.id DESC LIMIT 1),'pending')=ANY(${bind([req.query.outcome].flat())}::text[])`);
    const {page,pageSize}=paging(req); const clause=where.join(' AND ');
    const total=(await pool.query(`SELECT count(*)::int AS total FROM test_cases c WHERE ${clause}`,args)).rows[0].total;
    const sort={createdAt:'c.created_at',updatedAt:'c.updated_at',title:'c.title',priority:'c.priority'}[String(req.query.sort)]??'c.created_at';
    const direction=req.query.direction==='asc'?'ASC':'DESC';
    const {rows}=await pool.query(`SELECT ${caseSelect} FROM test_cases c WHERE ${clause} ORDER BY ${sort} ${direction},c.id LIMIT $${args.length+1} OFFSET $${args.length+2}`,[...args,pageSize,(page-1)*pageSize]);
    res.json({items:rows.map(asCase),page,pageSize,total});
  });
  router.post('/testcases',async(req,res)=>{
    const result=await transaction(req,res,async(db,p)=>{
      await writable(db,p,req.body.projectId); const b=definition(req.body);await assignable(db,b.projectId,b.assigneeId);
      const id=randomUUID();await db.query('INSERT INTO test_cases(id,project_id,title,description,priority,type,preconditions,postconditions,default_assignee_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,b.projectId,b.title,b.description,b.priority,b.type,b.preconditions,b.postconditions,b.assigneeId]);
      await children(db,id,b.projectId,b);await bump(db,b.projectId);await audit(db,res,'case.create','test_case',id,b.projectId);return getCase(db,id);
    });res.status(201).json(result);
  });
  router.post('/testcases/bulk',async(req,res)=>{
    const result=await transaction(req,res,async(db,p)=>{
      const b=req.body;await writable(db,p,b.projectId);
      const allowed=b.action==='delete'?['projectId','items','action']:b.action==='update_priority'?['projectId','items','action','priority']:['projectId','items','action','suiteId','suiteRevision'];
      if(Object.keys(b).some(k=>!allowed.includes(k)) || allowed.some(k=>b[k]===undefined)) fail(400,'INVALID_BULK','Supply only the fields required by the selected bulk action.');
      const ids=b.items.map((i:any)=>i.id);if(new Set(ids).size!==ids.length) fail(400,'DUPLICATE_IDS','Select each case only once.');
      const found=await db.query('SELECT * FROM test_cases WHERE id=ANY($1::uuid[]) AND project_id=$2 ORDER BY id FOR UPDATE',[ids,b.projectId]);
      if(found.rows.length!==ids.length) fail(404,'NOT_FOUND','One or more cases are unavailable in this project.');
      for(const c of found.rows){if(c.deleted_at) fail(409,'DELETED','A selected case has been deleted.');if(c.revision!==b.items.find((i:any)=>i.id===c.id).revision) stale();}
      let changed=ids;
      if(b.action==='delete') await removeCases(db,ids);
      if(b.action==='update_priority') {changed=found.rows.filter(c=>c.priority!==b.priority).map(c=>c.id);await db.query('UPDATE test_cases SET priority=$2,revision=revision+1,updated_at=now() WHERE id=ANY($1::uuid[])',[changed,b.priority]);}
      if(b.action==='add_to_suite') {
        const suite=await resource(db,p,'test_suites',b.suiteId,true);if(suite.project_id!==b.projectId) fail(404,'NOT_FOUND','Suite not found in this project.');if(suite.revision!==b.suiteRevision) stale();
        const members=await db.query('SELECT case_id,position FROM test_suite_cases WHERE suite_id=$1 ORDER BY position',[suite.id]);
        changed=ids.filter((id:string)=>!members.rows.some(m=>m.case_id===id));
        if(members.rows.length+changed.length>10000) fail(400,'SUITE_LIMIT','A suite can contain at most 10,000 cases.');
        let position=members.rows.length;
        for(const id of changed) await db.query('INSERT INTO test_suite_cases(project_id,suite_id,case_id,position) VALUES($1,$2,$3,$4)',[b.projectId,suite.id,id,++position]);
        if(changed.length) {await db.query('UPDATE test_suites SET revision=revision+1,updated_at=now() WHERE id=$1',[suite.id]);await db.query('UPDATE test_cases SET revision=revision+1,updated_at=now() WHERE id=ANY($1::uuid[])',[changed]);}
      }
      if(changed.length){await bump(db,b.projectId);await audit(db,res,`case.bulk.${b.action}`,'project',b.projectId,b.projectId,{caseIds:changed});}
      return {affectedCount:changed.length};
    });res.json(result);
  });
  router.get('/testcases/:id',async(req,res)=>{await resource(pool,res.locals.principal,'test_cases',String(req.params.id));res.json(await getCase(pool,String(req.params.id)));});
  router.put('/testcases/:id',async(req,res)=>{
    res.json(await transaction(req,res,async(db,p)=>{
      const old=await resource(db,p,'test_cases',String(req.params.id),true);if(old.revision!==req.body.revision) stale();const b=definition(req.body);await assignable(db,old.project_id,b.assigneeId);
      await db.query('UPDATE test_cases SET title=$2,description=$3,priority=$4,type=$5,preconditions=$6,postconditions=$7,default_assignee_id=$8,revision=revision+1,updated_at=now() WHERE id=$1',[old.id,b.title,b.description,b.priority,b.type,b.preconditions,b.postconditions,b.assigneeId]);
      await children(db,old.id,old.project_id,b);await bump(db,old.project_id);await audit(db,res,'case.update','test_case',old.id,old.project_id);return getCase(db,old.id);
    }));
  });
  router.put('/testcases/:id/assignment',async(req,res)=>{
    res.json(await transaction(req,res,async(db,p)=>{const old=await resource(db,p,'test_cases',String(req.params.id),true);if(old.revision!==req.body.revision) stale();await assignable(db,old.project_id,req.body.assigneeId);
      await db.query('UPDATE test_cases SET default_assignee_id=$2,revision=revision+1,updated_at=now() WHERE id=$1',[old.id,req.body.assigneeId]);await bump(db,old.project_id);await audit(db,res,'case.assign','test_case',old.id,old.project_id,{assigneeId:req.body.assigneeId});return getCase(db,old.id);
    }));
  });
  router.delete('/testcases/:id',async(req,res)=>{await transaction(req,res,async(db,p)=>{const old=await resource(db,p,'test_cases',String(req.params.id),true);if(old.revision!==Number(req.query.revision)) stale();await removeCases(db,[old.id]);await bump(db,old.project_id);await audit(db,res,'case.delete','test_case',old.id,old.project_id);});res.sendStatus(204);});
  router.get('/testsuites',async(req,res)=>{
    const db=await pool.connect();try{
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const project=await scope(db,res.locals.principal,String(req.query.projectId));const {page,pageSize}=paging(req);
      const key=`${cachePrefix}:suites:v1:${project.id}:${project.suites_generation}:${page}:${pageSize}`;let result;
      try{const cached=await redis.get(key);if(cached) result=JSON.parse(cached);}catch(error){report('cache.failed','suites',error,res.locals.requestId);}
      if(!result){const count=await db.query('SELECT count(*)::int AS total FROM test_suites WHERE project_id=$1 AND deleted_at IS NULL',[project.id]);const rows=await db.query(`SELECT ${suiteSelect} FROM test_suites s WHERE s.project_id=$1 AND s.deleted_at IS NULL ORDER BY s.created_at DESC,s.id LIMIT $2 OFFSET $3`,[project.id,pageSize,(page-1)*pageSize]);result={items:rows.rows.map(asSuite),page,pageSize,total:count.rows[0].total};try{await redis.set(key,JSON.stringify(result),{EX:1800});}catch(error){report('cache.failed','suites',error,res.locals.requestId);}}
      await db.query('COMMIT');res.json(result);
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  });
  router.post('/testsuites',async(req,res)=>{res.status(201).json(await transaction(req,res,async(db,p)=>{await writable(db,p,req.body.projectId);const id=randomUUID();await db.query('INSERT INTO test_suites(id,project_id,name,description) VALUES($1,$2,$3,$4)',[id,req.body.projectId,req.body.name,req.body.description]);await bump(db,req.body.projectId);await audit(db,res,'suite.create','test_suite',id,req.body.projectId);return getSuite(db,id);}));});
  router.get('/testsuites/:id',async(req,res)=>{await resource(pool,res.locals.principal,'test_suites',String(req.params.id));res.json(await getSuite(pool,String(req.params.id)));});
  router.put('/testsuites/:id',async(req,res)=>{res.json(await transaction(req,res,async(db,p)=>{const old=await resource(db,p,'test_suites',String(req.params.id),true);if(old.revision!==req.body.revision) stale();await db.query('UPDATE test_suites SET name=$2,description=$3,revision=revision+1,updated_at=now() WHERE id=$1',[old.id,req.body.name,req.body.description]);await bump(db,old.project_id);await audit(db,res,'suite.update','test_suite',old.id,old.project_id);return getSuite(db,old.id);}));});
  router.delete('/testsuites/:id',async(req,res)=>{await transaction(req,res,async(db,p)=>{const old=await resource(db,p,'test_suites',String(req.params.id),true);if(old.revision!==Number(req.query.revision)) stale();await db.query('UPDATE test_suites SET deleted_at=now(),revision=revision+1,updated_at=now() WHERE id=$1',[old.id]);await bump(db,old.project_id);await audit(db,res,'suite.delete','test_suite',old.id,old.project_id);});res.sendStatus(204);});
  router.get('/testsuites/:id/cases',async(req,res)=>{await resource(pool,res.locals.principal,'test_suites',String(req.params.id));const {page,pageSize}=paging(req);const total=(await pool.query('SELECT count(*)::int AS n FROM test_suite_cases sc JOIN test_cases c ON c.id=sc.case_id WHERE sc.suite_id=$1 AND c.deleted_at IS NULL',[req.params.id])).rows[0].n;const {rows}=await pool.query(`SELECT ${caseSelect} FROM test_suite_cases sc JOIN test_cases c ON c.id=sc.case_id WHERE sc.suite_id=$1 AND c.deleted_at IS NULL ORDER BY sc.position LIMIT $2 OFFSET $3`,[req.params.id,pageSize,(page-1)*pageSize]);res.json({items:rows.map(asCase),page,pageSize,total});});
  router.get('/testsuites/:id/membership',async(req,res)=>{
    const db=await pool.connect();try{await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const suite=await resource(db,res.locals.principal,'test_suites',String(req.params.id));const {rows}=await db.query('SELECT case_id FROM test_suite_cases WHERE suite_id=$1 ORDER BY position',[suite.id]);await db.query('COMMIT');res.json({caseIds:rows.map(r=>r.case_id),revision:suite.revision});}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  });
  router.put('/testsuites/:id/cases',async(req,res)=>{res.json(await transaction(req,res,async(db,p)=>{
    const old=await resource(db,p,'test_suites',String(req.params.id),true);if(old.revision!==req.body.revision) stale();const ids=req.body.caseIds;
    const found=await db.query('SELECT id FROM test_cases WHERE project_id=$1 AND id=ANY($2::uuid[]) AND deleted_at IS NULL',[old.project_id,ids]);if(found.rows.length!==ids.length) fail(404,'NOT_FOUND','One or more cases are unavailable in this project.');
    await db.query('DELETE FROM test_suite_cases WHERE suite_id=$1',[old.id]);
    if(ids.length) await db.query('INSERT INTO test_suite_cases(project_id,suite_id,case_id,position) SELECT $1,$2,id,position::int FROM unnest($3::uuid[]) WITH ORDINALITY AS cases(id,position)',[old.project_id,old.id,ids]);
    await db.query('UPDATE test_suites SET revision=revision+1,updated_at=now() WHERE id=$1',[old.id]);await bump(db,old.project_id);await audit(db,res,'suite.membership','test_suite',old.id,old.project_id,{caseIds:ids});return getSuite(db,old.id);
  }));});
  return router;
}
