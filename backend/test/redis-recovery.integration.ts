import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Pool} from 'pg';
import request from 'supertest';
import {RedisStore} from 'rate-limit-redis';
import {connectableRedis,connectRedis,closeRedis} from '../src/redis.js';
import {readConfig} from '../src/config.js';
import {createApp} from '../src/app.js';
import {calculateAnalytics} from '../src/analytics.js';
import {hashPassword,issueToken} from '../src/security.js';
if(!/^tcms_test_[a-f0-9]{16}$/.test(process.env.TEST_DATABASE_NAME??''))throw new Error('Use the disposable test runner');
const binary=process.env.REDIS_TEST_BINARY??resolve('../.local/redis-recovery-build/redis-7.0.15/src/redis-server');
const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:2000}),owner=new Pool({connectionString:process.env.MIGRATION_DATABASE_URL});
const projectId=randomUUID(),userId=randomUUID(),password='Isolated-recovery-password-42!';
let directory:string,port:number,apiPort:number,daemon:ChildProcess|undefined,api:ChildProcess|undefined,client:ReturnType<typeof connectableRedis>,base:string,token:string,apiPid:number|undefined;
const children=new Set<ChildProcess>(),unhandled:unknown[]=[],logs:string[]=[];
const onUnhandled=(error:unknown)=>unhandled.push(error);
async function freePort(){const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));return port;}
async function until(check:()=>Promise<boolean>|boolean,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await delay(50);}throw new Error('Timed out waiting for isolated service');}
async function stop(child:ChildProcess|undefined,signal:NodeJS.Signals='SIGTERM'){if(!child||child.exitCode!==null||child.signalCode!==null)return;const exited=once(child,'exit');child.kill(signal);let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([exited,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('Child failed to stop'));},12000);})]);}finally{clearTimeout(timer);}}
async function startRedis(){
 daemon=spawn(binary,['--bind','127.0.0.1','--port',String(port),'--save','','--appendonly','no','--dir',directory,'--loglevel','notice'],{stdio:['ignore','pipe','pipe']});children.add(daemon);let output='';daemon.stdout!.on('data',b=>output+=b.toString());daemon.stderr!.on('data',b=>output+=b.toString());await until(()=>{if(daemon!.exitCode!==null)throw new Error('Isolated Redis failed: '+output);return output.includes('Ready to accept connections');});
}
function spawnApi(redisPort=port){const child=spawn(process.execPath,['--import','tsx','src/server.ts'],{cwd:process.cwd(),env:{...process.env,PORT:String(apiPort),REDIS_URL:`redis://127.0.0.1:${redisPort}`,NODE_ENV:'test',SERVE_FRONTEND:'false'},stdio:['ignore','pipe','pipe']});children.add(child);child.stdout!.on('data',b=>logs.push(b.toString()));child.stderr!.on('data',b=>logs.push(b.toString()));return child;}
async function http(path:string,method='GET',body?:unknown,authenticated=false){const r=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(authenticated?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});return {status:r.status,body:await r.json(),headers:r.headers};}
const login=()=>http('/api/auth/login','POST',{email:'recovery@example.test',password});
before(async()=>{
 process.on('unhandledRejection',onUnhandled);directory=await mkdtemp(join(tmpdir(),'tcms-redis-recovery-'));port=await freePort();apiPort=await freePort();base=`http://127.0.0.1:${apiPort}`;
 await owner.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',[userId,'Recovery user','recovery@example.test',await hashPassword(password),'admin']);await owner.query("INSERT INTO projects(id,name,created_by) VALUES($1,'Recovery project',$2)",[projectId,userId]);
 await startRedis();client=connectableRedis(`redis://127.0.0.1:${port}`);await connectRedis(client);token=await issueToken({id:userId,role:'admin',authVersion:1},readConfig());api=spawnApi();apiPid=api.pid;await until(()=>logs.some(l=>l.includes('API listening')));assert.equal((await client.info('server')).includes('redis_version:7.0.15'),true,'Use the production-compatible Redis 7.0.15 binary');
});
after(async()=>{if(client)closeRedis(client);for(const child of children)await stop(child);await pool.end();await owner.end();if(directory)await rm(directory,{recursive:true,force:true});process.off('unhandledRejection',onUnhandled);assert.deepEqual(unhandled,[]);assert.ok(!logs.join('').includes('UnhandledPromiseRejection'));assert.ok(!logs.join('').includes(password));assert.ok(!logs.join('').includes(token));});
test('initial connection, login and dependency readiness succeed',async()=>{assert.equal(await client.ping(),'PONG');assert.equal((await http('/api/health')).status,200);assert.equal((await http('/api/ready')).status,200);assert.equal((await login()).status,200);});
test('startup deadline exits nonzero when Redis is down; SIGTERM also works during startup',async()=>{
 const deadPort=await freePort();const child=spawnApi(deadPort);const started=Date.now();const [code]=await once(child,'exit');assert.equal(code,1);assert.ok(Date.now()-started<15000);assert.ok(logs.some(l=>l.includes('application.startup_failed')));
 const index=logs.length;const interrupted=spawnApi(deadPort);await until(()=>logs.slice(index).some(l=>l.includes('redis.error')));await stop(interrupted);assert.equal(interrupted.exitCode,0);
});
test('real Redis restarts yield fail-closed 503 then recover login, caches and limits without API restart',async()=>{
 const initialListeners=Object.fromEntries(['connect','ready','error','reconnecting','end'].map(e=>[e,client.listenerCount(e)]));
 const principal={id:userId,role:'admin' as const,authVersion:1};
 for(let cycle=0;cycle<2;cycle++){
  assert.equal((await http(`/api/analytics?projectId=${projectId}`,'GET',undefined,true)).status,200);
  assert.equal((await http(`/api/analytics?projectId=${projectId}`,'GET',undefined,true)).headers.get('x-analytics-cache'),'HIT');
  await stop(daemon);await until(()=>!client.isReady);
  const start=Date.now();const failure=await login();assert.equal(failure.status,503);assert.equal(failure.body.error.code,'RATE_LIMIT_UNAVAILABLE');assert.ok(failure.body.error.requestId);assert.ok(Date.now()-start<2500);assert.equal((await http('/api/ready')).status,503);assert.equal((await http('/api/health')).status,200);
  assert.equal((await http('/api/projects','GET',undefined,true)).status,503);
  const fallback=await calculateAnalytics({pool,redis:client},principal,{projectId});assert.equal(fallback.cache,'UNAVAILABLE');assert.equal(fallback.payload.summary.total,0);
  await assert.rejects(client.set('must-not-replay','value'));
  // Exercise library init failure before recovery; no replacement stores required.
  const store=new RedisStore({prefix:'isolated:late:',sendCommand:(...args:string[])=>client.sendCommand(args)});await assert.rejects(store.init({windowMs:10000} as any));
  const app=createApp(readConfig().origin,{pool,redis:client,config:readConfig(),ratePrefix:`late-${cycle}:`});await delay(50);
  assert.equal((await request(app).post('/api/auth/login').send({})).status,503);
  await startRedis();await until(()=>client.isReady);await until(async()=>{try{return (await http('/api/ready')).status===200;}catch{return false;}});
  assert.equal(await client.get('must-not-replay'),null);
  assert.equal((await store.increment('key')).totalHits,1);assert.equal((await store.get('key'))?.totalHits,1);
  assert.equal((await request(app).post('/api/auth/login').send({email:'recovery@example.test',password})).status,200);
  for(let i=0;i<5;i++)assert.equal((await login()).status,200);assert.equal((await login()).status,429);
  assert.equal((await http('/api/auth/me','GET',undefined,true)).status,200);
  assert.equal((await http(`/api/projects/${projectId}`,'GET',undefined,true)).status,200);
  assert.equal((await http(`/api/testsuites?projectId=${projectId}`,'GET',undefined,true)).status,200);
  const miss=await http(`/api/analytics?projectId=${projectId}`,'GET',undefined,true);assert.equal(miss.status,200);assert.equal(miss.headers.get('x-analytics-cache'),'MISS');assert.equal((await http(`/api/analytics?projectId=${projectId}`,'GET',undefined,true)).headers.get('x-analytics-cache'),'HIT');
  assert.equal(api?.pid,apiPid);assert.equal(api?.exitCode,null);for(const [event,count]of Object.entries(initialListeners))assert.equal(client.listenerCount(event),count);
 }
 assert.ok(logs.some(l=>l.includes('redis.restored')));assert.ok(logs.some(l=>l.includes('rate_limit.unavailable')&&l.includes('requestId')));
});
test('SCRIPT FLUSH recovers Lua stores without losing existing rate counters',async()=>{
 // Every destructive Redis operation is confined to the child daemon verified by PID.
 assert.match(await client.info('server'),new RegExp(`process_id:${daemon!.pid}\\r?\\n`));
 await client.scriptFlush();assert.equal((await login()).status,429);assert.equal((await http('/api/projects','GET',undefined,true)).status,200);assert.equal((await http('/api/ready')).status,200);
});
test('silent live socket times out promptly and recovers automatically',async()=>{
 // Pause only the isolated child. No shared Redis process is signalled.
 daemon!.kill('SIGSTOP');try{const start=Date.now();assert.equal((await http('/api/projects','GET',undefined,true)).status,503);assert.ok(Date.now()-start<5000);await delay(5500);}finally{daemon!.kill('SIGCONT');}
 await until(async()=>{try{return (await http('/api/ready')).status===200;}catch{return false;}});assert.equal((await http('/api/projects','GET',undefined,true)).status,200);assert.equal(api?.pid,apiPid);
});
test('shutdown while reconnecting stops retrying and leaves no unhandled rejections or duplicate connections',async()=>{
 // Exactly API + test client; no additional clients created by any of the stores.
 assert.match(await client.info('clients'),/connected_clients:2\r?\n/);
 await stop(daemon);await until(()=>!client.isReady);const start=Date.now();await stop(api,'SIGINT');assert.equal(api!.exitCode,0);assert.ok(Date.now()-start<5000);
 closeRedis(client);assert.equal(client.isOpen,false);await startRedis();await delay(5500);assert.equal(client.isOpen,false);assert.equal(client.isReady,false);assert.deepEqual(unhandled,[]);
});
