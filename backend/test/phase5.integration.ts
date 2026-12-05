import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir,writeFile,utimes,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {Pool} from 'pg';
import request from 'supertest';
import sharp from 'sharp';
import {PDFDocument,PDFName,PDFString} from 'pdf-lib';
import {createApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {connectableRedis} from '../src/redis.js';
import {issueToken,type Role} from '../src/security.js';
import {reconcileUploads} from '../src/attachments.js';
if(!/^tcms_test_[a-f0-9]{16}$/.test(process.env.TEST_DATABASE_NAME??''))throw new Error('Use the disposable test runner');
const config=readConfig(),pool=new Pool({connectionString:process.env.DATABASE_URL}),owner=new Pool({connectionString:process.env.MIGRATION_DATABASE_URL}),redis=connectableRedis(config.redisUrl);
redis.on('error',()=>{});const prefix=`${process.env.TEST_DATABASE_NAME}:`;const users:Record<string,{id:string;token:string}>={};const projectId=randomUUID(),otherProject=randomUUID(),suiteId=randomUUID();const caseIds=Array.from({length:4},()=>randomUUID());let app:ReturnType<typeof createApp>;let run:any,items:any[],failed:any,defect:any;
const headers=(name='tester')=>({Authorization:`Bearer ${users[name].token}`});
const start=(body:object,key=randomUUID(),name='tester')=>request(app).post('/api/testruns').set(headers(name)).set('Idempotency-Key',key).send(body);
const record=(i:any,outcome:string,reason?:string,key=randomUUID(),name='tester')=>request(app).post('/api/testexecutions').set(headers(name)).set('Idempotency-Key',key).send({runItemId:i.id,outcome,actualResult:'Observed result',revision:i.revision,...(reason?{correctionReason:reason}:{})});
before(async()=>{await redis.connect();for(const [name,role]of [['admin','admin'],['lead','test-lead'],['tester','tester'],['other','tester'],['reader','read-only'],['outsider','tester']] as [string,Role][]){const id=randomUUID();await owner.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',[id,name,`${name}@example.test`,'unused',role]);users[name]={id,token:await issueToken({id,role,authVersion:1},config)};}
  for(const id of [projectId,otherProject])await owner.query("INSERT INTO projects(id,name,created_by) VALUES($1,'Execution project',$2)",[id,users.admin.id]);for(const name of ['admin','lead','tester','other','reader'])await owner.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[projectId,users[name].id]);await owner.query("INSERT INTO test_suites(id,project_id,name) VALUES($1,$2,'Ordered suite')",[suiteId,projectId]);
  for(let n=0;n<4;n++){await owner.query("INSERT INTO test_cases(id,project_id,title,priority,type,default_assignee_id) VALUES($1,$2,$3,'high','api',$4)",[caseIds[n],projectId,`Case ${n+1}`,users.tester.id]);await owner.query("INSERT INTO test_steps(id,test_case_id,position,action,expected_result) VALUES($1,$2,1,'Submit request','Success')",[randomUUID(),caseIds[n]]);await owner.query('INSERT INTO test_suite_cases(project_id,suite_id,case_id,position) VALUES($1,$2,$3,$4)',[projectId,suiteId,caseIds[n],n+1]);}
  app=createApp(config.origin,{pool,redis,config,ratePrefix:prefix,cachePrefix:prefix});
});
after(async()=>{for await(const keys of redis.scanIterator({MATCH:`${prefix}*`}))if(keys.length)await redis.del(keys);await redis.quit();await pool.end();await owner.end();});
test('run creation is scoped, role-protected and idempotent under concurrent retries',async()=>{
  assert.equal((await start({projectId,suiteId},randomUUID(),'reader')).status,403);assert.equal((await start({projectId,suiteId},randomUUID(),'outsider')).status,404);assert.equal((await start({projectId:otherProject,suiteId},randomUUID(),'admin')).status,404);
  const key=randomUUID();const results=await Promise.all([start({projectId,suiteId},key),start({suiteId,projectId},key)]);assert.equal(results[0].status,201,JSON.stringify(results[0].body));assert.equal(results[1].status,201);assert.equal(results[0].body.id,results[1].body.id);run=results[0].body;assert.equal(run.total,4);assert.equal(run.outcomes.pending,4);assert.equal(run.title,'Ordered suite');
  assert.equal((await start({projectId,caseId:caseIds[0]},key)).status,409);
  const page=await request(app).get(`/api/testruns/${run.id}/items`).set(headers('reader'));assert.equal(page.status,200);items=page.body.items;assert.deepEqual(items.map((i:any)=>i.caseId),caseIds);assert.deepEqual(items.map((i:any)=>i.position),[1,2,3,4]);
  const empty=randomUUID();await owner.query("INSERT INTO test_suites(id,project_id,name) VALUES($1,$2,'Empty')",[empty,projectId]);assert.equal((await start({projectId,suiteId:empty})).status,409);
  assert.equal((await request(app).post('/api/testruns').set(headers()).send({projectId,caseId:caseIds[0]})).status,400);
});
test('run snapshots survive definition edits and pending assignments require managers',async()=>{
  await owner.query("UPDATE test_cases SET title='Changed after start',revision=revision+1 WHERE id=$1",[caseIds[0]]);await owner.query("UPDATE test_steps SET action='Changed step' WHERE test_case_id=$1",[caseIds[0]]);
  const found=await request(app).get(`/api/testruns/${run.id}/items`).set(headers());assert.equal(found.body.items[0].snapshot.title,'Case 1');assert.equal(found.body.items[0].snapshot.steps[0].action,'Submit request');
  const path=`/api/testruns/${run.id}/items/${items[2].id}/assignment`;assert.equal((await request(app).put(path).set(headers()).send({assigneeId:users.other.id,revision:1})).status,403);
  assert.equal((await request(app).put(path).set(headers('lead')).send({assigneeId:users.reader.id,revision:1})).status,400);
  const changed=await request(app).put(path).set(headers('lead')).send({assigneeId:users.other.id,revision:1});assert.equal(changed.status,200);items[2]=changed.body;
  const progress=await request(app).get(`/api/testruns/${run.id}`).set(headers());assert.equal(progress.body.testerProgress.find((p:any)=>p.assigneeId===users.other.id).assigned,1);
});
test('all outcomes, immutable corrections, tester ownership, and concurrent final completion',async()=>{
  assert.equal((await record(items[0],'fail',undefined,randomUUID(),'reader')).status,403);assert.equal((await record(items[0],'fail','invalid first reason')).status,400);
  const key=randomUUID();const duplicate=await Promise.all([record(items[0],'fail',undefined,key),record(items[0],'fail',undefined,key)]);assert.equal(duplicate[0].status,201,JSON.stringify(duplicate[0].body));assert.equal(duplicate[0].body.id,duplicate[1].body.id);failed=duplicate[0].body;
  assert.equal((await record(items[0],'pass')).status,409);
  assert.equal((await record(items[1],'pass')).status,201);
  const final=await Promise.all([record(items[2],'blocked'),record(items[3],'skipped')]);assert.deepEqual(final.map(r=>r.status),[201,201]);
  const complete=await request(app).get(`/api/testruns/${run.id}`).set(headers('reader'));assert.equal(complete.body.state,'completed');assert.equal(complete.body.completed,4);assert.deepEqual(complete.body.outcomes,{pass:1,fail:1,blocked:1,skipped:1,pending:0});const completedAt=complete.body.completedAt;
  items=(await request(app).get(`/api/testruns/${run.id}/items`).set(headers())).body.items;
  assert.equal((await record(items[0],'pass')).status,400);assert.equal((await record(items[0],'pass','Correcting',randomUUID(),'other')).status,403);
  const corrected=await record(items[0],'pass','Checked the evidence',randomUUID(),'lead');assert.equal(corrected.status,201);assert.equal(corrected.body.attemptNumber,2);
  const history=await request(app).get(`/api/testexecutions?projectId=${projectId}&runItemId=${items[0].id}`).set(headers('reader'));assert.equal(history.body.total,2);assert.equal(history.body.items[1].outcome,'fail');
  const updated=await request(app).get(`/api/testruns/${run.id}`).set(headers());assert.equal(updated.body.outcomes.pass,2);assert.equal(updated.body.completedAt,completedAt);
  assert.equal((await request(app).put(`/api/testruns/${run.id}/items/${items[0].id}/assignment`).set(headers('lead')).send({assigneeId:null,revision:3})).status,409);
});
test('comments and evidence links reject cross-item, outsider and read-only writes',async()=>{
  const path=`/api/testruns/${run.id}/items/${items[1].id}/comments`;
  assert.equal((await request(app).post(path).set(headers('reader')).send({body:'No'})).status,403);
  assert.equal((await request(app).post(path).set(headers()).send({body:'Evidence note',executionId:failed.id})).status,404);
  assert.equal((await request(app).post(path).set(headers()).send({body:'   '})).status,400);
  assert.equal((await request(app).post(path).set(headers()).send({body:'<script>plain text</script>'})).status,201);
  const read=await request(app).get(path).set(headers('reader'));assert.equal(read.body.total,1);assert.equal(read.body.items[0].body,'<script>plain text</script>');
  assert.equal((await request(app).get(path).set(headers('outsider'))).status,404);
  const second=await start({projectId,caseId:caseIds[0]});assert.equal(second.status,201);assert.equal((await request(app).get(`/api/testruns/${second.body.id}/items/${items[1].id}/comments`).set(headers())).status,404);
});
test('failed-attempt defects enforce ownership, transitions, revisions and retain failure links',async()=>{
  const body={failedExecutionId:failed.id,title:'Broken checkout',description:'Reproduction details',severity:'high'};
  const created=await request(app).post('/api/defects').set(headers()).send(body);assert.equal(created.status,201,JSON.stringify(created.body));defect=created.body;
  assert.equal((await request(app).patch(`/api/defects/${defect.id}`).set(headers('other')).send({revision:1,status:'resolved'})).status,403);
  assert.equal((await request(app).patch(`/api/defects/${defect.id}`).set(headers()).send({revision:1,status:'closed'})).status,409);
  const resolved=await request(app).patch(`/api/defects/${defect.id}`).set(headers()).send({revision:1,status:'resolved'});assert.equal(resolved.status,200);
  assert.equal((await request(app).patch(`/api/defects/${defect.id}`).set(headers()).send({revision:1,status:'closed'})).status,409);
  const closed=await request(app).patch(`/api/defects/${defect.id}`).set(headers('lead')).send({revision:2,status:'closed'});assert.equal(closed.status,200);
  const detail=await request(app).get(`/api/defects/${defect.id}`).set(headers('reader'));assert.equal(detail.body.failedExecutionId,failed.id);
  const pass=(await owner.query("SELECT id FROM test_executions WHERE outcome='pass' LIMIT 1")).rows[0].id;assert.equal((await request(app).post('/api/defects').set(headers()).send({...body,failedExecutionId:pass})).status,409);
});
test('attachment validation, private storage, download scope, rollback and count cap',async()=>{
  const path=`/api/testruns/${run.id}/items/${items[0].id}/attachments`;const text=Buffer.from('Private execution evidence\n');
  assert.equal((await request(app).post(path).set(headers('reader')).attach('file',text,{filename:'evidence.txt',contentType:'text/plain'})).status,403);
  assert.equal((await request(app).post(path).set(headers()).field('file','not a file')).status,400);
  assert.equal((await request(app).post(path).set(headers()).attach('wrong',text,{filename:'evidence.txt',contentType:'text/plain'})).status,400);
  for(const [buffer,name,mime]of [[text,'page.html','text/plain'],[Buffer.from([0,0,0,0]),'bad.txt','text/plain'],[text,'fake.png','image/png']] as [Buffer,string,string][]){const r=await request(app).post(path).set(headers()).attach('file',buffer,{filename:name,contentType:mime});assert.equal(r.status,415,JSON.stringify(r.body));}
  assert.equal((await request(app).post(path).set(headers()).attach('file',Buffer.alloc(5*1024*1024+1,65),{filename:'large.txt',contentType:'text/plain'})).status,413);
  const pdf=await PDFDocument.create();pdf.addPage();pdf.catalog.set(PDFName.of('OpenAction'),pdf.context.obj({S:PDFName.of('JavaScript'),JS:PDFString.of('app.alert(1)')}));
  assert.equal((await request(app).post(path).set(headers()).attach('file',Buffer.from(await pdf.save()),{filename:'active.pdf',contentType:'application/pdf'})).status,415);
  const good=await request(app).post(path).set(headers()).field('executionId',failed.id).attach('file',text,{filename:'evidence.txt',contentType:'text/plain'});assert.equal(good.status,201,JSON.stringify(good.body));assert.equal(good.body.storage_key,undefined);assert.equal(good.body.executionId,failed.id);
  const png=await sharp({create:{width:2,height:2,channels:3,background:'#ffffff'}}).png().toBuffer();assert.equal((await request(app).post(path).set(headers()).attach('file',png,{filename:'screen.png',contentType:'image/png'})).status,201);
  assert.equal((await request(app).post(path).set(headers()).attach('file',png,{filename:'spoof.txt',contentType:'text/plain'})).status,415);
  const jpeg=await sharp(png).jpeg().toBuffer();assert.equal((await request(app).post(`/api/testruns/${run.id}/items/${items[1].id}/attachments`).set(headers()).attach('file',jpeg,{filename:'photo.jpg',contentType:'image/jpeg'})).status,201);
  const passive=await PDFDocument.create();passive.addPage();assert.equal((await request(app).post(path).set(headers()).attach('file',Buffer.from(await passive.save()),{filename:'report.pdf',contentType:'application/pdf'})).status,201);
  const download=await request(app).get(`/api/attachments/${good.body.id}/download`).set(headers('reader'));assert.equal(download.status,200);assert.equal(download.text,text.toString());assert.match(download.headers['content-disposition'],/^attachment/);assert.equal(download.headers['x-content-type-options'],'nosniff');assert.equal((await request(app).get(`/api/attachments/${good.body.id}/download`).set(headers('outsider'))).status,404);
  const stored=(await owner.query('SELECT storage_key FROM attachments WHERE id=$1',[good.body.id])).rows[0].storage_key;assert.equal((await stat(join(config.uploadDir,stored))).mode&0o077,0);assert.deepEqual(await readFile(join(config.uploadDir,stored)),text);
  await owner.query("CREATE FUNCTION test_attachment_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.original_name='force-failure.txt' THEN RAISE EXCEPTION 'Test insert failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_attachment_failure BEFORE INSERT ON attachments FOR EACH ROW EXECUTE FUNCTION test_attachment_failure()");
  const beforeFiles=await readdir(config.uploadDir);assert.equal((await request(app).post(path).set(headers()).attach('file',text,{filename:'force-failure.txt',contentType:'text/plain'})).status,500);assert.deepEqual((await readdir(config.uploadDir)).sort(),beforeFiles.sort());
  for(let i=0;i<6;i++)assert.equal((await request(app).post(path).set(headers()).attach('file',text,{filename:`extra-${i}.txt`,contentType:'text/plain'})).status,201);
  const capped=await Promise.all([1,2].map(n=>request(app).post(path).set(headers()).attach('file',text,{filename:`last-${n}.txt`,contentType:'text/plain'})));assert.deepEqual(capped.map(r=>r.status).sort(),[201,409]);
});
test('orphan reconciliation preserves referenced and recent files',async()=>{
  const old=randomUUID(),recent=randomUUID();await writeFile(join(config.uploadDir,old),'orphan',{mode:0o600});await writeFile(join(config.uploadDir,recent),'in flight',{mode:0o600});const past=new Date(Date.now()-7200000);await utimes(join(config.uploadDir,old),past,past);
  const count=await reconcileUploads(pool,config.uploadDir);assert.equal(count,1);assert.ok((await readdir(config.uploadDir)).includes(recent));assert.equal((await owner.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n,11);
});
test('archival and revoked membership block retries/writes while history stays readable',async()=>{
  const key=randomUUID();assert.equal((await start({projectId,caseId:caseIds[0]},key,'other')).status,201);
  await owner.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2',[projectId,users.other.id]);assert.equal((await start({projectId,caseId:caseIds[0]},key,'other')).status,404);
  await owner.query("UPDATE projects SET status='archived' WHERE id=$1",[projectId]);assert.equal((await start({projectId,caseId:caseIds[0]})).status,409);assert.equal((await record({...items[0],revision:3},'fail','Retest')).status,409);
  assert.equal((await request(app).get(`/api/testruns/${run.id}`).set(headers('reader'))).status,200);assert.equal((await request(app).get(`/api/testexecutions?projectId=${projectId}`).set(headers('reader'))).status,200);
  await owner.query("UPDATE projects SET status='active' WHERE id=$1",[projectId]);
});
test('execution writes have a shared 200/hour budget separate from history reads',async()=>{
  for await(const keys of redis.scanIterator({MATCH:`${prefix}executions:*`}))if(keys.length)await redis.del(keys);
  const second=createApp(config.origin,{pool,redis,config,ratePrefix:prefix});const key=randomUUID();
  for(let i=0;i<200;i++){const r=await request(i%2?second:app).post('/api/testruns').set(headers()).set('Idempotency-Key',key).send({projectId,caseId:caseIds[0]});assert.equal(r.status,201,JSON.stringify(r.body));}
  assert.equal((await start({projectId,caseId:caseIds[0]},key)).status,429);assert.equal((await request(app).get(`/api/testruns?projectId=${projectId}`).set(headers())).status,200);
});
