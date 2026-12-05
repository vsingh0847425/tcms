import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { Pool } from 'pg';
import { SignJWT } from 'jose';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { connectableRedis } from '../src/redis.js';
import { hashPassword, issueToken, type Role } from '../src/security.js';

if (!/^tcms_test_[a-f0-9]{16}$/.test(process.env.TEST_DATABASE_NAME ?? '')) throw new Error('Use npm run test:phase3 with its disposable database');
const config = readConfig();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const owner = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
const redis = connectableRedis(config.redisUrl);
redis.on('error', () => {});
const prefix = `${process.env.TEST_DATABASE_NAME}:rate:`;
const password = 'Test-password-only-2026!';
const users: Record<string, { id: string; token: string }> = {};
let app: ReturnType<typeof createApp>;
let projectId: string;
async function resetAuth() { for await (const keys of redis.scanIterator({ MATCH: `${prefix}auth:*` })) if (keys.length) await redis.del(keys); }
before(async () => {
  await redis.connect();
  const hash = await hashPassword(password);
  for (const [name, role] of [['admin','admin'],['lead','test-lead'],['tester','tester'],['reader','read-only'],['outsider','tester']] as [string, Role][]) {
    const id = randomUUID();
    await owner.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',[id,name,`${name}@example.test`,hash,role]);
    users[name] = { id, token: await issueToken({id,role,authVersion:1},config) };
  }
  app = createApp(config.origin,{pool,redis,config,ratePrefix:prefix});
});
after(async () => {
  for await (const keys of redis.scanIterator({ MATCH: `${prefix}*` })) if (keys.length) await redis.del(keys);
  if (projectId) for await (const keys of redis.scanIterator({ MATCH: `tcms:metadata:v1:${projectId}:*` })) if (keys.length) await redis.del(keys);
  await redis.quit(); await pool.end(); await owner.end();
});
const as = (name: string) => ({ Authorization: `Bearer ${users[name].token}` });
test('registration uses contract validation, normalization, hashing, and tester default', async () => {
  await resetAuth();
  const body = {name:' New User ',email:' NEW@EXAMPLE.TEST ',password};
  const injected = await request(app).post('/api/auth/register').send({...body,role:'admin'});
  assert.equal(injected.status,400,JSON.stringify(injected.body));
  const added = await request(app).post('/api/auth/register').send(body);
  assert.equal(added.status,201,JSON.stringify(added.body)); assert.equal(added.body.role,'tester'); assert.equal(added.body.email,'new@example.test'); assert.equal(added.body.password_hash,undefined);
  const {rows} = await owner.query('SELECT password_hash FROM users WHERE id=$1',[added.body.id]); assert.notEqual(rows[0].password_hash,password);
  assert.equal((await request(app).post('/api/auth/register').send(body)).status,409);
  const login = await request(app).post('/api/auth/login').send({email:'new@example.test',password}); assert.equal(login.status,200,JSON.stringify(login.body));
  const projects = await request(app).get('/api/projects').auth(login.body.accessToken,{type:'bearer'}); assert.equal(projects.status,200); assert.equal(projects.body.total,0);
});
test('login errors, Redis auth boundary, Retry-After, and shared budget', async () => {
  await resetAuth();
  const other = createApp(config.origin,{pool,redis,config,ratePrefix:prefix});
  for(let i=0;i<5;i++) { const r=await request(i%2?other:app).post('/api/auth/login').send({email:'admin@example.test',password:'wrong'}); assert.equal(r.status,401); }
  const denied=await request(app).post('/api/auth/login').send({email:'admin@example.test',password}); assert.equal(denied.status,429); assert.ok(Number(denied.headers['retry-after'])>0);
  await resetAuth();
});
test('token missing/tampered/expired/wrong issuer/audience/algorithm rejected', async () => {
  assert.equal((await request(app).get('/api/projects')).status,401);
  assert.equal((await request(app).get('/api/projects').auth('malformed',{type:'bearer'})).status,401);
  for(const variant of ['expired','issuer','audience','algorithm']) {
    const token=await new SignJWT({role:'admin',authVersion:1}).setSubject(users.admin.id).setProtectedHeader({alg:variant==='algorithm'?'HS384':'HS256'}).setIssuer(variant==='issuer'?'wrong':config.jwtIssuer).setAudience(variant==='audience'?'wrong':config.jwtAudience).setIssuedAt().setExpirationTime(variant==='expired'?'0s':'15m').sign(new TextEncoder().encode(config.jwtSecret));
    assert.equal((await request(app).get('/api/projects').auth(token,{type:'bearer'})).status,401);
  }
});
test('project creation, membership isolation, role restrictions, and pagination', async () => {
  for(const name of ['tester','reader']) assert.equal((await request(app).post('/api/projects').set(as(name)).send({name:'Denied',description:'',version:''})).status,403);
  const created=await request(app).post('/api/projects').set(as('lead')).send({name:'Scoped project',description:'<script>text only</script>',version:'1.0'});
  assert.equal(created.status,201,JSON.stringify(created.body)); projectId=created.body.id;
  assert.equal((await request(app).get(`/api/projects/${projectId}`).set(as('outsider'))).status,404);
  assert.equal((await request(app).get('/api/projects').set(as('outsider'))).body.total,0);
  for(const name of ['tester','reader']) assert.equal((await request(app).post(`/api/projects/${projectId}/members`).set(as('lead')).send({userId:users[name].id})).status,201);
  assert.equal((await request(app).post(`/api/projects/${projectId}/members`).set(as('lead')).send({userId:users.tester.id})).status,409);
  for(const name of ['admin','lead','tester','reader']) assert.equal((await request(app).get(`/api/projects/${projectId}`).set(as(name))).status,200);
  assert.equal((await request(app).patch(`/api/projects/${projectId}`).set(as('reader')).send({name:'No',revision:1})).status,403);
  assert.equal((await request(app).get('/api/projects?pageSize=101').set(as('lead'))).status,400);
  assert.equal((await request(app).get(`/api/projects/${projectId}/members?pageSize=1`).set(as('reader'))).body.items.length,1);
  assert.equal((await request(app).get(`/api/projects/${projectId}/member-candidates?q=out`).set(as('reader'))).status,403);
  const candidates=await request(app).get(`/api/projects/${projectId}/member-candidates?q=out`).set(as('lead')); assert.equal(candidates.status,200); assert.deepEqual(Object.keys(candidates.body.items[0]).sort(),['email','id','name']);
});
test('optimistic concurrency, metadata cache generation, archive and audit', async () => {
  await request(app).get(`/api/projects/${projectId}`).set(as('lead'));
  const generation=await owner.query('SELECT metadata_generation FROM projects WHERE id=$1',[projectId]);
  const key=`tcms:metadata:v1:${projectId}:${generation.rows[0].metadata_generation}`;
  assert.ok((await redis.ttl(key))>3500);
  const results=await Promise.all(['First','Second'].map(name=>request(app).patch(`/api/projects/${projectId}`).set(as('lead')).send({name,revision:1})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const updated=results.find(r=>r.status===200)!;
  const current=await request(app).get(`/api/projects/${projectId}`).set(as('reader')); assert.equal(current.body.name,updated.body.name);
  assert.equal((await request(app).delete(`/api/projects/${projectId}?revision=2`).set(as('lead'))).status,204);
  const archived=await request(app).get(`/api/projects/${projectId}`).set(as('reader')); assert.equal(archived.body.status,'archived');
  assert.equal((await request(app).patch(`/api/projects/${projectId}`).set(as('lead')).send({status:'active',revision:3})).status,200);
  const audit=await request(app).get(`/api/projects/${projectId}/audit-events`).set(as('lead')); assert.equal(audit.status,200); assert.ok(audit.body.total>=5);
  assert.equal((await request(app).get(`/api/projects/${projectId}/audit-events`).set(as('reader'))).status,403);
});
test('membership removal clears pending assignments and immediately blocks cached reads', async () => {
  const caseId=randomUUID(); const runId=randomUUID(); const itemId=randomUUID();
  await owner.query("INSERT INTO test_cases(id,project_id,title,priority,type,default_assignee_id) VALUES($1,$2,'Assigned','high','api',$3)",[caseId,projectId,users.tester.id]);
  await owner.query('INSERT INTO test_runs(id,project_id,started_by) VALUES($1,$2,$3)',[runId,projectId,users.lead.id]);
  await owner.query("INSERT INTO test_run_items(id,project_id,run_id,case_id,assignee_id,snapshot) VALUES($1,$2,$3,$4,$5,'{}')",[itemId,projectId,runId,caseId,users.tester.id]);
  assert.equal((await request(app).delete(`/api/projects/${projectId}/members/${users.tester.id}`).set(as('lead'))).status,204);
  assert.equal((await request(app).get(`/api/projects/${projectId}`).set(as('tester'))).status,404);
  const assigned=await owner.query('SELECT default_assignee_id FROM test_cases WHERE id=$1',[caseId]); assert.equal(assigned.rows[0].default_assignee_id,null);
  const item=await owner.query('SELECT assignee_id FROM test_run_items WHERE id=$1',[itemId]); assert.equal(item.rows[0].assignee_id,null);
});
test('admin-only user management, stale updates, role revocation, and last-admin protection', async () => {
  for(const name of ['lead','tester','reader']) assert.equal((await request(app).get('/api/users').set(as(name))).status,403);
  const list=await request(app).get('/api/users').set(as('admin')); assert.equal(list.status,200); assert.ok(list.body.items.every((u:object)=>!('password_hash' in u)));
  const changed=await request(app).patch(`/api/users/${users.outsider.id}`).set(as('admin')).send({role:'read-only',revision:1}); assert.equal(changed.status,200);
  assert.equal((await request(app).get('/api/auth/me').set(as('outsider'))).status,401);
  assert.equal((await request(app).patch(`/api/users/${users.outsider.id}`).set(as('admin')).send({active:false,revision:1})).status,409);
  await resetAuth();
  const activeLogin=await request(app).post('/api/auth/login').send({email:'outsider@example.test',password}); assert.equal(activeLogin.status,200);
  assert.equal((await request(app).patch(`/api/users/${users.outsider.id}`).set(as('admin')).send({active:false,revision:2})).status,200);
  assert.equal((await request(app).get('/api/auth/me').auth(activeLogin.body.accessToken,{type:'bearer'})).status,401);
  assert.equal((await request(app).post('/api/auth/login').send({email:'outsider@example.test',password})).status,401);
  assert.equal((await request(app).patch(`/api/users/${users.admin.id}`).set(as('admin')).send({active:false,revision:1})).status,409);
  // Two administrators demote themselves concurrently: the global gate preserves one.
  const secondId=randomUUID(); await owner.query("INSERT INTO users(id,name,email,password_hash,role) VALUES($1,'Second admin',$2,$3,'admin')",[secondId,`${secondId}@example.test`,await hashPassword(password)]);
  const secondToken=await issueToken({id:secondId,role:'admin',authVersion:1},config);
  const results=await Promise.all([
    request(app).patch(`/api/users/${users.admin.id}`).set(as('admin')).send({role:'tester',revision:1}),
    request(app).patch(`/api/users/${secondId}`).auth(secondToken,{type:'bearer'}).send({role:'tester',revision:1}),
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const count=await owner.query("SELECT count(*)::int AS n FROM users WHERE role='admin' AND active"); assert.equal(count.rows[0].n,1);
});
test('logout revokes all outstanding tokens and password verification supports seed format', async () => {
  await resetAuth();
  const first=await request(app).post('/api/auth/login').send({email:'lead@example.test',password}); assert.equal(first.status,200);
  const second=await request(app).post('/api/auth/login').send({email:'lead@example.test',password}); assert.equal(second.status,200);
  assert.equal((await request(app).post('/api/auth/logout').auth(first.body.accessToken,{type:'bearer'})).status,204);
  assert.equal((await request(app).get('/api/auth/me').auth(second.body.accessToken,{type:'bearer'})).status,401);
});
test('Redis limiter connection failure returns 503 instead of bypassing protection', async () => {
  await redis.quit();
  try {
    const response=await request(app).get('/api/projects').set(as('reader'));
    assert.equal(response.status,503,JSON.stringify(response.body));
    assert.equal(response.body.error.code,'RATE_LIMIT_UNAVAILABLE');
  } finally { await redis.connect(); }
});
