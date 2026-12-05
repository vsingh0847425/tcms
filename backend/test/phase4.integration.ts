import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {connectableRedis} from '../src/redis.js';
import {issueToken,type Role} from '../src/security.js';
if(!/^tcms_test_[a-f0-9]{16}$/.test(process.env.TEST_DATABASE_NAME??''))throw new Error('Use disposable test runner');
const config=readConfig();const pool=new Pool({connectionString:process.env.DATABASE_URL});const owner=new Pool({connectionString:process.env.MIGRATION_DATABASE_URL});const redis=connectableRedis(config.redisUrl);redis.on('error',()=>{});
const prefix=`${process.env.TEST_DATABASE_NAME}:`;const users:Record<string,{id:string;token:string}>={};const projectId=randomUUID(),otherProject=randomUUID();let app:ReturnType<typeof createApp>;let first:any,second:any,suite:any;let externalId:string;
const headers=(name='lead')=>({Authorization:`Bearer ${users[name].token}`});
const body=(title='Checkout <script>alert(1)</script>')=>({projectId,title,description:'Literal 100% checkout',priority:'high',type:'api',preconditions:'Signed in',postconditions:'Order saved',steps:[{position:1,action:'Submit order',expectedResult:'Order is confirmed'},{position:2,action:'Open invoice',expectedResult:'Invoice appears'}],tags:[' Checkout ','smoke'],assigneeId:users.tester.id});
before(async()=>{await redis.connect();for(const [name,role] of [['admin','admin'],['lead','test-lead'],['tester','tester'],['reader','read-only'],['outsider','test-lead']] as [string,Role][]){const id=randomUUID();await owner.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',[id,name,`${name}@example.test`,'unused',role]);users[name]={id,token:await issueToken({id,role,authVersion:1},config)};}
  for(const id of [projectId,otherProject])await owner.query("INSERT INTO projects(id,name,created_by) VALUES($1,'Test project',$2)",[id,users.admin.id]);
  for(const name of ['lead','tester','reader'])await owner.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[projectId,users[name].id]);
  app=createApp(config.origin,{pool,redis,config,ratePrefix:prefix});
});
after(async()=>{for(const pattern of [`${prefix}*`,`tcms:suites:v1:${projectId}:*`])for await(const keys of redis.scanIterator({MATCH:pattern}))if(keys.length)await redis.del(keys);await redis.quit();await pool.end();await owner.end();});
test('case authoring enforces role/project access and round-trips steps, tags and assignment',async()=>{
  for(const name of ['tester','reader'])assert.equal((await request(app).post('/api/testcases').set(headers(name)).send(body())).status,403);
  for(const name of ['tester','reader'])assert.equal((await request(app).post('/api/testsuites').set(headers(name)).send({projectId,name:'Denied',description:''})).status,403);
  assert.equal((await request(app).post('/api/testcases').set(headers('outsider')).send(body())).status,404);
  const r=await request(app).post('/api/testcases').set(headers()).send(body());assert.equal(r.status,201,JSON.stringify(r.body));first=r.body;assert.equal(first.steps.length,2);assert.deepEqual(first.tags,['checkout','smoke']);assert.equal(first.assigneeId,users.tester.id);
  const s=await request(app).post('/api/testcases').set(headers('admin')).send({...body('Login'),priority:'critical',type:'smoke',tags:['auth']});assert.equal(s.status,201);second=s.body;
  for(const name of ['admin','lead','tester','reader'])assert.equal((await request(app).get(`/api/testcases/${first.id}`).set(headers(name))).status,200);
  assert.equal((await request(app).get(`/api/testcases/${first.id}`).set(headers('outsider'))).status,404);
});
test('invalid steps, normalized duplicate tags and invalid assignees fail without partial writes',async()=>{
  const before=(await owner.query('SELECT count(*)::int AS n FROM test_cases')).rows[0].n;
  for(const b of [{...body(),steps:[{position:2,action:'x',expectedResult:'y'}]},{...body(),tags:['Smoke',' smoke ']},{...body(),assigneeId:users.reader.id},{...body(),assigneeId:users.outsider.id},{...body(),title:'   '},{...body(),steps:[]}]){const r=await request(app).post('/api/testcases').set(headers()).send(b);assert.equal(r.status,400,JSON.stringify(r.body));}
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM test_cases')).rows[0].n,before);
});
test('search/filter combinations, repeated criteria, sort validation, and bounded pagination',async()=>{
  const base=`/api/testcases?projectId=${projectId}`;
  const browserQuery=await request(app).get(`${base}&pageSize=100&q=Browser%20checkout&sort=createdAt&direction=desc`).set(headers());assert.equal(browserQuery.status,200,JSON.stringify(browserQuery.body));
  const found=await request(app).get(`${base}&q=100%25&priority=high&type=api&tag=CHECKOUT&assigneeId=${users.tester.id}&outcome=pending`).set(headers('reader'));assert.equal(found.status,200,JSON.stringify(found.body));assert.deepEqual(found.body.items.map((v:any)=>v.id),[first.id]);
  const multiple=await request(app).get(`${base}&priority=high&priority=critical&sort=priority&direction=desc&pageSize=1`).set(headers());assert.equal(multiple.status,200);assert.equal(multiple.body.total,2);assert.equal(multiple.body.items[0].id,second.id);
  assert.equal((await request(app).get(`${base}&sort=title;DROP TABLE users`).set(headers())).status,400);
  assert.equal((await request(app).get(`${base}&pageSize=101`).set(headers())).status,400);
  assert.equal((await request(app).get(`${base}&q=' OR true --`).set(headers())).body.total,0);
});
test('case updates and assignments preserve revisions and reject stale writes',async()=>{
  const update={...body(),revision:first.revision,title:'Updated checkout'};delete (update as any).projectId;
  const results=await Promise.all([1,2].map(()=>request(app).put(`/api/testcases/${first.id}`).set(headers()).send(update)));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);first=results.find(r=>r.status===200)!.body;
  const assignment=await request(app).put(`/api/testcases/${first.id}/assignment`).set(headers()).send({assigneeId:null,revision:first.revision});assert.equal(assignment.status,200);first=assignment.body;assert.equal(first.assigneeId,null);
  assert.equal((await request(app).put(`/api/testcases/${first.id}/assignment`).set(headers('reader')).send({assigneeId:users.tester.id,revision:first.revision})).status,403);
});
test('suite membership is ordered, scoped, revision-protected and cached with invalidation',async()=>{
  const created=await request(app).post('/api/testsuites').set(headers()).send({projectId,name:'Smoke suite',description:'Release checks'});assert.equal(created.status,201);suite=created.body;
  const list=await request(app).get(`/api/testsuites?projectId=${projectId}`).set(headers('reader'));assert.equal(list.body.items[0].caseCount,0);
  const generation=(await owner.query('SELECT suites_generation FROM projects WHERE id=$1',[projectId])).rows[0].suites_generation;
  assert.ok((await redis.ttl(`tcms:suites:v1:${projectId}:${generation}:1:25`))>1700);
  const changed=await request(app).put(`/api/testsuites/${suite.id}/cases`).set(headers()).send({caseIds:[second.id,first.id],revision:suite.revision});assert.equal(changed.status,200,JSON.stringify(changed.body));suite=changed.body;
  const membership=await request(app).get(`/api/testsuites/${suite.id}/membership`).set(headers());assert.deepEqual(membership.body.caseIds,[second.id,first.id]);assert.equal(membership.body.revision,suite.revision);
  const cases=await request(app).get(`/api/testsuites/${suite.id}/cases?pageSize=1`).set(headers('reader'));assert.equal(cases.body.items[0].id,second.id);assert.equal(cases.body.total,2);
  assert.equal((await request(app).get(`/api/testsuites?projectId=${projectId}`).set(headers('reader'))).body.items[0].caseCount,2);
  const external=await request(app).post('/api/testcases').set(headers('admin')).send({...body('External'),projectId:otherProject,assigneeId:null});assert.equal(external.status,201);
  externalId=external.body.id;
  assert.equal((await request(app).put(`/api/testsuites/${suite.id}/cases`).set(headers()).send({caseIds:[first.id,external.body.id],revision:suite.revision})).status,404);
  assert.equal((await request(app).put(`/api/testsuites/${suite.id}/cases`).set(headers()).send({caseIds:[],revision:1})).status,409);
  assert.equal((await request(app).get(`/api/testcases?projectId=${otherProject}&suiteId=${suite.id}`).set(headers('admin'))).status,404);
});
test('bulk rejects partial, duplicate, cross-project and stale input atomically',async()=>{
  const rows=[first,second].map(c=>({id:c.id,revision:c.revision}));
  for(const items of [[rows[0],{id:randomUUID(),revision:1}],[rows[0],{id:externalId,revision:1}],[rows[0],{...rows[1],revision:999}],[rows[0],rows[0]]]){const r=await request(app).post('/api/testcases/bulk').set(headers()).send({projectId,items,action:'update_priority',priority:'low'});assert.ok([400,404,409].includes(r.status),JSON.stringify(r.body));}
  assert.equal((await request(app).get(`/api/testcases/${first.id}`).set(headers())).body.priority,'high');
  assert.equal((await request(app).post('/api/testcases/bulk').set(headers()).send({projectId,items:rows,action:'delete',priority:'high'})).status,400);
  const changed=await request(app).post('/api/testcases/bulk').set(headers()).send({projectId,items:rows,action:'update_priority',priority:'low'});assert.equal(changed.status,200);assert.equal(changed.body.affectedCount,2);
  first=(await request(app).get(`/api/testcases/${first.id}`).set(headers())).body;second=(await request(app).get(`/api/testcases/${second.id}`).set(headers())).body;
  const added=await request(app).post('/api/testcases').set(headers()).send(body('Third case'));assert.equal(added.status,201);
  const bulk=await request(app).post('/api/testcases/bulk').set(headers()).send({projectId,items:[{id:added.body.id,revision:1}],action:'add_to_suite',suiteId:suite.id,suiteRevision:suite.revision});assert.equal(bulk.status,200,JSON.stringify(bulk.body));assert.equal(bulk.body.affectedCount,1);
  suite=(await request(app).get(`/api/testsuites/${suite.id}`).set(headers())).body;
});
test('soft deletion preserves execution snapshots, compacts suite order and does not delete cases with suites',async()=>{
  const runId=randomUUID(),itemId=randomUUID();await owner.query('INSERT INTO test_runs(id,project_id,suite_id,started_by) VALUES($1,$2,$3,$4)',[runId,projectId,suite.id,users.lead.id]);await owner.query('INSERT INTO test_run_items(id,project_id,run_id,case_id,snapshot) VALUES($1,$2,$3,$4,$5)',[itemId,projectId,runId,first.id,JSON.stringify({title:first.title})]);
  assert.equal((await request(app).delete(`/api/testcases/${first.id}?revision=${first.revision}`).set(headers())).status,204);
  const history=await request(app).get(`/api/testcases/${first.id}`).set(headers('reader'));assert.ok(history.body.deletedAt);
  assert.equal((await owner.query('SELECT snapshot FROM test_run_items WHERE id=$1',[itemId])).rows[0].snapshot.title,first.title);
  const positions=(await owner.query('SELECT position FROM test_suite_cases WHERE suite_id=$1 ORDER BY position',[suite.id])).rows.map(r=>r.position);assert.deepEqual(positions,[1,2]);
  suite=(await request(app).get(`/api/testsuites/${suite.id}`).set(headers())).body;
  assert.equal((await request(app).delete(`/api/testsuites/${suite.id}?revision=${suite.revision}`).set(headers())).status,204);
  assert.equal((await request(app).get(`/api/testcases/${second.id}`).set(headers('reader'))).body.deletedAt,null);
  const disposable=[];for(const title of ['Bulk delete A','Bulk delete B']){const created=await request(app).post('/api/testcases').set(headers()).send(body(title));assert.equal(created.status,201);disposable.push({id:created.body.id,revision:created.body.revision});}
  const removed=await request(app).post('/api/testcases/bulk').set(headers()).send({projectId,items:disposable,action:'delete'});assert.equal(removed.status,200);assert.equal(removed.body.affectedCount,2);
  for(const item of disposable)assert.ok((await request(app).get(`/api/testcases/${item.id}`).set(headers('reader'))).body.deletedAt);
});
test('archived projects reject case/suite mutations but remain readable',async()=>{
  await owner.query("UPDATE projects SET status='archived' WHERE id=$1",[projectId]);
  assert.equal((await request(app).post('/api/testcases').set(headers()).send(body())).status,409);
  assert.equal((await request(app).post('/api/testsuites').set(headers()).send({projectId,name:'Denied',description:''})).status,409);
  assert.equal((await request(app).put(`/api/testcases/${second.id}/assignment`).set(headers()).send({assigneeId:null,revision:second.revision})).status,409);
  assert.equal((await request(app).get(`/api/testcases?projectId=${projectId}`).set(headers('reader'))).status,200);
});
test('test-case budget is 100/hour, shared by app instances and separate from suite reads',async()=>{
  for await(const keys of redis.scanIterator({MATCH:`${prefix}testcases:*`}))if(keys.length)await redis.del(keys);
  const other=createApp(config.origin,{pool,redis,config,ratePrefix:prefix});
  for(let i=0;i<100;i++)assert.equal((await request(i%2?other:app).get(`/api/testcases?projectId=${projectId}`).set(headers('reader'))).status,200);
  const denied=await request(other).get(`/api/testcases?projectId=${projectId}`).set(headers('reader'));assert.equal(denied.status,429);assert.ok(Number(denied.headers['retry-after'])>0);
  assert.equal((await request(app).get(`/api/testsuites?projectId=${projectId}`).set(headers('reader'))).status,200);
});
