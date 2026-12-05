import {mkdir,readdir,readFile,writeFile,lstat,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve,relative,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';

const root=process.cwd(),release=resolve('release');await mkdir(release,{recursive:true});await mkdir('.local',{recursive:true});
const stage=await mkdtemp(resolve('.local/release-stage-'));const target=join(stage,'tcms-source');await mkdir(target);
const roots=['.gitignore','.npmrc','.nvmrc','.env.example','README.md','package.json','package-lock.json','.vscode/tasks.json','frontend','backend','docs','scripts','deploy'];
const exclude=new Set(['node_modules','dist','.git','.local','coverage','release']);
let secrets=[];try{const env=parseEnv(await readFile('.env','utf8'));secrets=['JWT_SECRET','DEMO_PASSWORD','DATABASE_URL','MIGRATION_DATABASE_URL'].map(key=>env[key]).filter(v=>v&&v.length>=12&&!v.includes('REPLACE_'));}catch(error){if(error.code!=='ENOENT')throw error;}
const manifest=[];
async function collect(path){const name=basename(path);const environmentFile=name==='.env'||name.startsWith('.env.')||name.endsWith('.env')||name.includes('.env.');if(exclude.has(name)||name.endsWith('.log')||(environmentFile&&!name.endsWith('.env.example'))||path==='frontend/src/api/generated.d.ts')return;
 const full=join(root,path),info=await lstat(full);if(info.isSymbolicLink())throw new Error(`Release source may not contain symlinks: ${path}`);
 if(info.isDirectory()){for(const child of (await readdir(full)).sort())await collect(join(path,child));return;}
 if(!info.isFile())throw new Error(`Unexpected release entry: ${path}`);
 if(/\.(pem|key|p12|dump|sqlite|db)$/i.test(name))throw new Error(`Private/data file excluded from release: ${path}`);
 const contents=await readFile(full);if(secrets.some(value=>contents.includes(Buffer.from(value))))throw new Error(`Configured secret found in release source: ${path}`);
 const destination=join(target,path);await mkdir(resolve(destination,'..'),{recursive:true});await copyFile(full,destination);
 manifest.push({path:path.replaceAll('\\','/'),bytes:contents.length,sha256:createHash('sha256').update(contents).digest('hex')});
}
try{
 for(const path of roots)await collect(path);
 manifest.sort((a,b)=>a.path.localeCompare(b.path));const summary={generatedAt:new Date().toISOString(),format:1,files:manifest};
 await writeFile(join(target,'RELEASE-MANIFEST.json'),JSON.stringify(summary,null,2)+'\n');
 const archive=join(release,'tcms-source.tar.gz');const tar=spawnSync('tar',['-czf',archive,'-C',stage,'tcms-source'],{stdio:'inherit'});if(tar.status!==0)throw new Error('Archive creation failed');
 const checksum=createHash('sha256').update(await readFile(archive)).digest('hex');await writeFile(join(release,'SHA256SUMS'),`${checksum}  tcms-source.tar.gz\n`);await writeFile(join(release,'source-manifest.json'),JSON.stringify(summary,null,2)+'\n');
 console.log(`Packaged ${manifest.length} source files in ${relative(root,archive)}; configured secrets, dependencies, builds and local data excluded.`);
}finally{await rm(stage,{recursive:true,force:true});}
