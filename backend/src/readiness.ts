import type {Dependencies} from './phase3.js';
import {RedisStore} from 'rate-limit-redis';
import {report} from './observability.js';

export function readiness({pool,redis,cachePrefix='tcms'}:Dependencies){
  // Exercise the actual SCRIPT LOAD/EVALSHA/SET/INCR/PTTL permissions, isolated
  // from application limits. The probe counter expires after one second.
  const store=new RedisStore({prefix:`${cachePrefix}:readiness:`,sendCommand:(...args:string[])=>redis.sendCommand(args)});
  void store.init({windowMs:1000} as Parameters<RedisStore['init']>[0]).catch(error=>report('readiness.store_init_failed','readiness',error));
  // pg supports per-query deadlines; its QueryConfig typings omit this field.
  const probeQuery={text:'SELECT 1',query_timeout:1500};
  let inFlight:Promise<boolean>|undefined,last:boolean|undefined,checkedAt=0;
  return async(requestId:string)=>{
    if(!redis.isReady)return false;
    if(inFlight)return inFlight;
    if(last!==undefined&&Date.now()-checkedAt<1000)return last;
    inFlight=(async()=>{
      try{await Promise.all([store.increment('probe'),pool.query(probeQuery)]);return true;}
      catch(error){report('readiness.failed','readiness',error,requestId);return false;}
    })();
    try{last=await inFlight;checkedAt=Date.now();return last;}finally{inFlight=undefined;}
  };
}
