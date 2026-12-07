import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconnectDelay,connectableRedis,closeRedis} from '../src/redis.js';
import {createReporter,errorCategory} from '../src/observability.js';
test('reconnect backoff includes jitter, never spins and remains capped',()=>{
 for(const attempt of [0,1,2,3,4,30,100000]){const low=reconnectDelay(attempt,()=>0),high=reconnectDelay(attempt,()=>0.9999);assert.ok(low>=250&&high<=5000&&low<high);}
 assert.equal(reconnectDelay(0,()=>0),250);assert.equal(reconnectDelay(100,()=>0),2500);
});
test('Redis configuration bounds offline/in-flight work and installs one lifecycle listener set',async()=>{
 const client=connectableRedis('redis://127.0.0.1:1');
 assert.equal(client.options?.disableOfflineQueue,true);assert.equal(client.options?.commandsQueueMaxLength,1000);
 for(const event of ['connect','ready','error','reconnecting','end'])assert.equal(client.listenerCount(event),1);
 await assert.rejects(client.get('not-enqueued'),/closed/i);closeRedis(client);closeRedis(client);
});
test('structured diagnostics classify causes, redact secrets and aggregate repeats',()=>{
 const entries:Record<string,unknown>[]=[];let now=0;const log=createReporter(row=>entries.push(row),()=>now);
 const error=new Error('NOSCRIPT redis://user:SECRET@host command body',{cause:Object.assign(new Error('PASSWORD SECRET'),{code:'ECONNREFUSED'})});
 assert.equal(errorCategory(error),'ECONNREFUSED');log('rate_limit.unavailable','auth',error,'request-1');
 for(let i=0;i<20;i++)log('rate_limit.unavailable','auth',error,'request-2');
 now=30001;log('rate_limit.unavailable','auth',error,'request-3');assert.equal(entries.length,2);assert.equal(entries[1].suppressed,20);assert.equal(entries[0].requestId,'request-1');assert.ok(!JSON.stringify(entries).includes('SECRET'));
 assert.equal(errorCategory(new Error('unexpected confidential payload')),'UNKNOWN');
});
