import {startScheduler} from './schedules.js';
import {Pool} from 'pg';
import type {Server} from 'node:http';
import {connectableRedis,connectRedis,closeRedis} from './redis.js';
import {report} from './observability.js';
import {createApp} from './app.js';
import {readConfig} from './config.js';

const config=readConfig();
const pool=new Pool({connectionString:config.databaseUrl,connectionTimeoutMillis:5000});
const redis=connectableRedis(config.redisUrl);
const probeQuery={text:'SELECT 1',query_timeout:5000};
let server:Server|undefined,stopping=false,stopScheduler=async()=>{};
async function shutdown(code=0){
  if(stopping)return;stopping=true;
  report('application.stopping','server',undefined,undefined,false);
  const deadline=setTimeout(()=>{closeRedis(redis);server?.closeAllConnections();process.exit(1);},10000);
  try{
    // Stop accepting HTTP work first. Destroy Redis immediately, including during startup.
    const drained=server?new Promise<void>(resolve=>server!.close(()=>resolve())):Promise.resolve();
    closeRedis(redis);
    await Promise.all([drained,stopScheduler()]);
    await pool.end();clearTimeout(deadline);process.exit(code);
  }catch(error){report('application.shutdown_failed','server',error);clearTimeout(deadline);process.exit(1);}
}
process.on('SIGINT',()=>void shutdown());
process.on('SIGTERM',()=>void shutdown());
try{
  await Promise.all([pool.query(probeQuery),connectRedis(redis)]);
  if(!stopping){
    server=createApp(config.origin,{pool,redis,config,ratePrefix:`${config.cacheNamespace}:rate:`,cachePrefix:config.cacheNamespace,
      ...(process.env.NODE_ENV==='test'&&process.env.TEST_DATABASE_NAME?{ratePrefix:`${process.env.TEST_DATABASE_NAME}:rate:`,cachePrefix:process.env.TEST_DATABASE_NAME}:{})
    }).listen(config.port,'127.0.0.1',()=>console.log(`API listening at http://127.0.0.1:${config.port}`));
    server.on('error',error=>{report('application.listen_failed','server',error);void shutdown(1);});
    if(process.env.NODE_ENV!=='test')stopScheduler=startScheduler(pool);
  }
}catch(error){if(!stopping){report('application.startup_failed','server',error,undefined,false);await shutdown(1);}}
