import { createClient } from 'redis';
import { report } from './observability.js';

export const REDIS_COMMAND_TIMEOUT_MS=1500;
export const REDIS_STARTUP_TIMEOUT_MS=10000;
export function reconnectDelay(retries:number,random=Math.random){
  // Equal jitter; 250–500ms initially, capped at 2.5–5s indefinitely at runtime.
  const ceiling=Math.min(5000,500*2**Math.min(retries,4));
  return Math.floor(ceiling/2+random()*ceiling/2);
}
export function connectableRedis(url: string) {
  const client=createClient({url,disableOfflineQueue:true,commandsQueueMaxLength:1000,
    commandOptions:{timeout:REDIS_COMMAND_TIMEOUT_MS,rejectInFlight:true},
    // Heartbeats prevent healthy idle sockets expiring; a silent peer is discarded.
    pingInterval:1000,
    socket:{connectTimeout:5000,socketTimeout:5000,reconnectStrategy:retries=>reconnectDelay(retries)}});
  let previouslyReady=false;
  client.on('connect',()=>report('redis.connected','redis'));
  client.on('ready',()=>{report('redis.ready','redis',undefined,undefined,false);if(previouslyReady)report('redis.restored','redis',undefined,undefined,false);previouslyReady=true;});
  client.on('error',error=>report('redis.error','redis',error));
  client.on('reconnecting',()=>report('redis.reconnecting','redis'));
  client.on('end',()=>report('redis.closed','redis',undefined,undefined,false));
  return client;
}
export type RedisConnection=ReturnType<typeof connectableRedis>;
export function closeRedis(client:RedisConnection){
  // Do not enqueue QUIT on a dead socket or wait for a reconnect during shutdown.
  client.destroy();
}
export async function connectRedis(client:RedisConnection,timeoutMs=REDIS_STARTUP_TIMEOUT_MS){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    await Promise.race([(async()=>{await client.connect();await client.ping();})(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Redis startup deadline exceeded')),timeoutMs);})]);
  }catch(error){closeRedis(client);throw error;}
  finally{clearTimeout(timer);}
}
