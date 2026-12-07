import {mkdtemp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createClient} from 'redis';

const root=process.cwd();const stage=await mkdtemp(resolve('.local/verify-release-'));const uploads=await mkdtemp(join(tmpdir(),'tcms-release-uploads-'));const name=`tcms_test_${randomBytes(8).toString('hex')}`;
const bootstrap=new pg.Client({host:resolve('.local/pg-socket'),port:55432,user:'tcms_bootstrap',database:'postgres'});let connected=false,created=false,server;const checks=[];
const run=(cmd,args,cwd,env=process.env)=>{const result=spawnSync(cmd,args,{cwd,env,stdio:'inherit'});if(result.status!==0)throw new Error(`Release command failed: ${cmd} ${args.slice(0,2).join(' ')}`);};
try{
 const archive=resolve('release/tcms-source.tar.gz');const checksum=createHash('sha256').update(await readFile(archive)).digest('hex');assert.equal((await readFile('release/SHA256SUMS','utf8')).split(/\s+/)[0],checksum);
 run('tar',['-xzf',archive,'-C',stage],root);const source=join(stage,'tcms-source');const manifest=JSON.parse(await readFile(join(source,'RELEASE-MANIFEST.json'),'utf8'));
 for(const file of manifest.files){assert.ok(!file.path.split('/').some(p=>['.git','.local','node_modules','dist'].includes(p)));assert.ok(!file.path.split('/').some(p=>p.startsWith('.env')&&p!=='.env.example'));assert.equal(createHash('sha256').update(await readFile(join(source,file.path))).digest('hex'),file.sha256);}
 checks.push(`${manifest.files.length} source manifest checksums and exclusion checks passed`);
 const buildEnv={...process.env,NODE_ENV:'production',npm_config_cache:resolve('.local/npm-cache')};
 for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL','JWT_SECRET','DEMO_PASSWORD','REDIS_URL'])delete buildEnv[key];
 run('npm',['ci','--include=dev','--offline','--ignore-scripts','--no-audit'],source,buildEnv);checks.push('Clean offline npm ci with install scripts disabled passed');
 for(const command of ['validate:api','build','typecheck','test'])run('npm',['run',command],source,buildEnv);checks.push('Extracted-source OpenAPI/build/typecheck/foundation tests passed');
 await bootstrap.connect();connected=true;await bootstrap.query(`CREATE DATABASE ${name} OWNER tcms_owner`);created=true;await bootstrap.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);await bootstrap.query(`GRANT CONNECT ON DATABASE ${name} TO tcms_owner,tcms_app`);
 const appUrl=new URL(process.env.DATABASE_URL),ownerUrl=new URL(process.env.MIGRATION_DATABASE_URL);appUrl.pathname=`/${name}`;ownerUrl.pathname=`/${name}`;
 const env={...process.env,DATABASE_URL:appUrl.href,MIGRATION_DATABASE_URL:ownerUrl.href,JWT_SECRET:randomBytes(48).toString('hex'),NODE_ENV:'test',ALLOW_DEMO_SEED:'true',TEST_DATABASE_NAME:name,UPLOAD_DIR:uploads,CACHE_NAMESPACE:name,SERVE_FRONTEND:'true',TRUST_PROXY:'false',PORT:'3003',CORS_ORIGIN:'http://127.0.0.1:3003'};
 for(const script of ['migrate.mjs','seed.mjs','migrate.mjs','seed.mjs','test-database.mjs'])run(process.execPath,[`scripts/${script}`],source,env);checks.push('Fresh database migrations/seed, repeatability and 13 database checks passed');
 const runtime={...env,NODE_ENV:'production',ALLOW_DEMO_SEED:'false'};delete runtime.MIGRATION_DATABASE_URL;delete runtime.DEMO_PASSWORD;
 server=spawn(process.execPath,['backend/dist/server.js'],{cwd:source,env:runtime,stdio:['ignore','pipe','inherit']});
 await new Promise((ready,reject)=>{const timer=setTimeout(()=>reject(new Error('Compiled server startup timed out')),15000);server.stdout.on('data',b=>{if(b.toString().includes('API listening')){clearTimeout(timer);ready();}});server.once('exit',()=>{clearTimeout(timer);reject(new Error('Compiled server failed to start'));});});
 const base='http://127.0.0.1:3003';for(const path of ['/','/login','/projects']){const response=await fetch(base+path);assert.equal(response.status,200);assert.match(await response.text(),/Test Case Management/);}
 for(const path of ['/.env','/.git/config','/.local/pg-data/PG_VERSION','/backend/src/server.ts'])assert.equal((await fetch(base+path)).status,404);
 const api=await fetch(`${base}/openapi.json`);const schema=await api.json();assert.equal(schema.servers[0].url,'/api');assert.equal((await fetch(`${base}/api/health`)).status,200);assert.equal((await fetch(`${base}/api/ready`)).status,200);
 checks.push('Compiled production-mode server served SPA routes, health and relative OpenAPI while private paths returned 404');
 run(process.execPath,['scripts/browser-release.mjs'],source,{...env,RELEASE_BASE_URL:base,PLAYWRIGHT_BROWSERS_PATH:resolve('.local/playwright')});checks.push('Compiled frontend browser checks: Swagger UI and all four role workflows passed');
 const report={verifiedAt:new Date().toISOString(),archiveSha256:checksum,sourceFiles:manifest.files.length,node:process.version,checks,publication:'This verifier checks local release reproducibility only; repository publication and public hosting status are recorded in docs/requirement-checkpoints.md.'};
 await writeFile('release/verification.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{
 if(server&&server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}
 if(created){const redis=createClient({url:process.env.REDIS_URL,socket:{reconnectStrategy:false}});redis.on('error',()=>{});try{await redis.connect();for await(const keys of redis.scanIterator({MATCH:`${name}:*`}))if(keys.length)await redis.del(keys);}finally{if(redis.isOpen)redis.destroy();await bootstrap.query(`DROP DATABASE ${name} WITH (FORCE)`);}}
 if(connected)await bootstrap.end();await rm(uploads,{recursive:true,force:true});await rm(stage,{recursive:true,force:true});
}
