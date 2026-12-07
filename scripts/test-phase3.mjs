import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createClient } from 'redis';
import pg from 'pg';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
if (!process.env.DATABASE_URL || !process.env.MIGRATION_DATABASE_URL) throw new Error('Local database configuration required');
// Create and remove only this invocation's uniquely named disposable database.
const name = `tcms_test_${randomBytes(8).toString('hex')}`;
const bootstrap = new pg.Client({ host: resolve('.local/pg-socket'), port: 55432, user: 'tcms_bootstrap', database: 'postgres' });
await bootstrap.connect();
const uploadDir=await mkdtemp(join(tmpdir(),'tcms-test-uploads-'));
let created = false;
let server;
try {
  await bootstrap.query(`CREATE DATABASE ${name} OWNER tcms_owner`); created = true;
  await bootstrap.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
  await bootstrap.query(`GRANT CONNECT ON DATABASE ${name} TO tcms_owner,tcms_app`);
  const runtime = new URL(process.env.DATABASE_URL), owner = new URL(process.env.MIGRATION_DATABASE_URL);
  runtime.pathname = `/${name}`; owner.pathname = `/${name}`;
  const env = { ...process.env, DATABASE_URL: runtime.href, MIGRATION_DATABASE_URL: owner.href, TEST_DATABASE_NAME: name, NODE_ENV: 'test', JWT_SECRET: randomBytes(48).toString('hex'), UPLOAD_DIR:uploadDir };
  const browserBonus=process.argv.includes('--browser-bonus');
  const browser5=process.argv.includes('--browser5');
  const browser6=process.argv.includes('--browser6');
  const benchmark=process.argv.includes('--benchmark');
  const browserTest=process.argv.includes('--browser4')||browser5||browser6||browserBonus;
  const testFile = process.argv.includes('--redis-recovery') ? 'test/redis-recovery.integration.ts' : process.argv.includes('--bonus') ? 'test/bonus.integration.ts' : process.argv.includes('--phase6') ? 'test/phase6.integration.ts' : process.argv.includes('--phase5') ? 'test/phase5.integration.ts' : process.argv.includes('--phase4') ? 'test/phase4.integration.ts' : 'test/phase3.integration.ts';
  for (const [args, cwd] of [[['scripts/migrate.mjs'], process.cwd()], ...((browserTest||benchmark)?[]:[[['--import', 'tsx', '--test', testFile], resolve('backend')]])]) {
    const result = spawnSync(process.execPath, args, { env, cwd, stdio: 'inherit' });
    if (result.status !== 0) { process.exitCode = 1; break; }
  }
  if(benchmark&&!process.exitCode){const result=spawnSync(process.execPath,['--import','tsx','scripts/benchmark-analytics.ts'],{env,stdio:'inherit'});if(result.status!==0)process.exitCode=1;}
  if(browserTest&&!process.exitCode){
    const seeded=spawnSync(process.execPath,['scripts/seed.mjs'],{env:{...env,ALLOW_DEMO_SEED:'true'},stdio:'inherit'});if(seeded.status!==0)throw new Error('Browser seed failed');
    if(browser6){const fixture=spawnSync(process.execPath,['scripts/seed-analytics-browser.mjs'],{env,stdio:'inherit'});if(fixture.status!==0)throw new Error('Analytics fixture failed');}
    const db=new pg.Client({connectionString:owner.href});await db.connect();
    try{
      if(!browser6){
      // A bounded fixture is large enough to verify virtual rendering and a second page.
      await db.query("INSERT INTO test_cases(id,project_id,title,priority,type) SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000100','Virtual fixture '||lpad(n::text,3,'0'),'medium','functional' FROM generate_series(1,120) n");
      await db.query("INSERT INTO test_steps(id,test_case_id,position,action,expected_result) SELECT gen_random_uuid(),id,1,'Open page','Page appears' FROM test_cases WHERE title LIKE 'Virtual fixture %'");
      }
    }finally{await db.end();}
    server=spawn(process.execPath,['--import','tsx','src/server.ts'],{cwd:resolve('backend'),env:{...env,PORT:'3002'},stdio:['ignore','pipe','inherit']});
    await new Promise((resolveReady,reject)=>{const timer=setTimeout(()=>reject(new Error('Isolated API startup timed out')),10000);server.stdout.on('data',chunk=>{if(chunk.toString().includes('API listening')){clearTimeout(timer);resolveReady();}});server.once('exit',()=>{clearTimeout(timer);reject(new Error('Isolated API exited before readiness'));});});
    const result=spawnSync(process.execPath,[browserBonus?'scripts/browser-bonus.mjs':browser6?'scripts/browser-phase6.mjs':browser5?'scripts/browser-phase5.mjs':'scripts/browser-phase4.mjs'],{env,stdio:'inherit'});if(result.status!==0)process.exitCode=1;
  }
} finally {
  if(server&&server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}
  const redis=createClient({url:process.env.REDIS_URL,socket:{reconnectStrategy:false}});redis.on('error',()=>{});
  try{await redis.connect();for await(const keys of redis.scanIterator({MATCH:`${name}:*`}))if(keys.length)await redis.del(keys);}
  catch { console.error('Test Redis cleanup failed; test keys expire by TTL.');process.exitCode=1; }
  finally {
    if(redis.isOpen)redis.destroy();
    try { if (created) await bootstrap.query(`DROP DATABASE ${name} WITH (FORCE)`); }
    finally { await bootstrap.end();await rm(uploadDir,{recursive:true,force:true}); }
  }
}
